#!/usr/bin/env bash
# Prints the version installed copies are being served: from the `feed` branch,
# or before that branch exists from the old `orbit-channel` release. Nothing if
# neither exists.
set -euo pipefail

DIR=$(dirname "$0")
CURRENT=$("$DIR/feed-version.sh")
[ -n "$CURRENT" ] || CURRENT=$("$DIR/channel-version.sh")
printf '%s\n' "$CURRENT"
