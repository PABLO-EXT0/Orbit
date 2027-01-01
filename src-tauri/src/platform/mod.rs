//! Installing, finding, opening and removing apps on each system. Every call
//! blocks, so run it on a blocking thread.

use std::path::Path;

use orbit_core::catalog::CatalogApp;
use orbit_core::state::Found;
use orbit_core::verify::Proof;
use tauri::AppHandle;

#[cfg(target_os = "android")]
pub mod android;
#[cfg(target_os = "linux")]
mod appimagelauncher;
#[cfg(target_os = "linux")]
pub mod own_entry;
// Only Linux asks, but the window type is part of every system's interface.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod hyprland;
pub use hyprland::Spot;
#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(windows)]
pub mod windows;

/// What a platform found of one app on this device.
#[derive(Debug, Clone, Default)]
pub struct Installed {
    /// `None` when the version is not recognised.
    pub version: Option<String>,
    /// Of the installed file, to look the version up in the release digests.
    pub sha256: Option<String>,
    /// Installed by the system (a package or Flatpak): Orbit can only open it.
    pub managed_by_system: bool,
    /// Android: signed with another key than the catalog says, so it cannot be updated.
    pub other_signer: bool,
}

impl Installed {
    fn found(self, has_previous: bool) -> Found {
        Found {
            version: self.version,
            sha256: self.sha256,
            system: self.managed_by_system,
            other_signer: self.other_signer,
            has_previous,
        }
    }
}

#[cfg(target_os = "linux")]
mod system {
    use super::*;

    pub fn installed(
        _: &AppHandle,
        app: &CatalogApp,
        known: &[String],
    ) -> Result<Option<Found>, String> {
        Ok(linux::installed(app, known)?.map(|i| i.found(linux::has_previous(app))))
    }

    pub fn install(
        _: &AppHandle,
        app: &CatalogApp,
        file: &Path,
        version: &str,
        _: &Proof,
        keep: bool,
    ) -> Result<(), String> {
        linux::install(app, file, version, keep)
    }

    pub fn open(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        linux::open(app)
    }

    pub fn running(app: &CatalogApp) -> bool {
        linux::running(app)
    }

    pub fn close(app: &CatalogApp) -> Result<(), String> {
        linux::close(app)
    }

    pub fn windows(app: &CatalogApp) -> Option<Vec<Spot>> {
        linux::windows(app)
    }

    pub fn open_on(app: &CatalogApp, spots: &[Spot]) -> Result<(), String> {
        linux::open_on(app, spots)
    }

    pub fn keep_own_place(note: &Path) {
        linux::keep_own_place(note);
        // The restarted Orbit inherits this process's environment.
        for key in linux::LAUNCH_TOKENS {
            std::env::remove_var(key);
        }
    }

    pub fn take_own_place(note: &Path) {
        linux::take_own_place(note);
    }

    pub fn open_hidden(app: &CatalogApp) -> Result<bool, String> {
        linux::open_hidden(app)
    }

    pub fn remove(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        linux::remove(app)
    }

    pub fn rollback(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        linux::rollback(app)
    }
}

#[cfg(windows)]
mod system {
    use super::*;

    pub fn installed(
        _: &AppHandle,
        app: &CatalogApp,
        _: &[String],
    ) -> Result<Option<Found>, String> {
        Ok(windows::installed(app)?.map(|i| i.found(windows::has_previous(app))))
    }

    pub fn install(
        _: &AppHandle,
        app: &CatalogApp,
        file: &Path,
        version: &str,
        proof: &Proof,
        keep: bool,
    ) -> Result<(), String> {
        windows::install(app, file, version, proof, keep)
    }

    pub fn open(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        windows::open(app)
    }

    pub fn running(app: &CatalogApp) -> bool {
        windows::running(app)
    }

    pub fn close(app: &CatalogApp) -> Result<(), String> {
        windows::close(app)
    }

    /// Only Linux can tell a window from a tray icon, or where it is.
    pub fn windows(_: &CatalogApp) -> Option<Vec<Spot>> {
        None
    }

    pub fn open_on(_: &CatalogApp, _: &[Spot]) -> Result<(), String> {
        Ok(())
    }

    pub fn keep_own_place(_: &Path) {}

    pub fn take_own_place(_: &Path) {}

    pub fn open_hidden(_: &CatalogApp) -> Result<bool, String> {
        Ok(false)
    }

    pub fn remove(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        windows::remove(app)
    }

    pub fn rollback(_: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        windows::rollback(app)
    }
}

#[cfg(target_os = "android")]
mod system {
    use super::*;

    pub fn installed(
        handle: &AppHandle,
        app: &CatalogApp,
        _: &[String],
    ) -> Result<Option<Found>, String> {
        Ok(android::installed(handle, app)?.map(|i| i.found(false)))
    }

    pub fn install(
        handle: &AppHandle,
        app: &CatalogApp,
        file: &Path,
        version: &str,
        _: &Proof,
        _keep: bool,
    ) -> Result<(), String> {
        android::install(handle, app, file, version)
    }

    pub fn open(handle: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        android::open(handle, app)
    }

    /// Android lets no app look at or close another; its installer does that.
    pub fn running(_: &CatalogApp) -> bool {
        false
    }

    pub fn close(_: &CatalogApp) -> Result<(), String> {
        Ok(())
    }

    /// Only Linux can tell a window from a tray icon, or where it is.
    pub fn windows(_: &CatalogApp) -> Option<Vec<Spot>> {
        None
    }

    pub fn open_on(_: &CatalogApp, _: &[Spot]) -> Result<(), String> {
        Ok(())
    }

    pub fn keep_own_place(_: &Path) {}

    pub fn take_own_place(_: &Path) {}

    pub fn open_hidden(_: &CatalogApp) -> Result<bool, String> {
        Ok(false)
    }

    pub fn remove(handle: &AppHandle, app: &CatalogApp) -> Result<(), String> {
        android::remove(handle, app)
    }

    pub fn rollback(_: &AppHandle, _: &CatalogApp) -> Result<(), String> {
        Err("A phone cannot go back to an older version.".into())
    }
}

#[cfg(not(any(target_os = "linux", windows, target_os = "android")))]
mod system {
    use super::*;

    const NO: &str = "Skydock cannot install apps on this system.";

    pub fn installed(_: &AppHandle, _: &CatalogApp, _: &[String]) -> Result<Option<Found>, String> {
        Ok(None)
    }

    pub fn install(
        _: &AppHandle,
        _: &CatalogApp,
        _: &Path,
        _: &str,
        _: &Proof,
        _: bool,
    ) -> Result<(), String> {
        Err(NO.into())
    }

    pub fn open(_: &AppHandle, _: &CatalogApp) -> Result<(), String> {
        Err(NO.into())
    }

    pub fn running(_: &CatalogApp) -> bool {
        false
    }

    pub fn close(_: &CatalogApp) -> Result<(), String> {
        Ok(())
    }

    pub fn windows(_: &CatalogApp) -> Option<Vec<Spot>> {
        None
    }

    pub fn open_on(_: &CatalogApp, _: &[Spot]) -> Result<(), String> {
        Ok(())
    }

    pub fn keep_own_place(_: &Path) {}

    pub fn take_own_place(_: &Path) {}

    pub fn open_hidden(_: &CatalogApp) -> Result<bool, String> {
        Ok(false)
    }

    pub fn remove(_: &AppHandle, _: &CatalogApp) -> Result<(), String> {
        Err(NO.into())
    }

    pub fn rollback(_: &AppHandle, _: &CatalogApp) -> Result<(), String> {
        Err(NO.into())
    }
}

pub use system::{
    close, install, installed, keep_own_place, open, open_hidden, open_on, remove, rollback,
    running, take_own_place, windows,
};
