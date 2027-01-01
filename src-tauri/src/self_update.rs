//! Orbit's own updates, from the locked `feed` branch: the Tauri updater on a PC, and on
//! Android the same download, checks and installer as the other apps.

use std::sync::Arc;

use orbit_core::types::Step;

use crate::jobs::{Hub, SELF};

pub const REPO: &str = "PABLO-EXT0/Orbit";

/// The signed app list, beside `latest.json` on the `feed` branch.
pub fn catalog_url() -> String {
    orbit_core::feeds::feed_branch_file(REPO, "catalog.json")
}

#[cfg(not(target_os = "android"))]
mod system {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri_plugin_updater::{Update, UpdaterExt};

    use super::*;

    /// A download that receives nothing for this long is given up.
    const STALLED: Duration = Duration::from_secs(60);

    async fn newer(hub: &Hub) -> Result<Option<Update>, String> {
        // On Linux only an AppImage can replace itself without the package manager.
        if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_none() {
            return Ok(None);
        }
        let unreachable =
            |_| "GitHub could not be reached. Check the internet and try again.".to_string();
        let found = hub
            .handle
            .updater()
            .map_err(unreachable)?
            .check()
            .await
            .map_err(unreachable)?;
        // The feed is not signed, the signature's file name is: an old installer
        // cannot be passed off as a new version.
        Ok(found.filter(|f| names_version(&f.signature, &f.version)))
    }

    pub(super) fn names_version(signature: &str, version: &str) -> bool {
        let text = STANDARD.decode(signature.trim()).unwrap_or_default();
        String::from_utf8_lossy(&text)
            .lines()
            .filter_map(|line| line.strip_prefix("trusted comment:"))
            .filter_map(|comment| comment.split_once("file:"))
            .any(|(_, file)| file.contains(&format!("_{version}_")))
    }

    pub async fn check(hub: &Hub) -> Option<String> {
        newer(hub).await.ok()?.map(|update| update.version)
    }

    /// Downloads and checks the signature, saying how far it is.
    async fn download(hub: &Hub, update: &Update) -> Result<Vec<u8>, String> {
        let heard = Mutex::new(Instant::now());
        let (mut done, mut told) = (0u64, None::<Instant>);
        let fetching = update.download(
            |chunk, total| {
                done += chunk as u64;
                *heard.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
                if told.is_none_or(|at| at.elapsed() >= Duration::from_millis(100)) {
                    told = Some(Instant::now());
                    hub.progress(SELF, Step::Download, done, total.unwrap_or(0));
                }
            },
            || hub.progress(SELF, Step::Verify, 0, 0),
        );
        let stalled = async {
            while heard.lock().unwrap_or_else(|e| e.into_inner()).elapsed() < STALLED {
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        };
        tokio::select! {
            bytes = fetching => bytes.map_err(|e| {
                format!("The new Skydock could not be downloaded ({e}). Nothing was changed. Try again.")
            }),
            () = stalled => Err(
                "The download stopped moving. Nothing was changed. Check the internet and try again."
                    .into(),
            ),
        }
    }

    pub(super) async fn run(hub: &Arc<Hub>) -> Result<(), String> {
        let update = newer(hub)
            .await?
            .ok_or("There is no newer Skydock to install.")?;
        let bytes = download(hub, &update).await?;
        let _turn = hub.system.lock().await;
        if !hub.commit(SELF) {
            return Ok(());
        }
        hub.progress(SELF, Step::Install, 0, 0);
        tokio::task::spawn_blocking(move || update.install(bytes))
            .await
            .map_err(|_| "The install stopped unexpectedly. Try again.".to_string())?
            .map_err(|e| {
                format!("Skydock could not update itself ({e}). The version you have still works.")
            })?;
        hub.progress(SELF, Step::Reopen, 0, 0);
        // Long enough to be read before the window closes.
        tokio::time::sleep(Duration::from_millis(1200)).await;
        hub.keep_place().await;
        hub.handle.restart()
    }
}

#[cfg(target_os = "android")]
mod system {
    use orbit_core::catalog::{CatalogApp, Feed, InstallKind, Platform, PlatformSpec};
    use orbit_core::feeds;
    use orbit_core::types::FeedRelease;

    use super::*;
    use crate::jobs::{own_key, say, STOPPED};
    use crate::platform::android;

    /// Orbit described like any app in the catalog.
    async fn orbit(hub: &Hub) -> Result<CatalogApp, String> {
        let handle = hub.handle.clone();
        let package = handle.config().identifier.clone();
        let (own, name) = (handle.clone(), package.clone());
        let cert = tokio::task::spawn_blocking(move || android::own_certificate(&own, &name))
            .await
            .map_err(|e| e.to_string())??;
        let spec = PlatformSpec {
            key: Some("android-aarch64".into()),
            kind: InstallKind::Apk,
            app_id: None,
            package: Some(package),
            cert_sha256: Some(cert),
            min_sdk: None,
            per_machine: false,
            remove_note: None,
            close_note: None,
        };
        Ok(CatalogApp {
            id: "orbit".into(),
            name: "Skydock".into(),
            color: "#000000".into(),
            what: String::new(),
            repo: REPO.into(),
            tag: r"^orbit-v(\d+\.\d+\.\d+)$".into(),
            feed: Feed::Tauri {
                url: feeds::feed_branch_url(REPO),
                minisign: own_key(&handle).ok_or("Skydock has no key to check updates with.")?,
            },
            platforms: [(Platform::Android, spec)].into(),
        })
    }

    async fn newer(hub: &Hub) -> Result<Option<(CatalogApp, FeedRelease)>, String> {
        let app = orbit(hub).await?;
        let release = feeds::read(&hub.net, &app, Platform::Android, None)
            .await
            .map_err(say)?;
        let current = hub.handle.package_info().version.to_string();
        let newer = feeds::compare(&app.feed, &release.version, &current).is_gt();
        Ok(newer.then_some((app, release)))
    }

    pub async fn check(hub: &Hub) -> Option<String> {
        let found = newer(hub).await.ok()??;
        Some(found.1.version)
    }

    pub(super) async fn run(hub: &Arc<Hub>) -> Result<(), String> {
        let (app, release) = newer(hub)
            .await?
            .ok_or("There is no newer Skydock to install.")?;
        let Feed::Tauri { minisign, .. } = &app.feed else {
            return Err("Skydock's own feed is wrong.".into());
        };
        let file = match hub.cached(&app, &release, Some(minisign)).await {
            Some(file) => file,
            None => {
                hub.wifi_only().await?;
                hub.download(&app, &release, Some(minisign))
                    .await
                    .map_err(say)?
            }
        };
        let _turn = hub.system.lock().await;
        if !hub.commit(SELF) {
            return Ok(());
        }
        hub.progress(SELF, Step::Confirm, 0, 0);
        let handle = hub.handle.clone();
        let path = file.clone();
        // Android checks package, certificate and version, then replaces Orbit.
        let result = tokio::task::spawn_blocking(move || {
            android::install(&handle, &app, &path, &release.version)
        })
        .await
        .unwrap_or_else(|_| Err("The install stopped unexpectedly. Try again.".into()));
        match result {
            Ok(()) => {
                hub.forget_download(SELF, &file).await;
                Ok(())
            }
            Err(error) if error == STOPPED => Ok(()),
            error => error,
        }
    }
}

pub use system::check;

/// Updates Orbit, sending `progress` events under the id `orbit`. It can be
/// stopped with `cancel("orbit")` while it downloads.
pub async fn install(hub: &Arc<Hub>) -> Result<(), String> {
    let Some(cancelled) = hub.begin_self_update()? else {
        return Ok(());
    };
    hub.progress(SELF, Step::Start, 0, 0);
    let result = tokio::select! {
        Ok(()) = cancelled => Ok(()),
        result = system::run(hub) => result,
    };
    hub.end_self_update();
    result
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use base64::{engine::general_purpose::STANDARD, Engine};

    #[test]
    fn the_signed_file_name_must_carry_the_version() {
        let signature = STANDARD.encode(
            "untrusted comment: x\nabc\ntrusted comment: timestamp:1\tfile:Orbit_0.1.1_amd64.AppImage\ndef\n",
        );
        assert!(super::system::names_version(&signature, "0.1.1"));
        assert!(!super::system::names_version(&signature, "9.0.0"));
        assert!(!super::system::names_version(&signature, "0.1"));
        assert!(!super::system::names_version("nonsense", "0.1.1"));
    }
}

#[cfg(test)]
mod feed_tests {
    #[test]
    fn the_updater_reads_the_locked_feed_branch() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(
            config["plugins"]["updater"]["endpoints"],
            serde_json::json!([orbit_core::feeds::feed_branch_url(super::REPO)])
        );
    }
}
