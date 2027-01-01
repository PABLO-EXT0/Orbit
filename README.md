# Skydock

Skydock (called Orbit until 0.1.20) installs, opens and updates PABLO's apps on Linux, Windows and Android.

| App | Linux | Windows | Android |
|---|---|---|---|
| VortexMC | yes | yes | |
| Ledger | | | yes |
| Cueform, VidSize, Grabbit | yes | yes | yes |
| Lastgig, Boxcar | yes | yes | yes |
| Sleeve | | | yes |
| Underpass | yes | | yes |
| Backseat | yes | | yes |
| YardShift | yes | yes | yes |
| Spool | yes | yes | yes |

Download it from the [latest release](https://github.com/PABLO-EXT0/Orbit/releases/latest). The plan is in [PLAN.md](PLAN.md). The repository, app id, file names and internal names still say
Orbit, because installed copies depend on them.

## Run it

You need Node 22, a stable Rust toolchain and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
npm install
npm run dev
```

The interface is plain HTML, CSS and JavaScript in `ui/`. `ui/scene/` draws the islands with three.js, the same world as vortexmc.space. To see it in a browser, serve that folder, for example with `python3 -m http.server -d ui`.

## Check it

```bash
npm test
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Android is built by the checks on GitHub.

## Layout

| Folder | What is in it |
|---|---|
| `ui/` | The interface |
| `src-tauri/` | The app |
| `crates/orbit-core/` | Catalog, feeds, verification and downloads, with no Tauri |
| `crates/orbit-android/` | The Android plugin |
| `backend/` | The app list and real feed samples |
| `mockup/` | The design reference |
| `tools/` | Checks the live feeds against the app list |
| `scripts/` | What the release workflow runs, and its tests |
| `docs/` | [Releasing and update feeds](docs/RELEASE.md) |

## Uninstall

Windows: Settings > Apps > Installed apps > Skydock > Uninstall. Apps you installed through Skydock stay, and are
uninstalled the same way.

## Code signing policy

Windows releases are not signed yet. This project is applying to SignPath Foundation. Once accepted: free code
signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

Author, reviewer and approver: [PABLO-EXT0](https://github.com/PABLO-EXT0)

## Privacy

Skydock has no telemetry, no analytics and no account. It connects to GitHub to read the list of apps and their
versions, and to download the ones you install or update. Updating apps by itself is off unless you turn it on.

## License

GPL-3.0-only, see [LICENSE](LICENSE).
