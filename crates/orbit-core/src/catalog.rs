//! The app list: the built-in `backend/catalog.json`, and a newer signed one
//! from `orbit-channel` when its `serial` is higher.
//!
//! This module does not check signatures: whoever fetches the remote catalog
//! verifies it first and only then hands the bytes to [`Catalog::replaced_by`].

use std::collections::{BTreeMap, BTreeSet};

use base64::{engine::general_purpose::STANDARD, Engine};
use regex::Regex;
use serde::{Deserialize, Serialize};

const BUILTIN: &str = include_str!("../../../backend/catalog.json");

#[derive(Debug, thiserror::Error)]
pub enum CatalogError {
    #[error("the app list cannot be read: {0}")]
    Json(#[from] serde_json::Error),
    #[error("the app list is not valid: {0}")]
    Invalid(String),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Catalog {
    pub format: String,
    pub serial: u64,
    pub updated: String,
    pub apps: Vec<CatalogApp>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CatalogApp {
    /// Used in file and folder names, so only `a-z`, `0-9` and `-`.
    pub id: String,
    pub name: String,
    /// `#rrggbb`, for the app's planet.
    pub color: String,
    pub what: String,
    /// `owner/name` on GitHub. Every download must come from here.
    pub repo: String,
    /// Matches this app's release tags; the first group is the version.
    pub tag: String,
    pub feed: Feed,
    pub platforms: BTreeMap<Platform, PlatformSpec>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Feed {
    /// `update.json` with an Ed25519 signature beside it.
    Vortexmc {
        url: String,
        signature_url: String,
        ed25519: String,
    },
    /// `latest.json` with a sha256 only; the APK certificate does the rest.
    Ledger { url: String },
    /// Tauri's updater `latest.json`, with a minisign signature per file.
    Tauri { url: String, minisign: String },
    /// `SHA256SUMS` with an RSA signature beside it.
    Sums {
        url: String,
        signature_url: String,
        rsa_modulus: String,
        rsa_exponent: u32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Platform {
    #[serde(rename = "linux-x64")]
    LinuxX64,
    #[serde(rename = "windows-x64")]
    WindowsX64,
    #[serde(rename = "android")]
    Android,
}

impl Platform {
    /// The platform Orbit was built for, if it is one it serves.
    pub fn current() -> Option<Self> {
        if cfg!(target_os = "android") {
            Some(Self::Android)
        } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
            Some(Self::LinuxX64)
        } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
            Some(Self::WindowsX64)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallKind {
    Appimage,
    Inno,
    Nsis,
    Apk,
    GrabbitTar,
    GrabbitZip,
    /// Backseat's laptop side: a program and a user service (Linux).
    BackseatTar,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlatformSpec {
    /// The entry in the feed: a platform key or a file name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub kind: InstallKind,
    /// Inno Setup's id (Windows).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    /// SHA-256 of the APK signing certificate, lowercase hex.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cert_sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_sdk: Option<u32>,
    /// Windows: the installer is for all users, so it and the uninstaller need
    /// administrator rights. Orbit asks Windows for them.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub per_machine: bool,
    /// Said before the app is removed: what removing it does not undo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remove_note: Option<String>,
    /// Added to the question before an open app is closed for an update: what closing it interrupts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub close_note: Option<String>,
}

impl Catalog {
    /// The list Orbit was built with.
    pub fn builtin() -> Self {
        // Checked by the tests, so it cannot fail in a released build.
        Self::parse(BUILTIN.as_bytes()).expect("the built-in catalog is valid")
    }

    pub fn parse(bytes: &[u8]) -> Result<Self, CatalogError> {
        let catalog: Self = serde_json::from_slice(bytes)?;
        catalog.validate()?;
        Ok(catalog)
    }

    /// `verified` is a remote catalog whose signature has already been checked.
    /// It wins only when it is valid and its serial is higher.
    pub fn replaced_by(self, verified: &[u8]) -> Self {
        match Self::parse(verified) {
            Ok(remote) if remote.serial > self.serial => remote,
            _ => self,
        }
    }

    pub fn app(&self, id: &str) -> Option<&CatalogApp> {
        self.apps.iter().find(|app| app.id == id)
    }

    fn validate(&self) -> Result<(), CatalogError> {
        if self.format != "orbit-catalog" {
            return Err(CatalogError::Invalid("unknown format".into()));
        }
        let mut ids = BTreeSet::new();
        for app in &self.apps {
            app.validate()
                .map_err(|why| CatalogError::Invalid(format!("{:?}: {why}", app.id)))?;
            if !ids.insert(&app.id) {
                return Err(CatalogError::Invalid(format!("{:?} is twice", app.id)));
            }
        }
        Ok(())
    }
}

/// A name that is safe as one part of a URL or a path.
pub(crate) fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

pub(crate) fn is_sha256(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

impl CatalogApp {
    /// The version in a release tag, or `None` for tags that are not this app's versions.
    pub fn version_of_tag(&self, tag: &str) -> Option<String> {
        let found = Regex::new(&self.tag).ok()?.captures(tag)?;
        let version = found.get(1)?.as_str();
        crate::feeds::is_version(version).then(|| version.to_string())
    }

    fn validate(&self) -> Result<(), String> {
        let id_ok = !self.id.is_empty()
            && self
                .id
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if !id_ok {
            return Err("bad id".into());
        }
        if self.name.trim().is_empty() {
            return Err("no name".into());
        }
        let hex = self.color.strip_prefix('#').unwrap_or("");
        if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("colour is not #rrggbb".into());
        }
        let parts: Vec<&str> = self.repo.split('/').collect();
        if parts.len() != 2 || !parts.iter().all(|p| safe_name(p)) {
            return Err("bad repository".into());
        }
        if Regex::new(&self.tag).map_or(true, |r| r.captures_len() != 2) {
            return Err("the tag pattern needs one group".into());
        }
        let urls: Vec<&String> = match &self.feed {
            Feed::Vortexmc {
                url,
                signature_url,
                ed25519,
            } => {
                if STANDARD.decode(ed25519).map_or(true, |k| k.len() != 32) {
                    return Err("bad Ed25519 key".into());
                }
                vec![url, signature_url]
            }
            Feed::Ledger { url } => vec![url],
            Feed::Tauri { url, minisign } => {
                if STANDARD.decode(minisign).is_err() || minisign.is_empty() {
                    return Err("bad minisign key".into());
                }
                vec![url]
            }
            Feed::Sums {
                url,
                signature_url,
                rsa_modulus,
                rsa_exponent,
            } => {
                let modulus_ok =
                    rsa_modulus.len() >= 512 && rsa_modulus.bytes().all(|b| b.is_ascii_hexdigit());
                if !modulus_ok || *rsa_exponent < 3 {
                    return Err("bad RSA key".into());
                }
                vec![url, signature_url]
            }
        };
        // Tauri's feed may also be on the repository's `feed` branch: its files are
        // signed. The other kinds lean on the feed, so they stay on releases.
        let branch = match &self.feed {
            Feed::Tauri { .. } => Some(crate::feeds::feed_branch_url(&self.repo)),
            _ => None,
        };
        if !urls
            .iter()
            .all(|u| crate::feeds::url_in_repo(u, &self.repo) || branch.as_ref() == Some(*u))
        {
            return Err("a feed is outside the app's repository".into());
        }
        for (platform, spec) in &self.platforms {
            if spec.key.as_deref().is_some_and(|k| !safe_name(k)) {
                return Err("bad feed key".into());
            }
            // Ledger's feed has one APK and no keys.
            if spec.key.is_none() && !matches!(self.feed, Feed::Ledger { .. }) {
                return Err("a platform has no feed key".into());
            }
            if spec.per_machine && spec.kind != InstallKind::Nsis {
                return Err("only an NSIS installer can be for all users".into());
            }
            let android = *platform == Platform::Android;
            if android != (spec.kind == InstallKind::Apk) {
                return Err("APKs are for Android only".into());
            }
            if matches!(self.feed, Feed::Ledger { .. }) && !android {
                return Err("this feed kind is Android only".into());
            }
            // The pins cover the weak spots of the feeds, so Android needs both.
            let pinned = spec.package.as_deref().is_some_and(safe_name)
                && spec.cert_sha256.as_deref().is_some_and(is_sha256);
            if android && !pinned {
                return Err("Android needs a package and a certificate".into());
            }
        }
        Ok(())
    }
}
