//! What Orbit remembers between starts: settings, install log, newest versions seen,
//! and what the feeds last said. Also how those become the interface's app list.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::catalog::{CatalogApp, Platform};
use crate::feeds::{self, History};
use crate::types::{App, FeedRelease, LogEntry, Settings, Status};

/// Entries kept in the install log.
const LOG: usize = 20;
const DAY: i64 = 24 * 60 * 60;
/// After a check with an error.
const RETRY: i64 = 15 * 60;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    pub settings: Settings,
    /// Newest first.
    pub log: Vec<LogEntry>,
    /// The newest version seen per app. Anything older is refused.
    pub seen: BTreeMap<String, String>,
    /// What the last good check found. Only for showing: an install reads the feed again.
    pub latest: BTreeMap<String, FeedRelease>,
    pub history: BTreeMap<String, History>,
    /// Unix seconds of the last check that read at least one feed.
    pub checked_at: Option<i64>,
    /// `id@version` that a notification already named.
    pub notified: BTreeSet<String>,
}

impl Store {
    /// A missing or damaged file is an empty store.
    pub fn load(path: &Path) -> Self {
        std::fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Replaces the file in one step.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
        std::fs::create_dir_all(dir)?;
        let temporary = path.with_extension("tmp");
        let mut file = std::fs::File::create(&temporary)?;
        file.write_all(&serde_json::to_vec(self)?)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(temporary, path)
    }

    /// Takes a release that a check has read.
    pub fn found(&mut self, app: &CatalogApp, release: FeedRelease) {
        let newer = self
            .seen
            .get(&app.id)
            .is_none_or(|seen| feeds::compare(&app.feed, &release.version, seen).is_gt());
        if newer {
            self.seen.insert(app.id.clone(), release.version.clone());
        }
        self.latest.insert(app.id.clone(), release);
    }

    /// A claimed version turned out to be false: forget it, so the real one is not refused.
    pub fn distrust(&mut self, id: &str) {
        self.seen.remove(id);
        self.latest.remove(id);
    }

    pub fn installed_now(&mut self, id: &str, version: &str, at: i64) {
        self.log.insert(
            0,
            LogEntry {
                id: id.into(),
                version: version.into(),
                at,
            },
        );
        self.log.truncate(LOG);
    }

    /// The version of an installed file, from the digests of the releases.
    fn version_of_digest(&self, id: &str, sha256: &str) -> Option<String> {
        let latest = self.latest.get(id);
        latest
            .filter(|r| r.file.sha256.as_deref() == Some(sha256))
            .map(|r| r.version.clone())
            .or_else(|| self.history.get(id)?.digests.get(sha256).cloned())
    }
}

/// Whether a daily check is due. `failed_at` is the last check that had an error.
pub fn due(now: i64, checked_at: Option<i64>, failed_at: Option<i64>) -> bool {
    match failed_at {
        Some(at) => now - at >= RETRY || now < at,
        None => checked_at.is_none_or(|at| now - at >= DAY || now < at),
    }
}

/// What the platform found of an installed app.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Found {
    /// `None` when the version is not recognised.
    pub version: Option<String>,
    pub sha256: Option<String>,
    /// Installed by the system: Orbit can only open it.
    pub system: bool,
    pub has_previous: bool,
}

/// One app as the interface shows it. `busy` and `error` are of its job.
pub fn view(
    app: &CatalogApp,
    platform: Option<Platform>,
    store: &Store,
    found: Option<&Found>,
    busy: bool,
    error: Option<&str>,
) -> App {
    let made = platform.is_some_and(|p| app.platforms.contains_key(&p));
    let latest = store.latest.get(&app.id);
    let history = store.history.get(&app.id).map(|h| h.releases.as_slice());
    let history = history.unwrap_or_default();
    let releases = match latest {
        Some(latest) => feeds::releases(app, latest, history),
        None => history.iter().take(5).cloned().collect(),
    };
    let installed = found.and_then(|f| {
        f.version.clone().or_else(|| {
            f.sha256
                .as_deref()
                .and_then(|sha| store.version_of_digest(&app.id, sha))
        })
    });
    let newest = latest.map(|r| r.version.clone());
    let status = if !made {
        Status::None
    } else if busy {
        Status::Busy
    } else if error.is_some() {
        Status::Fail
    } else {
        match (found, &installed, &newest) {
            (None, ..) => Status::Absent,
            (Some(f), ..) if f.system => Status::Ok,
            (_, Some(have), Some(new))
                if feeds::compare(&app.feed, have, new) == Ordering::Less =>
            {
                Status::Update
            }
            (_, None, Some(_)) => Status::Unknown,
            _ => Status::Ok,
        }
    };
    App {
        id: app.id.clone(),
        name: app.name.clone(),
        color: app.color.clone(),
        status,
        installed,
        newest,
        size: latest.and_then(|r| r.file.size),
        releases,
        error: error.filter(|_| status == Status::Fail).map(str::to_string),
        system: found.is_some_and(|f| f.system),
        has_previous: !busy && found.is_some_and(|f| f.has_previous),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::Catalog;
    use crate::types::ReleaseFile;

    fn release(version: &str) -> FeedRelease {
        FeedRelease {
            version: version.into(),
            date: None,
            notes: vec!["A change.".into()],
            file: ReleaseFile {
                url: "https://example.invalid/a".into(),
                size: Some(10),
                sha256: Some("aa".into()),
                signature: None,
            },
        }
    }

    #[test]
    fn statuses() {
        let catalog = Catalog::builtin();
        let app = catalog.app("cueform").unwrap();
        let linux = Some(Platform::LinuxX64);
        let mut store = Store::default();
        let status = |store: &Store, found: Option<&Found>| {
            view(app, linux, store, found, false, None).status
        };
        let have = |version: &str| Found {
            version: Some(version.into()),
            ..Found::default()
        };
        assert_eq!(status(&store, None), Status::Absent);
        assert_eq!(status(&store, Some(&Found::default())), Status::Ok);
        store.found(app, release("1.2.0"));
        assert_eq!(status(&store, Some(&have("1.1.0"))), Status::Update);
        assert_eq!(status(&store, Some(&have("1.2.0"))), Status::Ok);
        // Never offer to go down.
        assert_eq!(status(&store, Some(&have("1.3.0"))), Status::Ok);
        assert_eq!(status(&store, Some(&Found::default())), Status::Unknown);
        let by_digest = Found {
            sha256: Some("aa".into()),
            ..Found::default()
        };
        assert_eq!(status(&store, Some(&by_digest)), Status::Ok);
        let system = Found {
            system: true,
            ..Found::default()
        };
        assert_eq!(status(&store, Some(&system)), Status::Ok);
        let failed = view(app, linux, &store, None, false, Some("No."));
        assert_eq!(
            (failed.status, failed.error.as_deref()),
            (Status::Fail, Some("No."))
        );
        assert_eq!(
            view(app, None, &store, None, false, None).status,
            Status::None
        );
    }

    #[test]
    fn seen_only_goes_up_until_distrusted() {
        let catalog = Catalog::builtin();
        let app = catalog.app("cueform").unwrap();
        let mut store = Store::default();
        store.found(app, release("2.0.0"));
        store.found(app, release("1.0.0"));
        assert_eq!(store.seen["cueform"], "2.0.0");
        store.distrust("cueform");
        assert!(store.seen.is_empty() && store.latest.is_empty());
    }

    #[test]
    fn saved_and_loaded() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("new/state.json");
        assert!(Store::load(&path).settings.check);
        let mut store = Store::default();
        store.settings.auto = true;
        for n in 0..30 {
            store.installed_now("a", "1.0", n);
        }
        store.save(&path).unwrap();
        let back = Store::load(&path);
        assert!(back.settings.auto);
        assert_eq!((back.log.len(), back.log[0].at), (LOG, 29));
        std::fs::write(&path, "{").unwrap();
        assert!(Store::load(&path).log.is_empty());
    }

    #[test]
    fn daily_and_after_an_error() {
        assert!(due(1000, None, None));
        assert!(!due(DAY, Some(1), None));
        assert!(due(DAY + 1, Some(1), None));
        // A clock that went back must not stop the checks.
        assert!(due(5, Some(1000), None));
        assert!(!due(1000, None, Some(900)));
        assert!(due(900 + RETRY, Some(900), Some(900)));
    }
}
