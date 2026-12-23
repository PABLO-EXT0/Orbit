//! What AppImageLauncher does to an AppImage, as far as Orbit needs it.
//!
//! "Integrate and run" moves the file to `destination` in `appimagelauncher.cfg`
//! (`~/Applications` if unset), adds `_<md5 of its content>` to its name and leaves
//! the content alone. libappimage then writes
//! `applications/appimagekit_<md5 of the path>-<name>.desktop` with `TryExec` and
//! `X-AppImage-Identifier`, and icons named `appimagekit_<that md5>_<icon>`.

use std::fs;
use std::path::{Path, PathBuf};

/// A menu entry AppImageLauncher wrote.
pub struct Entry {
    pub desktop: PathBuf,
    /// The AppImage it starts.
    pub target: PathBuf,
    /// Copied from the desktop entry inside the AppImage.
    name: Option<String>,
    identifier: Option<String>,
}

/// The folders AppImageLauncher may have moved a file to: the configured one and
/// its default, which is where files stay after the setting is changed.
pub fn destinations(home: &Path, config: &Path) -> Vec<PathBuf> {
    let text = fs::read_to_string(config.join("appimagelauncher.cfg")).unwrap_or_default();
    let mut section = "";
    let mut configured = None;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            section = line;
        } else if section == "[AppImageLauncher]" {
            if let Some((key, value)) = line.split_once('=') {
                if key.trim() == "destination" {
                    let value = value.trim().trim_matches('"');
                    configured = match value.strip_prefix("~/") {
                        Some(rest) => Some(home.join(rest)),
                        None if value == "~" => Some(home.to_path_buf()),
                        None => Some(PathBuf::from(value)).filter(|p| p.is_absolute()),
                    };
                }
            }
        }
    }
    let default = home.join("Applications");
    match configured {
        Some(dir) if dir != default => vec![dir, default],
        _ => vec![default],
    }
}

/// Every menu entry of AppImageLauncher's under the data folder.
pub fn entries(data: &Path) -> Vec<Entry> {
    let Ok(dir) = fs::read_dir(data.join("applications")) else {
        return Vec::new();
    };
    dir.flatten()
        .filter_map(|item| {
            let name = item.file_name().into_string().ok()?;
            if !name.starts_with("appimagekit_") || !name.ends_with(".desktop") {
                return None;
            }
            let text = fs::read_to_string(item.path()).ok()?;
            let mut inside = false;
            let (mut target, mut name, mut identifier) = (None, None, None);
            for line in text.lines().map(str::trim) {
                if line.starts_with('[') {
                    inside = line == "[Desktop Entry]";
                } else if let Some((key, value)) = line.split_once('=').filter(|_| inside) {
                    match key.trim() {
                        "Name" => name = Some(value.trim().to_string()),
                        "TryExec" => target = Some(PathBuf::from(value.trim())),
                        // It becomes part of file names, so only an md5 is taken.
                        "X-AppImage-Identifier" => {
                            identifier = Some(value.trim().to_string()).filter(|v| is_md5(v))
                        }
                        _ => {}
                    }
                }
            }
            Some(Entry {
                desktop: item.path(),
                target: target.filter(|t| t.is_absolute())?,
                name,
                identifier,
            })
        })
        .collect()
}

impl Entry {
    /// Whether the menu entry inside the AppImage was `app`'s. A second copy gets
    /// its version added in brackets.
    pub fn is_of(&self, app: &str) -> bool {
        self.name.as_deref().is_some_and(|name| {
            let name = name.split(" (").next().unwrap_or(name);
            name.eq_ignore_ascii_case(app)
        })
    }
}

/// The icons that belong to one entry.
pub fn icons(data: &Path, entry: &Entry) -> Vec<PathBuf> {
    let Some(identifier) = &entry.identifier else {
        return Vec::new();
    };
    let prefix = format!("appimagekit_{identifier}_");
    let list = |dir: PathBuf| {
        fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
    };
    list(data.join("icons/hicolor"))
        .flat_map(|size| list(size.join("apps")))
        .filter(|icon| {
            icon.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(&prefix))
        })
        .collect()
}

fn is_md5(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Whether `name` is what AppImageLauncher calls a file that was `<stem>.AppImage`.
pub fn renamed_from(name: &str, stem: &str) -> bool {
    name.strip_suffix(".AppImage")
        .and_then(|n| n.strip_prefix(stem))
        .and_then(|n| n.strip_prefix('_'))
        .is_some_and(is_md5)
}
