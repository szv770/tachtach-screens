#!/usr/bin/env bash
# Builds the TEST player with nothing but Google's own SDK tools and a JDK 17+: no Gradle, no libraries, no downloads.
#   ANDROID_HOME=/path/to/sdk TT_TV_KEYSTORE=/path/key.jks TT_TV_KEYPASS=... tv/build.sh          the app for a stick  -> out/tachtach-tv-test.apk
#   ... tv/build.sh debug                                                                        for the simulator    -> out/tachtach-tv-debug.apk
#   tv/build.sh test                                                                             only the rule tests
# Needs in the SDK: build-tools;35.0.0 and platforms;android-35. The key stays outside this folder and is never committed.
set -euo pipefail
cd "$(dirname "$0")"
kind="${1:-release}"; out="out/$kind"; rm -rf "$out"; mkdir -p "$out/classes" "$out/dex" "$out/gen"
if [ "$kind" = test ]; then
  javac --release 17 -d "$out/classes" src/org/tachtach/tv/Rules.java test/RulesTest.java
  exec java -cp "$out/classes" org.tachtach.tv.RulesTest
fi
tools="$ANDROID_HOME/build-tools/35.0.0"; android="$ANDROID_HOME/platforms/android-35/android.jar"
extra=(); [ "$kind" = debug ] && extra=(--debug-mode)
"$tools/aapt2" compile --dir res -o "$out/res.zip"
overlay=(); if [ -n "${TT_TV_START:-}" ]; then # the welcome link (https://<address>/tv) that every stick opens until it is connected
  [[ "$TT_TV_START" =~ ^https://[a-z0-9.-]+/tv$ ]] || { echo "TT_TV_START must look like https://<address>/tv"; exit 1; }
  mkdir -p "$out/start/values"; echo "<resources><string name=\"start_link\" translatable=\"false\">$TT_TV_START</string></resources>" > "$out/start/values/start.xml"
  "$tools/aapt2" compile --dir "$out/start" -o "$out/start.zip"; overlay+=(-R "$out/start.zip")
else echo "NOTE: no TT_TV_START, so this app has no welcome link"; fi
if [ "$kind" = debug ]; then "$tools/aapt2" compile --dir debug/res -o "$out/debug.zip"; overlay+=(-R "$out/debug.zip"); fi
# The test player has its own package name, so it can never be mixed up with the real player later.
"$tools/aapt2" link -I "$android" --manifest AndroidManifest.xml --rename-manifest-package org.tachtach.tv.test --min-sdk-version 28 --target-sdk-version 35 --version-code 4 --version-name 0.4-test \
  --java "$out/gen" --auto-add-overlay "${extra[@]}" -o "$out/raw.apk" "$out/res.zip" "${overlay[@]}"
javac --release 17 -Xlint:all,-options -Werror -cp "$android" -d "$out/classes" $(find src "$out/gen" -name '*.java')
"$tools/d8" --release --min-api 28 --lib "$android" --output "$out/dex" $(find "$out/classes" -name '*.class')
(cd "$out/dex" && jar -uMf ../raw.apk classes.dex)
"$tools/zipalign" -f -p 4 "$out/raw.apk" "$out/aligned.apk"
name=tachtach-tv-test; [ "$kind" = debug ] && name=tachtach-tv-debug
"$tools/apksigner" sign --ks "$TT_TV_KEYSTORE" --ks-pass env:TT_TV_KEYPASS --v4-signing-enabled false --out "out/$name.apk" "$out/aligned.apk"
"$tools/apksigner" verify --min-sdk-version 28 "out/$name.apk" && ls -l "out/$name.apk"
