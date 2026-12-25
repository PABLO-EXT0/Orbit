//! Shapes shared by the backend and the interface, as PLAN.md describes them.
//! The JSON is what `ui/` reads. It never carries a path or a URL: only app ids.

use serde::{Deserialize, Serialize};

/// What `snapshot()` returns and the `state` event carries.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Snapshot {
    pub device: Device,
    pub online: bool,
    /// Unix seconds of the last successful check.
    pub checked_at: Option<i64>,
    pub orbit_version: String,
    pub settings: Settings,
    pub apps: Vec<App>,
    pub log: Vec<LogEntry>,
    /// A newer Orbit, if one is out.
    pub orbit_update: Option<String>,
    /// A check is running.
    pub checking: bool,
}

/// What `check()` returns: what one look at GitHub found. Apps are named.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CheckReport {
    /// How many apps' newest releases were read.
    pub checked: u32,
    /// Apps with an update.
    pub updates: Vec<String>,
    /// Apps whose newest release could not be read.
    pub failed: Vec<String>,
    /// Nothing could be reached.
    pub offline: bool,
    /// The published app list could not be read.
    pub list_failed: bool,
    /// Older release notes could not be read.
    pub notes_failed: bool,
    /// GitHub's hourly limit was hit, and when it ends.
    pub limited: bool,
    pub limited_until: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    Pc,
    Phone,
}

/// Toggles on the Settings screen. The names are the keys of `set_setting(key, value)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Daily check.
    pub check: bool,
    /// Ask before downloads above 100 MB.
    pub ask: bool,
    /// One notification when updates are out.
    pub notify: bool,
    /// Update on its own.
    pub auto: bool,
    /// Keep the previous version (PC).
    pub keep: bool,
    /// Download on Wi-Fi only (phone).
    pub wifi: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            check: true,
            ask: true,
            notify: true,
            auto: false,
            keep: false,
            wifi: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct App {
    pub id: String,
    /// Display name, from the catalog: apps from the remote catalog need it.
    pub name: String,
    /// `#rrggbb`, from the catalog.
    pub color: String,
    pub status: Status,
    /// `None` when not installed, or installed in a version that is not recognised.
    pub installed: Option<String>,
    /// `None` until a feed has been read.
    pub newest: Option<String>,
    /// Download size in bytes for this device.
    pub size: Option<u64>,
    /// Newest first, at most five.
    pub releases: Vec<Release>,
    /// The newest version is already on the device, checked, and waits to be installed.
    pub downloaded: bool,
    /// What happened and what to do, set when `status` is `fail`.
    pub error: Option<String>,
    /// A line for the app's page, such as that there is no release yet.
    pub note: Option<String>,
    /// What the last update left for the person to do, such as to start the app.
    pub after: Option<String>,
    /// Installed but signed with another key: it has to be removed before an update.
    pub old_copy: bool,
    /// Added to the question before removing.
    pub remove_note: Option<String>,
    /// Added to the question before closing it for an update.
    pub close_note: Option<String>,
    /// Installed by the system's package manager: Orbit can only open it.
    pub system: bool,
    /// There is a version to go back to.
    pub has_previous: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Not made for this device.
    None,
    Absent,
    Update,
    Ok,
    Busy,
    Fail,
    /// Installed, version not recognised: offer Update.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Release {
    pub version: String,
    /// `YYYY-MM-DD`. Ledger's feed has none.
    pub date: Option<String>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogEntry {
    pub id: String,
    pub version: String,
    /// Unix seconds.
    pub at: i64,
}

/// The `progress` event, sent at most ten times a second.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Progress {
    pub id: String,
    pub step: Step,
    /// Bytes. Both are 0 for steps that cannot be measured.
    pub done: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Start,
    Download,
    Verify,
    /// The app is open and is being closed, so that it can be replaced.
    Close,
    Install,
    /// Android is asking the person to confirm.
    Confirm,
    /// The new version is being started.
    Reopen,
}

/// What every feed reader returns, for one platform. Stays in Rust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeedRelease {
    pub version: String,
    pub date: Option<String>,
    pub notes: Vec<String>,
    pub file: ReleaseFile,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReleaseFile {
    pub url: String,
    /// Most feeds give none; it then comes from `Content-Length`.
    pub size: Option<u64>,
    pub sha256: Option<String>,
    /// As the feed gives it. Empty strings must be turned into `None`.
    pub signature: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn round_trip<T>(value: Value)
    where
        T: Serialize + serde::de::DeserializeOwned,
    {
        let typed: T = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(serde_json::to_value(typed).unwrap(), value);
    }

    #[test]
    fn snapshot_has_the_shape_the_interface_reads() {
        round_trip::<Snapshot>(json!({
            "device": "pc",
            "online": true,
            "checked_at": 1798000000,
            "orbit_version": "0.1.0",
            "settings": {"check": true, "ask": true, "notify": true, "auto": false, "keep": false, "wifi": true},
            "apps": [{
                "id": "vortexmc",
                "name": "VortexMC",
                "color": "#f7a830",
                "status": "update",
                "installed": "1.3.3",
                "newest": "1.3.4",
                "size": 33163768,
                "releases": [{"version": "1.3.4", "date": "2026-12-22", "notes": ["A new look."]}],
                "downloaded": false,
                "error": null,
                "note": null,
                "old_copy": false,
                "remove_note": null,
                "after": null,
                "close_note": null,
                "system": false,
                "has_previous": true
            }],
            "log": [{"id": "grabbit", "version": "1.6.9", "at": 1797900000}],
            "orbit_update": null,
            "checking": false
        }));
    }

    #[test]
    fn statuses_and_steps_are_lowercase_words() {
        use Status::*;
        let all = [None, Absent, Update, Ok, Busy, Fail, Unknown];
        assert_eq!(
            serde_json::to_value(all).unwrap(),
            json!(["none", "absent", "update", "ok", "busy", "fail", "unknown"])
        );
        round_trip::<Progress>(
            json!({"id": "cueform", "step": "download", "done": 5, "total": 10}),
        );
        round_trip::<Step>(json!("confirm"));
    }

    #[test]
    fn missing_settings_take_their_defaults() {
        let s: Settings = serde_json::from_value(json!({"auto": true})).unwrap();
        assert_eq!(
            s,
            Settings {
                auto: true,
                ..Settings::default()
            }
        );
    }

    #[test]
    fn feed_result() {
        round_trip::<FeedRelease>(json!({
            "version": "2.0.112",
            "date": null,
            "notes": [],
            "file": {"url": "https://example.invalid/a.apk", "size": null, "sha256": "ab", "signature": null}
        }));
    }
}
