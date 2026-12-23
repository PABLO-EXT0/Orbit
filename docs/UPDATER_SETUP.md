# Orbit releases and signing

Copied from VidSize's setup. The rule: nothing reaches the update feed before PABLO approves the `release` deployment.

## Run a release

**Actions → Orbit Build & Release → Run workflow.** Nothing starts it on its own.

| `publish` | What happens |
|---|---|
| off (default) | Trial run: builds AppImage, deb, Windows setup and Android APK, all unsigned. Nothing is published and no secret is used. The files are on the run page. |
| on (branch `main`) | The same builds, then `publish` waits for **Review deployments → Approve and deploy**. |

The version is one more than what the feed serves, or `0.1.0` when there is no feed yet.

After approval, `publish`:

1. Signs the APK and checks its package name (`space.vortexmc.orbit`) and version. It prints the signing certificate but does not compare it yet (see TODO below).
2. Signs the AppImage, setup, APK and `catalog.json` with the updater key, and stops if that key is not the one in `tauri.conf.json`.
3. Creates the release `orbit-v<version>` (marked latest).
4. Creates or updates the prerelease `orbit-channel` with `latest.json`, `catalog.json` and `catalog.json.sig`.
5. Checks that both feed addresses serve the new version.

A newer catalog reaches installed copies only if its `serial` is higher, so raise it when you change `backend/catalog.json`.

## GitHub settings the workflow relies on

These are set on GitHub, not in the repository. Without them there is no approval gate.

Environment `release` (**Settings → Environments**):

- Required reviewer: `PABLO-EXT0`.
- Deployment branches: `main` only.
- "Allow administrators to bypass configured protection rules": off.

Environment secrets (on `release`, not repository-wide):

| Secret | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | The updater private key file's contents |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password |
| `ANDROID_KEYSTORE_BASE64` | The keystore, base64 on one line |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias |
| `ANDROID_KEY_PASSWORD` | Key password |

Never commit a private key or keystore. Keep a backup of both outside GitHub: without the updater key, installed copies cannot take updates, and without the keystore Android will not update the app.

The public key is in `src-tauri/tauri.conf.json` under `plugins.updater` and again in `release.yml` (`UPDATER_PUBKEY`). Change both together.

## If publish fails half way

If `orbit-v<version>` was created but `orbit-channel` was not updated, delete that release **and its tag**, then start a new run. A new run would otherwise pick the same version and stop because it exists.

If a run stops with "orbit-channel exists but has no latest.json", an upload failed after the old file was removed. Upload `latest.json` from the newest good `orbit-v<version>` release to `orbit-channel` again. If there is no good release yet, delete the `orbit-channel` release and its tag. Do not work around the check: the version would start again at `0.1.0`.

## TODO: pin the APK certificate

The certificate of Orbit's Android keystore is not recorded anywhere in the repository, so `publish` cannot yet tell a wrong keystore from the right one. After the keystore exists, take its SHA-256 (`keytool -list -v -keystore <file>`, or the `apksigner verify --print-certs` lines in a publish log), and make `release.yml` compare against it and stop on a difference.

## Check the workflow locally

```bash
actionlint .github/workflows/release.yml
```
