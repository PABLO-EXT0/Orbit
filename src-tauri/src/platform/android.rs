//! Calls into the `orbit-android` plugin. The plugin holds the security checks:
//! package, signing certificate and version, compared before a session is committed.
//!
//! Every call here blocks, `install` and `remove` until the person has answered
//! Android, so run them on a blocking thread and never on the main thread.

use std::path::Path;

use orbit_android::{Apk, OrbitAndroid};
use orbit_core::catalog::{CatalogApp, Feed, Platform, PlatformSpec};
use tauri::{AppHandle, Manager, Wry};

use super::Installed;

pub fn installed(handle: &AppHandle, app: &CatalogApp) -> Result<Option<Installed>, String> {
    let (spec, package) = android_spec(app)?;
    let found = plugin(handle).info(package, &app.name)?;
    Ok(found.installed.then(|| {
        // The same shape as the feed's version, so the two can be compared.
        let version = if code_in_version(app) {
            Some(format!("{}.{}", found.version_name, found.version_code))
        } else {
            Some(found.version_name).filter(|name| !name.is_empty())
        };
        // Empty when Android names no single signer: nothing to go by then.
        let other_signer = !found.cert_sha256.is_empty()
            && spec
                .cert_sha256
                .as_deref()
                .is_some_and(|c| !c.eq_ignore_ascii_case(&found.cert_sha256));
        Installed {
            version,
            other_signer,
            sha256: None,
            managed_by_system: false,
        }
    }))
}

/// Asks Android's install question again, or gives it up.
pub fn question(handle: &AppHandle, label: &str, stop: bool) -> Result<(), String> {
    plugin(handle).question(label, stop)
}

pub fn metered(handle: &AppHandle) -> Result<bool, String> {
    plugin(handle).metered()
}

pub fn notify(handle: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    plugin(handle).notify(title, body)
}

/// The certificate Orbit itself is signed with: its update must carry the same.
pub fn own_certificate(handle: &AppHandle, package: &str) -> Result<String, String> {
    let found = plugin(handle).info(package, "Skydock")?;
    Some(found.cert_sha256)
        .filter(|cert| !cert.is_empty())
        .ok_or_else(|| "Skydock cannot read its own signature.".into())
}

/// `file` is the downloaded and verified APK of `version`.
pub fn install(
    handle: &AppHandle,
    app: &CatalogApp,
    file: &Path,
    version: &str,
) -> Result<(), String> {
    let (spec, package) = android_spec(app)?;
    let cert = spec
        .cert_sha256
        .as_deref()
        .ok_or_else(|| unsupported(app))?;
    let path = file
        .to_str()
        .ok_or_else(|| format!("The download of {} cannot be read.", app.name))?;
    plugin(handle).install(Apk {
        package_name: package,
        label: &app.name,
        cert_sha256: cert,
        path,
        version,
        code_in_version: code_in_version(app),
    })
}

pub fn open(handle: &AppHandle, app: &CatalogApp) -> Result<(), String> {
    let (_, package) = android_spec(app)?;
    plugin(handle).open(package, &app.name)
}

pub fn remove(handle: &AppHandle, app: &CatalogApp) -> Result<(), String> {
    let (_, package) = android_spec(app)?;
    plugin(handle).remove(package, &app.name)
}

fn plugin(handle: &AppHandle) -> tauri::State<'_, OrbitAndroid<Wry>> {
    handle.state()
}

fn unsupported(app: &CatalogApp) -> String {
    format!("{} is not made for this phone.", app.name)
}

fn android_spec(app: &CatalogApp) -> Result<(&PlatformSpec, &str), String> {
    app.platforms
        .get(&Platform::Android)
        .and_then(|spec| Some((spec, spec.package.as_deref()?)))
        .ok_or_else(|| unsupported(app))
}

fn code_in_version(app: &CatalogApp) -> bool {
    matches!(app.feed, Feed::Ledger { .. })
}
