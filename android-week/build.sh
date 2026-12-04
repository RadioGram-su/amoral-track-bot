#!/usr/bin/env bash
# Builds Perezagruzka.apk without the Android SDK: javac -> dx -> hand-written manifest/arsc -> apksig.
# Tools come from Maven Central (dalvik-dx, apksig, robolectric android-all as android.jar).
set -euo pipefail
cd "$(dirname "$0")"
TOOLS="${TOOLS:-$PWD/.tools}"
OUT="$PWD/out"
M=https://maven-central.storage-download.googleapis.com/maven2
mkdir -p "$TOOLS" "$OUT"
fetch() { [ -s "$TOOLS/$1" ] || curl -sfL -o "$TOOLS/$1" "$M/$2"; }
fetch dx.jar com/jakewharton/android/repackaged/dalvik-dx/16.0.1/dalvik-dx-16.0.1.jar
fetch apksig.jar com/android/tools/build/apksig/2.3.0/apksig-2.3.0.jar
fetch android-all.jar org/robolectric/android-all/13-robolectric-9030017/android-all-13-robolectric-9030017.jar

rm -rf "$OUT/classes" && mkdir -p "$OUT/classes"
javac -nowarn -Xlint:-options --release 8 -encoding UTF-8 -classpath "$TOOLS/android-all.jar" \
  -d "$OUT/classes" $(find src -name '*.java')
java -cp "$TOOLS/dx.jar" com.android.dx.command.Main --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/classes"

python3 tools/icon.py "$OUT/icon.png"
python3 tools/apkbuild.py "$OUT/classes.dex" assets "$OUT/icon.png" "$OUT/unsigned.apk"

KS="keystore/reboot.p12"
if [ ! -f "$KS" ]; then
  mkdir -p keystore
  keytool -genkeypair -storetype PKCS12 -keystore "$KS" -storepass reboot123 -keypass reboot123 -alias reboot \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Reboot Week" >/dev/null 2>&1
fi
javac -nowarn -cp "$TOOLS/apksig.jar" -d "$OUT/signer" tools/Sign.java
java --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED --add-exports java.base/sun.security.util=ALL-UNNAMED -cp "$TOOLS/apksig.jar:$OUT/signer" Sign "$KS" reboot123 reboot "$OUT/unsigned.apk" "$OUT/Perezagruzka.apk"
ls -la "$OUT/Perezagruzka.apk"
