#!/bin/bash
set -euo pipefail
export EVIDENCE="$RUNNER_TEMP/safari-evidence"
mkdir -p "$EVIDENCE"
export ROOT="$PWD"
cd "$RUNNER_TEMP"

# Use a fresh phone, not a pre-existing simulator with browsing history.
export DEVELOPER_DIR=/Applications/Xcode_16.4.app/Contents/Developer
runtime=com.apple.CoreSimulator.SimRuntime.iOS-18-5
export UDID
UDID=$(xcrun simctl create NavigatorProbe com.apple.CoreSimulator.SimDeviceType.iPhone-16 "$runtime")
cleanup() {
  xcrun simctl shutdown "$UDID" || true
  xcrun simctl delete "$UDID"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
{ echo "$GITHUB_SHA $runtime iPhone-16"; xcodebuild -version; } | tee "$EVIDENCE/environment.txt"
# Appium owns the cold boot. Don't boot once here and then relaunch via Simulator.app.
echo "::notice title=Simulator::Created iPhone 16 on $runtime for headless XCUITest"
python3 "$ROOT/scripts/ios-navigator/probe.py"
