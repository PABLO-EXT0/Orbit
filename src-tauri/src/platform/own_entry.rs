//! The menu entry of Skydock's own AppImage, written when it was still called Orbit.
//!
//! An update replaces only the AppImage file. An entry that AppImageLauncher (or the
//! user) made for it keeps the old name and logo, so the new version corrects it.

use std::fs;
use std::path::{Path, PathBuf};

const OLD: &str = "Orbit";
const NEW: &str = "Skydock";

fn icon(size: &str) -> Option<&'static [u8]> {
    match size.split('x').next()? {
        "32" => Some(include_bytes!("../../icons/32x32.png")),
        "128" => Some(include_bytes!("../../icons/128x128.png")),
        "256" => Some(include_bytes!("../../icons/128x128@2x.png")),
        "512" => Some(include_bytes!("../../icons/icon.png")),
        _ => None,
    }
}

/// Renames every menu entry under `data` that starts `appimage` and is still
/// called Orbit, and gives it the new logo. Safe to run on every start.
pub fn correct(data: &Path, appimage: &Path) {
    let Ok(dir) = fs::read_dir(data.join("applications")) else {
        return;
    };
    let real = |path: &Path| fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let own = real(appimage);
    for path in dir.flatten().map(|item| item.path()) {
        if path.extension().is_none_or(|e| e != "desktop") {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let keys = main_group(&text);
        let value = |key: &str| keys.iter().find(|(k, _)| *k == key).map(|(_, v)| *v);
        let starts = [value("TryExec"), value("Exec").and_then(program)]
            .into_iter()
            .flatten()
            .any(|target| real(Path::new(target)) == own);
        let named = value("Name").is_some_and(|name| {
            let name = name.split(" (").next().unwrap_or(name);
            name == OLD || name == NEW
        });
        if !starts || !named {
            continue;
        }
        let renamed = rename(&text);
        if renamed != text {
            if let Err(error) = fs::write(&path, renamed) {
                eprintln!("Skydock could not rename its menu entry: {error}");
            }
        }
        if let Some(name) = value("Icon") {
            replace_icons(data, name);
        }
    }
}

/// The keys of the `[Desktop Entry]` group.
fn main_group(text: &str) -> Vec<(&str, &str)> {
    let mut inside = false;
    let mut found = Vec::new();
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            inside = line == "[Desktop Entry]";
        } else if let Some((key, value)) = line.split_once('=').filter(|_| inside) {
            found.push((key.trim(), value.trim()));
        }
    }
    found
}

/// The program of an `Exec` line, which may be quoted.
fn program(exec: &str) -> Option<&str> {
    match exec.strip_prefix('"') {
        Some(rest) => rest.split('"').next(),
        None => exec.split_whitespace().next(),
    }
}

/// `Name` and its translations in the main group say Skydock, the rest is kept.
fn rename(text: &str) -> String {
    let mut inside = false;
    text.split_inclusive('\n')
        .map(|line| {
            let trimmed = line.trim();
            if trimmed.starts_with('[') {
                inside = trimmed == "[Desktop Entry]";
            } else if let Some((key, value)) = line.split_once('=').filter(|_| inside) {
                let key_name = key.trim();
                if key_name == "Name" || key_name.starts_with("Name[") {
                    return format!("{key}={}", value.replacen(OLD, NEW, 1));
                }
            }
            line.to_string()
        })
        .collect()
}

/// Puts the new logo where the entry's icon is, if that icon is Orbit's own.
fn replace_icons(data: &Path, name: &str) {
    if !name.to_ascii_lowercase().contains("orbit") {
        return;
    }
    let found: Vec<(PathBuf, String)> = if Path::new(name).is_absolute() {
        vec![(PathBuf::from(name), "256".into())]
    } else {
        fs::read_dir(data.join("icons/hicolor"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|size| {
                let file = size.path().join("apps").join(format!("{name}.png"));
                (file, size.file_name().to_string_lossy().into_owned())
            })
            .collect()
    };
    for (file, size) in found {
        let Some(new) = icon(&size) else { continue };
        let is_png = file.extension().is_some_and(|e| e == "png");
        if is_png && fs::read(&file).is_ok_and(|old| old != new) {
            if let Err(error) = fs::write(&file, new) {
                eprintln!("Skydock could not replace its old icon: {error}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_its_own_entry_gets_the_new_name_and_logo() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        let apps = data.join("applications");
        let icons = data.join("icons/hicolor/128x128/apps");
        fs::create_dir_all(&apps).unwrap();
        fs::create_dir_all(&icons).unwrap();
        let appimage = data.join("Orbit_1.AppImage");
        fs::write(&appimage, "x").unwrap();
        let path = appimage.display();

        let own = format!(
            "[Desktop Entry]\nName=Orbit (0.1.20)\nExec=\"{path}\" %U\nTryExec={path}\n\
             Icon=appimagekit_ab_orbit\n[Desktop Action Remove]\nName=Remove Orbit\n"
        );
        fs::write(apps.join("appimagekit_ab-Orbit.desktop"), &own).unwrap();
        // Another program that happens to be called Orbit.
        let other = "[Desktop Entry]\nName=Orbit\nExec=/usr/bin/orbit\nIcon=orbit\n";
        fs::write(apps.join("other.desktop"), other).unwrap();
        fs::write(icons.join("appimagekit_ab_orbit.png"), "old").unwrap();
        fs::write(icons.join("orbit.png"), "theirs").unwrap();

        correct(data, &appimage);
        correct(data, &appimage);

        let now = fs::read_to_string(apps.join("appimagekit_ab-Orbit.desktop")).unwrap();
        assert_eq!(now, own.replacen("Name=Orbit (", "Name=Skydock (", 1));
        assert_eq!(
            fs::read_to_string(apps.join("other.desktop")).unwrap(),
            other
        );
        assert_eq!(
            fs::read(icons.join("appimagekit_ab_orbit.png")).unwrap(),
            icon("128x128").unwrap()
        );
        assert_eq!(fs::read(icons.join("orbit.png")).unwrap(), b"theirs");
    }
}
