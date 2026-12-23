# Orbit

Orbit installs, opens and updates PABLO's apps on Linux, Windows and Android.

| App | Linux | Windows | Android |
|---|---|---|---|
| VortexMC | yes | yes | |
| Ledger | | | yes |
| Cueform, VidSize, Grabbit | yes | yes | yes |
| Lastgig | yes | yes | yes |
| Boxcar (waits for its first release) | yes | yes | not yet (see PLAN.md) |

It is being built. The window shows the interface with example data, and nothing is downloaded or installed yet. The plan is in [PLAN.md](PLAN.md).

## Run it

You need Node 22, a stable Rust toolchain and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
npm install
npm run dev
```

The interface is plain HTML, CSS and JavaScript in `ui/`. To see it in a browser, serve that folder, for example with `python3 -m http.server -d ui`.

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
