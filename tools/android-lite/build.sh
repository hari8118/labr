#!/usr/bin/env bash
# Builds a light APK of the game without Gradle or the Google SDK download:
# Ubuntu's aapt / dx / zipalign / apksigner (apt: aapt dalvik-exchange zipalign apksigner android-sdk-platform-23)
# and Robolectric's Android framework jar from Maven Central as the compile classpath for newer APIs.
# Usage: tools/android-lite/build.sh   (run `npm run build` first)   ->  dist-apk/LabyrinthDungeon-lite.apk
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/dist-apk"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
SDK_JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
BT=$(ls -d /usr/lib/android-sdk/build-tools/*/ | tail -1)
FRAMEWORK="${ANDROID_ALL_JAR:-$HOME/.cache/ld/android-all-17.jar}"
if [ ! -f "$FRAMEWORK" ]; then
  mkdir -p "$(dirname "$FRAMEWORK")"
  curl -fsSL -o "$FRAMEWORK" https://repo1.maven.org/maven2/org/robolectric/android-all/17-robolectric-16653203/android-all-17-robolectric-16653203.jar
fi
RES_SRC="$ROOT/packages/client/android/app/src/main/res"
DIST="$ROOT/packages/client/dist"
[ -f "$DIST/index.html" ] || { echo "run npm run build first"; exit 1; }

# resources: the app icon (adaptive on Android 8+, PNG elsewhere)
mkdir -p "$WORK/res/values" "$WORK/assets/public" "$WORK/classes" "$WORK/gen"
for d in "$RES_SRC"/mipmap-*dpi; do
  mkdir -p "$WORK/res/$(basename "$d")"
  cp "$d/ic_launcher.png" "$d/ic_launcher_foreground.png" "$WORK/res/$(basename "$d")/"
done
mkdir -p "$WORK/res/mipmap-anydpi-v26"
cp "$RES_SRC/mipmap-anydpi-v26/ic_launcher.xml" "$WORK/res/mipmap-anydpi-v26/"
cp "$RES_SRC/values/ic_launcher_background.xml" "$WORK/res/values/"
# splash screen: shown as the window background while the game loads
for d in "$RES_SRC"/drawable-land-*dpi; do
  n="$(basename "$d" | sed 's/-land//')"
  mkdir -p "$WORK/res/$n"
  cp "$d/splash.png" "$WORK/res/$n/splash.png"
done
cat > "$WORK/res/values/styles.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="LdSplash" parent="@android:style/Theme.Black.NoTitleBar.Fullscreen">
        <item name="android:windowBackground">@drawable/splash</item>
    </style>
</resources>
XML
cp -r "$DIST"/. "$WORK/assets/public/"

# compile
"$BT/aapt" package -f -m -J "$WORK/gen" -M "$HERE/AndroidManifest.xml" -S "$WORK/res" -I "$SDK_JAR"
javac -nowarn -source 8 -target 8 -bootclasspath "$FRAMEWORK:$SDK_JAR" -d "$WORK/classes" \
  $(find "$HERE/java" "$WORK/gen" -name '*.java') 2>&1 | grep -v -E "^warning|bootstrap|^1 warning|source value 8|target value 8|To suppress" || true
"$BT/dx" --dex --min-sdk-version=26 --output="$WORK/classes.dex" "$WORK/classes"

# package, align, sign (the development key, so later builds install over this one)
"$BT/aapt" package -f -M "$HERE/AndroidManifest.xml" -S "$WORK/res" -A "$WORK/assets" -I "$SDK_JAR" -F "$WORK/app.unaligned.apk"
(cd "$WORK" && "$BT/aapt" add -f app.unaligned.apk classes.dex >/dev/null)
"$BT/zipalign" -f -p 4 "$WORK/app.unaligned.apk" "$WORK/app.aligned.apk"
mkdir -p "$OUT"
apksigner sign --ks "$ROOT/packages/client/android/app/dev-debug.keystore" --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey --out "$OUT/LabyrinthDungeon-lite.apk" "$WORK/app.aligned.apk"
apksigner verify --print-certs "$OUT/LabyrinthDungeon-lite.apk" | head -3
ls -lh "$OUT/LabyrinthDungeon-lite.apk"
