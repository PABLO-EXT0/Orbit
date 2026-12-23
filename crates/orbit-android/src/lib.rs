//! The phone side of Orbit: installed packages, install, open, remove.
//!
//! The app depends on this crate for Android only, and only Rust calls it.
//! Task 7 adds the calls, in Kotlin and as methods on [`OrbitAndroid`].

#![cfg_attr(not(target_os = "android"), allow(unused))]

#[cfg(target_os = "android")]
mod mobile {
    use tauri::{
        plugin::{Builder, PluginHandle, TauriPlugin},
        Manager, Runtime,
    };

    const PLUGIN_IDENTIFIER: &str = "space.vortexmc.orbit.plugin";

    /// Handle to the Kotlin class, kept in Tauri's state.
    pub struct OrbitAndroid<R: Runtime>(pub PluginHandle<R>);

    pub fn init<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("orbit-android")
            .setup(|app, api| {
                let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "OrbitPlugin")?;
                app.manage(OrbitAndroid(handle));
                Ok(())
            })
            .build()
    }
}

#[cfg(target_os = "android")]
pub use mobile::{init, OrbitAndroid};
