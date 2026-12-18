---
name: ios-safari-simulation
description: Prepare or interpret the Native Safari navigator GitHub Actions diagnostic for iOS Simulator, including the three history controls and the reader gesture recording. Not for desktop WebKit or physical-device acceptance.
---

# Native Safari navigator simulation

Use this to investigate whether Safari history gestures compete with the chapter navigator. XCUITest drives the installed Mobile Safari in an iPhone 16 simulator, not a web view or a JavaScript gesture replay.

## Before a run

1. Identify the exact candidate. The harness lives on **`diagnostics/ios-navigator`**, not `dev`. This guide describes `b522bc0`. Inspect the branch without switching the main checkout:

   ```sh
   git show diagnostics/ios-navigator:.github/workflows/ios-navigator.yml
   git show diagnostics/ios-navigator:scripts/ios-navigator/record.sh
   ```

   Compare `SafariTests.swift`, `preview.py` and `check_video.py` in that directory at the candidate SHA if it differs. Confirm the intended reader changes are actually in the candidate. Uncommitted `dev` edits are not tested.
2. Require a public repository with Actions enabled and GitHub-hosted `macos-15` runners. Private repositories skip the controls. Treat source, logs, annotations and captures as public. Use only tracked public SoWB chapters. No private sources, credentials, login, hosted comments/inbox or other hosted data operations. Do not regenerate content or publish anything to Pages or Netlify.
3. **Stop unless explicit user approval covers the source push and Actions run.** Standing approval for a series of diagnostic snapshots applies only within the task and scope granted, never to a new task. Staging needs separate approval. Have the authorized operator push the reviewed candidate from an isolated checkout to `diagnostics/ios-navigator`. That branch push is the trigger; there is no manual dispatch or PR trigger. Do not push `dev`, force-update the branch or manufacture retries. For an existing run, skip the push entirely.
4. In Actions → **Native Safari navigator**, match the SHA, run ID and attempt before interpreting results. No personal token, signing identity or app secret is needed by the probe. The workflow uses read-only contents access and does not persist checkout credentials.

## What runs and what counts as PASS

Each job has its own disposable VM and fresh simulator history. The workflow selects Xcode 16.4, creates an iPhone 16 on iOS 18.5, builds the `Probe` UI tests during boot and installs the hash-pinned `imageio-ffmpeg` wheel from `decoder.txt` into temporary storage. Reader alone uses Node 22, `npm ci --no-audit --no-fund` and `npm run build`. The preview binds only `127.0.0.1:48129`, checks `/A`, then records H.264 while XCTest runs. Do not run `record.sh` standalone on a shared machine.

1. **Control × 3.** All three independent `record.sh Control` jobs must pass. Fail-fast is off. Each requires one test passed out of one and ordered video evidence: blue → orange → blue-left/orange-right split → orange again (cancelled Back) → blue (Back) → orange (Forward) → green end marker. The split must last at least four consecutive samples at 10 Hz. A decodable movie, one green sample job or a `Ready` notice is insufficient. If any control fails, stop: Reader is gated, not tested.
2. **Reader × 1.** After the matrix passes, require one test passed out of one, ordered `reader-evidence` observations **`chapter 1-closed` → `chapter 2-closed` → `chapter 1-open`**, video validation (blue → orange → green), **then** `reader-boundary` below. The Reader summary notice precedes that last gate. The video check verifies capture markers, not the intervening gesture outcomes.
3. **Review the actual motion separately.** Correlate `safari.mp4` with gesture names, screenshots and chapter observations. Drawer state alone is not video evidence: `false` cannot distinguish a native preview that snapped back from no response. Check whether history moved or committed. Neither partial nor full Forward starting with the drawer open has a required drawer result, and the gates do not require a final return to chapter two. Report ambiguous motion as unknown, even on a green workflow.

### Reader synchronization and boundary

The served copy samples route, loaded iframe document and drawer every 250 ms and reports changes. `/state` returns the last observation (initially `loading`), not a fresh event for every gesture. XCTest polls up to 40 times per wait (0.5 s each): `1-closed` before opening the navigator, `2-closed` after selecting `02 Birmingham` and after each margin trial (closing the drawer if needed), then `1-closed` before the short closed-drawer Forward and again before the open-drawer trials. A visible toggle is not chapter arrival. `Missing observed chapter` is an XCTest synchronization failure, distinct from the later ordered log check.

Distinguish the two Safari Back button traces by their full labels:

- **Fallback:** `PROBE: explicit Back button` follows `reader-back` when the drawer opened. XCTest closes it and taps Back to establish Forward history. Do not credit the Back swipe.
- **Setup:** Two seconds after `reader-closed-partial-forward` returns, XCTest reads `/state` once. `2-closed` yields `PROBE: closed Forward committed; explicit Back button for setup`. XCTest taps Back to restore Forward history for the open-drawer trials. This is not evidence that the earlier Back swipe failed. `1-closed` yields `PROBE: closed Forward remained on chapter one` without a tap. Any other or unreadable result fails with `Unknown closed Forward result`.

After the inset gestures, XCTest starts matching rightward partial drags **19, 20 and 24 points from Safari’s left edge**, ending at 38% width with a 2.5 s hold. These are start positions, not travel distances. The candidate excludes iOS drawer **opening** starts strictly less than 20 CSS px from either viewport edge; exactly 20 remains eligible. Closing is unchanged. The left-side trials do not measure the right-side cutoff or directly report DOM touch coordinates.

`reader-boundary` requires all eight `PROBE: <name> drawer=<boolean>` entries in `run.log`. XCTest samples existence of the **Close chapter navigator** button after each drag, before corrective taps:

| Expected | Gesture names |
| --- | --- |
| `true` | `inset-open`, `reader-x20`, `reader-x24` |
| `false` | `inset-close`, `reader-x19`, `reader-partial-back`, `reader-back`, `reader-closed-partial-forward` |

## Evidence and failure triage

- Public annotations: `Ready` means compile and boot completed. On failure look for `Failed during <phase>` and selected log excerpts. A `Reader trace` may combine probe lines from `run.log` and `preview.log`; it is not a merged chronology. For `reader-boundary`, compare `Missing <name>=<boolean>` with the actual logged value or absent gesture. Missing success annotations do not locate a failure by themselves.
- Artifacts: `control-<sample>-<attempt>` and `reader-<attempt>`, retained **3 days**. Upload is attempted even on failure. Use authorized access only; if unavailable, request the relevant sanitized evidence rather than credentials. Expect `run.log`, `boot.log`, `preview.log`, `video.log`, `safari.mp4`, `Probe.xcresult` (including screenshot attachments) and `summary.json` as phases complete. `failure.png` is best effort. An upload success is not a test success.
- For setup failures check the named phase against the runner image, runtime, build output, pinned decoder availability and boot log. For `preview`, check the exclusive port and `/A` response. For `recording` or `XCUITest`, inspect `video.log`, the failed accessibility label and screenshots. For `test-result`, check both counts in `summary.json`.
- For `reader-evidence`, compare `preview.log` with the required sequence. Check the route IDs (`5834f88d`, `3bc825ba`), matching iframe document key, minimum 100 body text characters and drawer attributes before attributing missing observations to a gesture. For `video-validation`, compare the missing states and sampled timeline with the movie; software decoding has a 90-second timeout. Do not weaken the gates to obtain green results.
- Each recording step has a **21-minute** outer limit inside a **25-minute** job limit. Stop on timeout and report incomplete evidence; no automatic reruns. The exit trap interrupts and waits for its recorder, stops its preview and boot processes, and shuts down and deletes only its own simulator. A hard cancellation can interrupt cleanup and upload. Never kill unrelated processes or reset other devices.

Report the SHA, run/attempt, three control results, Reader phase and result, evidence inspected and remaining unknowns. In run `50389592379` all three control videos independently verified a split of about 2.5–2.7 seconds. Reader job `155467933673` finished XCTest and recording, failed at `reader-evidence` and uploaded artifacts. Reader video validation never ran. That was neither a startup failure nor proof of a reader transition; the root cause was not established.

In run `50394900352` (`dbf2628`), the 19/20/24-point starts logged `drawer=false/true/true` respectively. The short closed-drawer Forward reached `2-closed`, then XCTest failed waiting for `1-closed`. Those matching drawer observations did not constitute a `reader-boundary` pass. `b522bc0` changes only the diagnostic’s handling of this Forward outcome, not the reader. The earlier run provides no result for the new snapshot.

Even a complete PASS applies only to that simulator configuration and candidate. It does not prove physical iPhone behavior, paid access, live integration or G1 acceptance. Keep the current-preview checks and explicit human approval separate.
