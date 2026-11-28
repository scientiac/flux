#!/usr/bin/env bash
# Creates a new Android upload keystore for Flux and prints the values to put
# into GitHub repository secrets. Requires `keytool` (ships with any JDK).
#
#   ./scripts/create-keystore.sh [output-path]
#
# KEEP THE KEYSTORE AND PASSWORD SAFE. Every future update must be signed with
# the same key; if you lose it, users have to uninstall and reinstall the app.
# Store a copy in a password manager. Never commit it (*.jks is gitignored).
set -euo pipefail

OUT="${1:-$HOME/.android-keys/flux-upload.jks}"
ALIAS="flux-upload"

if [ -e "$OUT" ]; then
    echo "Refusing to overwrite existing $OUT" >&2
    exit 1
fi
command -v keytool >/dev/null || { echo "keytool not found: install a JDK (e.g. temurin 21)" >&2; exit 1; }

mkdir -p "$(dirname "$OUT")"
chmod 700 "$(dirname "$OUT")"

read -rsp "New keystore password (min 6 chars): " PASS; echo
read -rsp "Repeat password: " PASS2; echo
[ "$PASS" = "$PASS2" ] || { echo "Passwords do not match" >&2; exit 1; }
read -rp "Name for the certificate (e.g. your name): " CN

keytool -genkeypair -v \
    -storetype PKCS12 \
    -keystore "$OUT" \
    -alias "$ALIAS" \
    -keyalg RSA -keysize 4096 \
    -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" \
    -dname "CN=${CN:-Flux}" >/dev/null

chmod 600 "$OUT"

echo
echo "Created $OUT"
echo
echo "Certificate fingerprint:"
keytool -list -v -keystore "$OUT" -storepass "$PASS" -alias "$ALIAS" | grep -E "SHA256:" | sed 's/^\s*//'
echo
echo "Add these GitHub repository secrets (Settings > Secrets and variables > Actions):"
echo "  ANDROID_KEYSTORE_BASE64   -> output of: base64 -w0 \"$OUT\""
echo "  ANDROID_KEYSTORE_PASSWORD -> the password you just typed"
echo "  ANDROID_KEY_ALIAS         -> $ALIAS"
echo "  ANDROID_KEY_PASSWORD      -> the same password"
echo
echo "With the GitHub CLI, from the repo directory:"
echo "  base64 -w0 \"$OUT\" | gh secret set ANDROID_KEYSTORE_BASE64"
echo "  gh secret set ANDROID_KEYSTORE_PASSWORD"
echo "  gh secret set ANDROID_KEY_ALIAS --body $ALIAS"
echo "  gh secret set ANDROID_KEY_PASSWORD"
