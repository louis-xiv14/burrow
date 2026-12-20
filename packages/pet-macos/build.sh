#!/bin/sh
# Builds the floating Hopper helper with the Command Line Tools. Usage: sh build.sh <out-dir>
set -e
cd "$(dirname "$0")"
OUT="${1:-build}"
HASH="$(cat Sources/*.swift Info.plist | shasum | cut -c1-40)"
# macOS ties the Accessibility permission to the app's signature. The app is signed with a local
# certificate made once on this computer (kept in Burrow's own keychain, never the login one), so
# the permission survives updates. Unchanged sources also keep the existing build.
if [ -x "$OUT/BurrowPet.app/Contents/MacOS/BurrowPet" ] && [ "$(cat "$OUT/.srchash" 2>/dev/null)" = "$HASH" ]; then echo "$OUT/BurrowPet.app"; exit 0; fi
APP="$OUT/BurrowPet.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/Info.plist"
swiftc -O -target "$(uname -m)-apple-macos13.0" Sources/main.swift Sources/Snow.swift -o "$APP/Contents/MacOS/BurrowPet" -framework AppKit -framework WebKit
sign_local() {
  KEYS="${BURROW_HOME:-$HOME/.burrow}/signing"
  KC="$KEYS/burrow.keychain-db"
  mkdir -p "$KEYS" && chmod 700 "$KEYS"
  if [ ! -f "$KC" ]; then
    openssl req -x509 -newkey rsa:2048 -keyout "$KEYS/key.pem" -out "$KEYS/cert.pem" -days 7300 -nodes \
      -subj "/CN=Burrow Hopper Local" -addext "extendedKeyUsage=critical,codeSigning" \
      -addext "keyUsage=critical,digitalSignature" -addext "basicConstraints=critical,CA:false" >/dev/null 2>&1 || return 1
    openssl pkcs12 -export -inkey "$KEYS/key.pem" -in "$KEYS/cert.pem" -out "$KEYS/cert.p12" -passout pass:burrow >/dev/null 2>&1 || return 1
    security create-keychain -p "" "$KC" >/dev/null 2>&1 || return 1
    security set-keychain-settings "$KC" >/dev/null 2>&1
    security unlock-keychain -p "" "$KC" >/dev/null 2>&1
    security import "$KEYS/cert.p12" -k "$KC" -P burrow -T /usr/bin/codesign >/dev/null 2>&1 || return 1
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "" "$KC" >/dev/null 2>&1
    rm -f "$KEYS/key.pem" "$KEYS/cert.p12"
  fi
  security unlock-keychain -p "" "$KC" >/dev/null 2>&1
  ID="$(openssl x509 -in "$KEYS/cert.pem" -noout -fingerprint -sha1 2>/dev/null | sed 's/.*=//; s/://g')"
  [ -n "$ID" ] && codesign --force --sign "$ID" --keychain "$KC" "$APP" >/dev/null 2>&1
}
sign_local || codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "$HASH" > "$OUT/.srchash"
echo "$APP"
