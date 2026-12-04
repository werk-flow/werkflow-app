set -euo pipefail
source ../../.github/mobile-shell-proof/common.sh

capture_failure() { adb exec-out screencap -p > proof/android-failure.png || true; }
shot() { sleep 6; adb exec-out screencap -p > "proof/android-$1.png"; }
# adb shell hands one string to the device's shell, so the URL needs its own quotes there.
open_link() { adb shell "am start -a android.intent.action.VIEW -d '$1' $SCHEME" > /dev/null; }

adb install -r android/app/build/outputs/apk/debug/app-debug.apk
start_metro
adb reverse tcp:8081 tcp:8081
adb shell cmd uimode night no
open_link "$LAUNCH_URL"
wait_for_bundle
for theme in light dark; do
  adb shell cmd uimode night "$([ "$theme" = dark ] && echo yes || echo no)"
  open_link "$SCHEME:///"; shot "heute-$theme"
  open_link "$SCHEME://zeit"; shot "zeit-$theme"
  open_link "$SCHEME://mehr"; shot "mehr-$theme"
  open_link "$SCHEME://mehr/ueber"; shot "ueber-$theme"
done
adb logcat -d -s ReactNativeJS:V > proof/android-js.log || true
