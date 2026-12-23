#!/usr/bin/env bash
# Fails unless the signed APK has exactly one signer, with the pinned certificate.
# Another certificate means the wrong keystore: Android would refuse the update
# on every installed copy.
# Usage: ANDROID_CERT_SHA256=<64 lowercase hex> scripts/check-apk-cert.sh <apksigner> <apk>
set -euo pipefail

APKSIGNER=$1
APK=$2
[[ "${ANDROID_CERT_SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || { echo "No pinned certificate" >&2; exit 1; }
# A failed verification stops here.
CERTS=$("$APKSIGNER" verify --print-certs "$APK")
printf '%s\n' "$CERTS"
FOUND=$(printf '%s\n' "$CERTS" | sed -n 's/^.*certificate SHA-256 digest: *//p')
if [ "$FOUND" != "$ANDROID_CERT_SHA256" ]; then
  echo "::error::The APK is signed with '$FOUND', not the pinned certificate. Check ANDROID_KEYSTORE_BASE64." >&2
  exit 1
fi
