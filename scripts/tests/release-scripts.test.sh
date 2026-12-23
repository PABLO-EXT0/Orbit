#!/usr/bin/env bash
# Tests the release scripts against a local bare repository that stands in for
# GitHub, with stand-ins for curl, gh and apksigner. Publishes nothing.
set -euo pipefail

SCRIPTS=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
git init -q --bare "$T/remote.git"
export GITHUB_REPOSITORY=test/orbit
export GIT_CONFIG_COUNT=2
export GIT_CONFIG_KEY_0="url.$T/remote.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/test/orbit.git"
export GIT_CONFIG_KEY_1="url.$T/remote.git.insteadOf" GIT_CONFIG_VALUE_1="git@github.com:test/orbit.git"

fail() { echo "FAIL: $*" >&2; exit 1; }
equals() { [ "$1" = "$2" ] || fail "$3: got '$1', wanted '$2'"; }
refused() { if "$@" >/dev/null 2>&1; then fail "was not refused: $*"; fi; }

mkdir "$T/bin"
cat >"$T/bin/curl" <<'SH'
#!/usr/bin/env bash
while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done
[ "$CHANNEL_STATUS" = 200 ] && echo "{\"version\":\"$CHANNEL_VERSION\"}" >"$out"
printf '%s' "$CHANNEL_STATUS"
SH
cat >"$T/bin/gh" <<'SH'
#!/usr/bin/env bash
case "$GH_ANSWER" in
  found) exit 0 ;;
  *) echo "gh: (HTTP $GH_ANSWER)" >&2; exit 1 ;;
esac
SH
cat >"$T/bin/apksigner" <<'SH'
#!/usr/bin/env bash
[ -n "$APK_CERTS" ] || exit 1
for cert in $APK_CERTS; do echo "Signer #1 certificate SHA-256 digest: $cert"; done
SH
chmod +x "$T/bin/"*
export PATH="$T/bin:$PATH" CHANNEL_STATUS=200 CHANNEL_VERSION=0.1.0 GH_ANSWER=404

# First run: no feed branch, the old channel serves 0.1.0.
equals "$("$SCRIPTS/feed-version.sh")" "" "no feed branch"
equals "$("$SCRIPTS/current-version.sh")" 0.1.0 "falls back to the channel"
equals "$(node "$SCRIPTS/next-version.mjs" 0.1.0 0.1.0 refs/tags/orbit-v0.1.0)" 0.1.1 "next version"
equals "$(node "$SCRIPTS/next-version.mjs" 0.1.0 0.1.0 refs/tags/orbit-v0.1.1)" 0.1.2 "a tag counts"
equals "$(node "$SCRIPTS/next-version.mjs" 0.2.0 0.1.1)" 0.2.0 "a new minor line"

# Nothing anywhere, and failures that must not read as nothing.
equals "$(CHANNEL_STATUS=404 "$SCRIPTS/current-version.sh")" "" "never released"
CHANNEL_STATUS=404 GH_ANSWER=found refused "$SCRIPTS/current-version.sh"
CHANNEL_STATUS=404 GH_ANSWER=500 refused "$SCRIPTS/current-version.sh"
CHANNEL_STATUS=500 refused "$SCRIPTS/current-version.sh"
GIT_CONFIG_VALUE_0=unused GIT_ALLOW_PROTOCOL=none refused "$SCRIPTS/feed-version.sh"

# Push: creates the branch, then adds to it, never forced.
printf '{"serial":2}\n' >"$T/catalog.json"
echo signature >"$T/catalog.json.sig"
push() {
  echo "{\"version\":\"$1\"}" >"$T/latest.json"
  FEED_DEPLOY_KEY=not-used-for-a-local-remote RELEASE_VERSION=$2 \
    "$SCRIPTS/push-feed.sh" "$T/latest.json" "$T/catalog.json" "$T/catalog.json.sig"
}
refused push 0.1.1 0.1.2
refused git -C "$T/remote.git" rev-parse --verify refs/heads/feed
push 0.1.1 0.1.1 >/dev/null
equals "$("$SCRIPTS/feed-version.sh")" 0.1.1 "first push"
CHANNEL_VERSION=9.9.9 equals "$(CHANNEL_VERSION=9.9.9 "$SCRIPTS/current-version.sh")" 0.1.1 "the branch wins"
push 0.1.2 0.1.2 >/dev/null
equals "$("$SCRIPTS/feed-version.sh")" 0.1.2 "second push"
equals "$(git -C "$T/remote.git" rev-list --count feed)" 2 "history is kept"
equals "$(git -C "$T/remote.git" ls-tree --name-only feed | tr '\n' ' ')" \
  "catalog.json catalog.json.sig latest.json " "files on the branch"
git -C "$T/remote.git" show feed:catalog.json | cmp - "$T/catalog.json" || fail "catalog bytes changed"
rm "$T/catalog.json.sig"
refused push 0.1.3 0.1.3

# The certificate pin.
PIN=$(printf 'a%.0s' {1..64})
OTHER=$(printf 'b%.0s' {1..64})
check() { APK_CERTS=$1 ANDROID_CERT_SHA256=$2 "$SCRIPTS/check-apk-cert.sh" apksigner app.apk; }
check "$PIN" "$PIN" >/dev/null || fail "the pinned certificate was refused"
refused check "$OTHER" "$PIN"
refused check "$PIN $OTHER" "$PIN"
refused check "" "$PIN"
refused check "$PIN" ""

echo "release scripts: all tests passed"
