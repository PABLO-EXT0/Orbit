//! AppImages, the Grabbit archive and Backseat's service, all inside the home folder.
//! Never uses sudo.
//!
//! Ids and names come from the catalog, which can be replaced remotely, so they are
//! checked again before they become part of a path, and nothing goes through a shell.

use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek};
use std::os::fd::AsRawFd;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{symlink, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::process::CommandExt;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use orbit_core::catalog::{CatalogApp, InstallKind, Platform};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::appimagelauncher as launcher;
use super::hyprland::{self, Spot};
use super::Installed;

type Result<T> = std::result::Result<T, String>;

/// Limits for unpacking an archive.
const MAX_UNPACKED: u64 = 4 << 30;
const MAX_ENTRIES: usize = 100_000;
/// How long `open` watches for a program that stops at once.
const START_WATCH: Duration = Duration::from_millis(1500);
/// How long an app has to close after it was asked to.
const CLOSE_WAIT: Duration = Duration::from_secs(15);

/// `known` are the sha256 digests of the app's published releases.
pub fn installed(app: &CatalogApp, known: &[String]) -> Result<Option<Installed>> {
    Linux::from_env()?.installed_knowing(app, known)
}

pub fn install(app: &CatalogApp, file: &Path, version: &str, keep_previous: bool) -> Result<()> {
    Linux::from_env()?.install(app, file, version, keep_previous)
}

pub fn open(app: &CatalogApp) -> Result<()> {
    Linux::from_env()?.open(app)
}

pub fn remove(app: &CatalogApp) -> Result<()> {
    Linux::from_env()?.remove(app)
}

pub fn running(app: &CatalogApp) -> bool {
    Linux::from_env().is_ok_and(|linux| !linux.processes(app).is_empty())
}

pub fn close(app: &CatalogApp) -> Result<()> {
    Linux::from_env()?.close(app, CLOSE_WAIT)
}

/// The app's open windows. `None` when the desktop does not say.
pub fn windows(app: &CatalogApp) -> Option<Vec<Spot>> {
    hyprctl_is_there()?;
    let pids = Linux::from_env().ok()?.processes(app);
    hyprland::spots(&hyprctl, &pids, &app.id)
}

/// Starts the app with its windows on the workspaces they were on.
pub fn open_on(app: &CatalogApp, spots: &[Spot]) -> Result<()> {
    let linux = Linux::from_env()?;
    hyprland::hold(&hyprctl, &app.id, spots);
    let opened = linux.open(app);
    // After a failure too, so the rules do not stay, but then without waiting.
    let waits = if opened.is_ok() {
        hyprland::WAITS
    } else {
        hyprland::Waits {
            window: Duration::ZERO,
            settle: Duration::ZERO,
        }
    };
    let pids = || linux.processes(app);
    hyprland::settle(&hyprctl, &app.id, &pids, spots, waits);
    opened
}

/// Before Orbit restarts itself: its window is to come back where it is now.
/// `note` carries that to the new Orbit.
pub fn keep_own_place(note: &Path) {
    let own = [std::process::id() as i32];
    let found = hyprctl_is_there().and_then(|()| hyprland::spots(&hyprctl, &own, "orbit"));
    let Some(spots) = found.filter(|s| !s.is_empty()) else {
        return;
    };
    let written = serde_json::to_vec(&spots)
        .map_err(io::Error::from)
        .and_then(|bytes| fs::write(note, bytes));
    // Without the note nothing would switch the rule off again.
    if written.is_ok() {
        hyprland::hold(&hyprctl, "orbit", &spots);
    }
}

/// In the new Orbit: waits for its window, then lets the rule go.
pub fn take_own_place(note: &Path) {
    let Ok(bytes) = fs::read(note) else { return };
    let _ = fs::remove_file(note);
    let Ok(spots) = serde_json::from_slice::<Vec<Spot>>(&bytes) else {
        return;
    };
    thread::spawn(move || {
        let own = || vec![std::process::id() as i32];
        hyprland::settle(&hyprctl, "orbit", &own, &spots, hyprland::WAITS);
    });
}

fn hyprctl_is_there() -> Option<()> {
    std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").map(drop)
}

fn hyprctl(args: &[&str]) -> Option<String> {
    let mut command = Command::new("hyprctl");
    command.args(args);
    let (status, text) = run(&mut command, Duration::from_secs(5)).ok()?;
    status.success().then_some(text)
}

/// Starts the app again without a window. `false` for an app that cannot do that.
pub fn open_hidden(app: &CatalogApp) -> Result<bool> {
    Linux::from_env()?.open_hidden(app)
}

pub fn rollback(app: &CatalogApp) -> Result<()> {
    Linux::from_env()?.rollback(app)
}

pub fn has_previous(app: &CatalogApp) -> bool {
    Linux::from_env().is_ok_and(|linux| linux.has_previous(app))
}

/// The folders everything happens in. Tests point them at a temporary folder.
struct Linux {
    home: PathBuf,
    data: PathBuf,
    config: PathBuf,
    runtime: Option<PathBuf>,
    /// `/`, where system packages and Flatpaks are looked for.
    root: PathBuf,
    /// The folders programs are found in.
    path: Vec<PathBuf>,
    /// Starts and stops Backseat's service.
    systemctl: PathBuf,
}

/// Where one AppImage and what belongs to it live.
struct AppImage {
    /// Where the file is now.
    file: PathBuf,
    /// Where Orbit puts it. AppImageLauncher may have moved it elsewhere.
    home: PathBuf,
    previous: PathBuf,
    desktop: PathBuf,
    icon: PathBuf,
    /// A command in `~/.local/bin`.
    link: Option<PathBuf>,
}

const BACKSEAT_UNIT: &str = "backseat.service";
/// What Backseat calls on, and the package that holds it.
const BACKSEAT_NEEDS: [(&str, &str); 3] = [
    ("ffmpeg", "ffmpeg"),
    ("pw-metadata", "pipewire"),
    ("wpctl", "wireplumber"),
];

/// Terminals that can show Backseat's pairing code, and what goes before the program.
const TERMINALS: [(&str, &[&str]); 9] = [
    ("xdg-terminal-exec", &[]),
    ("kitty", &[]),
    ("foot", &[]),
    ("alacritty", &["-e"]),
    ("ghostty", &["-e"]),
    ("wezterm", &["start", "--"]),
    ("konsole", &["-e"]),
    ("gnome-terminal", &["--"]),
    ("xterm", &["-e"]),
];

/// What Orbit wrote down when it installed. Only believed while the file still has
/// that hash, because the apps also update themselves.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Record {
    version: String,
    sha256: String,
    previous: Option<(String, String)>,
}

enum System {
    Package(PathBuf),
    Flatpak(String),
}

enum Kind {
    AppImage,
    Grabbit,
    Backseat,
}

fn kind(app: &CatalogApp) -> Result<Kind> {
    let id_ok = !app.id.is_empty()
        && app
            .id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !id_ok {
        return Err("The app list has a bad app id. Update Skydock and try again.".into());
    }
    match app.platforms.get(&Platform::LinuxX64).map(|p| p.kind) {
        Some(InstallKind::Appimage) => Ok(Kind::AppImage),
        // Its folders are Grabbit's own, so no other id may claim them.
        Some(InstallKind::GrabbitTar) if app.id == "grabbit" => Ok(Kind::Grabbit),
        // The name is from 0.1.0; the download may also be an AppImage now.
        Some(InstallKind::BackseatTar) if app.id == "backseat" => Ok(Kind::Backseat),
        _ => Err(format!("{} is not made for Linux.", name(app))),
    }
}

/// The app's name without characters that would break a message or a menu entry.
fn name(app: &CatalogApp) -> String {
    app.name.chars().filter(|c| !c.is_control()).collect()
}

/// Whether a download is a `.tar.gz` and not a program.
fn is_gzip(file: &Path) -> Result<bool> {
    let mut start = [0; 2];
    File::open(file)
        .and_then(|mut f| f.read_exact(&mut start))
        .map_err(fail("read", file))?;
    Ok(start == [0x1f, 0x8b])
}

/// Turns a file error into a sentence.
fn fail<'a>(doing: &'a str, path: &'a Path) -> impl FnOnce(io::Error) -> String + 'a {
    move |error| {
        format!(
            "Could not {doing} {}: {error}. Check the free space and the folder's permissions, then try again.",
            path.display()
        )
    }
}

fn exists(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

/// Makes `link` lead to `target` in one step.
fn point(link: &Path, target: &Path) -> Result<()> {
    let temporary = with_suffix(link, ".update");
    delete(&temporary)?;
    parent(link)?;
    symlink(target, &temporary).map_err(fail("create", &temporary))?;
    fs::rename(&temporary, link).map_err(fail("create", link))
}

/// Removes a file, link or folder. Missing is fine.
fn delete(path: &Path) -> Result<()> {
    let result = match path.symlink_metadata() {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    };
    result.map_err(fail("remove", path))
}

fn parent(path: &Path) -> Result<&Path> {
    let dir = path.parent().ok_or("A folder path is wrong.")?;
    fs::create_dir_all(dir).map_err(fail("create", dir))?;
    Ok(dir)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(suffix);
    name.into()
}

/// Puts a copy of `source` at `target` in one step, so a failure leaves the old file.
fn place(source: &mut impl Read, target: &Path, mode: u32) -> Result<()> {
    let dir = parent(target)?;
    let temporary = with_suffix(target, ".update");
    delete(&temporary)?;
    let written = (|| {
        let mut out = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(mode)
            .open(&temporary)?;
        io::copy(source, &mut out)?;
        out.set_permissions(fs::Permissions::from_mode(mode))?;
        out.sync_all()?;
        fs::rename(&temporary, target)?;
        File::open(dir)?.sync_all()
    })();
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    written.map_err(fail("write", target))
}

fn sha256(path: &Path) -> Result<String> {
    let mut file = File::open(path).map_err(fail("read", path))?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        let read = file.read(&mut buffer).map_err(fail("read", path))?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// A program path inside a desktop entry: quoted for `Exec`, then escaped for the file.
fn desktop_exec(program: &Path) -> Result<String> {
    let text = program
        .to_str()
        .filter(|t| !t.chars().any(char::is_control))
        .ok_or("Your home folder's name cannot be written in a menu entry. The app was not added to the menu.")?;
    let mut quoted = String::from("\"");
    for c in text.chars() {
        match c {
            '\\' => quoted.push_str("\\\\\\\\"),
            '"' | '`' | '$' => {
                quoted.push_str("\\\\");
                quoted.push(c);
            }
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    Ok(quoted)
}

/// What a desktop hands to a program it starts, meant for that start only.
pub const LAUNCH_TOKENS: [&str; 3] = [
    "HL_INITIAL_WORKSPACE_TOKEN",
    "XDG_ACTIVATION_TOKEN",
    "DESKTOP_STARTUP_ID",
];

/// The environment for another program. When Orbit runs as an AppImage its own
/// variables must not leak: with `APPIMAGE` an app's updater would replace Orbit.
fn clean(command: &mut Command) {
    let appdir = std::env::var("APPDIR").ok().filter(|d| !d.is_empty());
    for key in ["APPIMAGE", "APPDIR", "OWD", "ARGV0", "LD_LIBRARY_PATH"] {
        command.env_remove(key);
    }
    // These would put a started app on Orbit's workspace, or give it the focus.
    for key in LAUNCH_TOKENS {
        command.env_remove(key);
    }
    let Some(appdir) = appdir else { return };
    for (key, value) in std::env::vars() {
        if value.contains(&appdir) {
            let kept: Vec<&str> = value.split(':').filter(|v| !v.contains(&appdir)).collect();
            if kept.is_empty() {
                command.env_remove(key);
            } else {
                command.env(key, kept.join(":"));
            }
        }
    }
}

/// Starts a program, waiting out "text file busy" for a file that was just written.
fn spawn(command: &mut Command) -> io::Result<std::process::Child> {
    for _ in 0..50 {
        match command.spawn() {
            Err(error) if error.raw_os_error() == Some(libc::ETXTBSY) => {
                thread::sleep(Duration::from_millis(20))
            }
            result => return result,
        }
    }
    command.spawn()
}

/// Runs a helper to its end, with its output. Kills it and its children after `limit`.
fn run(command: &mut Command, limit: Duration) -> io::Result<(ExitStatus, String)> {
    clean(command);
    let mut output = tempfile::tempfile()?;
    command
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(output.try_clone()?)
        .stderr(output.try_clone()?);
    let mut child = spawn(command)?;
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() > limit {
            // SAFETY: the group is the child's own, made by `process_group(0)`.
            unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
            let _ = child.wait();
            return Err(io::Error::new(io::ErrorKind::TimedOut, "it did not finish"));
        }
        thread::sleep(Duration::from_millis(10));
    };
    let mut text = Vec::new();
    output.rewind()?;
    output.take(1 << 20).read_to_end(&mut text)?;
    Ok((status, String::from_utf8_lossy(&text).trim().to_string()))
}

/// Starts an app that stays open after Orbit. An error if it stops at once.
fn launch(command: &mut Command) -> std::result::Result<(), String> {
    clean(command);
    let mut errors = tempfile::tempfile().map_err(|e| e.to_string())?;
    command
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(errors.try_clone().map_err(|e| e.to_string())?);
    let mut child = spawn(command).map_err(|e| e.to_string())?;
    let started = Instant::now();
    while started.elapsed() < START_WATCH {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => {
                let mut text = String::new();
                let _ = errors.rewind();
                let _ = errors.take(4096).read_to_string(&mut text);
                let line = text.lines().rfind(|l| !l.trim().is_empty());
                return Err(line.map_or_else(|| status.to_string(), |l| l.trim().to_string()));
            }
            None => thread::sleep(Duration::from_millis(20)),
        }
    }
    // Collect it when it ends, so it does not stay as a zombie.
    thread::spawn(move || child.wait());
    Ok(())
}

/// The command that installs what VortexMC needs, for the person to copy.
fn vortexmc_libraries(os_release: &str) -> &'static str {
    let ids: Vec<&str> = os_release
        .lines()
        .filter_map(|l| l.strip_prefix("ID=").or_else(|| l.strip_prefix("ID_LIKE=")))
        .flat_map(|v| v.trim_matches(['"', '\'']).split_whitespace())
        .collect();
    let is = |id| ids.contains(&id);
    if is("arch") {
        "sudo pacman -S --needed fuse2 dbus fontconfig libxkbcommon libxkbcommon-x11"
    } else if is("fedora") || is("rhel") {
        "sudo dnf install fuse-libs dbus-libs fontconfig libxkbcommon libxkbcommon-x11"
    } else if is("suse") || is("opensuse") {
        "sudo zypper install libfuse2 libdbus-1-3 fontconfig libxkbcommon0 libxkbcommon-x11-0"
    } else {
        "sudo apt-get install libfuse2 libdbus-1-3 libfontconfig1 libxkbcommon0 libxkbcommon-x11-0"
    }
}

/// Unpacks a `.tar.gz` into the empty folder `into`. Nothing can end up outside it.
fn unpack(app: &str, archive: &Path, into: &Path) -> Result<()> {
    let damaged = |why: String| {
        format!("The {app} download cannot be unpacked ({why}). Try the update again later.")
    };
    let io = |e: io::Error| damaged(e.to_string());
    let file = File::open(archive).map_err(fail("read", archive))?;
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
    let mut links: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut total = 0u64;
    for (number, entry) in tar.entries().map_err(io)?.enumerate() {
        let mut entry = entry.map_err(io)?;
        let path = entry.path().map_err(io)?.into_owned();
        total = total.saturating_add(entry.size());
        if number >= MAX_ENTRIES || total > MAX_UNPACKED {
            return Err(damaged("it is too large".into()));
        }
        let mut relative = PathBuf::new();
        for part in path.components() {
            match part {
                Component::Normal(part) => relative.push(part),
                Component::CurDir => {}
                _ => return Err(damaged("it has an unsafe path".into())),
            }
        }
        let target = into.join(&relative);
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            fs::create_dir_all(&target).map_err(io)?;
            continue;
        }
        if relative.as_os_str().is_empty() {
            return Err(damaged("it has an unsafe path".into()));
        }
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir).map_err(io)?;
        }
        if kind.is_file() {
            let mode = entry.header().mode().map_err(io)?;
            let mut out = OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(if mode & 0o111 == 0 { 0o644 } else { 0o755 })
                .open(&target)
                .map_err(io)?;
            io::copy(&mut entry, &mut out).map_err(io)?;
        } else if kind.is_symlink() {
            let link = entry
                .link_name()
                .map_err(io)?
                .ok_or_else(|| damaged("it has a link to nothing".into()))?;
            links.push((relative, link.into_owned()));
        } else if !kind.is_pax_global_extensions() {
            return Err(damaged("it holds something that is not a file".into()));
        }
    }
    // Links come last, so no file is ever written through one. A link may only go up
    // at its start, never further than `into`, and only from real folders: then even
    // a chain of links stays inside.
    for (relative, link) in links {
        let mut dir = into.to_path_buf();
        let parts: Vec<_> = relative.components().collect();
        let depth = parts.len() - 1;
        for part in &parts[..depth] {
            dir.push(part);
            if !dir.symlink_metadata().map_err(io)?.is_dir() {
                return Err(damaged("it has an unsafe link".into()));
            }
        }
        let mut ups = 0;
        let mut down = false;
        for part in link.components() {
            match part {
                Component::ParentDir if !down => ups += 1,
                Component::Normal(_) => down = true,
                Component::CurDir => {}
                _ => return Err(damaged("it has an unsafe link".into())),
            }
        }
        if ups > depth {
            return Err(damaged("it has an unsafe link".into()));
        }
        symlink(&link, into.join(&relative)).map_err(io)?;
    }
    Ok(())
}

/// Copies a folder, keeping links as links. `to` must not exist.
fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (source, target) = (entry.path(), to.join(entry.file_name()));
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            symlink(fs::read_link(&source)?, target)?;
        } else if kind.is_dir() {
            copy_tree(&source, &target)?;
        } else {
            fs::copy(source, target)?;
        }
    }
    Ok(())
}

/// The parts of an installed Grabbit that an update replaces.
const GRABBIT_PARTS: [&str; 2] = ["app", "extension"];

impl Linux {
    fn from_env() -> Result<Self> {
        let absolute = |key: &str| {
            std::env::var_os(key)
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
        };
        let home = absolute("HOME")
            .ok_or("Skydock cannot find your home folder. Set HOME and start Skydock again.")?;
        Ok(Self {
            data: absolute("XDG_DATA_HOME").unwrap_or_else(|| home.join(".local/share")),
            config: absolute("XDG_CONFIG_HOME").unwrap_or_else(|| home.join(".config")),
            runtime: absolute("XDG_RUNTIME_DIR"),
            root: "/".into(),
            path: std::env::var_os("PATH")
                .map(|p| std::env::split_paths(&p).collect())
                .unwrap_or_default(),
            systemctl: "systemctl".into(),
            home,
        })
    }

    fn bin(&self) -> PathBuf {
        self.home.join(".local/bin")
    }

    /// Orbit's own folder for one app: the record, and most AppImages.
    fn store(&self, app: &CatalogApp) -> PathBuf {
        self.data.join("orbit/apps").join(&app.id)
    }

    fn appimage(&self, app: &CatalogApp) -> AppImage {
        let mut paths = self.appimage_home(app);
        paths.file = self.find(app, &paths.home, &[]);
        paths
    }

    fn appimage_home(&self, app: &CatalogApp) -> AppImage {
        let id = &app.id;
        // VortexMC stays where its own install.sh puts it.
        let vortexmc = id == "vortexmc";
        let file = if vortexmc {
            self.bin().join("VortexMC.AppImage")
        } else {
            self.store(app).join(format!("{id}.AppImage"))
        };
        let entry = if vortexmc {
            id.clone()
        } else {
            format!("orbit-{id}")
        };
        AppImage {
            previous: with_suffix(&file, ".previous"),
            desktop: self.data.join(format!("applications/{entry}.desktop")),
            icon: self
                .data
                .join(format!("icons/hicolor/256x256/apps/{entry}.png")),
            link: vortexmc.then(|| self.bin().join("vortexmc")),
            home: file.clone(),
            file,
        }
    }

    /// Where the app's AppImage is: `home`, or where it was moved to. A file that
    /// was moved is only taken with proof that it is this app, never for its name.
    fn find(&self, app: &CatalogApp, home: &Path, known: &[String]) -> PathBuf {
        if home.is_file() {
            return home.to_path_buf();
        }
        // Once proven, the path counts: the app's own updater writes over it.
        if let Some(seen) = self.location(app).filter(|p| p.is_file()) {
            return seen;
        }
        let record = self.record(app);
        let entries = launcher::entries(&self.data);
        let mut candidates: Vec<PathBuf> = launcher::destinations(&self.home, &self.config)
            .into_iter()
            .filter_map(|dir| fs::read_dir(dir).ok())
            .flat_map(|dir| dir.flatten().map(|e| e.path()))
            .chain(entries.iter().map(|e| e.target.clone()))
            .collect();
        candidates.sort();
        candidates.dedup();

        let stem = home.file_stem().and_then(OsStr::to_str).unwrap_or("");
        let prefixes = [app.id.to_lowercase(), app.name.to_lowercase()];
        candidates
            .into_iter()
            .filter_map(|path| {
                let file = path.file_name()?.to_str()?;
                // Only spares hashing other programs: AppImageLauncher keeps the start.
                let lower = file.to_lowercase();
                if !lower.ends_with(".appimage") || !prefixes.iter().any(|p| lower.starts_with(p)) {
                    return None;
                }
                let meta = path.symlink_metadata().ok().filter(|m| m.is_file())?;
                let hash = sha256(&path).ok()?;
                let proof = if hash == record.sha256 {
                    4
                } else if !record.sha256.is_empty()
                    && launcher::renamed_from(file, stem)
                    && entries
                        .iter()
                        .any(|e| e.target == path && e.is_of(&app.name))
                {
                    // Orbit's own file, updated by the app since the move. The name
                    // alone is not enough: AppImageLauncher's entry must say so too.
                    3
                } else if record
                    .previous
                    .as_ref()
                    .is_some_and(|(_, sha)| *sha == hash)
                {
                    2
                } else if known.contains(&hash) {
                    1
                } else {
                    return None;
                };
                let in_menu = entries.iter().any(|e| e.target == path);
                Some(((proof, in_menu, meta.modified().ok()), path))
            })
            .max_by_key(|(rank, _)| *rank)
            .map_or_else(|| home.to_path_buf(), |(_, path)| path)
    }

    /// Where a moved AppImage was last found.
    fn location(&self, app: &CatalogApp) -> Option<PathBuf> {
        let bytes = fs::read(self.store(app).join("location.json")).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    fn remember(&self, app: &CatalogApp, paths: &AppImage) -> Result<()> {
        let record = self.store(app).join("location.json");
        if paths.file == paths.home || !paths.file.is_file() {
            return if paths.home.is_file() {
                delete(&record)
            } else {
                Ok(())
            };
        }
        if self.location(app).as_ref() == Some(&paths.file) {
            return Ok(());
        }
        let bytes = serde_json::to_vec(&paths.file).map_err(|e| e.to_string())?;
        place(&mut bytes.as_slice(), &record, 0o644)
    }

    fn in_launcher_menu(&self, file: &Path) -> bool {
        launcher::entries(&self.data)
            .iter()
            .any(|e| e.target == file)
    }

    /// Keeps Orbit's command and menu entry right for a file that was moved, without
    /// a second entry beside AppImageLauncher's.
    fn settle(&self, app: &CatalogApp, paths: &AppImage) -> Result<()> {
        let moved = paths.file != paths.home;
        if let Some(link) = &paths.link {
            if moved && fs::read_link(link).is_ok_and(|to| to == paths.home) {
                point(link, &paths.file)?;
            }
        }
        if self.in_launcher_menu(&paths.file) {
            delete(&paths.desktop)?;
            delete(&paths.icon)?;
        } else if moved {
            let exec = format!("Exec={} ", desktop_exec(&paths.file)?);
            if fs::read_to_string(&paths.desktop).is_ok_and(|text| !text.contains(&exec)) {
                self.write_entry(app, paths)?;
            }
        }
        Ok(())
    }

    fn record(&self, app: &CatalogApp) -> Record {
        fs::read(self.store(app).join("installed.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn write_record(&self, app: &CatalogApp, record: &Record) -> Result<()> {
        let bytes = serde_json::to_vec(record).map_err(|e| e.to_string())?;
        place(
            &mut bytes.as_slice(),
            &self.store(app).join("installed.json"),
            0o644,
        )
    }

    /// A copy from a `.deb`, another package or a Flatpak.
    fn system(&self, app: &CatalogApp) -> Option<System> {
        let is_ours = |stem: &str| {
            let last = stem.rsplit('.').next().unwrap_or(stem);
            [stem, last]
                .iter()
                .any(|s| s.eq_ignore_ascii_case(&app.id) || s.eq_ignore_ascii_case(&app.name))
        };
        let entries = |dir: PathBuf| {
            fs::read_dir(dir)
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|e| {
                    let file = e.file_name().into_string().ok()?;
                    file.strip_suffix(".desktop").map(str::to_string)
                })
                .filter(|stem| is_ours(stem))
        };
        // A program alone is not enough: an id such as `bash` must not match.
        let program = self.root.join("usr/bin").join(&app.id);
        if program.is_file()
            && entries(self.root.join("usr/share/applications"))
                .next()
                .is_some()
        {
            return Some(System::Package(program));
        }
        [self.root.join("var/lib/flatpak"), self.data.join("flatpak")]
            .into_iter()
            .flat_map(|dir| entries(dir.join("exports/share/applications")))
            .find(|stem| {
                stem.contains('.')
                    && !stem.starts_with('-')
                    && stem
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
            })
            .map(System::Flatpak)
    }

    #[cfg(test)]
    fn installed(&self, app: &CatalogApp) -> Result<Option<Installed>> {
        self.installed_knowing(app, &[])
    }

    fn installed_knowing(&self, app: &CatalogApp, known: &[String]) -> Result<Option<Installed>> {
        let ours = match kind(app)? {
            Kind::AppImage => self.appimage_installed(app, known)?,
            Kind::Grabbit => {
                let program = self.grabbit_program();
                program.is_file().then(|| Installed {
                    version: self.grabbit_version(&program).ok().flatten(),
                    ..Installed::default()
                })
            }
            // An AppImage, or what its first release's archive held.
            Kind::Backseat => match self.appimage_installed(app, known)? {
                Some(installed) => Some(installed),
                None => self.backseat_installed(app)?,
            },
        };
        Ok(ours.or_else(|| {
            self.system(app).map(|_| Installed {
                managed_by_system: true,
                other_signer: false,
                ..Installed::default()
            })
        }))
    }

    fn appimage_installed(&self, app: &CatalogApp, known: &[String]) -> Result<Option<Installed>> {
        let mut paths = self.appimage_home(app);
        paths.file = self.find(app, &paths.home, known);
        let file = &paths.file;
        Ok(if file.is_file() {
            // The app is there even if the tidying fails; it is tried again.
            if let Err(error) = self
                .remember(app, &paths)
                .and_then(|()| self.settle(app, &paths))
            {
                eprintln!("{error}");
            }
            let hash = sha256(file)?;
            let record = self.record(app);
            let version = if record.sha256 == hash {
                Some(record.version)
            } else {
                record
                    .previous
                    .filter(|(_, sha)| *sha == hash)
                    .map(|(version, _)| version)
            };
            Some(Installed {
                version: version.filter(|v| !v.is_empty()),
                sha256: Some(hash),
                managed_by_system: false,
                other_signer: false,
            })
        } else {
            None
        })
    }

    fn install(&self, app: &CatalogApp, file: &Path, version: &str, keep: bool) -> Result<()> {
        let kind = kind(app)?;
        let ours = match kind {
            Kind::AppImage => self.appimage(app).file,
            Kind::Grabbit => self.grabbit_program(),
            Kind::Backseat => self.backseat_program(),
        };
        if !ours.is_file() && self.system(app).is_some() {
            return Err(format!(
                "{} is installed by your system. Update it with your system's package manager.",
                name(app)
            ));
        }
        match kind {
            Kind::AppImage => self.install_appimage(app, file, version, keep),
            Kind::Grabbit => self.install_grabbit(app, file, version, keep),
            Kind::Backseat if is_gzip(file)? => self.install_backseat(app, file, version),
            Kind::Backseat => self.install_backseat_appimage(app, file, version),
        }
    }

    fn install_appimage(
        &self,
        app: &CatalogApp,
        file: &Path,
        version: &str,
        keep: bool,
    ) -> Result<()> {
        let paths = self.appimage(app);
        let mut source = File::open(file).map_err(fail("read", file))?;
        let new_hash = sha256(file)?;
        let old_hash = paths
            .file
            .is_file()
            .then(|| sha256(&paths.file))
            .transpose()?;
        let old = self.record(app);
        let old_version = old_hash
            .as_ref()
            .filter(|h| **h == old.sha256)
            .map(|_| old.version.clone())
            .unwrap_or_default();

        // Installing the same file again must not replace the previous version with it.
        let mut previous = old.previous.clone();
        if !keep {
            previous = None;
        } else if let Some(old_hash) = old_hash.filter(|h| *h != new_hash) {
            // A second name for the old file: the app stays in place all along.
            delete(&paths.previous)?;
            fs::hard_link(&paths.file, &paths.previous)
                .or_else(|_| fs::copy(&paths.file, &paths.previous).map(drop))
                .map_err(fail("keep a copy at", &paths.previous))?;
            previous = Some((old_version, old_hash));
        }
        // Before the record changes, while the old file still proves where it is.
        self.remember(app, &paths)?;
        place(&mut source, &paths.file, 0o755)?;
        if !keep {
            delete(&paths.previous)?;
        }
        self.write_record(
            app,
            &Record {
                version: version.to_string(),
                sha256: new_hash,
                previous,
            },
        )?;
        self.add_to_menu(app, &paths)
    }

    fn add_to_menu(&self, app: &CatalogApp, paths: &AppImage) -> Result<()> {
        if let Some(link) = &paths.link {
            // A real file of that name is not ours to replace.
            if !exists(link) || link.is_symlink() {
                point(link, &paths.file)?;
            }
        }
        // AppImageLauncher's entry starts the same path, so it stays the only one.
        if self.in_launcher_menu(&paths.file) {
            delete(&paths.desktop)?;
            return delete(&paths.icon);
        }
        // The icon is a nicety: an app without one still works.
        let _ = self.extract_icon(paths);
        self.write_entry(app, paths)
    }

    fn write_entry(&self, app: &CatalogApp, paths: &AppImage) -> Result<()> {
        let icon = paths.icon.file_stem().and_then(OsStr::to_str).unwrap_or("");
        let entry = format!(
            "[Desktop Entry]\nType=Application\nName={}\nComment={}\nExec={} %u\nIcon={icon}\nTerminal=false\nStartupWMClass={}\n",
            name(app).replace('\\', "\\\\"),
            app.what
                .chars()
                .filter(|c| !c.is_control())
                .collect::<String>()
                .replace('\\', "\\\\"),
            desktop_exec(&paths.file)?,
            if paths.link.is_some() { &app.name } else { &app.id }
                .chars()
                .filter(char::is_ascii_alphanumeric)
                .collect::<String>(),
        );
        place(&mut entry.as_bytes(), &paths.desktop, 0o644)
    }

    fn extract_icon(&self, paths: &AppImage) -> Result<()> {
        let work = self.work()?;
        let io = |e: io::Error| e.to_string();
        let mut command = Command::new(&paths.file);
        command
            .args(["--appimage-extract", "*.png"])
            .current_dir(work.path());
        run(&mut command, Duration::from_secs(60)).map_err(io)?;
        let root = work
            .path()
            .join("squashfs-root")
            .canonicalize()
            .map_err(io)?;
        let mut icons: Vec<PathBuf> = fs::read_dir(&root)
            .map_err(io)?
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension() == Some(OsStr::new("png")))
            // A link may only lead to a file that was extracted too.
            .filter_map(|p| p.canonicalize().ok())
            .filter(|p| p.starts_with(&root) && p.is_file())
            .collect();
        icons.sort();
        let icon = icons.first().ok_or("no icon")?;
        place(&mut File::open(icon).map_err(io)?, &paths.icon, 0o644)
    }

    /// An empty folder for one job. Not `/tmp`, which may forbid running programs.
    fn work(&self) -> Result<tempfile::TempDir> {
        let dir = self.data.join("orbit/tmp");
        fs::create_dir_all(&dir).map_err(fail("create", &dir))?;
        tempfile::tempdir_in(&dir).map_err(fail("create a folder in", &dir))
    }

    fn grabbit_data(&self) -> PathBuf {
        self.data.join("grabbit")
    }

    fn grabbit_program(&self) -> PathBuf {
        self.grabbit_data().join("app/grabbit")
    }

    /// The environment Grabbit and its scripts see.
    fn grabbit_command(&self, program: impl AsRef<OsStr>) -> Command {
        let mut command = Command::new(program);
        command
            .env("HOME", &self.home)
            .env("XDG_DATA_HOME", &self.data)
            .env("XDG_CONFIG_HOME", &self.config)
            .env("PYINSTALLER_RESET_ENVIRONMENT", "1");
        command
    }

    /// `grabbit --version`. An error when the program does not run.
    fn grabbit_version(&self, program: &Path) -> Result<Option<String>> {
        let mut command = self.grabbit_command(program);
        command.arg("--version");
        let (status, output) = run(&mut command, Duration::from_secs(60))
            .map_err(|e| format!("Grabbit does not run here: {e}."))?;
        if !status.success() {
            return Err(format!("Grabbit does not run here: {status}."));
        }
        Ok(output
            .lines()
            .map(str::trim)
            .rfind(|l| l.split('.').count() > 1 && l.split('.').all(|n| n.parse::<u32>().is_ok()))
            .map(str::to_string))
    }

    /// Grabbit's own single-instance lock. Holding it keeps Grabbit closed meanwhile.
    fn lock_grabbit(&self) -> Result<File> {
        let dir = self.runtime.clone().unwrap_or_else(|| self.grabbit_data());
        let path = dir.join("grabbit.lock");
        parent(&path)?;
        let file = OpenOptions::new()
            .append(true)
            .create(true)
            .open(&path)
            .map_err(fail("open", &path))?;
        // SAFETY: the descriptor belongs to `file`, which outlives the call.
        if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            return Err("Grabbit is open. Quit it (also from the tray) and try again.".into());
        }
        Ok(file)
    }

    /// The Chrome extension ids the last install allowed, the person's own among them.
    fn extension_ids(&self) -> Vec<String> {
        let text = fs::read_to_string(self.grabbit_data().join("grabbit-host")).unwrap_or_default();
        let mut ids: Vec<String> = Vec::new();
        // The wrapper is a shell script, so a space may carry a backslash before it.
        for part in text.split("chrome-extension://").skip(1) {
            if let Some((id, _)) = part.split_once('/') {
                let valid = id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b));
                if valid && !ids.iter().any(|i| i == id) {
                    ids.push(id.to_string());
                }
            }
        }
        ids
    }

    fn install_grabbit(
        &self,
        app: &CatalogApp,
        file: &Path,
        version: &str,
        keep: bool,
    ) -> Result<()> {
        let _lock = self.lock_grabbit()?;
        let work = self.work()?;
        let unpacked = work.path().join("files");
        fs::create_dir(&unpacked).map_err(fail("create", &unpacked))?;
        unpack(&name(app), file, &unpacked)?;
        let entries: Vec<PathBuf> = fs::read_dir(&unpacked)
            .map_err(fail("read", &unpacked))?
            .flatten()
            .map(|e| e.path())
            .collect();
        let top = match entries.as_slice() {
            [only] if only.is_dir() && !only.is_symlink() => only.clone(),
            _ => unpacked,
        };
        let script = top.join("scripts/install.sh");
        let build = top.join("dist/grabbit");
        if !script.is_file() || !build.join("grabbit").is_file() {
            return Err("The Grabbit download is incomplete. Try the update again later.".into());
        }
        let found = self.grabbit_version(&build.join("grabbit"))?;
        // The signed checksum list does not say which release it is from.
        if found.as_deref() != Some(version) {
            return Err(format!(
                "The Grabbit download holds another version than {version}. Try again later."
            ));
        }

        // A copy of what is there, to put back if the script fails.
        let had = self.grabbit_program().is_file();
        let old_version = had
            .then(|| self.grabbit_version(&self.grabbit_program()).ok().flatten())
            .flatten();
        let backup = work.path().join("backup");
        if had {
            fs::create_dir(&backup).map_err(fail("create", &backup))?;
            for part in GRABBIT_PARTS {
                let from = self.grabbit_data().join(part);
                if from.is_dir() {
                    copy_tree(&from, &backup.join(part)).map_err(fail("copy", &from))?;
                }
            }
        }

        let mut command = self.grabbit_command("bash");
        command
            .arg(&script)
            .arg(&build)
            .args(self.extension_ids())
            .current_dir(work.path());
        let problem = match run(&mut command, Duration::from_secs(600)) {
            Ok((status, _)) if status.success() => None,
            Ok((status, output)) => Some(
                output
                    .lines()
                    .last()
                    .map_or_else(|| status.to_string(), str::to_string),
            ),
            Err(error) => Some(error.to_string()),
        };
        if let Some(problem) = problem {
            if had {
                if let Err(error) = self.restore_grabbit(&backup) {
                    // The only copy of the old Grabbit: do not delete it with the rest.
                    let kept = work.keep().join("backup");
                    return Err(format!(
                        "Grabbit's installer failed ({problem}) and the old version could not be put back. {error} What was not restored is kept in {}.",
                        kept.display()
                    ));
                }
            } else {
                for part in GRABBIT_PARTS {
                    delete(&self.grabbit_data().join(part))?;
                }
            }
            return Err(format!(
                "Grabbit's installer failed ({problem}). Grabbit was left as it was; try again."
            ));
        }

        let store = self.store(app);
        let previous = store.join("previous");
        delete(&previous)?;
        if keep && had {
            fs::create_dir_all(&store).map_err(fail("create", &store))?;
            fs::rename(&backup, &previous).map_err(fail("keep a copy at", &previous))?;
        }
        self.write_record(
            app,
            &Record {
                version: version.to_string(),
                sha256: String::new(),
                previous: old_version.map(|v| (v, String::new())),
            },
        )
    }

    /// Moves a saved copy back over the installed Grabbit.
    fn restore_grabbit(&self, from: &Path) -> Result<()> {
        for part in GRABBIT_PARTS {
            let saved = from.join(part);
            if !saved.is_dir() {
                continue;
            }
            let target = self.grabbit_data().join(part);
            let aside = with_suffix(&target, ".old");
            delete(&aside)?;
            if exists(&target) {
                fs::rename(&target, &aside).map_err(fail("move", &target))?;
            }
            if let Err(error) = fs::rename(&saved, &target) {
                let _ = fs::rename(&aside, &target);
                return Err(fail("restore", &target)(error));
            }
            delete(&aside)?;
        }
        Ok(())
    }

    fn backseat_program(&self) -> PathBuf {
        self.bin().join("backseat")
    }

    fn backseat_unit(&self) -> PathBuf {
        self.config.join("systemd/user").join(BACKSEAT_UNIT)
    }

    fn backseat_entry(&self) -> PathBuf {
        self.data.join("applications/backseat-pair.desktop")
    }

    fn backseat_installed(&self, app: &CatalogApp) -> Result<Option<Installed>> {
        let program = self.backseat_program();
        if !program.is_file() {
            return Ok(None);
        }
        let hash = sha256(&program)?;
        let record = self.record(app);
        Ok(Some(Installed {
            // A copy put there by the download's own script has no known version.
            version: (record.sha256 == hash).then_some(record.version),
            sha256: Some(hash),
            ..Installed::default()
        }))
    }

    fn systemctl(&self, args: &[&str]) -> Result<()> {
        let mut command = Command::new(&self.systemctl);
        command.arg("--user").args(args);
        match run(&mut command, Duration::from_secs(30)) {
            Ok((status, _)) if status.success() => Ok(()),
            Ok((status, output)) => Err(output
                .lines()
                .last()
                .map_or_else(|| status.to_string(), str::to_string)),
            Err(error) => Err(error.to_string()),
        }
    }

    /// Does what the download's `install.sh` does, without running it: that one
    /// may ask for a password, which Orbit cannot answer.
    fn install_backseat(&self, app: &CatalogApp, file: &Path, version: &str) -> Result<()> {
        let missing: Vec<&str> = BACKSEAT_NEEDS
            .iter()
            .filter(|(program, _)| !self.path.iter().any(|dir| dir.join(program).is_file()))
            .map(|(_, package)| *package)
            .collect();
        if !missing.is_empty() {
            return Err(format!(
                "Backseat needs {}. Install it with your system's package manager, then press Try again. Nothing was changed.",
                missing.join(", ")
            ));
        }
        let work = self.work()?;
        unpack(&name(app), file, work.path())?;
        let top = work.path().join("backseat");
        let parts = [
            "backseat",
            "backseat-pair",
            "backseat.service",
            "backseat-pair.desktop",
        ];
        if !parts.iter().all(|part| top.join(part).is_file()) {
            return Err("The Backseat download is incomplete. Try the update again later.".into());
        }
        let program = self.backseat_program();
        let pair = with_suffix(&program, "-pair");
        let exec = desktop_exec(&pair)?;
        let entry = fs::read_to_string(top.join("backseat-pair.desktop"))
            .map_err(fail("read", file))?
            .replace("@BIN@", &exec);
        let new_hash = sha256(&top.join("backseat"))?;
        for (part, target, mode) in [
            ("backseat", &program, 0o755),
            ("backseat-pair", &pair, 0o755),
            ("backseat.service", &self.backseat_unit(), 0o644),
        ] {
            let source = top.join(part);
            let mut source = File::open(&source).map_err(fail("read", &source))?;
            place(&mut source, target, mode)?;
        }
        place(&mut entry.as_bytes(), &self.backseat_entry(), 0o644)?;
        self.write_record(
            app,
            &Record {
                version: version.to_string(),
                sha256: new_hash,
                previous: None,
            },
        )?;
        self.systemctl(&["daemon-reload"])
            .and_then(|()| self.systemctl(&["enable", BACKSEAT_UNIT]))
            .and_then(|()| self.systemctl(&["restart", BACKSEAT_UNIT]))
            .map_err(|why| {
                format!("Backseat is installed but did not start ({why}). Log out and in again, then open it.")
            })
    }

    /// From 0.1.1 the laptop side is one AppImage that sets up its own service and
    /// clears away what the archive installed.
    fn install_backseat_appimage(
        &self,
        app: &CatalogApp,
        file: &Path,
        version: &str,
    ) -> Result<()> {
        // No previous copy: going back would not put the service back with it.
        self.install_appimage(app, file, version, false)?;
        let mut command = Command::new(self.appimage(app).file);
        command.arg("--setup").current_dir(&self.home);
        let why = match run(&mut command, Duration::from_secs(120)) {
            Ok((status, _)) if status.success() => return Ok(()),
            Ok((status, output)) => output
                .lines()
                .last()
                .map_or_else(|| status.to_string(), str::to_string),
            Err(error) => error.to_string(),
        };
        Err(format!(
            "Backseat is installed but could not set itself up ({why}). Press Try again."
        ))
    }

    fn remove_backseat(&self) -> Result<()> {
        // It may already be stopped, or never have been enabled.
        if let Err(error) = self.systemctl(&["disable", "--now", BACKSEAT_UNIT]) {
            eprintln!("{error}");
        }
        let program = self.backseat_program();
        for path in [
            &with_suffix(&program, "-pair"),
            &program,
            &self.backseat_unit(),
            &self.backseat_entry(),
        ] {
            delete(path)?;
        }
        if let Err(error) = self.systemctl(&["daemon-reload"]) {
            eprintln!("{error}");
        }
        Ok(())
    }

    /// Backseat has no window: opening it shows the code that pairs a phone.
    fn pair_backseat(&self, app: &CatalogApp) -> Result<()> {
        let pair = with_suffix(&self.backseat_program(), "-pair");
        if !pair.is_file() {
            return Err(format!("{} is not installed. Install it first.", name(app)));
        }
        let found = TERMINALS.iter().find_map(|(terminal, args)| {
            let at = self
                .path
                .iter()
                .map(|dir| dir.join(terminal))
                .find(|p| p.is_file())?;
            Some((at, *args))
        });
        let Some((terminal, args)) = found else {
            return Err(format!(
                "Skydock found no terminal to show the pairing code in. Run {} in one.",
                pair.display()
            ));
        };
        let mut command = Command::new(terminal);
        command.args(args).arg(&pair).current_dir(&self.home);
        launch(&mut command).map_err(|why| {
            format!(
                "The terminal did not start ({why}). Run {} in one.",
                pair.display()
            )
        })
    }

    fn open(&self, app: &CatalogApp) -> Result<()> {
        self.start(app, &[])
    }

    fn open_hidden(&self, app: &CatalogApp) -> Result<bool> {
        // Only Grabbit has a way to start in its tray.
        if !matches!(kind(app)?, Kind::Grabbit) || !self.grabbit_program().is_file() {
            return Ok(false);
        }
        self.start(app, &["--background"]).map(|()| true)
    }

    fn start(&self, app: &CatalogApp, args: &[&str]) -> Result<()> {
        let kind = kind(app)?;
        let ours = match kind {
            Kind::AppImage => self.appimage(app).file,
            Kind::Grabbit => self.grabbit_program(),
            // The AppImage has a window of its own, so it starts like any other.
            Kind::Backseat => {
                let file = self.appimage(app).file;
                if !file.is_file() {
                    return self.pair_backseat(app);
                }
                file
            }
        };
        let mut command = if ours.is_file() {
            match kind {
                Kind::Grabbit => self.grabbit_command(&ours),
                _ => Command::new(&ours),
            }
        } else {
            match self.system(app) {
                Some(System::Package(program)) => Command::new(program),
                Some(System::Flatpak(id)) => {
                    let mut command = Command::new("flatpak");
                    command.args(["run", &id]);
                    command
                }
                None => return Err(format!("{} is not installed. Install it first.", name(app))),
            }
        };
        command.args(args).current_dir(&self.home);
        launch(&mut command).map_err(|why| {
            if app.id == "vortexmc" {
                let os = fs::read_to_string(self.root.join("etc/os-release")).unwrap_or_default();
                format!(
                    "VortexMC did not start ({why}). If a system library is missing, copy this into a terminal and then try again: {}",
                    vortexmc_libraries(&os)
                )
            } else {
                format!(
                    "{} did not start ({why}). Install it again, then try once more.",
                    name(app)
                )
            }
        })
    }

    /// The processes of this person that are the app. An AppImage runs from a
    /// mounted folder, and what it starts from elsewhere, such as VortexMC's
    /// game, is not the app and is left alone.
    fn processes(&self, app: &CatalogApp) -> Vec<i32> {
        let Ok(kind) = kind(app) else {
            return Vec::new();
        };
        let target = match kind {
            Kind::AppImage => self.appimage(app).file,
            Kind::Grabbit => self.grabbit_data().join("app"),
            // A service, not an app with a window: installing restarts it.
            Kind::Backseat => return Vec::new(),
        };
        let Ok(target) = target.canonicalize() else {
            return Vec::new();
        };
        // SAFETY: it has no arguments and cannot fail.
        let me = unsafe { libc::getuid() };
        let (mut inside, mut whole) = (Vec::new(), Vec::new());
        for entry in fs::read_dir("/proc").into_iter().flatten().flatten() {
            let Some(pid) = entry
                .file_name()
                .to_str()
                .and_then(|n| n.parse::<i32>().ok())
            else {
                continue;
            };
            let dir = entry.path();
            if pid as u32 == std::process::id() || !dir.metadata().is_ok_and(|m| m.uid() == me) {
                continue;
            }
            // A replaced file is still the app that is running.
            let Ok(exe) = fs::read_link(dir.join("exe")) else {
                continue;
            };
            let exe = exe
                .to_str()
                .and_then(|t| t.strip_suffix(" (deleted)"))
                .map_or_else(|| exe.clone(), PathBuf::from);
            match kind {
                Kind::Backseat => {}
                Kind::Grabbit => {
                    if exe.starts_with(&target) {
                        inside.push(pid);
                    }
                }
                Kind::AppImage => {
                    if exe == target {
                        whole.push(pid);
                        continue;
                    }
                    let environ = fs::read(dir.join("environ")).unwrap_or_default();
                    let value = |key: &str| {
                        environ
                            .split(|b| *b == 0)
                            .find_map(|pair| pair.strip_prefix(key.as_bytes()))
                            .map(|v| PathBuf::from(OsStr::from_bytes(v)))
                    };
                    if value("APPIMAGE=").is_some_and(|a| a == target)
                        && value("APPDIR=").is_some_and(|d| exe.starts_with(d))
                    {
                        inside.push(pid);
                    }
                }
            }
        }
        // The AppImage file itself is also what serves the mounted folder. Ending
        // that first would pull the files from under the app.
        if inside.is_empty() {
            whole
        } else {
            inside
        }
    }

    /// Asks the app to close, the way a system shutting down does. Never forced:
    /// an app that stays open is left as it is.
    fn close(&self, app: &CatalogApp, limit: Duration) -> Result<()> {
        let asked = self.processes(app);
        for pid in &asked {
            // SAFETY: a plain signal to a process this person owns.
            unsafe { libc::kill(*pid, libc::SIGTERM) };
        }
        let started = Instant::now();
        while self.processes(app).iter().any(|pid| asked.contains(pid)) {
            if started.elapsed() > limit {
                return Err(format!(
                    "{} did not close. Close it yourself, also from the tray, then press Try again. Nothing was changed.",
                    name(app)
                ));
            }
            thread::sleep(Duration::from_millis(100));
        }
        Ok(())
    }

    /// Removes the program and its menu entry. The app's own data stays.
    fn remove(&self, app: &CatalogApp) -> Result<()> {
        let kind = kind(app)?;
        let ours = match kind {
            Kind::AppImage => self.appimage(app).file,
            Kind::Grabbit => self.grabbit_program(),
            Kind::Backseat => self.backseat_program(),
        };
        if !ours.is_file() && self.system(app).is_some() {
            return Err(format!(
                "{} is installed by your system. Remove it with your system's package manager.",
                name(app)
            ));
        }
        match kind {
            Kind::AppImage => self.remove_appimage(app)?,
            Kind::Grabbit => self.remove_grabbit()?,
            Kind::Backseat => {
                self.remove_backseat()?;
                self.remove_appimage(app)?;
            }
        }
        delete(&self.store(app))
    }

    fn remove_appimage(&self, app: &CatalogApp) -> Result<()> {
        let paths = self.appimage(app);
        if let Some(link) = &paths.link {
            if fs::read_link(link).is_ok_and(|to| to == paths.file || to == paths.home) {
                delete(link)?;
            }
        }
        for entry in launcher::entries(&self.data) {
            if entry.target == paths.file || entry.target == paths.home {
                for icon in launcher::icons(&self.data, &entry) {
                    delete(&icon)?;
                }
                delete(&entry.desktop)?;
            }
        }
        for path in [
            &paths.file,
            &paths.previous,
            &with_suffix(&paths.file, ".update"),
            &paths.desktop,
            &paths.icon,
        ] {
            delete(path)?;
        }
        Ok(())
    }

    fn remove_grabbit(&self) -> Result<()> {
        let _lock = self.lock_grabbit()?;
        let data = self.grabbit_data();
        let wrapper = data.join("grabbit-host");
        // Only the browser registrations that point at this install.
        if let Some(path) = wrapper.to_str() {
            let escaped = path.replace('\\', "\\\\").replace('"', "\\\"");
            let mine = format!("\"{escaped}\"");
            for dir in [
                self.config.join("google-chrome/NativeMessagingHosts"),
                self.config.join("chromium/NativeMessagingHosts"),
                self.config
                    .join("BraveSoftware/Brave-Browser/NativeMessagingHosts"),
                self.home.join(".mozilla/native-messaging-hosts"),
            ] {
                let manifest = dir.join("com.grabbit.host.json");
                if fs::read_to_string(&manifest).is_ok_and(|text| text.contains(&mine)) {
                    delete(&manifest)?;
                }
            }
        }
        let link = self.bin().join("grabbit");
        if fs::read_link(&link).is_ok_and(|to| to == self.grabbit_program()) {
            delete(&link)?;
        }
        for part in GRABBIT_PARTS {
            delete(&data.join(part))?;
        }
        delete(&wrapper)?;
        delete(&self.data.join("applications/grabbit.desktop"))?;
        delete(&self.data.join("icons/hicolor/256x256/apps/grabbit.png"))
    }

    fn has_previous(&self, app: &CatalogApp) -> bool {
        match kind(app) {
            Ok(Kind::AppImage) => {
                let paths = self.appimage(app);
                paths.file.is_file() && paths.previous.is_file()
            }
            Ok(Kind::Grabbit) => {
                self.grabbit_program().is_file()
                    && self.store(app).join("previous/app/grabbit").is_file()
            }
            Ok(Kind::Backseat) | Err(_) => false,
        }
    }

    /// Puts the previous version back. It can be done once after an update.
    fn rollback(&self, app: &CatalogApp) -> Result<()> {
        let kind = kind(app)?;
        if !self.has_previous(app) {
            return Err(format!(
                "There is no previous version of {} to go back to. Turn on \"Keep the previous version\" before the next update.",
                name(app)
            ));
        }
        let record = self.record(app);
        match kind {
            Kind::AppImage => {
                let paths = self.appimage(app);
                self.remember(app, &paths)?;
                // A moved file may be on another disk than the copy, so no plain rename.
                let mut old = File::open(&paths.previous).map_err(fail("read", &paths.previous))?;
                place(&mut old, &paths.file, 0o755)?;
                delete(&paths.previous)?;
            }
            Kind::Grabbit => {
                let _lock = self.lock_grabbit()?;
                let previous = self.store(app).join("previous");
                self.restore_grabbit(&previous)?;
                delete(&previous)?;
            }
            // `has_previous` is never true for it.
            Kind::Backseat => {}
        }
        let (version, sha256) = record.previous.unwrap_or_default();
        self.write_record(
            app,
            &Record {
                version,
                sha256,
                previous: None,
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use orbit_core::catalog::Catalog;

    const ID_A: &str = "abcdefghijklmnopabcdefghijklmnop";

    struct Temp {
        dir: tempfile::TempDir,
        linux: Linux,
    }

    fn temp() -> Temp {
        let dir = tempfile::tempdir().unwrap();
        // Characters that need care in a menu entry and in scripts.
        let home = dir.path().join("home of $me 100%");
        fs::create_dir_all(&home).unwrap();
        let linux = Linux {
            data: home.join(".local/share"),
            config: home.join(".config"),
            runtime: None,
            root: dir.path().join("root"),
            path: vec![dir.path().join("tools")],
            systemctl: dir.path().join("systemctl"),
            home,
        };
        Temp { dir, linux }
    }

    fn app(id: &str) -> CatalogApp {
        Catalog::builtin().app(id).unwrap().clone()
    }

    /// A `sleep` standing in for a program of an app.
    fn sleeper(at: &Path, env: &[(&str, &Path)]) -> std::process::Child {
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        fs::copy("/bin/sleep", at).unwrap();
        let mut command = Command::new(at);
        command.arg("60").envs(env.iter().copied());
        spawn(&mut command).unwrap()
    }

    #[test]
    fn an_open_appimage_is_closed_and_what_it_started_is_left_alone() {
        let t = temp();
        let cueform = app("cueform");
        assert!(t.linux.processes(&cueform).is_empty());
        let file = t.linux.appimage_home(&cueform).file;
        write(&file, "the AppImage", 0o755);
        let file = file.canonicalize().unwrap();
        let mount = t.dir.path().join("mount");
        fs::create_dir_all(&mount).unwrap();
        let mount = mount.canonicalize().unwrap();
        let env: [(&str, &Path); 2] = [("APPIMAGE", &file), ("APPDIR", &mount)];
        let mut inside = sleeper(&mount.join("usr/bin/cueform"), &env);
        // Started by the app, with its variables, but not part of it.
        let mut other = sleeper(&t.dir.path().join("elsewhere/java"), &env);
        assert_eq!(t.linux.processes(&cueform), [inside.id() as i32]);

        // Reaped at once, as the desktop would.
        let ended = thread::spawn(move || inside.wait().unwrap());
        t.linux.close(&cueform, Duration::from_secs(10)).unwrap();
        assert!(!ended.join().unwrap().success());
        assert!(t.linux.processes(&cueform).is_empty());
        assert!(other.try_wait().unwrap().is_none());
        other.kill().unwrap();
        other.wait().unwrap();
    }

    #[test]
    fn an_app_that_stays_open_is_not_forced() {
        let t = temp();
        let cueform = app("cueform");
        let file = t.linux.appimage_home(&cueform).file;
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        // It ignores the request to close, and is the AppImage file itself.
        fs::copy("/bin/sh", &file).unwrap();
        let mut command = Command::new(&file);
        command.args(["-c", "trap '' TERM; while :; do read x; done"]);
        command.stdin(Stdio::piped());
        let mut child = spawn(&mut command).unwrap();
        thread::sleep(Duration::from_millis(300));
        let error = t
            .linux
            .close(&cueform, Duration::from_millis(500))
            .unwrap_err();
        assert!(error.starts_with("Cueform did not close."), "{error}");
        assert!(child.try_wait().unwrap().is_none());
        child.kill().unwrap();
        child.wait().unwrap();
    }

    fn write(path: &Path, text: &str, mode: u32) {
        place(&mut text.as_bytes(), path, mode).unwrap();
    }

    fn fake_appimage(dir: &Path, version: &str) -> PathBuf {
        let path = dir.join(format!("{version}.download"));
        let script = format!(
            "#!/bin/sh\n# {version}\nif [ \"$1\" = --appimage-extract ]; then\n  mkdir squashfs-root; echo png > squashfs-root/app.png; ln -s /etc/passwd squashfs-root/0.png\nfi\n"
        );
        write(&path, &script, 0o644);
        path
    }

    /// An entry of a test archive: a file, or a link when `link` is set.
    fn archive(path: &Path, entries: &[(&str, &str, bool)]) {
        let gz =
            flate2::write::GzEncoder::new(File::create(path).unwrap(), flate2::Compression::fast());
        let mut tar = tar::Builder::new(gz);
        for (name, content, link) in entries {
            let mut header = tar::Header::new_gnu();
            // Written by hand: the builder itself refuses `..`.
            header.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
            header.set_mode(0o755);
            if *link {
                header.set_entry_type(tar::EntryType::Symlink);
                header.set_link_name_literal(content).unwrap();
                header.set_size(0);
                header.set_cksum();
                tar.append(&header, io::empty()).unwrap();
            } else {
                header.set_size(content.len() as u64);
                header.set_cksum();
                tar.append(&header, content.as_bytes()).unwrap();
            }
        }
        tar.into_inner().unwrap().finish().unwrap();
    }

    /// The parts of Grabbit's real install scripts that matter here.
    const INSTALL_SH: &str = r#"#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
build=$1; shift
data=$XDG_DATA_HOME/grabbit
mkdir -p "$data" "$HOME/.local/bin" "$XDG_DATA_HOME/applications" "$XDG_CONFIG_HOME/chromium/NativeMessagingHosts"
rm -rf "$data/app" "$data/extension"
cp -R "$build" "$data/app"
cp -R "$root/extension" "$data/extension"
[ ! -e "$root/broken" ] || { echo "install: broken" >&2; exit 1; }
ln -sfn "$data/app/grabbit" "$HOME/.local/bin/grabbit"
touch "$XDG_DATA_HOME/applications/grabbit.desktop"
(($#)) || set -- ponmlkjihgfedcbaponmlkjihgfedcba
printf 'GRABBIT_ALLOWED_ORIGINS=%q exec\n' "$(printf 'chrome-extension://%s/ ' "$@")x" >"$data/grabbit-host"
echo "{\"path\": \"$data/grabbit-host\"}" >"$XDG_CONFIG_HOME/chromium/NativeMessagingHosts/com.grabbit.host.json"
"#;

    fn fake_grabbit(dir: &Path, version: &str, broken: bool) -> PathBuf {
        let path = dir.join(format!("grabbit-{version}-{broken}.tar.gz"));
        let program = format!("#!/bin/sh\necho {version}\n");
        let mut entries = vec![
            ("g/scripts/install.sh", INSTALL_SH, false),
            ("g/dist/grabbit/grabbit", program.as_str(), false),
            ("g/dist/grabbit/_internal/lib.so.1", "lib", false),
            ("g/dist/grabbit/lib.so", "_internal/lib.so.1", true),
            ("g/extension/manifest.json", "{}", false),
        ];
        if broken {
            entries.push(("g/broken", "", false));
        }
        archive(&path, &entries);
        path
    }

    fn version(linux: &Linux, app: &CatalogApp) -> Option<String> {
        linux.installed(app).unwrap().and_then(|i| i.version)
    }

    #[test]
    fn appimages_install_update_roll_back_and_remove() {
        for id in ["vortexmc", "cueform", "vidsize"] {
            let Temp { dir, linux } = temp();
            let app = app(id);
            let one = fake_appimage(dir.path(), "1.0.0");
            let two = fake_appimage(dir.path(), "2.0.0");
            assert!(linux.installed(&app).unwrap().is_none());
            assert!(linux.open(&app).unwrap_err().contains("not installed"));

            linux.install(&app, &one, "1.0.0", true).unwrap();
            let paths = linux.appimage(&app);
            assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
            assert_eq!(
                paths.file.metadata().unwrap().permissions().mode() & 0o777,
                0o755
            );
            assert_eq!(fs::read_to_string(&paths.icon).unwrap(), "png\n");
            let entry = fs::read_to_string(&paths.desktop).unwrap();
            assert!(entry.contains(&format!("Name={}\n", app.name)), "{entry}");
            assert!(
                entry.contains("home of \\\\$me 100%%") && entry.contains("Exec=\""),
                "{entry}"
            );
            assert!(!linux.has_previous(&app));
            linux.open(&app).unwrap();

            linux.install(&app, &two, "2.0.0", true).unwrap();
            linux.install(&app, &two, "2.0.0", true).unwrap();
            assert_eq!(version(&linux, &app).as_deref(), Some("2.0.0"));
            assert!(linux.has_previous(&app));
            linux.rollback(&app).unwrap();
            assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
            assert!(!linux.has_previous(&app));
            assert!(linux.rollback(&app).is_err());

            // The app updated itself: the record no longer counts.
            write(&paths.file, "#!/bin/sh\n# other\n", 0o755);
            let found = linux.installed(&app).unwrap().unwrap();
            assert!(found.version.is_none() && found.sha256.is_some());

            linux.install(&app, &two, "2.0.0", false).unwrap();
            assert!(!linux.has_previous(&app));
            if id == "vortexmc" {
                assert_eq!(
                    fs::read_link(linux.bin().join("vortexmc")).unwrap(),
                    paths.file
                );
            }
            linux.remove(&app).unwrap();
            linux.remove(&app).unwrap();
            assert!(linux.installed(&app).unwrap().is_none());
            for path in [&paths.file, &paths.desktop, &paths.icon, &linux.store(&app)] {
                assert!(!exists(path), "{}", path.display());
            }
            assert!(!exists(&linux.bin().join("vortexmc")));
        }
    }

    const MD5: &str = "0123456789abcdef0123456789abcdef";

    /// What "Integrate and run" does: move, rename and write a menu entry.
    fn integrate(linux: &Linux, file: &Path, dir: &Path) -> (PathBuf, PathBuf, PathBuf) {
        let stem = file.file_stem().unwrap().to_str().unwrap();
        let moved = dir.join(format!("{stem}_{MD5}.AppImage"));
        fs::create_dir_all(dir).unwrap();
        fs::rename(file, &moved).unwrap();
        // The entry inside the app's own AppImage is what gets copied.
        let id = stem.split('_').next().unwrap();
        let (desktop, icon) = menu_entry(linux, &moved, &id.to_uppercase());
        (moved, desktop, icon)
    }

    fn menu_entry(linux: &Linux, target: &Path, name: &str) -> (PathBuf, PathBuf) {
        let desktop = linux
            .data
            .join(format!("applications/appimagekit_{MD5}-App.desktop"));
        let text = format!(
            "[Desktop Entry]\nName={name}\nExec=\"{0}\" %u\nTryExec={0}\nX-AppImage-Identifier={MD5}\n",
            target.display()
        );
        write(&desktop, &text, 0o755);
        let icon = linux.data.join(format!(
            "icons/hicolor/128x128/apps/appimagekit_{MD5}_app.png"
        ));
        write(&icon, "png", 0o644);
        (desktop, icon)
    }

    fn digests(files: &[&Path]) -> Vec<String> {
        files.iter().map(|f| sha256(f).unwrap()).collect()
    }

    #[test]
    fn a_moved_appimage_is_found_updated_rolled_back_and_removed() {
        for id in ["vortexmc", "cueform", "vidsize"] {
            for seen_before in [false, true] {
                let Temp { dir, linux } = temp();
                let app = app(id);
                let one = fake_appimage(dir.path(), "1.0.0");
                let two = fake_appimage(dir.path(), "2.0.0");
                linux.install(&app, &one, "1.0.0", true).unwrap();
                if seen_before {
                    linux.installed(&app).unwrap();
                }
                let home = linux.appimage(&app).home;
                let (moved, entry, icon) =
                    integrate(&linux, &home, &linux.home.join("Applications"));

                assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"), "{id}");
                let paths = linux.appimage(&app);
                assert_eq!(paths.file, moved);
                // Only AppImageLauncher's entry is left.
                assert!(!exists(&paths.desktop) && !exists(&paths.icon));
                linux.open(&app).unwrap();

                linux.install(&app, &two, "2.0.0", true).unwrap();
                assert_eq!(version(&linux, &app).as_deref(), Some("2.0.0"));
                assert_eq!(digests(&[&moved]), digests(&[&two]));
                assert!(!exists(&paths.home) && !exists(&paths.desktop) && exists(&entry));
                assert!(linux.has_previous(&app));
                if id == "vortexmc" {
                    let link = linux.bin().join("vortexmc");
                    assert_eq!(fs::read_link(link).unwrap(), moved);
                }
                linux.rollback(&app).unwrap();
                assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
                assert_eq!(digests(&[&moved]), digests(&[&one]));

                linux.remove(&app).unwrap();
                assert!(linux.installed(&app).unwrap().is_none());
                for path in [&moved, &entry, &icon, &linux.store(&app)] {
                    assert!(!exists(path), "{}", path.display());
                }
                assert!(!exists(&linux.bin().join("vortexmc")));
            }
        }
    }

    #[test]
    fn a_moved_appimage_that_updated_itself_is_still_the_app() {
        for seen_before in [false, true] {
            let Temp { dir, linux } = temp();
            let app = app("cueform");
            let one = fake_appimage(dir.path(), "1.0.0");
            linux.install(&app, &one, "1.0.0", false).unwrap();
            let home = linux.appimage(&app).home;
            let (moved, ..) = integrate(&linux, &home, &linux.home.join("Applications"));
            if seen_before {
                linux.installed(&app).unwrap();
            }
            write(&moved, "#!/bin/sh\n# newer\n", 0o755);
            let found = linux.installed(&app).unwrap().unwrap();
            assert!(found.version.is_none() && found.sha256.is_some());
            assert_eq!(linux.appimage(&app).file, moved);
        }
    }

    #[test]
    fn a_renamed_file_is_not_the_app_for_its_name() {
        let Temp { dir, linux } = temp();
        let app = app("cueform");
        let one = fake_appimage(dir.path(), "1.0.0");
        linux.install(&app, &one, "1.0.0", false).unwrap();
        let home = linux.appimage(&app).home;
        fs::remove_file(&home).unwrap();
        let other = linux
            .home
            .join(format!("Applications/cueform_{MD5}.AppImage"));
        write(&other, "#!/bin/sh\n# unrelated\n", 0o755);
        // Neither alone nor with the entry of another program.
        for entry_name in [None, Some("Cueform Studio")] {
            if let Some(name) = entry_name {
                menu_entry(&linux, &other, name);
            }
            assert!(linux.installed(&app).unwrap().is_none());
            assert_eq!(linux.appimage(&app).file, home);
        }
        linux.remove(&app).unwrap();
        assert!(other.is_file());
    }

    #[test]
    fn a_copy_orbit_never_installed_needs_a_release_digest() {
        let Temp { dir, linux } = temp();
        let app = app("cueform");
        let release = fake_appimage(dir.path(), "1.0.0");
        let known = digests(&[&release]);
        let applications = linux.home.join("Applications");
        // Names alone prove nothing.
        for name in [
            format!("Cueform_1.0.0_amd64_{MD5}.AppImage"),
            format!("cueform_{MD5}.AppImage"),
        ] {
            write(&applications.join(&name), "#!/bin/sh\n# unrelated\n", 0o755);
        }
        menu_entry(
            &linux,
            &applications.join(format!("cueform_{MD5}.AppImage")),
            "Something else",
        );
        assert!(linux.installed_knowing(&app, &known).unwrap().is_none());

        let copy = applications.join(format!("Cueform_0.9_{MD5}.AppImage"));
        fs::copy(&release, &copy).unwrap();
        let found = linux.installed_knowing(&app, &known).unwrap().unwrap();
        assert_eq!(found.sha256.as_ref(), known.first());
        // Remembered, so it is opened and updated in place without the digests.
        let two = fake_appimage(dir.path(), "2.0.0");
        linux.install(&app, &two, "2.0.0", true).unwrap();
        assert_eq!(digests(&[&copy]), digests(&[&two]));
        assert!(!exists(&linux.appimage(&app).home));
        linux.remove(&app).unwrap();
        assert!(!exists(&copy));
        assert!(applications
            .join(format!("cueform_{MD5}.AppImage"))
            .is_file());
    }

    #[test]
    fn the_configured_folder_copies_and_stale_records() {
        let Temp { dir, linux } = temp();
        let app = app("vidsize");
        let one = fake_appimage(dir.path(), "1.0.0");
        linux.install(&app, &one, "1.0.0", false).unwrap();
        write(
            &linux.config.join("appimagelauncher.cfg"),
            "[AppImageLauncher]\n# destination = /no\ndestination = ~/My Apps\n[appimagelauncherd]\n",
            0o644,
        );
        let home = linux.appimage(&app).home;
        let (moved, entry, _) = integrate(&linux, &home, &linux.home.join("My Apps"));
        // A second, older-looking copy in the default folder: the one in the menu wins.
        let spare = linux.home.join("Applications/vidsize.AppImage");
        fs::create_dir_all(spare.parent().unwrap()).unwrap();
        fs::copy(&moved, &spare).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
        assert_eq!(linux.appimage(&app).file, moved);

        // Gone everywhere: the records do not make it installed.
        for path in [&moved, &spare, &entry] {
            fs::remove_file(path).unwrap();
        }
        assert!(linux.installed(&app).unwrap().is_none());
        linux.install(&app, &one, "1.0.0", false).unwrap();
        assert_eq!(linux.appimage(&app).file, home);

        // Moved by hand: Orbit's entry follows.
        let by_hand = linux.home.join("Applications/vidsize.AppImage");
        fs::rename(&home, &by_hand).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
        let text = fs::read_to_string(linux.appimage(&app).desktop).unwrap();
        assert!(text.contains(&desktop_exec(&by_hand).unwrap()), "{text}");
    }

    #[test]
    fn a_failed_update_leaves_the_appimage() {
        let Temp { dir, linux } = temp();
        let app = app("cueform");
        let one = fake_appimage(dir.path(), "1.0.0");
        linux.install(&app, &one, "1.0.0", true).unwrap();
        let missing = dir.path().join("missing");
        let error = linux.install(&app, &missing, "2.0.0", true).unwrap_err();
        assert!(error.contains("try again"), "{error}");
        assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
    }

    #[test]
    fn grabbit_installs_updates_rolls_back_and_removes() {
        let Temp { dir, linux } = temp();
        let app = app("grabbit");
        let one = fake_grabbit(dir.path(), "1.0.0", false);
        let two = fake_grabbit(dir.path(), "2.0.0", false);
        linux.install(&app, &one, "1.0.0", true).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
        assert!(linux.grabbit_data().join("app/lib.so").is_symlink());
        assert!(!linux.has_previous(&app));
        linux.open(&app).unwrap();

        // The person's own extension id survives an update.
        write(
            &linux.grabbit_data().join("grabbit-host"),
            &format!("chrome-extension://{ID_A}/\\ x"),
            0o755,
        );
        linux.install(&app, &two, "2.0.0", true).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("2.0.0"));
        assert_eq!(linux.extension_ids(), [ID_A]);

        let broken = fake_grabbit(dir.path(), "3.0.0", true);
        let error = linux.install(&app, &broken, "3.0.0", true).unwrap_err();
        assert!(error.contains("broken"), "{error}");
        assert_eq!(version(&linux, &app).as_deref(), Some("2.0.0"));

        assert!(linux.has_previous(&app));
        linux.rollback(&app).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("1.0.0"));
        assert!(!linux.has_previous(&app));

        // While it is open nothing changes.
        let open = linux.lock_grabbit().unwrap();
        assert!(linux
            .install(&app, &two, "2.0.0", true)
            .unwrap_err()
            .contains("Quit it"));
        assert!(linux.remove(&app).unwrap_err().contains("Quit it"));
        drop(open);

        let downloads = linux.grabbit_data().join("jobs.db");
        write(&downloads, "jobs", 0o644);
        linux.remove(&app).unwrap();
        assert!(linux.installed(&app).unwrap().is_none());
        assert!(downloads.is_file());
        assert!(!exists(&linux.bin().join("grabbit")));
        assert!(!linux
            .config
            .join("chromium/NativeMessagingHosts/com.grabbit.host.json")
            .exists());
    }

    #[test]
    fn archives_cannot_leave_their_folder() {
        let Temp { dir, .. } = temp();
        let bad: [&[(&str, &str, bool)]; 6] = [
            &[("../escape", "x", false)],
            &[("/tmp/escape", "x", false)],
            &[("a", "/etc", true)],
            &[("a", "..", true)],
            &[("d/a", ".", true), ("d/b", "a/../..", true)],
            // A file below a link's name: the folder wins and the link cannot be made.
            &[("a", "d", true), ("a/x", "x", false)],
        ];
        for (number, entries) in bad.iter().enumerate() {
            let tar = dir.path().join(format!("{number}.tar.gz"));
            archive(&tar, entries);
            let into = dir.path().join(format!("out{number}"));
            fs::create_dir(&into).unwrap();
            assert!(unpack("Grabbit", &tar, &into).is_err(), "case {number}");
        }
        assert!(!dir.path().join("escape").exists());
    }

    #[test]
    fn a_system_copy_is_opened_but_not_changed() {
        let Temp { dir, linux } = temp();
        let app = app("cueform");
        let program = linux.root.join("usr/bin/cueform");
        write(&program, "#!/bin/sh\n", 0o755);
        assert!(linux.installed(&app).unwrap().is_none());
        write(
            &linux.root.join("usr/share/applications/Cueform.desktop"),
            "",
            0o644,
        );
        assert!(linux.installed(&app).unwrap().unwrap().managed_by_system);
        linux.open(&app).unwrap();
        let file = fake_appimage(dir.path(), "1.0.0");
        assert!(linux.install(&app, &file, "1.0.0", true).is_err());
        assert!(linux.remove(&app).is_err());
        assert!(program.is_file());

        fs::remove_file(&program).unwrap();
        let exports = linux
            .root
            .join("var/lib/flatpak/exports/share/applications");
        write(&exports.join("com.cueform.desktop"), "", 0o644);
        assert!(linux.installed(&app).unwrap().unwrap().managed_by_system);
    }

    #[test]
    fn bad_ids_and_other_platforms_are_refused() {
        let Temp { dir, linux } = temp();
        let file = fake_appimage(dir.path(), "1.0.0");
        for id in ["../evil", "a/b", "", ".."] {
            let mut evil = app("cueform");
            evil.id = id.into();
            assert!(linux.install(&evil, &file, "1.0.0", true).is_err(), "{id}");
            assert!(linux.remove(&evil).is_err(), "{id}");
        }
        assert!(linux.installed(&app("ledger")).is_err());

        let mut odd = app("cueform");
        odd.name = "Cue\nExec=rm".into();
        linux.install(&odd, &file, "1.0.0", false).unwrap();
        let entry = fs::read_to_string(linux.appimage(&odd).desktop).unwrap();
        assert_eq!(entry.matches("\nExec=").count(), 1);
    }

    #[test]
    fn a_program_that_stops_at_once_says_why() {
        let Temp { dir, linux } = temp();
        let app = app("vortexmc");
        let file = dir.path().join("f");
        write(
            &file,
            "#!/bin/sh\n[ \"$1\" ] && exit 0\necho 'libfuse.so.2 is missing' >&2\nexit 1\n",
            0o644,
        );
        linux.install(&app, &file, "1.0.0", false).unwrap();
        write(
            &linux.root.join("etc/os-release"),
            "ID=cachyos\nID_LIKE=arch\n",
            0o644,
        );
        // `open` passes no argument, so the script fails as a broken app would.
        let error = linux.open(&app).unwrap_err();
        assert!(
            error.contains("libfuse.so.2 is missing") && error.contains("pacman"),
            "{error}"
        );
    }

    fn backseat_download(dir: &Path, version: &str) -> PathBuf {
        let path = dir.join(format!("backseat-{version}.tar.gz"));
        let program = format!("#!/bin/sh\n# {version}\n");
        archive(
            &path,
            &[
                ("backseat/backseat", &program, false),
                ("backseat/backseat-pair", "#!/bin/sh\n", false),
                ("backseat/backseat.service", "[Service]\n", false),
                ("backseat/backseat-pair.desktop", "Exec=@BIN@\n", false),
            ],
        );
        path
    }

    #[test]
    fn backseat_installs_updates_and_removes() {
        let Temp { dir, linux } = temp();
        let app = app("backseat");
        let log = dir.path().join("calls");
        write(
            &linux.systemctl,
            &format!("#!/bin/sh\necho \"$*\" >> '{}'\n", log.display()),
            0o755,
        );
        let one = backseat_download(dir.path(), "0.1.0");

        let error = linux.install(&app, &one, "0.1.0", true).unwrap_err();
        assert!(error.contains("ffmpeg, pipewire, wireplumber"), "{error}");
        assert!(!exists(&linux.backseat_program()));
        for (program, _) in BACKSEAT_NEEDS {
            write(&dir.path().join("tools").join(program), "", 0o755);
        }

        linux.install(&app, &one, "0.1.0", true).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("0.1.0"));
        assert!(linux.backseat_unit().is_file());
        let entry = fs::read_to_string(linux.backseat_entry()).unwrap();
        assert!(
            entry.starts_with("Exec=\"") && !entry.contains("@BIN@"),
            "{entry}"
        );
        assert_eq!(
            fs::read_to_string(&log).unwrap(),
            "--user daemon-reload\n--user enable backseat.service\n--user restart backseat.service\n"
        );
        assert!(linux.processes(&app).is_empty() && !linux.has_previous(&app));

        // Opening it shows the pairing code in a terminal.
        assert!(linux.open(&app).unwrap_err().contains("no terminal"));
        let shown = dir.path().join("shown");
        write(
            &dir.path().join("tools/kitty"),
            &format!("#!/bin/sh\necho \"$1\" > '{}'\n", shown.display()),
            0o755,
        );
        linux.open(&app).unwrap();
        assert!(fs::read_to_string(&shown)
            .unwrap()
            .ends_with("backseat-pair\n"));

        let two = backseat_download(dir.path(), "0.1.1");
        linux.install(&app, &two, "0.1.1", true).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("0.1.1"));

        // Put there by hand with the download's script: installed, version unknown.
        write(&linux.backseat_program(), "#!/bin/sh\n# other\n", 0o755);
        let found = linux.installed(&app).unwrap().unwrap();
        assert_eq!(found.version, None);

        let paired = linux.data.join("phone-remote/identity");
        write(&paired, "phones", 0o600);
        linux.remove(&app).unwrap();
        assert!(linux.installed(&app).unwrap().is_none());
        assert!(!linux.backseat_unit().exists() && !linux.backseat_entry().exists());
        assert!(paired.is_file());
    }

    #[test]
    fn backseat_moves_from_its_archive_to_the_appimage() {
        let Temp { dir, linux } = temp();
        let app = app("backseat");
        write(&linux.systemctl, "#!/bin/sh\n", 0o755);
        for (program, _) in BACKSEAT_NEEDS {
            write(&dir.path().join("tools").join(program), "", 0o755);
        }
        let old = backseat_download(dir.path(), "0.1.0");
        linux.install(&app, &old, "0.1.0", true).unwrap();

        // It stands in for the real one: `--setup` clears the old files.
        let calls = dir.path().join("setup");
        let new = dir.path().join("0.1.1.download");
        write(
            &new,
            &format!(
                "#!/bin/sh\n[ \"$1\" = --setup ] && rm '{0}' '{0}-pair'\necho \"$1\" >> '{1}'\n",
                linux.backseat_program().display(),
                calls.display()
            ),
            0o644,
        );
        // Still the 0.1.0 install, so the feed's 0.1.1 shows as an update.
        assert_eq!(version(&linux, &app).as_deref(), Some("0.1.0"));
        linux.install(&app, &new, "0.1.1", true).unwrap();
        assert_eq!(version(&linux, &app).as_deref(), Some("0.1.1"));
        assert!(!exists(&linux.backseat_program()) && !linux.has_previous(&app));
        assert!(fs::read_to_string(&calls).unwrap().contains("--setup"));
        linux.open(&app).unwrap();

        linux.remove(&app).unwrap();
        assert!(linux.installed(&app).unwrap().is_none());
        assert!(!linux.backseat_unit().exists());
        assert!(!linux.appimage(&app).file.exists() && !linux.appimage(&app).desktop.exists());
    }
}
