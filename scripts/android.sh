#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tools="$PWD/.tools/android"
export JAVA_HOME="${FOLIO_JDK:-$tools/amazon-corretto-17.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$PATH"
sdk="${FOLIO_BUILD_TOOLS:-$tools/android-15}"
platform="${FOLIO_ANDROID_JAR:-$tools/android-35/android.jar}"
out="$PWD/output/android"
mkdir -p "$out" "$tools"
work=$(mktemp -d "$out/build.XXXXXXXX")
mkdir -p "$work/classes" "$work/assets/www/api/sample" "$work/dex"
node_modules/.bin/tsc --noEmit
node_modules/.bin/vite build --mode tablet --outDir "$work/assets/www"
# Private development fixtures are never included in a default build.
if [ "${FOLIO_INCLUDE_SAMPLE:-0}" = 1 ]; then
  cp output/sample/river.pdf output/sample/river.json "$work/assets/www/api/sample/"
  for i in 0 1 2 3; do
    cp "output/omr/page-00$i.png" "$work/assets/www/api/sample/page-$i.png"
  done
fi
"$sdk/aapt2" compile --dir android/res -o "$work/resources.zip"
"$sdk/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
   -A "$work/assets" -o "$work/unsigned.apk" "$work/resources.zip"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$sdk/core-lambda-stubs.jar:$platform" -d "$work/classes" android/src/*.java
jar cf "$work/app.jar" -C "$work/classes" .
"$sdk/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work/app.jar"
(cd "$work/dex"; zip -q "$work/unsigned.apk" classes.dex)
"$sdk/zipalign" -p 4 "$work/unsigned.apk" "$work/aligned.apk"
umask 077
if [ ! -e "$tools/test-key.p12" ]; then
  openssl rand -hex 32 > "$tools/key.pass"
  keytool -genkeypair -keystore "$tools/test-key.p12" -storetype PKCS12 \
    -storepass:file "$tools/key.pass" -alias folio -keyalg RSA -keysize 3072 \
    -validity 10000 -dname "CN=Folio Local Test"
fi
version=$(node -p "require('./package.json').version")
grep -Fq "android:versionName=\"$version\"" android/AndroidManifest.xml
apk="$out/ScoreFlow-$version.apk"
"$sdk/apksigner" sign --ks "$tools/test-key.p12" --ks-pass "file:$tools/key.pass" \
  --ks-key-alias folio --v4-signing-enabled false --out "$apk" "$work/aligned.apk"
"$sdk/apksigner" verify --verbose --print-certs "$apk"
"$sdk/zipalign" -c 4 "$apk"
"$sdk/aapt2" dump badging "$apk" | sed -n '1,12p'
shasum -a 256 "$apk"
echo "$work" > "$out/last-build"
