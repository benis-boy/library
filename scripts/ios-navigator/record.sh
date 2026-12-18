#!/bin/bash
# Invoked in an isolated GitHub-hosted VM, under the workflow's outer timeout.
set -euo pipefail
mode=${1:?Control or Reader}
[[ $mode == Control || $mode == Reader ]]
here="$PWD/scripts/ios-navigator"
out="$RUNNER_TEMP/evidence"
mkdir -p "$out"
phase=environment
log="$out/run.log"
touch "$log"
stop_video() {
  if [[ -n ${movie:-} ]]; then
    kill -INT "$movie" 2>/dev/null || true
    wait "$movie" || true
    unset movie
  fi
}
cleanup() {
  status=$?
  trap - EXIT
  set +e
  if ((status)); then
    if [[ $mode == Reader && -f $out/preview.log ]]; then
      trace=$(grep -h '^PROBE:' "$log" "$out/preview.log" | paste -sd ';' -)
      echo "::notice title=Reader trace::${trace//%/%25}"
    fi
    echo "::error title=$mode::Failed during $phase"
    grep -Ei 'error:|failed|PROBE:|timed out|not found' "$log" | tail -8 | cut -c1-350 | while IFS= read -r line; do
      echo "::error title=$phase::${line//%/%25}"
    done
    if [[ -n ${phone:-} ]]; then
      xcrun simctl io "$phone" screenshot "$out/failure.png" || true
    fi
  fi
  stop_video
  for pid in "${preview:-}" "${boot:-}"; do
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null; wait "$pid"; fi
  done
  if [[ -n ${phone:-} ]]; then
    xcrun simctl shutdown "$phone" || true
    xcrun simctl delete "$phone" || status=1
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

{ echo "$GITHUB_SHA $mode"; xcodebuild -version; } | tee -a "$log"
runtime=com.apple.CoreSimulator.SimRuntime.iOS-18-5
phone=$(xcrun simctl create NavigatorProbe com.apple.CoreSimulator.SimDeviceType.iPhone-16 "$runtime")
echo "iPhone 16 $phone $runtime" >> "$log"
# A new device on each disposable runner isolates history. Compile during boot.
xcrun simctl bootstatus "$phone" -b > "$out/boot.log" 2>&1 &
boot=$!
phase=compile
common=(-project "$here/Probe.xcodeproj" -scheme Probe -derivedDataPath "$RUNNER_TEMP/DerivedData"
        -destination "platform=iOS Simulator,id=$phone" -parallel-testing-enabled NO)
xcodebuild "${common[@]}" build-for-testing 2>&1 | tee -a "$log"
phase=software-decoder
# macOS hosted VMs don't reliably provide hardware AVC decoding. Pin the
# self-contained arm64 FFmpeg wheel; no installation into the system Python.
python3 -m pip install --disable-pip-version-check --target "$RUNNER_TEMP/decoder" \
  --only-binary=:all: --no-deps --require-hashes -r "$here/decoder.txt" 2>&1 | tee -a "$log"
if [[ $mode == Reader ]]; then
  phase=production-build
  npm ci --no-audit --no-fund
  npm run build
fi
phase=boot
wait "$boot"
unset boot
echo "::notice title=Ready::Compiled native $mode probe and booted iPhone 16 iOS 18.5"
phase=preview
python3 "$here/preview.py" "$mode" "$RUNNER_TEMP/url" > "$out/preview.log" 2>&1 &
preview=$!
for n in {1..30}; do
  [[ -s $RUNNER_TEMP/url ]] && break
  kill -0 "$preview"
  sleep 0.2
done
url=$(cat "$RUNNER_TEMP/url")
curl --noproxy '*' -fsS --max-time 5 "$url" | grep -q 'Show orange page'
phase=recording
# Background shell jobs can inherit ignored SIGINT. Restore it before exec so
# simctl finalizes the movie on interrupt rather than hanging at teardown.
python3 -c 'import os,signal,sys; signal.signal(signal.SIGINT,signal.SIG_DFL); os.execvp("xcrun",sys.argv[1:])' \
  xcrun simctl io "$phone" recordVideo --codec=h264 "$out/safari.mp4" > "$out/video.log" 2>&1 &
movie=$!
sleep 2
kill -0 "$movie"
phase=XCUITest
# Xcode runs once by default. -test-iterations accepts only counts above one.
xcodebuild "${common[@]}" test-without-building -only-testing:"Probe/SafariTests/test$mode" \
  -resultBundlePath "$out/Probe.xcresult" 2>&1 | tee -a "$log"
kill -0 "$movie"
stop_video
phase=test-result
xcrun xcresulttool get test-results summary --path "$out/Probe.xcresult" > "$out/summary.json"
python3 -c 'import json, sys; s=json.load(open(sys.argv[1])); sys.exit(0 if s["passedTests"] == s["totalTestCount"] == 1 else 1)' "$out/summary.json"
if [[ $mode == Reader ]]; then
  phase=reader-evidence
  grep '^PROBE:' "$out/preview.log" | tee -a "$log"
  # Don't count a tap as chapter arrival, or a left swipe without Forward history.
  awk '/^PROBE: .* chapter 1-closed/ && n==0 {n=1}
       /^PROBE: .* chapter 2-closed/ && n==1 {n=2}
       /^PROBE: .* chapter 1-open/ && n==2 {n=3}
       END {exit n!=3}' "$out/preview.log"
fi
phase=video-validation
PYTHONPATH="$RUNNER_TEMP/decoder" python3 "$here/check_video.py" "$out/safari.mp4" "$mode" 2>&1 | tee -a "$log"
# Keep the verified timeline in one annotation (GitHub limits per-step notices).
summary=$(grep 'PROBE:' "$log" | sed 's/^.*PROBE: //' | paste -sd ';' -)
echo "::notice title=$mode::${summary//%/%25}"
if [[ $mode == Reader ]]; then
  phase=reader-boundary
  for outcome in inset-open=true inset-close=false reader-x19=false reader-x20=true reader-x24=true reader-partial-back=false reader-back=false reader-closed-partial-forward=false; do
    grep -Fq "PROBE: ${outcome%=*} drawer=${outcome#*=}" "$log" || { echo "::error::Missing $outcome"; exit 1; }
  done
fi
