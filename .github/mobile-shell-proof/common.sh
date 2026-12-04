# Shared by android.sh and ios.sh: Metro for the development build, and a wait for its bundle.
SCHEME=app.werkflow.mobile.dev
# The dev menu stays closed, so each capture shows the screen alone.
LAUNCH_URL="$SCHEME://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&__expo_disable_onboarding=1&__expo_disable_auto_launch=1&__expo_disable_fab=1"
mkdir -p proof

start_metro() {
  bunx expo start --dev-client --port 8081 "$@" > proof/metro.log 2>&1 &
  for _ in $(seq 120); do
    curl -sf http://127.0.0.1:8081/status && return 0
    sleep 2
  done
  echo "Metro did not start"; cat proof/metro.log; return 1
}

wait_for_bundle() {
  for _ in $(seq 300); do
    grep -q "Bundled" proof/metro.log && { sleep 15; return 0; }
    sleep 2
  done
  echo "No bundle was served"; cat proof/metro.log; capture_failure; return 1
}
