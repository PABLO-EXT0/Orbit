//! Orbit's own updates, from the locked `feed` branch: the Tauri updater on a PC, and on
//! Android the same download, checks and installer as the other apps.

use std::sync::Arc;

use crate::jobs::Hub;

pub const REPO: &str = "PABLO-EXT0/Orbit";

/// The signed app list, beside `latest.json` on the `feed` branch.
pub fn catalog_url() -> String {
    orbit_core::feeds::feed_branch_file(REPO, "catalog.json")
}

#[cfg(not(target_os = "android"))]
mod system {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use tauri_plugin_updater::{Update, UpdaterExt};

    use super::*;

    async fn newer(hub: &Hub) -> Option<Update> {
        // On Linux only an AppImage can replace itself without the package manager.
        if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_none() {
            return None;
        }
        let found = hub.handle.updater().ok()?.check().await.ok()??;
        // The feed is not signed, the signature's file name is: an old installer
        // cannot be passed off as a new version.
        names_version(&found.signature, &found.version).then_some(found)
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
        newer(hub).await.map(|update| update.version)
    }

    pub async fn install(hub: &Arc<Hub>) -> Result<(), String> {
        let update = newer(hub)
            .await
            .ok_or("There is no newer Orbit to install.")?;
        let _turn = hub.system.lock().await;
        if hub.busy() {
            return Err("Wait until the other apps are done, then try again.".into());
        }
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| format!("Orbit could not update itself ({e}). Try again later."))?;
        hub.handle.restart()
    }
}

#[cfg(target_os = "android")]
mod system {
    use orbit_core::catalog::{CatalogApp, Feed, InstallKind, Platform, PlatformSpec};
    use orbit_core::feeds;
    use orbit_core::types::FeedRelease;

    use super::*;
    use crate::jobs::{own_key, say};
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
        };
        Ok(CatalogApp {
            id: "orbit".into(),
            name: "Orbit".into(),
            color: "#000000".into(),
            what: String::new(),
            repo: REPO.into(),
            tag: r"^orbit-v(\d+\.\d+\.\d+)$".into(),
            feed: Feed::Tauri {
                url: feeds::feed_branch_url(REPO),
                minisign: own_key(&handle).ok_or("Orbit has no key to check updates with.")?,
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

    pub async fn install(hub: &Arc<Hub>) -> Result<(), String> {
        let (app, release) = newer(hub)
            .await?
            .ok_or("There is no newer Orbit to install.")?;
        hub.wifi_only().await?;
        let Feed::Tauri { minisign, .. } = &app.feed else {
            return Err("Orbit's own feed is wrong.".into());
        };
        let file = hub
            .download(&app, &release, Some(minisign))
            .await
            .map_err(say)?;
        let _turn = hub.system.lock().await;
        let handle = hub.handle.clone();
        let path = file.clone();
        // Android checks package, certificate and version, then replaces Orbit.
        let result = tokio::task::spawn_blocking(move || {
            android::install(&handle, &app, &path, &release.version)
        })
        .await
        .unwrap_or_else(|_| Err("The install stopped unexpectedly. Try again.".into()));
        let _ = tokio::fs::remove_file(file).await;
        result
    }
}

pub use system::{check, install};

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
