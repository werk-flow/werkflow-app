set -euo pipefail
source ../../.github/mobile-shell-proof/common.sh

device=$(xcrun simctl list devices available | grep -m1 -E '^\s+iPhone' | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl status_bar "$device" override --time 9:41
capture_failure() { xcrun simctl io "$device" screenshot proof/ios-failure.png || true; }

xcrun simctl install "$device" "$(ls -d build/Build/Products/Debug-iphonesimulator/*.app)"
xcrun simctl ui "$device" appearance light
xcrun simctl spawn "$device" defaults write "$SCHEME" EXDevMenuShowsAtLaunch -bool NO
xcrun simctl spawn "$device" defaults write "$SCHEME" EXDevMenuIsOnboardingFinished -bool YES
# Expo opens the development build on the booted simulator itself, past iOS's "Open in" prompt.
start_metro --ios
wait_for_bundle
export PATH="$PATH:$HOME/.maestro/bin"
for theme in light dark; do
  xcrun simctl ui "$device" appearance "$theme"
  sleep 3
  maestro --device "$device" test -e THEME="$theme" ../../.github/mobile-shell-proof/ios-flow.yaml
done
