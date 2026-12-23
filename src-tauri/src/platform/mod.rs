//! Installing, finding, opening and removing apps on each system.

#[cfg(target_os = "android")]
pub mod android;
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
}
