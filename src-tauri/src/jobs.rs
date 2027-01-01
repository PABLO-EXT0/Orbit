//! What Orbit knows and does: checks, and downloads and installs, one install at
//! a time, with `state` and `progress` events.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::future::join_all;
use orbit_core::catalog::{Catalog, CatalogApp, Feed, Platform};
use orbit_core::download::{DownloadError, Downloader, Job, Policy};
use orbit_core::feeds::{self, FeedError, Net, Source};
use orbit_core::state::{self, Found, Ready, Store};
use orbit_core::types::{
    App, CheckReport, Device, FeedRelease, Progress, Release, Snapshot, Status, Step,
};
use orbit_core::verify::{self, Proof};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;

use crate::{platform, self_update};

/// "Ask before big downloads": such an update never starts on its own.
const BIG: u64 = 100_000_000;
/// The name Orbit's own update goes by, among the jobs and in `progress` events.
pub const SELF: &str = "orbit";
/// Where Orbit writes down the place of its window before it restarts.
const PLACE_NOTE: &str = "window-place.json";
/// At most ten progress events a second.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);
/// A connection that drops is tried again this often, continuing where it was.
const RETRIES: u32 = 3;
/// What the phone's plugin answers when the person gave up on Android's question.
pub const STOPPED: &str = "stopped";

/// What to do when an app that is to be replaced is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IfOpen {
    /// The person agreed: close it, and start it again afterwards.
    Close,
    /// Leave it and say so.
    Refuse,
    /// An update Orbit started on its own waits for another day.
    Wait,
}

pub struct Hub {
    pub handle: AppHandle,
    /// Orbit's own data folder.
    dir: PathBuf,
    pub net: Net,
    pub files: Downloader,
    data: Mutex<Data>,
    checking: tokio::sync::Mutex<()>,
    /// One install, removal or rollback at a time.
    pub system: tokio::sync::Mutex<()>,
    scanned: tokio::sync::OnceCell<()>,
}

struct Data {
    catalog: Catalog,
    store: Store,
    found: BTreeMap<String, Found>,
    /// Apps being worked on. The sender is there as long as the job can be cancelled.
    jobs: BTreeMap<String, Option<oneshot::Sender<()>>>,
    errors: BTreeMap<String, String>,
    /// What an update left for the person to do, until the app is opened or changed.
    after: BTreeMap<String, String>,
    online: bool,
    /// Apps in the list that have not had a first release.
    unreleased: BTreeSet<String>,
    failed_at: Option<i64>,
    orbit_update: Option<String>,
    /// A check is running.
    checking: bool,
    /// What the last check found.
    report: CheckReport,
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

/// The key that Orbit's own files are signed with, from `tauri.conf.json`.
pub fn own_key(handle: &AppHandle) -> Option<String> {
    let updater = handle.config().plugins.0.get("updater")?;
    updater.get("pubkey")?.as_str().map(str::to_string)
}

/// The key that an app's release files are signed with, if they are.
fn feed_key(app: &CatalogApp) -> Option<&str> {
    match &app.feed {
        Feed::Tauri { minisign, .. } => Some(minisign),
        _ => None,
    }
}

/// What happened and what to do.
pub fn say(error: FeedError) -> String {
    match error {
        FeedError::Network(_)
        | FeedError::Fetch(DownloadError::Network(_) | DownloadError::Cut) => {
            "The connection to GitHub failed. Check the internet and try again. Nothing was changed."
                .into()
        }
        FeedError::Fetch(DownloadError::Space { needed, .. }) => format!(
            "There is not enough free space. Free {} MB and try again.",
            needed.div_ceil(1_000_000)
        ),
        other => {
            let text = other.to_string();
            let mut letters = text.chars();
            let first: String = letters.next().into_iter().flat_map(char::to_uppercase).collect();
            format!(
                "{first}{}. Nothing was changed; try again later.",
                letters.as_str()
            )
        }
    }
}

fn job<'a>(release: &'a FeedRelease, proof: &'a Proof, policy: &'a Policy) -> Job<'a> {
    Job {
        url: &release.file.url,
        name: release.file.sha256.as_deref().unwrap_or(&release.version),
        size: release.file.size,
        proof,
        policy,
    }
}

/// A connection that failed or broke off, which is worth another try.
fn is_dropped(error: &FeedError) -> bool {
    matches!(
        error,
        FeedError::Network(_) | FeedError::Fetch(DownloadError::Network(_) | DownloadError::Cut)
    )
}

/// 2, 4 and 8 seconds.
async fn pause(tries: &mut u32) {
    *tries += 1;
    tokio::time::sleep(Duration::from_secs(1 << *tries)).await;
}

/// Orbit's own versions are plain `1.2.3`.
fn is_newer(version: &str, than: &str) -> bool {
    let parts = |v: &str| {
        v.split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect::<Vec<u64>>()
    };
    parts(version) > parts(than)
}

fn is_offline(error: &FeedError) -> bool {
    matches!(
        error,
        FeedError::Network(_) | FeedError::Fetch(DownloadError::Network(_))
    )
}

/// The release itself is wrong, which the app's page should say.
fn is_refusal(error: &FeedError) -> bool {
    matches!(
        error,
        FeedError::Proof(_)
            | FeedError::Outside
            | FeedError::Older { .. }
            | FeedError::TooLarge
            | FeedError::Format(_)
    )
}

impl Hub {
    pub fn new(handle: AppHandle) -> Result<Arc<Self>, Box<dyn std::error::Error>> {
        let dir = handle.path().app_data_dir()?;
        let store = Store::load(&dir.join("state.json"));
        let mut catalog = Catalog::builtin();
        // Kept from an earlier check, and verified again.
        if let (Ok(bytes), Ok(signature), Some(key)) = (
            std::fs::read(dir.join("catalog.json")),
            std::fs::read_to_string(dir.join("catalog.json.sig")),
            own_key(&handle),
        ) {
            if verify::minisign(&bytes, &signature, &key).is_ok() {
                catalog = catalog.replaced_by(&bytes);
            }
        }
        Ok(Arc::new(Self {
            net: Net::new()?,
            files: Downloader::new(dir.join("downloads"))?,
            data: Mutex::new(Data {
                catalog,
                store,
                found: BTreeMap::new(),
                jobs: BTreeMap::new(),
                errors: BTreeMap::new(),
                after: BTreeMap::new(),
                online: true,
                unreleased: BTreeSet::new(),
                failed_at: None,
                orbit_update: None,
                checking: false,
                report: CheckReport::default(),
            }),
            checking: Default::default(),
            system: Default::default(),
            scanned: Default::default(),
            handle,
            dir,
        }))
    }

    /// Before Orbit restarts itself.
    pub async fn keep_place(&self) {
        let note = self.dir.join(PLACE_NOTE);
        let _ = tokio::task::spawn_blocking(move || platform::keep_own_place(&note)).await;
    }

    /// After a start: back to where the window was before a restart.
    pub fn take_place(&self) {
        platform::take_own_place(&self.dir.join(PLACE_NOTE));
    }

    fn data(&self) -> MutexGuard<'_, Data> {
        // A panic elsewhere must not stop Orbit.
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn save(&self, data: &Data) {
        // Only memory of what was seen: failing to write it must not fail a job.
        if let Err(error) = data.store.save(&self.dir.join("state.json")) {
            eprintln!("Skydock could not save its state: {error}");
        }
    }

    fn view(data: &Data, app: &CatalogApp) -> App {
        let mut view = state::view(
            app,
            Platform::current(),
            &data.store,
            data.found.get(&app.id),
            data.jobs.contains_key(&app.id),
            data.errors.get(&app.id).map(String::as_str),
        );
        if data.unreleased.contains(&app.id) && view.newest.is_none() {
            view.note = Some("Not released yet.".into());
        }
        view.after = data.after.get(&app.id).cloned();
        view
    }

    fn snapshot_of(&self, data: &Data) -> Snapshot {
        Snapshot {
            device: if cfg!(target_os = "android") {
                Device::Phone
            } else {
                Device::Pc
            },
            online: data.online,
            checked_at: data.store.checked_at,
            orbit_version: self.handle.package_info().version.to_string(),
            settings: data.store.settings.clone(),
            apps: data
                .catalog
                .apps
                .iter()
                .map(|app| Self::view(data, app))
                .collect(),
            log: data.store.log.clone(),
            orbit_update: data.orbit_update.clone(),
            checking: data.checking,
        }
    }

    /// The first call waits until the device has been looked at.
    pub async fn snapshot(&self) -> Snapshot {
        self.ready().await;
        self.snapshot_of(&self.data())
    }

    pub async fn ready(&self) {
        self.scanned
            .get_or_init(|| async {
                self.scan().await;
                self.tidy().await;
            })
            .await;
    }

    pub fn emit(&self) {
        let snapshot = self.snapshot_of(&self.data());
        let _ = self.handle.emit("state", snapshot);
    }

    pub fn progress(&self, id: &str, step: Step, done: u64, total: u64) {
        let _ = self.handle.emit(
            "progress",
            Progress {
                id: id.into(),
                step,
                done,
                total,
            },
        );
    }

    /// The app, if it is in the list and made for this device.
    fn app(&self, id: &str) -> Result<(CatalogApp, Platform), String> {
        let data = self.data();
        let app = data
            .catalog
            .app(id)
            .ok_or("Skydock does not know this app.")?;
        let platform = Platform::current()
            .filter(|p| app.platforms.contains_key(p))
            .ok_or_else(|| format!("{} is not made for this device.", app.name))?;
        Ok((app.clone(), platform))
    }

    async fn look(&self, app: CatalogApp) -> Option<Found> {
        let handle = self.handle.clone();
        let known = self.data().store.digests(&app.id);
        tokio::task::spawn_blocking(move || platform::installed(&handle, &app, &known))
            .await
            .ok()?
            .unwrap_or_else(|error| {
                eprintln!("{error}");
                None
            })
    }

    /// Reads again what is installed. The apps' own updaters change it too.
    pub async fn scan(&self) {
        let apps: Vec<CatalogApp> = {
            let data = self.data();
            data.catalog
                .apps
                .iter()
                .filter(|a| Platform::current().is_some_and(|p| a.platforms.contains_key(&p)))
                .cloned()
                .collect()
        };
        for app in apps {
            self.rescan(&app).await;
        }
    }

    async fn rescan(&self, app: &CatalogApp) {
        let found = self.look(app.clone()).await;
        let mut data = self.data();
        match found {
            Some(found) => data.found.insert(app.id.clone(), found),
            None => data.found.remove(&app.id),
        };
    }

    // ------------------------------------------------------------ checking

    /// A newer signed app list from the `feed` branch, if there is one.
    /// `false` when it could not be read. None published yet is not a failure.
    async fn refresh_catalog(&self) -> bool {
        let Some(key) = own_key(&self.handle) else {
            return true;
        };
        let url = self_update::catalog_url();
        let get =
            |url: String| async move { self.net.small(self_update::REPO, &url, 256 * 1024).await };
        let (bytes, signature) = match (get(url.clone()).await, get(format!("{url}.sig")).await) {
            (Ok(bytes), Ok(signature)) => (bytes, signature),
            (Err(FeedError::Fetch(DownloadError::Status(404))), _) => return true,
            _ => return false,
        };
        let Ok(signature) = String::from_utf8(signature) else {
            return false;
        };
        if verify::minisign(&bytes, &signature, &key).is_err() {
            eprintln!("The published app list has a bad signature and was not used.");
            return false;
        }
        let mut data = self.data();
        let old = data.catalog.serial;
        data.catalog = data.catalog.clone().replaced_by(&bytes);
        if data.catalog.serial > old {
            let written = std::fs::create_dir_all(&self.dir)
                .and_then(|()| std::fs::write(self.dir.join("catalog.json"), &bytes))
                .and_then(|()| std::fs::write(self.dir.join("catalog.json.sig"), signature));
            if let Err(error) = written {
                eprintln!("Skydock could not keep the new app list: {error}");
            }
        }
        true
    }

    /// Asks GitHub for the newest releases now. A call made while a check is
    /// running waits for that one and gets its report.
    pub async fn check(self: &Arc<Self>) -> CheckReport {
        let Ok(_one) = self.checking.try_lock() else {
            let _done = self.checking.lock().await;
            return self.data().report.clone();
        };
        self.data().checking = true;
        self.emit();
        let mut report = CheckReport {
            list_failed: !self.refresh_catalog().await,
            ..CheckReport::default()
        };
        let (catalog, seen, histories) = {
            let data = self.data();
            (
                data.catalog.clone(),
                data.store.seen.clone(),
                data.store.history.clone(),
            )
        };
        if let Some(platform) = Platform::current() {
            let releases = feeds::check_all(&self.net, &catalog, platform, &seen).await;
            // GitHub's API allows 60 calls an hour, so it is only asked about
            // an app whose newest release is not in the kept history.
            let newest: BTreeMap<&str, &str> = releases
                .iter()
                .filter_map(|(id, result)| Some((*id, result.as_ref().ok()?.version.as_str())))
                .collect();
            // Nothing to list yet. Its feed says when that changes.
            let unreleased: BTreeSet<&str> = releases
                .iter()
                .filter(|(_, result)| matches!(result, Err(FeedError::Unreleased)))
                .map(|(id, _)| *id)
                .collect();
            let older = join_all(
                catalog
                    .apps
                    .iter()
                    .filter(|a| a.platforms.contains_key(&platform))
                    .filter(|a| !unreleased.contains(a.id.as_str()))
                    .filter(|a| {
                        let cached = histories.get(&a.id);
                        !newest
                            .get(a.id.as_str())
                            .is_some_and(|v| cached.is_some_and(|c| c.covers(v)))
                    })
                    .map(|app| {
                        let cached = histories.get(&app.id);
                        async move { (app, feeds::history(&self.net, app, cached).await) }
                    }),
            )
            .await;

            let mut data = self.data();
            // On an error, such as GitHub's hourly limit, the old history stays.
            for (app, history) in older {
                match history {
                    Ok(history) => {
                        data.store.history.insert(app.id.clone(), history);
                    }
                    Err(FeedError::Limited { reset }) => {
                        report.limited = true;
                        report.limited_until = report.limited_until.max(reset);
                    }
                    Err(error) => {
                        report.notes_failed = true;
                        eprintln!("{}: {error}", app.id);
                    }
                }
            }
            let (mut good, mut bad, mut offline) = (0, 0, 0);
            for (id, result) in releases {
                let Some(app) = catalog.app(id) else { continue };
                match result {
                    Ok(release) => {
                        good += 1;
                        data.unreleased.remove(id);
                        data.errors.remove(id);
                        data.store.found(app, release);
                    }
                    // Not a failure: nothing to retry and nothing to tell.
                    Err(FeedError::Unreleased) if !data.store.latest.contains_key(id) => {
                        data.unreleased.insert(id.into());
                        data.errors.remove(id);
                    }
                    Err(error) => {
                        bad += 1;
                        offline += usize::from(is_offline(&error));
                        report.failed.push(app.name.clone());
                        eprintln!("{id}: {error}");
                        if is_refusal(&error) {
                            data.errors.insert(id.into(), say(error));
                        }
                    }
                }
            }
            if good > 0 {
                data.store.checked_at = Some(now());
            }
            data.online = good > 0 || bad == 0 || offline < bad;
            data.failed_at = (bad > 0).then(now);
            report.checked = good;
            report.offline = !data.online;
            self.save(&data);
        }
        // Offline, an update of Orbit that was seen before is still out.
        if !report.offline {
            let orbit_update = self_update::check(self).await;
            self.data().orbit_update = orbit_update;
        }
        self.scan().await;
        {
            let mut data = self.data();
            report.updates = Self::updates(&data).into_iter().map(|a| a.name).collect();
            data.report = report.clone();
            data.checking = false;
        }
        self.tidy().await;
        self.emit();
        self.update_on_its_own();
        self.notify();
        report
    }

    /// Whether the daily check should run now.
    pub fn check_due(&self) -> bool {
        let data = self.data();
        data.store.settings.check && state::due(now(), data.store.checked_at, data.failed_at)
    }

    fn updates(data: &Data) -> Vec<App> {
        data.catalog
            .apps
            .iter()
            .map(|app| Self::view(data, app))
            .filter(|a| matches!(a.status, Status::Update | Status::Unknown) && !a.system)
            .collect()
    }

    fn update_on_its_own(self: &Arc<Self>) {
        let ids: Vec<String> = {
            let data = self.data();
            let settings = &data.store.settings;
            if !settings.auto {
                return;
            }
            Self::updates(&data)
                .into_iter()
                .filter(|a| a.status == Status::Update)
                // Windows asks for administrator rights, which nobody expects unasked.
                .filter(|a| {
                    !cfg!(windows)
                        || data
                            .catalog
                            .app(&a.id)
                            .and_then(|c| c.platforms.get(&Platform::WindowsX64))
                            .is_none_or(|s| !s.per_machine)
                })
                // Not what the person has just gone back from.
                .filter(|a| !data.store.skips(&a.id, a.newest.as_deref()))
                .filter(|a| !settings.ask || a.size.is_some_and(|s| s <= BIG))
                // VortexMC's silent installer closes the app and starts it again.
                .filter(|a| {
                    !cfg!(windows)
                        || data
                            .catalog
                            .app(&a.id)
                            .is_some_and(|c| !matches!(c.feed, Feed::Vortexmc { .. }))
                })
                .map(|a| a.id)
                .collect()
        };
        for id in ids {
            if let Err(error) = self.install(&id, IfOpen::Wait) {
                eprintln!("{error}");
            }
        }
    }

    /// One silent notification that names what has not been named before.
    fn notify(self: &Arc<Self>) {
        let (keys, names) = {
            let mut data = self.data();
            if !data.store.settings.notify {
                return;
            }
            let mut out: Vec<(String, String)> = Self::updates(&data)
                .into_iter()
                .map(|a| {
                    let version = a.newest.unwrap_or_default();
                    (format!("{}@{version}", a.id), a.name)
                })
                .collect();
            if let Some(version) = &data.orbit_update {
                out.push((format!("orbit@{version}"), "Skydock".into()));
            }
            if out.iter().all(|(key, _)| data.store.notified.contains(key)) {
                return;
            }
            let (keys, names): (Vec<_>, Vec<_>) = out.into_iter().unzip();
            data.store.notified.extend(keys.clone());
            self.save(&data);
            (keys, names)
        };
        let title = if names.len() == 1 {
            "An update is out".to_string()
        } else {
            format!("{} updates are out", names.len())
        };
        let hub = self.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = show(&hub.handle, &title, &names.join(", ")) {
                eprintln!("{error}");
                let mut data = hub.data();
                for key in keys {
                    data.store.notified.remove(&key);
                }
                hub.save(&data);
            }
        });
    }

    // ------------------------------------------------------------ installing

    /// Starts to install or update. How it goes arrives as events.
    pub fn install(self: &Arc<Self>, id: &str, open: IfOpen) -> Result<(), String> {
        let (app, platform) = self.app(id)?;
        let cancelled = {
            let mut data = self.data();
            if data.jobs.contains_key(SELF) {
                return Err("Skydock is updating itself. Wait until that is done.".into());
            }
            if data.jobs.contains_key(id) {
                return Ok(());
            }
            if data.found.get(id).is_some_and(|f| f.system) {
                return Err(format!(
                    "{} is installed by your system. Update it there.",
                    app.name
                ));
            }
            let (cancel, cancelled) = oneshot::channel();
            data.jobs.insert(id.into(), Some(cancel));
            data.errors.remove(id);
            data.after.remove(id);
            cancelled
        };
        self.emit();
        let hub = self.clone();
        tauri::async_runtime::spawn(async move {
            let result = hub.run(&app, platform, open, cancelled).await;
            {
                let mut data = hub.data();
                data.jobs.remove(&app.id);
                if let Some(error) = result.err().filter(|e| e != STOPPED) {
                    data.errors.insert(app.id.clone(), error);
                }
                hub.save(&data);
            }
            hub.emit();
        });
        Ok(())
    }

    pub fn update_all(self: &Arc<Self>, open: IfOpen) -> Result<(), String> {
        let ids: Vec<String> = Self::updates(&self.data())
            .into_iter()
            .map(|a| a.id)
            .collect();
        ids.iter().try_for_each(|id| self.install(id, open))
    }

    /// The apps that are open now. A phone's installer closes an app itself.
    pub async fn running(&self) -> Vec<String> {
        let apps: Vec<CatalogApp> = {
            let data = self.data();
            data.found
                .iter()
                .filter(|(_, found)| !found.system)
                .filter_map(|(id, _)| data.catalog.app(id).cloned())
                .collect()
        };
        let mut open = Vec::new();
        for app in apps {
            if self.is_open(&app).await {
                open.push(app.id);
            }
        }
        open
    }

    async fn is_open(&self, app: &CatalogApp) -> bool {
        self.on_app(app, platform::running).await.unwrap_or(false)
    }

    /// Runs a call that blocks. `None` if it stopped unexpectedly.
    async fn on_app<T: Send + 'static>(
        &self,
        app: &CatalogApp,
        call: fn(&CatalogApp) -> T,
    ) -> Option<T> {
        let app = app.clone();
        tokio::task::spawn_blocking(move || call(&app)).await.ok()
    }

    /// Registers Orbit's own update, so nothing else is installed meanwhile.
    /// `None` when it is already under way.
    pub fn begin_self_update(&self) -> Result<Option<oneshot::Receiver<()>>, String> {
        let mut data = self.data();
        if data.jobs.contains_key(SELF) {
            return Ok(None);
        }
        if !data.jobs.is_empty() {
            return Err("Wait until the other apps are done, then try again.".into());
        }
        let (cancel, cancelled) = oneshot::channel();
        data.jobs.insert(SELF.into(), Some(cancel));
        Ok(Some(cancelled))
    }

    /// From here on a job can no longer be stopped. `false` if it just was.
    pub fn commit(&self, id: &str) -> bool {
        self.data()
            .jobs
            .get_mut(id)
            .and_then(Option::take)
            .is_some()
    }

    pub fn end_self_update(&self) {
        self.data().jobs.remove(SELF);
    }

    pub fn cancel(&self, id: &str) -> Result<(), String> {
        match self.data().jobs.get_mut(id) {
            None => Ok(()),
            Some(slot) => match slot.take() {
                Some(cancel) => {
                    let _ = cancel.send(());
                    Ok(())
                }
                None => Err("It is being installed and can no longer be stopped.".into()),
            },
        }
    }

    async fn run(
        &self,
        app: &CatalogApp,
        platform: Platform,
        open: IfOpen,
        cancelled: oneshot::Receiver<()>,
    ) -> Result<(), String> {
        // Not worth downloading what cannot be installed yet.
        if open == IfOpen::Wait && self.is_open(app).await {
            return Ok(());
        }
        let (release, file) = tokio::select! {
            _ = cancelled => return Ok(()),
            fetched = self.fetch(app, platform) => fetched?,
        };
        // From here on it can no longer be stopped.
        if !self.commit(&app.id) {
            return Ok(());
        }
        let _turn = self.system.lock().await;
        let result = self.replace(app, platform, open, &file, &release).await;
        self.rescan(app).await;
        // A no, or an app left for later, keeps the download for next time.
        if !result? {
            return Ok(());
        }
        self.forget_download(&app.id, &file).await;

        let version = release.version.clone();
        let mut data = self.data();
        data.store.found(app, release);
        let Some(installed) = data.found.get(&app.id) else {
            return Err(format!(
                "{} is not there after installing. Try again.",
                app.name
            ));
        };
        // A feed without a signature could claim any version.
        if let Some(have) = installed.version.clone() {
            if feeds::compare(&app.feed, &have, &version).is_ne() {
                data.store.distrust(&app.id);
                return Err(format!(
                    "The download of {} was version {have}, not the {version} it claimed to be.",
                    app.name
                ));
            }
        }
        data.store.installed_now(app, &version, now());
        Ok(())
    }

    /// Closes the app if it is open, puts the new version in its place and starts
    /// it again. `false` when it was left for later.
    async fn replace(
        &self,
        app: &CatalogApp,
        platform: Platform,
        open: IfOpen,
        file: &Path,
        release: &FeedRelease,
    ) -> Result<bool, String> {
        // Looked at again: it may have been started during the download.
        let was_open = self.is_open(app).await;
        // Where its windows are, on a desktop that says. None at all means it
        // was closed to the tray.
        let windows = if was_open {
            self.on_app(app, platform::windows).await.flatten()
        } else {
            None
        };
        let in_tray = windows.as_ref().is_some_and(Vec::is_empty);
        if was_open {
            match open {
                IfOpen::Wait => return Ok(false),
                IfOpen::Refuse => {
                    return Err(format!(
                    "{} is open, so nothing was changed. Press Try again to close it and update.",
                    app.name
                ))
                }
                IfOpen::Close => {
                    self.progress(&app.id, Step::Close, 0, 0);
                    let closing = app.clone();
                    tokio::task::spawn_blocking(move || platform::close(&closing))
                        .await
                        .map_err(|_| "Closing stopped unexpectedly. Try again.".to_string())??;
                }
            }
        }
        let step = if platform == Platform::Android {
            Step::Confirm
        } else {
            Step::Install
        };
        self.progress(&app.id, step, 0, 0);
        let result = self.place(app, file, release).await;
        // Also after a failure: the old version is still there, and was open.
        if in_tray {
            // It must not come back as a window that was not there before.
            match self.on_app(app, platform::open_hidden).await {
                Some(Ok(true)) => {}
                other => {
                    if let Some(Err(error)) = other {
                        eprintln!("{error}");
                    }
                    self.data().after.insert(
                        app.id.clone(),
                        format!(
                            "{} was running in the tray. It was closed for the update and was not started again.",
                            app.name
                        ),
                    );
                }
            }
        } else if was_open {
            self.progress(&app.id, Step::Reopen, 0, 0);
            let opened = match windows {
                Some(spots) => {
                    let app = app.clone();
                    tokio::task::spawn_blocking(move || platform::open_on(&app, &spots))
                        .await
                        .unwrap_or_else(|_| Err("The app could not be opened. Try again.".into()))
                }
                None => self.open(&app.id).await,
            };
            if let Err(error) = opened {
                eprintln!("{error}");
            }
        }
        result.map(|()| true)
    }

    async fn place(
        &self,
        app: &CatalogApp,
        file: &Path,
        release: &FeedRelease,
    ) -> Result<(), String> {
        // Windows checks the file again before it runs as an administrator.
        let proof =
            Proof::for_release(release, feed_key(app)).map_err(|e| say(FeedError::Proof(e)))?;
        let keep = self.data().store.settings.keep;
        let handle = self.handle.clone();
        let (app, file) = (app.clone(), file.to_path_buf());
        let version = release.version.clone();
        tokio::task::spawn_blocking(move || {
            platform::install(&handle, &app, &file, &version, &proof, keep)
        })
        .await
        .map_err(|_| "The install stopped unexpectedly. Try again.".to_string())?
    }

    /// Reads the feed afresh, then downloads and verifies.
    async fn fetch(
        &self,
        app: &CatalogApp,
        platform: Platform,
    ) -> Result<(FeedRelease, PathBuf), String> {
        self.progress(&app.id, Step::Start, 0, 0);
        let (seen, installed) = {
            let data = self.data();
            (
                data.store.seen.get(&app.id).cloned(),
                Self::view(&data, app).installed,
            )
        };
        // What is already here needs no network at all.
        let kept = self.kept(app).await;
        let release = match &kept {
            Some((release, _)) => release.clone(),
            None => {
                self.wifi_only().await?;
                self.read_feed(app, platform, seen.as_deref())
                    .await
                    .map_err(say)?
            }
        };
        if installed.is_some_and(|have| feeds::compare(&app.feed, &release.version, &have).is_lt())
        {
            return Err(format!(
                "The installed {} is newer than the release, so nothing was changed.",
                app.name
            ));
        }
        let file = match kept {
            Some((_, file)) => file,
            None => self
                .download(app, &release, feed_key(app))
                .await
                .map_err(say)?,
        };
        Ok((release, file))
    }

    async fn read_feed(
        &self,
        app: &CatalogApp,
        platform: Platform,
        seen: Option<&str>,
    ) -> Result<FeedRelease, FeedError> {
        let mut tries = 0;
        loop {
            match feeds::read(&self.net, app, platform, seen).await {
                Err(error) if tries < RETRIES && is_dropped(&error) => pause(&mut tries).await,
                result => return result,
            }
        }
    }

    /// The finished download of the newest known release, checked again.
    async fn kept(&self, app: &CatalogApp) -> Option<(FeedRelease, PathBuf)> {
        let release = {
            let data = self.data();
            let ready = data.store.ready.get(&app.id)?;
            data.store
                .latest
                .get(&app.id)
                .is_some_and(|latest| ready.is_of(latest))
                .then(|| ready.release.clone())?
        };
        let file = self.cached(app, &release, feed_key(app)).await?;
        Some((release, file))
    }

    /// The downloaded file of `release`, if it is already here and passes.
    pub async fn cached(
        &self,
        app: &CatalogApp,
        release: &FeedRelease,
        key: Option<&str>,
    ) -> Option<PathBuf> {
        let proof = Proof::for_release(release, key).ok()?;
        let policy = Policy::github(&app.repo).ok()?;
        self.files.cached(job(release, &proof, &policy)).await
    }

    /// The download of `id` was installed, so it is not needed any more.
    pub async fn forget_download(&self, id: &str, file: &Path) {
        let _ = tokio::fs::remove_file(file).await;
        let mut data = self.data();
        data.store.ready.remove(id);
        self.save(&data);
    }

    /// Drops downloads that were installed or replaced by a newer release.
    pub async fn tidy(&self) {
        let keep: BTreeSet<String> = {
            let mut data = self.data();
            if !data.jobs.is_empty() {
                return;
            }
            let own = self.handle.package_info().version.to_string();
            let Data {
                catalog,
                store,
                found,
                ..
            } = &mut *data;
            let latest = &store.latest;
            store.ready.retain(|id, ready| {
                let version = &ready.release.version;
                if id == SELF {
                    return is_newer(version, &own);
                }
                let Some(app) = catalog.app(id) else {
                    return false;
                };
                latest.get(id).is_some_and(|l| ready.is_of(l))
                    && found
                        .get(id)
                        .and_then(|f| f.version.as_deref())
                        .is_none_or(|have| feeds::compare(&app.feed, version, have).is_gt())
            });
            let keep = data.store.ready.values().map(|r| r.file.clone()).collect();
            self.save(&data);
            keep
        };
        self.files.sweep(&keep).await;
    }

    pub async fn download(
        &self,
        app: &CatalogApp,
        release: &FeedRelease,
        key: Option<&str>,
    ) -> Result<PathBuf, FeedError> {
        let proof = Proof::for_release(release, key)?;
        let policy = Policy::github(&app.repo)?;
        let job = job(release, &proof, &policy);
        let mut last: Option<Instant> = None;
        let mut tries = 0;
        let file = loop {
            let fetched = self
                .files
                .fetch(job, |done, total| {
                    if done == total {
                        self.progress(&app.id, Step::Verify, 0, 0);
                    } else if last.is_none_or(|at| at.elapsed() >= PROGRESS_EVERY) {
                        last = Some(Instant::now());
                        self.progress(&app.id, Step::Download, done, total);
                    }
                })
                .await
                .map_err(FeedError::from);
            match fetched {
                Err(error) if tries < RETRIES && is_dropped(&error) => pause(&mut tries).await,
                result => break result?,
            }
        };
        // Remembered at once: Orbit may be closed before it is installed.
        let name = Downloader::file_name(&job)?;
        let mut data = self.data();
        // The feed may have moved on since the last check: show what was fetched.
        if app.id != SELF {
            data.store.found(app, release.clone());
        }
        data.store.ready.insert(
            app.id.clone(),
            Ready {
                release: release.clone(),
                file: name,
            },
        );
        self.save(&data);
        Ok(file)
    }

    /// Shows Android's question again, for one that was lost.
    pub async fn ask_again(&self, id: &str) -> Result<(), String> {
        self.question(id, false).await
    }

    /// Gives up on Android's question. The download is kept.
    pub async fn stop_asking(&self, id: &str) -> Result<(), String> {
        self.question(id, true).await
    }

    #[cfg(target_os = "android")]
    async fn question(&self, id: &str, stop: bool) -> Result<(), String> {
        let label = if id == SELF {
            "Skydock".to_string()
        } else {
            self.app(id)?.0.name
        };
        let handle = self.handle.clone();
        tokio::task::spawn_blocking(move || platform::android::question(&handle, &label, stop))
            .await
            .map_err(|_| "That stopped unexpectedly. Try again.".to_string())?
    }

    #[cfg(not(target_os = "android"))]
    async fn question(&self, _id: &str, _stop: bool) -> Result<(), String> {
        Ok(())
    }

    /// The phone's "Download on Wi-Fi only".
    pub async fn wifi_only(&self) -> Result<(), String> {
        #[cfg(target_os = "android")]
        if self.data().store.settings.wifi {
            let handle = self.handle.clone();
            let metered = tokio::task::spawn_blocking(move || platform::android::metered(&handle))
                .await
                .map_err(|e| e.to_string())??;
            if metered {
                return Err(
                    "Skydock only downloads on Wi-Fi. Connect to Wi-Fi, or change it in Settings."
                        .into(),
                );
            }
        }
        Ok(())
    }

    // ------------------------------------------------------------ the rest

    pub async fn open(&self, id: &str) -> Result<(), String> {
        let (app, _) = self.app(id)?;
        if self.data().after.remove(id).is_some() {
            self.emit();
        }
        let handle = self.handle.clone();
        tokio::task::spawn_blocking(move || platform::open(&handle, &app))
            .await
            .map_err(|_| "The app could not be opened. Try again.".to_string())?
    }

    /// Removes the app, or puts its previous version back.
    pub async fn change(&self, id: &str, rollback: bool) -> Result<(), String> {
        let (app, _) = self.app(id)?;
        let left;
        {
            let mut data = self.data();
            if data.jobs.contains_key(id) {
                return Err(format!("Skydock is still working on {}.", app.name));
            }
            let view = Self::view(&data, &app);
            left = view.installed.or(view.newest);
            data.jobs.insert(id.into(), None);
        }
        self.emit();
        let result = {
            let _turn = self.system.lock().await;
            let (handle, app) = (self.handle.clone(), app.clone());
            tokio::task::spawn_blocking(move || {
                if rollback {
                    platform::rollback(&handle, &app)
                } else {
                    platform::remove(&handle, &app)
                }
            })
            .await
            .unwrap_or_else(|_| Err("That stopped unexpectedly. Try again.".into()))
        };
        self.rescan(&app).await;
        {
            let mut data = self.data();
            data.jobs.remove(id);
            if result.is_ok() {
                data.errors.remove(id);
                if let Some(version) = left.filter(|_| rollback) {
                    data.store.rolled_back(id, version);
                    self.save(&data);
                }
            }
        }
        self.emit();
        result
    }

    pub fn set_setting(&self, key: &str, value: bool) -> Result<(), String> {
        {
            let mut data = self.data();
            let settings = &mut data.store.settings;
            *match key {
                "check" => &mut settings.check,
                "ask" => &mut settings.ask,
                "notify" => &mut settings.notify,
                "auto" => &mut settings.auto,
                "keep" => &mut settings.keep,
                "wifi" => &mut settings.wifi,
                _ => return Err("Skydock does not have this setting.".into()),
            } = value;
            data.store
                .save(&self.dir.join("state.json"))
                .map_err(|e| format!("The setting could not be saved: {e}."))?;
        }
        self.emit();
        Ok(())
    }

    pub async fn notes(&self, id: &str) -> Result<Vec<Release>, String> {
        let (app, releases) = {
            let data = self.data();
            let app = data
                .catalog
                .app(id)
                .ok_or("Skydock does not know this app.")?;
            (app.clone(), Self::view(&data, app).releases)
        };
        if !releases.is_empty() {
            return Ok(releases);
        }
        let history = feeds::history(&self.net, &app, None).await.map_err(say)?;
        let releases = history.releases.iter().take(5).cloned().collect();
        self.data().store.history.insert(app.id, history);
        Ok(releases)
    }

    /// Whether any app is being worked on.
    pub fn busy(&self) -> bool {
        !self.data().jobs.is_empty()
    }
}

#[cfg(target_os = "android")]
fn show(handle: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    platform::android::notify(handle, title, body)
}

#[cfg(not(target_os = "android"))]
fn show(_handle: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    let mut note = notify_rust::Notification::new();
    note.appname("Skydock").summary(title).body(body);
    #[cfg(target_os = "linux")]
    note.hint(notify_rust::Hint::SuppressSound(true));
    // An AppImage has no icon in the system's theme, so hand over the file.
    #[cfg(target_os = "linux")]
    if let Ok(dir) = tauri::Manager::path(_handle).app_cache_dir() {
        let file = dir.join("notification.png");
        let icon = include_bytes!("../icons/128x128.png");
        if std::fs::create_dir_all(&dir).is_ok() && std::fs::write(&file, icon).is_ok() {
            note.icon(&file.to_string_lossy());
        }
    }
    #[cfg(windows)]
    note.app_id("space.vortexmc.orbit");
    note.show().map(drop).map_err(|e| e.to_string())
}
