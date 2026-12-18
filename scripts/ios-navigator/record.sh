#!/bin/bash
set -euo pipefail
export EVIDENCE="$RUNNER_TEMP/safari-evidence"
mkdir -p "$EVIDENCE"
export ROOT="$PWD"
cd "$RUNNER_TEMP"

# Use a fresh phone, not a pre-existing simulator with browsing history.
export DEVELOPER_DIR=/Applications/Xcode_26.3.app/Contents/Developer
runtime=$(xcrun simctl list runtimes -j | python3 -c '
import json, sys
ios = [r for r in json.load(sys.stdin)["runtimes"] if r["identifier"].startswith("com.apple.CoreSimulator.SimRuntime.iOS-26-") and r["isAvailable"]]
print(max(ios, key=lambda r: tuple(map(int, r["version"].split("."))))["identifier"])')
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
