//! The phone side of Orbit: installed packages, install, open, remove.
//!
//! The app depends on this crate for Android only, and only Rust calls it.
//! The work is in Kotlin; these methods block until Android has answered, which
//! for an install or removal includes the person, so never call them on the main thread.

#![cfg_attr(not(target_os = "android"), allow(unused))]

#[cfg(target_os = "android")]
mod mobile {
    use serde::{Deserialize, Serialize};
    use tauri::{
        plugin::{mobile::PluginInvokeError, Builder, PluginHandle, TauriPlugin},
        Manager, Runtime,
    };

    const PLUGIN_IDENTIFIER: &str = "space.vortexmc.orbit.plugin";

    /// Handle to the Kotlin class, kept in Tauri's state.
    pub struct OrbitAndroid<R: Runtime>(pub PluginHandle<R>);

    /// What Android knows about an installed package.
    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct PackageState {
        pub installed: bool,
        pub version_name: String,
        pub version_code: u64,
        /// SHA-256 of its signing certificate, empty when there is not exactly one.
        pub cert_sha256: String,
    }

    #[derive(Deserialize)]
    struct Network {
        metered: bool,
    }

    #[derive(Serialize)]
    struct Label<'a> {
        label: &'a str,
    }

    #[derive(Serialize)]
    struct Note<'a> {
        title: &'a str,
        body: &'a str,
    }

    /// An APK to install, and what it has to be.
    #[derive(Debug, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct Apk<'a> {
        pub package_name: &'a str,
        /// The app's name, for the messages.
        pub label: &'a str,
        pub cert_sha256: &'a str,
        pub path: &'a str,
        pub version: &'a str,
        /// `version` is `versionName.versionCode`.
        pub code_in_version: bool,
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Package<'a> {
        package_name: &'a str,
        label: &'a str,
    }

    /// Kotlin rejects with a sentence for the person; pass it on unchanged.
    fn sentence(error: PluginInvokeError) -> String {
        match error {
            PluginInvokeError::InvokeRejected(response) => response.message,
            _ => None,
        }
        .unwrap_or_else(|| "Android did not answer. Try again.".into())
    }

    impl<R: Runtime> OrbitAndroid<R> {
        pub fn info(&self, package_name: &str, label: &str) -> Result<PackageState, String> {
            let args = Package {
                package_name,
                label,
            };
            self.0.run_mobile_plugin("info", args).map_err(sentence)
        }

        /// Checks package, certificate and version, then asks Android to install.
        pub fn install(&self, apk: Apk) -> Result<(), String> {
            self.run("install", apk)
        }

        pub fn open(&self, package_name: &str, label: &str) -> Result<(), String> {
            self.run(
                "open",
                Package {
                    package_name,
                    label,
                },
            )
        }

        pub fn remove(&self, package_name: &str, label: &str) -> Result<(), String> {
            self.run(
                "remove",
                Package {
                    package_name,
                    label,
                },
            )
        }

        /// For an install that waits for the person: shows the question again,
        /// or with `stop` ends that `install` with the error `stopped`.
        pub fn question(&self, label: &str, stop: bool) -> Result<(), String> {
            self.run(
                if stop { "stopAsking" } else { "askAgain" },
                Label { label },
            )
        }

        /// Whether the connection counts against a quota, such as mobile data.
        pub fn metered(&self) -> Result<bool, String> {
            self.0
                .run_mobile_plugin::<Network>("metered", ())
                .map(|n| n.metered)
                .map_err(sentence)
        }

        /// One silent notification.
        pub fn notify(&self, title: &str, body: &str) -> Result<(), String> {
            self.run("notify", Note { title, body })
        }

        fn run(&self, command: &str, args: impl Serialize) -> Result<(), String> {
            self.0
                .run_mobile_plugin::<serde::de::IgnoredAny>(command, args)
                .map(drop)
                .map_err(sentence)
        }
    }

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
pub use mobile::{init, Apk, OrbitAndroid, PackageState};
