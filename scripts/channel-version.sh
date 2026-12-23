#!/usr/bin/env bash
# Prints the version that the old `orbit-channel` release serves, which installed
# Orbit 0.1.0 reads, or nothing if there is no such release. Only "not found"
# means that: any other answer is an error.
# Usage: GITHUB_REPOSITORY=owner/repo GH_TOKEN=... scripts/channel-version.sh
set -euo pipefail

: "${GITHUB_REPOSITORY:?}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
FEED="https://github.com/${GITHUB_REPOSITORY}/releases/download/orbit-channel/latest.json"
STATUS=$(curl -sSL --retry 5 -o "$WORK/latest.json" -w '%{http_code}' "$FEED")
case "$STATUS" in
  200) jq -er .version "$WORK/latest.json" ;;
  404)
    # A feed lost from an existing channel (a failed --clobber) is not "no release".
    if gh api "repos/${GITHUB_REPOSITORY}/releases/tags/orbit-channel" >/dev/null 2>"$WORK/error"; then
      echo "orbit-channel exists but has no latest.json. See docs/RELEASE.md." >&2
      exit 1
    fi
    grep -q 'HTTP 404' "$WORK/error" || { cat "$WORK/error" >&2; exit 1; }
    ;;
  *) echo "Could not read orbit-channel (HTTP $STATUS)" >&2; exit 1 ;;
esac
