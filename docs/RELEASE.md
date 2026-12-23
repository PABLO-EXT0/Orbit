# Releasing

The rule: nothing reaches the update feed before PABLO approves the `release`
deployment.

Run **Actions, Orbit Build & Release, Run workflow** on `main`. Ordinary pushes
and tags never start it.

- `publish` unticked: builds AppImage, deb, Windows setup and Android APK, all
  unsigned. No secret is used and nothing is published.
- `publish` ticked: after the builds, the `publish` job stops at **Review
  deployments**. Nothing is signed or published until you approve it.

The version is one more than the newest of what is served and the `orbit-v*`
tags. To start a new minor or major version, raise the number in
`src-tauri/tauri.conf.json`. "Served" means the `feed` branch, or `orbit-channel`
while that branch does not exist yet (so the first run after 0.1.0 makes 0.1.1).

After approval, `publish`:

1. Checks the GitHub settings below, that `main` has not moved, and that neither
   feed already serves this version or a newer one.
2. Signs the APK and stops unless its certificate, package name and version are
   the expected ones.
3. Signs the AppImage, setup, APK and `catalog.json` with the updater key, and
   stops if that key is not the one in `tauri.conf.json`.
4. Creates the release `orbit-v<version>` (marked latest).
5. Commits `latest.json`, `catalog.json` and `catalog.json.sig` to the `feed`
   branch.
6. Uploads the same three files to the prerelease `orbit-channel`.
7. Checks what both serve.

A newer catalog reaches installed copies only if its `serial` is higher, so
raise it when you change `backend/catalog.json`.

## The two feeds

| Read by | Address |
|---|---|
| Orbit 0.1.1 and later | `https://raw.githubusercontent.com/PABLO-EXT0/Orbit/refs/heads/feed/` |
| Orbit 0.1.0 | the release `orbit-channel` |

GitHub caches the raw addresses for about 5 minutes. Signature checks are the
same on both: the catalog and every installer are signed with the updater key.

`orbit-channel` is there so that installed 0.1.0 copies can update. It is **not
locked**: anyone with write access can change its files without approval, which
for 0.1.0 means what it meant before (a bogus update fails verification). 0.1.0
keeps reading it until it has updated, so keep the workflow updating it. 0.1.0
rejects a catalog with feed-branch addresses and keeps its built-in apps.

### Before you approve

- **Check the commit.** Anyone, or anything, with write access to `main` can
  change the workflow itself, and the approved job runs what the commit says,
  with the signing secrets. On the run's page, open the commit and read what
  changed since the last release, `.github/` and `scripts/` above all.
- **The approval is not tied to a person at a screen.** Any token or `gh` login
  of the required reviewer can approve the deployment through the API. Keep such
  tokens and logins away from AI agents and automated tools.

## GitHub settings it relies on

### Environment `release`

Required reviewer `PABLO-EXT0`, admin bypass off, deployment branch `main` only
(under "Selected branches and tags", one branch rule named `main`). Leave
"Prevent self-review" off if the person who starts the run is the only reviewer.

The environment (**never** the repository) holds these secrets:
`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
`ANDROID_KEYSTORE_BASE64` (the keystore, base64 on one line),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`,
`FEED_DEPLOY_KEY`.

Never commit a private key or keystore. Keep a backup of both outside GitHub:
without the updater key, installed copies cannot take updates, and without the
keystore Android will not update the app.

The updater public key is in `src-tauri/tauri.conf.json` under `plugins.updater`
and in `release.yml` (`UPDATER_PUBKEY`). Change both together.

The APK certificate is pinned in `release.yml` (`ANDROID_CERT_SHA256`):
`56f8f2917ab466a58a53b86fff0326fa06949be46403f29dffbc3aca731639ec`, taken from
the released `orbit-v0.1.0` APK and matching that run's publish log.

### The `feed` branch, once

Do this after the environment exists, and before the first release. Run it
yourself in a bash terminal (on Windows, Git Bash) with `gh` signed in as the
repository owner. Do the steps in this order.

**1. Check that nobody has made the branch already.** This must print nothing:

```sh
git ls-remote https://github.com/PABLO-EXT0/Orbit.git refs/heads/feed
```

If it prints a line, see what is on the branch, then delete it:
`gh api -X DELETE repos/PABLO-EXT0/Orbit/git/refs/heads/feed`.

**2. Lock the branch.** Only a deploy key gets through:

```sh
gh api --method POST repos/PABLO-EXT0/Orbit/rulesets --input - <<'JSON'
{
  "name": "update feed",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [{ "actor_type": "DeployKey", "actor_id": null, "bypass_mode": "always" }],
  "conditions": { "ref_name": { "include": ["refs/heads/feed"], "exclude": [] } },
  "rules": [
    { "type": "creation" },
    { "type": "update", "parameters": { "update_allows_fetch_and_merge": false } },
    { "type": "deletion" },
    { "type": "non_fast_forward" }
  ]
}
JSON
```

On the web instead: **Settings, Rules, Rulesets, New ruleset, New branch
ruleset**. Name it `update feed`, set **Enforcement status** to **Active**,
under **Bypass list** choose **Add bypass, Deploy keys**, under **Target
branches** choose **Add target, Include by pattern** and type `feed`, tick
**Restrict creations**, **Restrict updates**, **Restrict deletions** and **Block
force pushes**, then **Create**.

**3. Make the key, hand it to GitHub, delete the files:**

```sh
cd "$(mktemp -d)"
ssh-keygen -t ed25519 -N "" -C orbit-feed -f feed_key
gh repo deploy-key add feed_key.pub --repo PABLO-EXT0/Orbit --title "update feed" --allow-write
gh secret set FEED_DEPLOY_KEY --repo PABLO-EXT0/Orbit --env release < feed_key
rm feed_key feed_key.pub
```

On the web instead of the two `gh` lines: **Settings, Deploy keys, Add deploy
key**, paste `feed_key.pub` and tick **Allow write access**; then **Settings,
Environments, release, Environment secrets, Add environment secret**, name it
`FEED_DEPLOY_KEY` and paste the whole of `feed_key`. Then run the `rm` line.

**4. Check.** The first command lists `creation`, `update`, `deletion` and
`non_fast_forward`. The second must show one key only, with `read-write`: the
ruleset lets **every** write deploy key through, so never add another one.

```sh
gh api repos/PABLO-EXT0/Orbit/rules/branches/feed --jq '.[].type'
gh repo deploy-key list --repo PABLO-EXT0/Orbit
```

The publish job refuses to publish anything without the reviewer, with admin
bypass on, with another branch or tag allowed, without `FEED_DEPLOY_KEY`, or
without active creation, update and deletion rules on `feed`. It cannot see who
is on the bypass list, which deploy keys exist, or whether a secret is also
stored at repository level.

## What the approval does not cover

**Repository admins.** An admin, or anything holding an admin's token, can
change the ruleset, add a deploy key or change the environment, and then change
the feed without any review.

**Write access.** Whoever can write to `main` can change the workflow and these
checks, and waits only for your approval. Anyone, or any workflow, with write
access can also replace the files on a release, `orbit-channel` included. A
swapped installer fails the signature check in Orbit; a first install downloaded
by hand is not checked by anything.

## If publish fails half way

Start a new run. It takes the next number, because the `orbit-v<version>` tag
counts. Delete the unused release if you like.

If a run stops with "orbit-channel exists but has no latest.json" (only possible
while there is no `feed` branch), upload `latest.json` from the newest good
`orbit-v<version>` release to `orbit-channel` again.

## Check the scripts and workflow locally

```bash
bash scripts/tests/release-scripts.test.sh
actionlint .github/workflows/release.yml
```
