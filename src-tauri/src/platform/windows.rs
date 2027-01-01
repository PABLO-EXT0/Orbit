//! Inno (VortexMC), NSIS (Cueform, VidSize) and the Grabbit zip.
//!
//! Catalog strings can come from the remote catalog, so they are checked before
//! they become part of a path or a registry key. Programs are started directly
//! with separate arguments, never through a shell.
//!
//! Rollback reinstalls the previous installer: with "keep the previous version"
//! on, Orbit keeps a copy of what it installed, so there is something to go back
//! to from the second install on.

use std::fs;
use std::io::{self, Read, Seek};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

use orbit_core::catalog::{CatalogApp, InstallKind, Platform};
use orbit_core::feeds::is_version;
use orbit_core::verify::Proof;
use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
};
use winreg::RegKey;

use super::Installed;

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
const NATIVE_HOST: &str = r"NativeMessagingHosts\com.grabbit.host";
const BROWSERS: [&str; 5] = [
    "Mozilla",
    r"Google\Chrome",
    "Chromium",
    r"Microsoft\Edge",
    r"BraveSoftware\Brave-Browser",
];
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Far above any of the apps; stops a zip bomb.
const MAX_UNPACKED: u64 = 2 * 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 50_000;

// ---------------------------------------------------------------- the interface

pub fn installed(app: &CatalogApp) -> Result<Option<Installed>, String> {
    if kind(app)? == InstallKind::GrabbitZip {
        let exe = grabbit_root()?.join(r"app\Grabbit.exe");
        return Ok(exe.is_file().then(|| Installed {
            version: grabbit_version(&exe),
            ..Installed::default()
        }));
    }
    Ok(find(app)?.map(|found| Installed {
        version: found.version,
        sha256: None,
        // For all users is Orbit's to change only when its own installer is.
        managed_by_system: found.all_users && !per_machine(app),
        other_signer: false,
    }))
}

pub fn install(
    app: &CatalogApp,
    file: &Path,
    version: &str,
    proof: &Proof,
    keep_previous: bool,
) -> Result<(), String> {
    if !is_version(version) {
        return Err(format!(
            "{} has a version number Skydock cannot read. Check for updates again.",
            app.name
        ));
    }
    let before = installed(app)?;
    run_package(app, file, version, Some(proof))?;

    // The app is installed now; failing to keep a copy only costs the rollback.
    // An installer that runs as administrator is never kept: the copy would sit
    // where any program of this user could swap it.
    if let Ok(cache) = cache_dir(&app.id) {
        if keep_previous && !per_machine(app) {
            let old = before.and_then(|b| b.version);
            let _ = remember(&cache, file, version, old.as_deref());
        } else {
            let _ = fs::remove_dir_all(cache);
        }
    }
    Ok(())
}

/// Inno's installer closes VortexMC and starts it again by itself.
pub fn running(app: &CatalogApp) -> bool {
    kind(app).is_ok_and(|k| k != InstallKind::Inno)
        && program(app).is_ok_and(|exe| ensure_closed(&app.name, &exe).is_err())
}

/// Asks the app's windows to close, without forcing it.
pub fn close(app: &CatalogApp) -> Result<(), String> {
    let exe = program(app)?;
    let still_open = || {
        format!(
            "{} did not close. Quit it, also from the tray, then press Try again. Nothing was changed.",
            app.name
        )
    };
    let name = exe.file_name().ok_or_else(still_open)?;
    let system = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    Command::new(system.join(r"System32\taskkill.exe"))
        .arg("/IM")
        .arg(name)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|_| still_open())?;
    let start = Instant::now();
    while ensure_closed(&app.name, &exe).is_err() {
        if start.elapsed() > Duration::from_secs(15) {
            return Err(still_open());
        }
        sleep(Duration::from_millis(200));
    }
    Ok(())
}

pub fn open(app: &CatalogApp) -> Result<(), String> {
    let exe = program(app)?;
    let mut command = Command::new(&exe);
    if let Some(dir) = exe.parent() {
        command.current_dir(dir);
    }
    command.spawn().map(drop).map_err(|e| {
        format!(
            "{} did not start ({e}). Install it again from Skydock.",
            app.name
        )
    })
}

pub fn remove(app: &CatalogApp) -> Result<(), String> {
    if kind(app)? == InstallKind::GrabbitZip {
        remove_grabbit()?;
    } else {
        run_uninstaller(app)?;
    }
    if let Ok(cache) = cache_dir(&app.id) {
        let _ = fs::remove_dir_all(cache);
    }
    Ok(())
}

pub fn rollback(app: &CatalogApp) -> Result<(), String> {
    let cache = cache_dir(&app.id)?;
    if per_machine(app) || !has_previous(app) {
        return Err(format!(
            "There is no previous version of {} to go back to.",
            app.name
        ));
    }
    let previous = cache.join("previous");
    let version = fs::read_to_string(previous.join("version")).map_err(|e| {
        format!(
            "The kept copy of {} cannot be read ({e}). Install it again from Skydock.",
            app.name
        )
    })?;
    // Never for all users, so there is no proof to check again.
    run_package(app, &previous.join("package"), &version, None)?;
    // The old version is the current one now. Failing here only leaves a stale copy.
    let _ = restore(&cache);
    Ok(())
}

pub fn has_previous(app: &CatalogApp) -> bool {
    let kept = !per_machine(app)
        && cache_dir(&app.id).is_ok_and(|c| c.join("previous").join("package").is_file());
    kept && matches!(installed(app), Ok(Some(i)) if !i.managed_by_system)
}

// ---------------------------------------------------------------- installing

fn kind(app: &CatalogApp) -> Result<InstallKind, String> {
    match app.platforms.get(&Platform::WindowsX64).map(|s| s.kind) {
        Some(k @ (InstallKind::Inno | InstallKind::Nsis | InstallKind::GrabbitZip)) => Ok(k),
        _ => Err(format!("{} is not made for Windows.", app.name)),
    }
}

fn per_machine(app: &CatalogApp) -> bool {
    app.platforms
        .get(&Platform::WindowsX64)
        .is_some_and(|s| s.per_machine)
}

/// The app's uninstall entry.
fn find(app: &CatalogApp) -> Result<Option<Entry>, String> {
    let key = uninstall_key(app)?;
    Ok(if per_machine(app) {
        // Only what an administrator wrote: its uninstaller is run as one.
        machine_entry(&key)
    } else {
        entry(&key)
    })
}

/// A PowerShell single-quoted string.
fn literal(text: &str) -> String {
    let mut out = String::from("'");
    for c in text.chars() {
        // PowerShell takes the curly quotes for the plain one.
        if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201a}' | '\u{201b}') {
            out.push(c);
        }
        out.push(c);
    }
    out.push('\'');
    out
}

/// Starts `program` with `/S` through Windows' administrator question, waits for
/// it and passes its exit code on.
fn elevated_script(program: &str) -> String {
    format!(
        "$ErrorActionPreference='Stop'; $p = Start-Process -FilePath {} -ArgumentList '/S' -Verb RunAs -Wait -PassThru; exit $p.ExitCode",
        literal(program)
    )
}

fn powershell() -> Command {
    let system = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let mut command = Command::new(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"));
    command
        .args(["-NoProfile", "-NonInteractive"])
        .stdin(Stdio::null())
        // PowerShell 7's module path breaks Windows PowerShell.
        .env_remove("PSModulePath")
        .creation_flags(CREATE_NO_WINDOW);
    command
}

/// Holds `program` so that others may only read it, then checks what is in it:
/// it could have been swapped before the lock.
fn lock_checked(program: &Path, proof: Option<&Proof>) -> io::Result<fs::File> {
    const FILE_SHARE_READ: u32 = 1;
    let locked = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(program)?;
    if let Some(proof) = proof {
        proof.check_file(program).map_err(io::Error::other)?;
    }
    Ok(locked)
}

/// Runs an installer or uninstaller that is for all users. An installer needs its
/// `proof`; an uninstaller sits where only an administrator can write.
fn run_elevated(program: &Path, proof: Option<&Proof>) -> io::Result<std::process::ExitStatus> {
    // Kept locked while Windows asks, which can take minutes.
    let _locked = lock_checked(program, proof)?;
    let program = program.to_str().ok_or(io::ErrorKind::InvalidInput)?;
    powershell()
        .args(["-Command", &elevated_script(program)])
        .status()
}

fn run_package(
    app: &CatalogApp,
    file: &Path,
    version: &str,
    proof: Option<&Proof>,
) -> Result<(), String> {
    let kind = kind(app)?;
    if installed(app)?.is_some_and(|i| i.managed_by_system) {
        return Err(for_all_users(&app.name));
    }
    // The download is not named `.exe`, and an installer should start in an
    // empty folder so that no stray DLL beside it gets loaded.
    let work = tempfile::tempdir().map_err(|e| {
        format!(
            "Skydock could not make a temporary folder ({e}). Free some disk space and try again."
        )
    })?;
    match kind {
        InstallKind::GrabbitZip => install_grabbit(file, work.path(), version),
        _ => {
            // Inno closes the app itself; a silent NSIS installer would kill it.
            if kind == InstallKind::Nsis {
                if let Ok(exe) = program(app) {
                    ensure_closed(&app.name, &exe)?;
                }
            }
            let setup = work.path().join("setup.exe");
            fs::copy(file, &setup).map_err(|e| {
                format!(
                    "Skydock could not copy the installer ({e}). Free some disk space and try again."
                )
            })?;
            let args: &[&str] = if kind == InstallKind::Inno {
                &[
                    "/SILENT",
                    "/SUPPRESSMSGBOXES",
                    "/CLOSEAPPLICATIONS",
                    "/NORESTART",
                ]
            } else {
                &["/S"]
            };
            let status = if per_machine(app) {
                let proof = proof.ok_or_else(|| {
                    io::Error::other("there is nothing to check the installer against")
                });
                proof.and_then(|proof| run_elevated(&setup, Some(proof)))
            } else {
                Command::new(&setup)
                    .args(args)
                    .current_dir(work.path())
                    .status()
            }
            .map_err(|e| {
                    format!("The {} installer did not start ({e}). Try again, and check that your antivirus did not block it.", app.name)
                })?;
            if !status.success() {
                let allow = if per_machine(app) {
                    " and answer Yes when Windows asks for permission"
                } else {
                    ""
                };
                return Err(format!(
                    "The {} installer stopped without finishing ({status}). Close {}{allow}, then try again.",
                    app.name, app.name
                ));
            }
            match installed(app)? {
                Some(_) => Ok(()),
                None => Err(format!(
                    "The {} installer finished, but Windows does not list the app. Try again.",
                    app.name
                )),
            }
        }
    }
}

/// Windows does not let a running program be opened for writing.
fn ensure_closed(name: &str, exe: &Path) -> Result<(), String> {
    const SHARING_VIOLATION: i32 = 32;
    match fs::OpenOptions::new().append(true).open(exe) {
        Err(e) if e.raw_os_error() == Some(SHARING_VIOLATION) => Err(format!(
            "{name} is running. Quit it, also from the tray, and try again."
        )),
        _ => Ok(()),
    }
}

fn for_all_users(name: &str) -> String {
    format!(
        "{name} was installed for all users of this PC, so Skydock cannot change it. Update or remove it in Windows Settings, under Apps."
    )
}

// ---------------------------------------------------------------- the registry

struct Entry {
    version: Option<String>,
    all_users: bool,
    uninstall: Option<String>,
    icon: Option<String>,
    location: Option<String>,
}

/// The name of the app's key under `Uninstall`.
fn uninstall_key(app: &CatalogApp) -> Result<String, String> {
    let bad = || {
        format!(
            "Skydock's app list has a bad entry for {}. Update Skydock.",
            app.name
        )
    };
    match kind(app)? {
        InstallKind::Inno => {
            let id = app
                .platforms
                .get(&Platform::WindowsX64)
                .and_then(|s| s.app_id.as_deref())
                .filter(|id| {
                    !id.is_empty()
                        && id
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"{}-_.".contains(&b))
                })
                .ok_or_else(bad)?;
            Ok(format!("{id}_is1"))
        }
        // Tauri's NSIS installer names the key after the product.
        _ => Some(app.name.clone())
            .filter(|n| !n.contains('\\') && !n.chars().any(char::is_control))
            .ok_or_else(bad),
    }
}

/// An install for all users.
fn machine_entry(key: &str) -> Option<Entry> {
    entry_in(key, false)
}

/// The current user's install first, then one for all users.
fn entry(key: &str) -> Option<Entry> {
    entry_in(key, true)
}

fn entry_in(key: &str, user: bool) -> Option<Entry> {
    let path = format!(r"{UNINSTALL}\{key}");
    let places = [
        (HKEY_CURRENT_USER, KEY_READ, false),
        (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_64KEY, true),
        (HKEY_LOCAL_MACHINE, KEY_READ | KEY_WOW64_32KEY, true),
    ];
    places
        .into_iter()
        .skip(usize::from(!user))
        .find_map(|(hive, flags, all_users)| {
            let found = RegKey::predef(hive)
                .open_subkey_with_flags(&path, flags)
                .ok()?;
            let text = |name: &str| found.get_value::<String, _>(name).ok();
            Some(Entry {
                version: text("DisplayVersion").and_then(|v| version_in(&v)),
                all_users,
                uninstall: text("UninstallString"),
                icon: text("DisplayIcon"),
                location: text("InstallLocation"),
            })
        })
}

/// The `.exe` in a registry value: `"C:\a b\x.exe"`, `C:\a b\x.exe,0`.
fn exe_in(value: &str) -> Option<PathBuf> {
    let value = value.trim();
    let path = match value.strip_prefix('"') {
        Some(rest) => rest.split_once('"')?.0,
        None => match value.rsplit_once(',') {
            Some((path, index)) if index.trim().parse::<i32>().is_ok() => path,
            _ => value,
        },
    };
    let path = PathBuf::from(path);
    let is_exe = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    (path.is_absolute() && is_exe).then_some(path)
}

fn version_in(text: &str) -> Option<String> {
    let line = text.lines().rev().find(|l| !l.trim().is_empty())?.trim();
    let word = line.split_whitespace().last()?;
    let version = word.strip_prefix('v').unwrap_or(word);
    is_version(version).then(|| version.to_string())
}

/// The program to start.
fn program(app: &CatalogApp) -> Result<PathBuf, String> {
    let missing = || {
        format!(
            "Skydock cannot find the {} program. Install it again.",
            app.name
        )
    };
    let exe = if kind(app)? == InstallKind::GrabbitZip {
        grabbit_root()?.join(r"app\Grabbit.exe")
    } else {
        let found = find(app)?.ok_or_else(missing)?;
        // Both installers point the icon at the program.
        let by_icon = found.icon.as_deref().and_then(exe_in);
        let by_folder = found
            .location
            .as_deref()
            .map(|dir| Path::new(dir.trim().trim_matches('"')).join(format!("{}.exe", app.name)));
        [by_icon, by_folder]
            .into_iter()
            .flatten()
            .find(|p| p.is_absolute() && p.is_file())
            .ok_or_else(missing)?
    };
    if exe.is_file() {
        Ok(exe)
    } else {
        Err(missing())
    }
}

fn run_uninstaller(app: &CatalogApp) -> Result<(), String> {
    let Some(found) = find(app)? else {
        return Ok(());
    };
    if found.all_users && !per_machine(app) {
        return Err(for_all_users(&app.name));
    }
    let uninstaller = found
        .uninstall
        .as_deref()
        .and_then(exe_in)
        .filter(|p| p.is_file())
        .ok_or_else(|| {
            format!(
                "The {} uninstaller is missing. Install the app again, then remove it.",
                app.name
            )
        })?;
    if let Ok(exe) = program(app) {
        ensure_closed(&app.name, &exe)?;
    }
    let args: &[&str] = if kind(app)? == InstallKind::Inno {
        &["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]
    } else {
        &["/S"]
    };
    let failed = || {
        format!(
            "{} was not removed. Close it and try again, or remove it in Windows Settings, under Apps.",
            app.name
        )
    };
    let status = if per_machine(app) {
        run_elevated(&uninstaller, None)
    } else {
        Command::new(&uninstaller).args(args).status()
    }
    .map_err(|_| failed())?;
    if !status.success() {
        return Err(failed());
    }
    // Both uninstallers hand over to a copy of themselves and return early.
    let start = Instant::now();
    while find(app)?.is_some() {
        if start.elapsed() > Duration::from_secs(120) {
            return Err(failed());
        }
        sleep(Duration::from_millis(250));
    }
    Ok(())
}

// ---------------------------------------------------------------- Grabbit

fn local_app_data() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or_else(|| {
            "Windows did not say where your app data folder is. Sign out, sign in and try again."
                .into()
        })
}

fn grabbit_root() -> Result<PathBuf, String> {
    Ok(local_app_data()?.join("Grabbit"))
}

fn grabbit_version(exe: &Path) -> Option<String> {
    let mut child = Command::new(exe)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .env("PYINSTALLER_RESET_ENVIRONMENT", "1")
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .ok()?;
    // A build that does not know --version would open its window and stay.
    let start = Instant::now();
    while child.try_wait().ok()?.is_none() {
        if start.elapsed() > Duration::from_secs(30) {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        sleep(Duration::from_millis(50));
    }
    let mut text = String::new();
    child.stdout?.take(1024).read_to_string(&mut text).ok()?;
    version_in(&text)
}

fn grabbit_closed(root: &Path) -> Result<(), String> {
    for name in ["Grabbit.exe", "grabbit-host.exe"] {
        ensure_closed("Grabbit", &root.join("app").join(name)).map_err(|_| {
            "Grabbit is running. Quit it (tray icon, Quit), close your browsers and try again."
                .to_string()
        })?;
    }
    Ok(())
}

/// The Chrome extension ids the last install allowed. The person may have added some.
fn extension_ids(origins: &str) -> Vec<&str> {
    origins
        .trim_start_matches('\u{feff}')
        .split_whitespace()
        .filter_map(|o| o.strip_prefix("chrome-extension://")?.strip_suffix('/'))
        .filter(|id| id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)))
        .collect()
}

fn install_grabbit(zip: &Path, work: &Path, version: &str) -> Result<(), String> {
    let root = grabbit_root()?;
    grabbit_closed(&root)?;
    // Read before the script replaces the folder that holds it.
    let origins = fs::read_to_string(root.join(r"app\allowed-origins.txt")).unwrap_or_default();
    let ids = extension_ids(&origins);

    fs::File::open(zip)
        .map_err(|e| e.to_string())
        .and_then(|f| unzip(f, work))
        .map_err(|e| {
            format!("Grabbit's download could not be unpacked ({e}). Free some disk space and try again.")
        })?;
    // The signed checksum list does not say which release it is from.
    if grabbit_version(&work.join(r"app\Grabbit.exe")).as_deref() != Some(version) {
        return Err(format!(
            "The Grabbit download does not hold version {version}. Try again later."
        ));
    }
    let script = work.join("install_windows.ps1");
    if !script.is_file() {
        return Err(
            "Grabbit's download has no installer in it. Check for updates again later.".into(),
        );
    }

    let system = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let mut command = Command::new(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"));
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&script)
        .current_dir(work)
        .stdin(Stdio::null())
        // PowerShell 7's module path breaks Windows PowerShell.
        .env_remove("PSModulePath")
        .creation_flags(CREATE_NO_WINDOW);
    if !ids.is_empty() {
        command.arg("-ExtensionId").arg(ids.join(","));
    }
    let output = command.output().map_err(|e| {
        format!("Windows PowerShell did not start ({e}). Grabbit needs it to install.")
    })?;
    if !output.status.success() {
        let said = String::from_utf8_lossy(&output.stderr);
        let first = said.lines().map(str::trim).find(|l| !l.is_empty());
        return Err(format!(
            "Grabbit's installer stopped: {}. Quit Grabbit and try again.",
            first.unwrap_or("no reason given").trim_end_matches('.')
        ));
    }
    Ok(())
}

/// Removes the program. Downloads, the job list, settings and `tools` stay.
fn remove_grabbit() -> Result<(), String> {
    let root = grabbit_root()?;
    grabbit_closed(&root)?;
    for folder in ["app", "chrome-extension", "extension", "native"] {
        match fs::remove_dir_all(root.join(folder)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => {
                return Err(format!(
                "Grabbit was not fully removed ({e}). Quit it, close your browsers and try again."
            ))
            }
            _ => {}
        }
    }
    if let Some(data) = std::env::var_os("APPDATA") {
        let _ = fs::remove_file(
            PathBuf::from(data).join(r"Microsoft\Windows\Start Menu\Programs\Grabbit.lnk"),
        );
    }
    let ours = format!(r"{}\native\", root.display()).to_lowercase();
    let user = RegKey::predef(HKEY_CURRENT_USER);
    for browser in BROWSERS {
        let path = format!(r"Software\{browser}\{NATIVE_HOST}");
        // Leave a registration that points somewhere else, such as a checkout.
        let points_here = user
            .open_subkey(&path)
            .and_then(|k| k.get_value::<String, _>(""))
            .is_ok_and(|v| v.to_lowercase().starts_with(&ours));
        if points_here {
            let _ = user.delete_subkey(&path);
        }
    }
    Ok(())
}

/// A zip entry's name as a relative path that stays inside the target folder.
fn entry_path(name: &str) -> Option<PathBuf> {
    // Windows PowerShell's Compress-Archive writes backslashes.
    let name = name.replace('\\', "/");
    let name = name.strip_suffix('/').unwrap_or(&name);
    let mut path = PathBuf::new();
    for part in name.split('/') {
        let stem = part
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end()
            .to_ascii_uppercase();
        let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.as_bytes()[3].is_ascii_digit());
        if part.is_empty()
            // Also refuses "." and "..".
            || part.ends_with(['.', ' '])
            || part.chars().any(|c| c.is_control() || "<>:\"|?*".contains(c))
            || device
        {
            return None;
        }
        path.push(part);
    }
    Some(path)
}

/// Unpacks into an empty folder. Links are not created; their text becomes a file.
fn unzip(zip: impl Read + Seek, into: &Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(zip).map_err(|e| e.to_string())?;
    if archive.len() > MAX_ENTRIES {
        return Err("too many files".into());
    }
    let mut left = MAX_UNPACKED;
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).map_err(|e| e.to_string())?;
        let Some(path) = entry_path(file.name()) else {
            return Err(format!("unsafe file name {:?}", file.name()));
        };
        let target = into.join(path);
        if file.name().ends_with(['/', '\\']) {
            fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut out = fs::File::create_new(&target).map_err(|e| e.to_string())?;
        // Count what comes out, not what the zip claims.
        let written =
            io::copy(&mut (&mut file).take(left + 1), &mut out).map_err(|e| e.to_string())?;
        left = left.checked_sub(written).ok_or("too large")?;
    }
    Ok(())
}

// ---------------------------------------------------------------- kept copies

fn cache_dir(id: &str) -> Result<PathBuf, String> {
    let safe = !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !safe {
        return Err("Skydock's app list has a bad app id. Update Skydock.".into());
    }
    Ok(local_app_data()?
        .join(r"space.vortexmc.orbit\installers")
        .join(id))
}

fn remove_folder(path: &Path) -> io::Result<()> {
    match fs::remove_dir_all(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Keeps `file` as `current`. What was current becomes `previous`, but only if
/// it really is the version that was installed until now: apps update themselves.
fn remember(cache: &Path, file: &Path, version: &str, old: Option<&str>) -> io::Result<()> {
    let [next, current, previous] = ["next", "current", "previous"].map(|n| cache.join(n));
    remove_folder(&next)?;
    fs::create_dir_all(&next)?;
    fs::copy(file, next.join("package"))?;
    fs::write(next.join("version"), version)?;

    let kept = fs::read_to_string(current.join("version")).ok();
    let reinstall = old == Some(version);
    if !reinstall {
        remove_folder(&previous)?;
        if old.is_some() && kept.as_deref() == old {
            fs::rename(&current, &previous)?;
        }
    }
    remove_folder(&current)?;
    fs::rename(&next, &current)
}

/// After a rollback, `previous` is the current version.
fn restore(cache: &Path) -> io::Result<()> {
    remove_folder(&cache.join("current"))?;
    fs::rename(cache.join("previous"), cache.join("current"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use orbit_core::catalog::Catalog;
    use sha2::{Digest, Sha256};
    use std::io::{Cursor, Write};

    fn app(id: &str) -> CatalogApp {
        Catalog::builtin().app(id).unwrap().clone()
    }

    #[test]
    fn registry_values_become_programs() {
        let exe = Some(PathBuf::from(r"C:\a b\x.exe"));
        assert_eq!(exe_in(r#""C:\a b\x.exe""#), exe);
        assert_eq!(exe_in(r#""C:\a b\x.exe",0"#), exe);
        assert_eq!(exe_in(r#""C:\a b\x.exe" /S"#), exe);
        assert_eq!(exe_in(r"C:\a b\x.exe,0"), exe);
        assert_eq!(exe_in("x.exe"), None);
        assert_eq!(exe_in(r"C:\x.bat"), None);
        assert_eq!(exe_in(r#""C:\x.exe"#), None);
    }

    #[test]
    fn versions() {
        assert_eq!(version_in("1.6.9\r\n").as_deref(), Some("1.6.9"));
        assert_eq!(version_in("Grabbit v1.6.9").as_deref(), Some("1.6.9"));
        assert_eq!(version_in("usage: x"), None);
        assert_eq!(version_in(""), None);
    }

    #[test]
    fn uninstall_keys() {
        assert_eq!(
            uninstall_key(&app("vortexmc")).unwrap(),
            "{6B0A4C1E-3F4D-4E57-9A52-7C1D8E2B90A4}_is1"
        );
        assert_eq!(uninstall_key(&app("cueform")).unwrap(), "Cueform");
        let mut bad = app("cueform");
        bad.name = r"..\Run".into();
        assert!(uninstall_key(&bad).is_err());
        assert!(uninstall_key(&app("ledger")).is_err());
    }

    #[test]
    fn only_lastgig_needs_an_administrator() {
        assert!(per_machine(&app("lastgig")));
        assert!(!per_machine(&app("boxcar")));
        assert!(!per_machine(&app("cueform")));
        assert_eq!(uninstall_key(&app("lastgig")).unwrap(), "Lastgig");
        let script = elevated_script(r"C:\Users\O'Neil\setup.exe");
        assert!(script
            .contains(r"-FilePath 'C:\Users\O''Neil\setup.exe' -ArgumentList '/S' -Verb RunAs"));
    }

    #[test]
    fn only_real_extension_ids_are_passed_on() {
        let id = "pfjkjiofebbihjobolidpbeombgkfgpn";
        let text = format!(
            "\u{feff}chrome-extension://{id}/ grabbit@grabbit.local chrome-extension://-x/"
        );
        assert_eq!(extension_ids(&text), [id]);
    }

    #[test]
    fn zip_names_stay_inside() {
        assert_eq!(
            entry_path(r"app\Grabbit.exe"),
            Some(["app", "Grabbit.exe"].iter().collect())
        );
        assert_eq!(entry_path("app/"), Some(PathBuf::from("app")));
        for bad in [
            "../x",
            r"a\..\..\x",
            "/x",
            r"\\server\x",
            "C:/x",
            "a/./b",
            "a//b",
            "x.",
            "NUL.txt",
            "com1",
            "a:stream",
            "",
        ] {
            assert_eq!(entry_path(bad), None, "{bad}");
        }
    }

    fn zipped(names: &[&str]) -> Cursor<Vec<u8>> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for name in names {
            zip.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"hi").unwrap();
        }
        let mut done = zip.finish().unwrap();
        done.set_position(0);
        done
    }

    #[test]
    fn unzip_refuses_to_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let into = dir.path().join("in");
        unzip(zipped(&["app/a.txt"]), &into).unwrap();
        assert_eq!(fs::read(into.join("app/a.txt")).unwrap(), b"hi");
        assert!(unzip(zipped(&["../out.txt"]), &into).is_err());
        assert!(!dir.path().join("out.txt").exists());
    }

    #[test]
    fn kept_copies_follow_installs_and_rollback() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache");
        let file = dir.path().join("f");
        let version = |name: &str| fs::read_to_string(cache.join(name).join("version")).ok();
        let keep = |new: &str, old: Option<&str>| {
            fs::write(&file, new).unwrap();
            remember(&cache, &file, new, old).unwrap();
        };
        keep("1.0", None);
        assert_eq!(version("previous"), None);
        keep("1.1", Some("1.0"));
        keep("1.1", Some("1.1"));
        assert_eq!(version("previous").as_deref(), Some("1.0"));
        restore(&cache).unwrap();
        assert_eq!(version("current").as_deref(), Some("1.0"));
        assert_eq!(version("previous"), None);
        // The app updated itself to 1.5, so the kept 1.0 is not what came before.
        keep("1.6", Some("1.5"));
        assert_eq!(version("previous"), None);
    }

    // Touches the real registry: for the CI Windows machine.
    #[test]
    fn reads_the_current_users_uninstall_key() {
        let key = format!("orbit-test-{}", std::process::id());
        let path = format!(r"{UNINSTALL}\{key}");
        let user = RegKey::predef(HKEY_CURRENT_USER);
        let (made, _) = user.create_subkey(&path).unwrap();
        made.set_value("DisplayVersion", &"2.3.4").unwrap();
        let found = entry(&key);
        user.delete_subkey(&path).unwrap();
        let found = found.unwrap();
        assert_eq!(found.version.as_deref(), Some("2.3.4"));
        assert!(!found.all_users);
        assert!(entry(&key).is_none());
    }

    fn sha256_of(file: &Path) -> String {
        let digest = Sha256::digest(fs::read(file).unwrap());
        digest.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn only_the_proven_installer_is_run_and_it_stays_locked() {
        let dir = tempfile::tempdir().unwrap();
        let setup = dir.path().join("setup.exe");
        fs::write(&setup, b"genuine").unwrap();
        let proof = Proof::new(Some(&sha256_of(&setup)), None, None).unwrap();
        fs::write(&setup, b"swapped").unwrap();
        assert!(lock_checked(&setup, Some(&proof)).is_err());

        fs::write(&setup, b"genuine").unwrap();
        let locked = lock_checked(&setup, Some(&proof)).unwrap();
        assert!(fs::write(&setup, b"swapped").is_err());
        assert!(fs::remove_file(&setup).is_err());
        drop(locked);
    }

    /// Installs and removes a real release. On a throwaway Windows machine:
    /// set `ORBIT_TEST_APP`, `ORBIT_TEST_FILE` and `ORBIT_TEST_VERSION`, then
    /// `cargo test -p orbit real_install -- --ignored`.
    #[test]
    #[ignore = "installs software: CI Windows machine only"]
    fn real_install_open_rollback_remove() {
        let var = |name: &str| std::env::var(name).unwrap();
        let app = app(&var("ORBIT_TEST_APP"));
        let file = PathBuf::from(var("ORBIT_TEST_FILE"));
        let version = var("ORBIT_TEST_VERSION");
        let digest = sha256_of(&file);
        let proof = Proof::new(Some(&digest), None, None).unwrap();
        install(&app, &file, &version, &proof, true).unwrap();
        let found = installed(&app).unwrap().unwrap();
        assert_eq!(found.version.as_deref(), Some(version.as_str()));
        program(&app).unwrap();
        assert!(!has_previous(&app));
        remove(&app).unwrap();
        assert!(installed(&app).unwrap().is_none());
    }
}
