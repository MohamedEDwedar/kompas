#!/usr/bin/env bash
# Signs the given APKs again, in place, with one key made here and thrown away with the machine, so that the second
# installs over the first (`adb install -r` refuses another signer).
set -euo pipefail
sdk="${ANDROID_HOME:?}"
signer="$(ls -d "$sdk"/build-tools/*/apksigner | sort -V | tail -1)"
key="$(mktemp -d)/throwaway.jks"
pass="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')"
keytool -genkeypair -keystore "$key" -storepass "$pass" -keypass "$pass" -alias smoke -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=emulator smoke test' 2>/dev/null
for apk in "$@"; do
  KS_PASS="$pass" "$signer" sign --ks "$key" --ks-key-alias smoke --ks-pass env:KS_PASS "$apk"
  "$signer" verify --print-certs "$apk" | grep -m1 'SHA-256 digest'
done
