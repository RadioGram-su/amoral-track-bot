#!/usr/bin/env bash
# Локальная сборка APK «Руновязь (Opus)» на Linux/macOS.
# Запуск: bash games/runovyaz/android/build-local.sh [путь-к-Android-SDK]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(dirname "$here")"
[ -f "$root/web/index.html" ] || { echo "Нет $root/web/index.html: web/ и android/ должны лежать рядом" >&2; exit 1; }

sdk="${1:-${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}}"
if [ -z "$sdk" ]; then
  for c in "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" "$HOME/android-sdk" /opt/android-sdk; do
    [ -d "$c/platforms" ] && { sdk="$c"; break; }
  done
fi
[ -n "$sdk" ] && [ -d "$sdk/platforms" ] || { echo "Android SDK не найден: передайте путь аргументом или задайте ANDROID_HOME" >&2; exit 1; }
echo "==> SDK: $sdk"
if [ ! -d "$sdk/platforms/android-35" ] && [ -x "$sdk/cmdline-tools/latest/bin/sdkmanager" ]; then
  "$sdk/cmdline-tools/latest/bin/sdkmanager" "platforms;android-35" "build-tools;35.0.0"
fi

java_major() { "$1" -version 2>&1 | sed -n 's/.*version "\([0-9]*\)\(\.\([0-9]*\)\)\{0,1\}.*/\1 \3/p' | awk '{ print ($1 == 1 ? $2 : $1) }' | head -1; }
jbin=""
for c in "${JAVA_HOME:-}" "/Applications/Android Studio.app/Contents/jbr/Contents/Home" /opt/android-studio/jbr; do
  if [ -n "$c" ] && [ -x "$c/bin/java" ] && [ "$(java_major "$c/bin/java")" -ge 17 ] 2>/dev/null; then export JAVA_HOME="$c"; jbin="$c/bin/java"; break; fi
done
if [ -z "$jbin" ] && command -v java >/dev/null && [ "$(java_major "$(command -v java)")" -ge 17 ] 2>/dev/null; then jbin="$(command -v java)"; fi
[ -n "$jbin" ] || { echo "Нужен JDK 17 или новее (JAVA_HOME)" >&2; exit 1; }
echo "==> Java: $jbin"

printf 'sdk.dir=%s\n' "$sdk" > "$here/local.properties"
cd "$here"
chmod +x ./gradlew
./gradlew --no-daemon assembleRelease
mkdir -p "$root/dist"
cp app/build/outputs/apk/release/app-release.apk "$root/dist/runovyaz-opus.apk"
echo "==> Готово: $root/dist/runovyaz-opus.apk"
