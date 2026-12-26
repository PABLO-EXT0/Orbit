# Orbit: build plan

Orbit installs, opens and updates PABLO's apps on Linux, Windows and Android. Design: **Orbit** (picked 2026-12-23).
This file is the source of truth for the build. The working mockup is in `mockup/` (`app.html` is the app alone, `index.html` shows PC and phone together). The app list is `backend/catalog.json`, real feed files are in `backend/samples/`.

## Standing rules
- PABLO approves the plan before any agent starts. Every agent is fresh, used once, with its model set explicitly. Sonnet writes code, Haiku runs commands and checks.
- The other apps' repositories are read-only here. VortexMC is changed from another account.
- No sound. Show the size before a download. Never put a private key in the repository.
- Nothing is published until PABLO approves the release run on GitHub.

## Choices made (easy to change before the first release, except the Android id)
| What | Choice | Why |
|---|---|---|
| Name | Orbit | Decided with PABLO 2026-12-23 |
| Framework | Tauri 2, Rust core | Same as Cueform and VidSize, so their updater and signing workflow can be copied |
| Interface | The mockup's plain JS and CSS, no framework or bundler | Already works and is small |
| Android id | `space.vortexmc.orbit` | Permanent after the first release: a new id means a new app |
| Orbit's own updates | Tauri updater on PC, APK on Android, `orbit-channel` release | Same as VidSize |
| Repository | Public | The feed must be readable without signing in |

## Screens
| Screen | What it does |
|---|---|
| Map (home) | Orbit's golden planet in the middle and each app at its own place around it (ui/map.js). Apps not installed or not made for this device are pale. A gold label means an update. Filters by category, search, and a pause for the motion. Click a planet for its page; wind the ring round Orbit to check for updates. |
| App page | Install, Update, Open, Remove, installed and newest version, size, notes for the last five versions, one picture |
| Updates | What is out, what changed, Update one or all, recent installs |
| Settings | Daily check, ask above 100 MB, Wi-Fi only (phone), keep the previous version (PC), update on its own, one notification, Check now, Orbit's version |

States of an app: `none` (not made for this device), `absent`, `update`, `ok`, `busy`, `fail`, plus `unknown` (installed, version not recognised: offer Update). A failed job says what happened and what to do, and leaves the installed app as it was. No internet: installed apps still open, the time of the last check is shown.

## Code layout
```
ui/                    from mockup/: core.js, orbit.js, *.css, img, fonts; data.js becomes api.js (Tauri) + demo.js (browser)
crates/orbit-core/       no Tauri, all unit tested: catalog, feeds, verify, download, notes, state
crates/orbit-android/    Tauri plugin, Kotlin: installed packages, install, open, remove
src-tauri/             commands, jobs, schedule, tray-free window, platform/linux.rs, platform/windows.rs, self_update.rs
tools/check_feeds.py   checks every live feed against the catalog; runs daily in CI
```

### Between the interface and Rust
Commands: `snapshot()`, `check()`, `running()`, `install(id, close)`, `update_all(close)`, `cancel(id)`, `ask_again(id)` and `stop_asking(id)` (phone, while Android asks), `open(id)`, `remove(id)`, `rollback(id)` (PC), `set_setting(key, value)`, `notes(id)`, `update_self()`.
Events: `state` (whole snapshot, after a change), `progress {id, step, done, total}` (at most 10 a second). Orbit's own update uses the id `orbit`.

### An update, step by step
Download, check, close (only if the app is open), install, open it again. On a PC the interface asks `running()` first, and an open app is only closed after the person says yes (`close`); it is asked to close (SIGTERM on Linux, `taskkill` without `/F` on Windows), never forced, and if it stays open nothing is changed. An update Orbit starts on its own leaves an open app for another day. Android's installer closes the app itself. On Hyprland an app that had a window comes back on the same workspace without taking the person there (a temporary window rule, `platform/hyprland.rs`); one that was only in the tray comes back in the tray if it can (Grabbit), and otherwise stays closed and Orbit says so. Orbit's own restart keeps its place the same way. Elsewhere an app that was open is simply opened again. Orbit's own update shows the same steps over the whole window, ends by restarting, gives up after a minute without data, and can be stopped while it downloads.
Snapshot: `{device, online, checked_at, orbit_version, settings, apps:[{id, status, installed, newest, size, releases:[{version, date, notes[]}], error, note, remove_note, system, has_previous}], log:[{id, version, at}], orbit_update}`.
The interface never receives a path or a URL to run, and never sends one: only app ids from the catalog.

## Backend

### Feeds: four kinds, one result
Each reader returns `{version, date, notes[], file: {url, size, sha256?, signature?}}`.

| App | Feed | Proof the file is genuine |
|---|---|---|
| VortexMC | `update.json` + `.sig` | Ed25519 signature on the feed, sha256 of the file |
| Cueform, VidSize | Tauri `latest.json` in `*-channel` | minisign signature per file. Cueform's Android signature is empty today, so use sha256 and the certificate |
| Grabbit | newest release + `SHA256SUMS` + `.sig` | RSA signature on the list, sha256 of the file |
| Ledger | `latest.json` | sha256 only, plus the certificate |
| Lastgig, Boxcar | Tauri `latest.json` on the locked `feed` branch | minisign signature per file, on Android also sha256 and the certificate |
| Sleeve | The same, Android only | minisign signature, sha256 and the certificate |
| Underpass | The same, Linux and Android | minisign signature per file, on Android also sha256 and the certificate |
| Sweep | The same, Linux and Android | minisign signature per file, on Android also sha256 and the certificate |
| Backseat | The same, Linux and Android | minisign signature per file, on Android also sha256 and the certificate |

- The one address outside releases is `https://raw.githubusercontent.com/<the app's repo>/refs/heads/feed/latest.json`, for Tauri feeds only, without redirects. Files always come from the repository's releases.
- A missing feed branch means "Not released yet": no error and no retry, the Install button stays off. Once a release has been seen, a missing feed is an error again.
- On Android every APK must also have the package name and the signing certificate pinned in the catalog. That covers the weak spots above.
- Refuse: a lower version than the newest seen, an unknown platform, a URL outside the app's own GitHub repository (redirects to GitHub's file hosts are allowed), files above 600 MB, a bad or missing proof.
- Cueform, VidSize and Ledger feeds have no size: read `Content-Length` from a GET closed before the body. HEAD returned 401 after the redirect in our test.
- GitHub's API allows 60 calls an hour without signing in. Use it only for history and Grabbit, with ETag. Filter tags with the catalog's pattern and sort by version number: list order is not version order, and `*-channel` or `cueform-legacy-*` are not versions.
- Check at start if the last check is over 24 hours old, then daily; after an error wait 15 minutes. All feeds in parallel, one failure does not hide the others.

### Release notes
Only VortexMC writes notes for people. The others list commits or pull request titles, so clean them: drop merges, hashes, `ci:`, `test:`, `chore:`, "by @..." and links, strip `feat:` and `fix:`, keep eight lines. If nothing is left, say "Small fixes." Later, each app can publish a short `notes.json`; that is a change in each app's repository and needs PABLO's yes.

### Catalog
Built into Orbit, and also published signed as `catalog.json` in `orbit-channel`. A valid one with a higher `serial` replaces the built-in one, so the file sender and the quota watcher can appear without a new Orbit. A new app without its own artwork gets a plain planet in its colour.

### Downloads
To `<data>/downloads/<sha or version>.part`, resumed with Range + If-Range, one at a time. Check free space first (twice the size). Verify before anything is installed, delete the file afterwards. Cancel leaves the installed app untouched.

### Linux
| App | Install | Installed version |
|---|---|---|
| VortexMC | `~/.local/bin/VortexMC.AppImage`, link `vortexmc`, menu entry and icon as in its `install.sh` | sha256 looked up in GitHub's file digests: the AppImages carry no version |
| Cueform, VidSize | `~/.local/share/orbit/apps/<id>/`, menu entry | same |
| Grabbit | unpack to a temp folder, run its `scripts/install.sh` | `grabbit --version` |

- Replace by copy to `<name>.update`, chmod 755, fsync, rename. Keep the old file as `<name>.previous` when the setting is on.
- Never use sudo. If VortexMC's system libraries are missing, show the command to copy.
- Copies installed as `.deb` or Flatpak can be opened, with "Updated by your system" instead of Update.
- Grabbit must be closed first, and its browser extension ids must survive the install.
- The apps' own updaters keep working: after a start, Orbit reads the version again instead of trusting its own record.

### Windows
- VortexMC (Inno): `/SILENT /SUPPRESSMSGBOXES /CLOSEAPPLICATIONS /NORESTART`. Cueform, VidSize (NSIS): `/S`. Version from the uninstall key, HKCU then HKLM.
- Grabbit: unzip, run `install_windows.ps1`, which stops if Grabbit is open.
- To confirm on the CI Windows machine: the NSIS uninstall key and the silent flags.
- Lastgig's installer is for all users (`per_machine` in the catalog). Orbit starts it and its uninstaller through Windows' administrator question, reads only the `HKLM` uninstall key, keeps no copy to roll back to (it would be run as administrator from a folder any program can write), and never updates it on its own. To try on a real Windows PC: install, update, remove, and answering No.
- Removing Lastgig on Linux deletes the AppImage but not its helper service (it lifts every pause while the app is gone). The catalog's `remove_note` says so; the snapshot carries it as `remove_note`.

### Android
- Permissions also include `ACCESS_NETWORK_STATE` (Wi-Fi only) and `POST_NOTIFICATIONS` (the update notification).
- `PackageInstaller` sessions with `REQUEST_INSTALL_PACKAGES` and `<queries>` for the catalog's packages. Grabbit's `InstallReceiver.kt` is a working example. A new app from the remote catalog that is missing from `<queries>` can be installed but its state cannot be read, so new Android apps need a Orbit update.
- Before committing a session, compare package name, version code and certificate with the catalog and the installed app. A different certificate means "Remove the old copy first", with the warning that its data goes too.
- Android asks for each install. Later updates may go through without asking; check the exact rule when building. Do not claim update ownership, so the apps' own updaters keep working.
- Android's new developer verification started in four countries in September 2026 and goes global from 2027: https://developer.android.com/developer-verification/guides . It concerns all of PABLO's apps, not only Orbit.

- Boxcar's Android certificate was pinned after its first release (0.1.0): taken from the released APK with `apksigner` and matched with the publish job's log.
- Orbit 0.1.0 cannot read a catalog with the feed-branch addresses: it rejects the whole file and keeps its built-in five apps. It gets Lastgig and Boxcar by updating Orbit.

### Orbit's own updates
The same four checks as any app. PC: Tauri updater. Android: the same install path as the others.

## Tasks
Status: approved by PABLO 2026-12-23. The repository, `release` environment and signing keys are being made from PABLO's laptop. Firm limit from PABLO: nothing reaches the updater feed before PABLO approves "Review deployments".

| # | Task | Model | Risk | Files | After | Done when |
|---|---|---|---|---|---|---|
| 1 | Scaffold: workspace, empty modules, window, PR checks for three systems | Sonnet | high | everything new | repo | Window shows Orbit in demo mode; checks build all three |
| 2 | Catalog, feeds, notes | Sonnet | normal | `orbit-core/{catalog,feeds,notes}` | 1 | Tests pass on `backend/samples`; agrees with `check_feeds.py` live |
| 3 | Verify and download | Sonnet | high | `orbit-core/{verify,download}` | 1 | Good files pass; changed byte, wrong key, cut download, redirect elsewhere all fail in tests |
| 4 | Interface on real data | Sonnet | normal | `ui/` | 1 | Every state shown from a demo snapshot at 360, 390, 900, 1180 and 1600 px; keyboard and reduced motion work |
| 5 | Linux install | Sonnet | high | `platform/linux.rs` | 2, 3 | Installs, updates, rolls back and removes all four PC apps in a temp home |
| 6 | Windows install | Sonnet | high | `platform/windows.rs` | 2, 3 | Same, on the CI Windows machine |
| 7 | Android install | Sonnet | high | `orbit-android/` | 2, 3 | Installs and updates Ledger on a CI emulator; a wrong certificate is refused |
| 8 | Commands, jobs, schedule, settings, self update | Sonnet | normal | `src-tauri/src/*` | 4 to 7 | The mockup's whole flow works in the real window on Linux |
| 9 | Release workflow and signing, copied from VidSize | Sonnet | high | `.github/`, `docs/` | 1 | A trial run builds everything and publishes nothing |
| 10 | Run all tests and feeds | Haiku | normal | none | 8, 9 | Short pass or fail report |
| 11 | Independent review, then fixes by a new agent | Sonnet | high | none | 10 | No open serious finding |
| 12 | First release, 0.1.0 | Haiku | high | none | 11 | PABLO approved the run; feed serves it; the released files install |

Task 1 is done in `orbit-scaffold.bundle`, but its three-system checks have never run.

Batches: 1, then 2 + 3 + 4 + 9, then 5 + 6 + 7, then 8, then 10, 11, 12.

## Needed from PABLO
1. Approve "Review deployments" for each release.
2. A try on a real phone and a real Windows PC after the first trial build.

## Known limits of the mockup
Installed versions and progress are examples. Cueform's picture is from 12-22 and its Tape page has changed since. Ledger's picture is drawn, because no 2.0 screenshots exist. Speed on a real phone has not been measured.
