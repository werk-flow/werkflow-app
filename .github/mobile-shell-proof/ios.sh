set -euo pipefail
source ../../.github/mobile-shell-proof/common.sh

device=$(xcrun simctl list devices available | grep -m1 -E '^\s+iPhone' | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl status_bar "$device" override --time 9:41
shot() { sleep 6; xcrun simctl io "$device" screenshot "proof/ios-$1.png"; }
open_link() { xcrun simctl openurl "$device" "$1"; }

xcrun simctl install "$device" "$(ls -d build/Build/Products/Debug-iphonesimulator/*.app)"
start_metro
xcrun simctl ui "$device" appearance light
open_link "$LAUNCH_URL"
wait_for_bundle
for theme in light dark; do
  xcrun simctl ui "$device" appearance "$theme"
  open_link "$SCHEME:///"; shot "heute-$theme"
  open_link "$SCHEME://zeit"; shot "zeit-$theme"
  open_link "$SCHEME://mehr"; shot "mehr-$theme"
  open_link "$SCHEME://mehr/ueber"; shot "ueber-$theme"
done
