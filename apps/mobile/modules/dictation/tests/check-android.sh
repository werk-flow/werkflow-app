#!/bin/bash
# The Java rules on the host: they compile against Android's own SDK, then run against doubles.
# Needs a JDK 17 or newer and ANDROID_JAR, the android.jar of an SDK from API 34.
set -euo pipefail
cd "$(dirname "$0")/.."
source=android/src/main/java/werkflow/dictation
out=$(mktemp -d)
trap 'rm -rf -- "${out:?}"' EXIT
mkdir "$out/sdk" "$out/host"

javac --release 17 -Xlint:all,-options -Werror -cp "$ANDROID_JAR" -d "$out/sdk" "$source"/*.java
echo "Compiled against $ANDROID_JAR"
javac --release 17 -cp "$ANDROID_JAR" -d "$out/host" "$source"/*.java tests/android/*/*.java tests/*.java
for test in GermanModelCallbackTest GermanDownloadTest DictationTest; do
  java -cp "$out/host:$ANDROID_JAR" "werkflow.dictation.$test"
  echo "$test passed"
done
