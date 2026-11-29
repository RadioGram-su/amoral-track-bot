#!/usr/bin/env bash
# Локальная сборка APK «Руновязь (Opus)» на Linux/macOS.
# Запуск: bash games/runovyaz/android/build-local.sh [путь-к-Android-SDK]
# Нужны: Android SDK (platforms;android-35, build-tools;34.0.0 — их использует AGP 8.7.3) и JDK 17–24
# (Gradle 8.14.3 не запускается на Java 25+). Первый запуск качает Gradle и AGP, идёт 3–10 минут.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(dirname "$here")"
[ -f "$root/web/index.html" ] || { echo "Нет $root/web/index.html: web/ и android/ должны лежать рядом" >&2; exit 1; }

# ---------- JDK 17–24 ----------
java_major() { "$1" -version 2>&1 | sed -n 's/.*version "\([0-9]*\)\(\.\([0-9]*\)\)\{0,1\}.*/\1 \3/p' | awk '{ print ($1 == 1 ? $2 : $1) }' | head -1; }
java_home_of() { "$1" -XshowSettings:properties -version 2>&1 | sed -n 's/^ *java\.home = //p' | head -1; }
ok_java() { local m; m="$(java_major "$1")"; [ -n "$m" ] && [ "$m" -ge 17 ] && [ "$m" -le 24 ]; }
jhome=""
# JBR Android Studio, JAVA_HOME, затем установленные JDK (нужен именно JDK: с javac, не JRE)
for c in "/Applications/Android Studio.app/Contents/jbr/Contents/Home" "$HOME/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
         /opt/android-studio/jbr "$HOME/android-studio/jbr" "${JAVA_HOME:-}" \
         /Library/Java/JavaVirtualMachines/*/Contents/Home "$HOME"/Library/Java/JavaVirtualMachines/*/Contents/Home \
         /usr/lib/jvm/* "$HOME"/.sdkman/candidates/java/*; do
  if [ -n "$c" ] && [ -x "$c/bin/java" ] && [ -x "$c/bin/javac" ] && ok_java "$c/bin/java"; then jhome="$c"; break; fi
done
if [ -z "$jhome" ] && command -v java >/dev/null && ok_java "$(command -v java)"; then
  jhome="$(java_home_of "$(command -v java)")"   # настоящий java.home, а не папка над шимом
fi
[ -n "$jhome" ] && [ -x "$jhome/bin/java" ] && [ -x "$jhome/bin/javac" ] || { echo "Нужен JDK 17–24 (Gradle 8.14.3 не запускается на Java 25+): задайте JAVA_HOME" >&2; exit 1; }
export JAVA_HOME="$jhome"
export PATH="$JAVA_HOME/bin:$PATH"
echo "==> JAVA_HOME: $JAVA_HOME"

# ---------- Android SDK ----------
sdk=""
if [ -n "${1:-}" ]; then
  [ -d "$1" ] || { echo "Нет папки Android SDK: $1" >&2; exit 1; }
  sdk="$1"
else
  for c in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" "$HOME/android-sdk" /opt/android-sdk; do
    if [ -n "$c" ] && { [ -d "$c/platforms" ] || [ -d "$c/cmdline-tools" ]; }; then sdk="$c"; break; fi
  done
fi
[ -n "$sdk" ] || { echo "Android SDK не найден: передайте путь аргументом или задайте ANDROID_HOME" >&2; exit 1; }
sdk="$(cd "$sdk" && pwd)"   # абсолютный путь: Gradle читает sdk.dir относительно android/
export ANDROID_HOME="$sdk"; unset ANDROID_SDK_ROOT
echo "==> SDK: $sdk"
need=()
[ -d "$sdk/platforms/android-35" ] || need+=("platforms;android-35")
[ -d "$sdk/build-tools/34.0.0" ] || need+=("build-tools;34.0.0")
if [ ${#need[@]} -gt 0 ]; then
  sdkm=""
  for c in "$sdk/cmdline-tools/latest/bin/sdkmanager" "$sdk"/cmdline-tools/*/bin/sdkmanager; do
    [ -x "$c" ] && { sdkm="$c"; break; }
  done
  if [ -n "$sdkm" ]; then
    # «y» на лицензии этих пакетов; ошибку yes (SIGPIPE) не даём pipefail считать провалом
    { yes 2>/dev/null || :; } | "$sdkm" "${need[@]}" || echo "sdkmanager не справился — Gradle попробует докачать сам" >&2
  else
    echo "Нет ${need[*]} и нет sdkmanager — Gradle попробует докачать сам (нужны принятые лицензии)" >&2
  fi
fi

# ---------- Сборка ----------
printf 'sdk.dir=%s\n' "$sdk" > "$here/local.properties"
cd "$here"
chmod +x ./gradlew
./gradlew --no-daemon assembleRelease
mkdir -p "$root/dist"
cp app/build/outputs/apk/release/app-release.apk "$root/dist/runovyaz-opus.apk"
echo "==> Готово: $root/dist/runovyaz-opus.apk ($(du -k "$root/dist/runovyaz-opus.apk" | cut -f1) КБ)"
