# G1 mobile reader handoff

> Historical snapshot, not a current task list. Recheck the current source, approved G1 criteria, proof inventory and `AGENTS.md` before resuming. The instructions below do not authorize edits or goal writes.

## Resume objective

The user asked to implement the missing behavior and proof needed to finish **G1**, then requested a pause and this handoff so work can resume on a laptop. Do not assume G1 is finished or mark it `done` from author-local Storybook passes alone.

### Approved outcomes

- **G1 — Uninterrupted mobile reading:** Users naturally enter the implicit reading state by starting to read and **scrolling down in a content view**. There is no explicit mode toggle and no requirement to manually hide each control. Both header and navigator remain hidden through the complete story unless deliberately revealed. Content remains usable after released, canceled, or interrupted gestures.
- **G1.1 — Hidden controls remain hidden:** Ordinary content scrolling in both directions and ordinary text interactions do not reveal controls. Upward scrolling to reread is normal reading, not a reveal action. Deliberate gestures beginning at designated top/left screen locations are acceptable.
- **G1.2 — Chapter progression preserves reading:** A reachable Next Chapter button advances to the correct chapter at its actual top, with both controls hidden. Repeat this through every published chapter and the story-end screen.

“Full reader” does not require hiding native browser chrome or invoking an OS fullscreen API.

## State at the pause

Implementation and focused regression changes are present. The last E2E worker has finished its tooling corrections. Final independent verification, production-app browser execution, and goal/proof documentation reconciliation are **not complete**. The immediate blocker is an unused `userEvent` binding in `OrdinaryReadingKeepsHiddenControlsHidden` in `src/ReaderMode.stories.tsx`.

The last `git status --short` showed these tracked modifications, with **no staged entries**:

```text
.storybook/test-runner.ts
docs/development-and-release.md
package-lock.json
package.json
src/App.stories.tsx
src/App.tsx
src/ReaderMode.stories.tsx
src/components/header.tsx
src/components/navigator.tsx
```

New files include:

```text
scripts/run-mobile-reader-e2e.cjs
src/hooks/useReaderEdgeReveal.ts
tests/mobile-reader.e2e.cjs
handoff.md
```

Earlier in the session the preceding test/documentation changes were staged; the index subsequently changed outside this agent's operations. Recheck the actual repository state rather than assuming that earlier snapshot still applies. This agent did not stage, unstage, commit, push, or publish.

**Transfer warning:** Untracked files do not travel with an ordinary branch checkout/pull. Preserve the new files as well as tracked changes when moving to the laptop. Do not automatically stage or publish to transfer them.

## Implemented behavior

- Mobile reader mounts now start with the navigator closed, making chapter content immediately available.
- Downward chapter scrolling hides both controls; ordinary upward mobile scrolling does not reveal them.
- The header no longer uses MUI's switching temporary/persistent `SwipeableDrawer`. It is a nonmodal `Box`, with hidden controls not accepting pointer interaction.
- `useReaderEdgeReveal` recognizes designated-origin gestures without preventing normal browser scrolling. It clears gesture state on touch end/cancel and multitouch, and attaches passive listeners to the same-origin reader iframe.
- Top and left origin regions use 60px limits and a 60px, direction-dominant reveal displacement. The hook is active on touch reader routes when both controls are hidden.
- iOS left-edge navigator reveal remains disabled to avoid claiming the browser's edge gesture. Reveal the header deliberately, then use the accessible navigator button instead.
- The navigator's MUI swipe-to-open path is disabled; the app owns reveal recognition. Explicit opening/closing still works.
- Selecting a chapter in the mobile navigator closes its overlay, including selecting the already-current chapter.
- Leaving a reader route restores the header. Reader-to-reader transitions, including Next Chapter and `/reader/end`, do not reset hidden controls.
- Reader chapter loading, encryption, storage, and Next Chapter implementation were not redesigned.

Stable state locators:

```text
[data-reader-control="header"]
[data-reader-control="navigator"]
data-reader-control-open="true" | "false"
[data-reader-reveal-surface="true"]
.app-scroll-container
iframe[title="Embedded Content"]
iframe[title="External HTML"]
```

There are **no separate `[data-reader-reveal="header"|"navigator"]` overlay elements** in the implementation. Real edge input is delegated from the app surface/reader iframe.

## Verification evidence so far

These are task-run observations, not proof-inventory entries:

- Before the app fixes, the full suite had 37 passes and two cancellation failures; all 32 pre-existing stories passed.
- After the app changes, the implementation worker reported a focused pass of 11 selected Storybook cases.
- After fixing the independently reviewed route-exit regression, the worker reported **12 selected cases passed**. Unrelated cases/suites were excluded by the tag filter.
- The route-exit test initially escaped the Storybook-owned history on Back; it now creates an app-owned Home history entry before checking Back.
- An independent reviewer found the non-reader header-access regression; it was fixed and covered. That reviewer has not yet reviewed the follow-up or the integrated E2E tooling.
- The production E2E worker's first run stopped at TypeScript unused-symbol errors. The app worker subsequently removed unused header props and gesture-story destructuring.
- The E2E worker completed the second tooling pass and reran `npm run test:e2e:mobile-reader`. The production build still failed with `TS6133: 'userEvent' is declared but its value is never read` in `OrdinaryReadingKeepsHiddenControlsHidden`, at `src/ReaderMode.stories.tsx(353,26)` in that run. Primary inspection confirmed that this story still destructures the unused binding. **No browser cases ran.**
- The E2E worker reported `node --check scripts/run-mobile-reader-e2e.cjs` and `node --check tests/mobile-reader.e2e.cjs` passed. These syntax checks do not prove browser behavior or TypeScript correctness.
- Scoped `git diff --check` calls passed, with line-ending notices only.
- No final full Storybook run, lint, or production browser result exists for the integrated implementation.

## Production browser tooling: corrections complete, execution blocked

`package.json` now declares Playwright **1.60.0** directly and adds:

```powershell
npm run test:e2e:mobile-reader
```

The runner builds the shipped SPA, starts an owned Vite production preview on a free localhost port, runs Node browser tests, then closes its preview. It does not install browser executables.

The tests use a fresh unauthenticated Chromium mobile context and actual checked-in published SoWB metadata/content, with no request mocks. SoWB currently has two unsecured published chapters; the test covers that complete current manifest, not all encrypted titles or supporter access. Reader controls and Next do not require comments/auth to succeed; hosted comments may receive ordinary read requests. Tests must never exercise live comment, reaction, notification, subscription, or login writes.

The implementation observes request methods and asserts no non-read requests occurred; it does not proactively block writes. Runner wording now describes this accurately. Reading-only interactions remain essential; observation is not a mutation-prevention mechanism.

Four stable test titles were added:

1. `G1.1 — first prose scroll naturally hides both controls; ordinary scrolling and text interaction keep them hidden`
2. `G1.1 — canceled gestures preserve reading scroll; only designated header and navigator origins reveal controls`
3. `G1.2 — revisiting a real chapter from the navigator then using Next Chapter starts the destination at its top`
4. `G1.2 — reachable Next Chapter traverses every published SoWB chapter and the real end screen with controls hidden`

### Final E2E worker result

The last background worker has **completed**. No pending worker result is needed to resume on the laptop. Its follow-up changed only `tests/mobile-reader.e2e.cjs` and `scripts/run-mobile-reader-e2e.cjs`; it did not fix app-owned TypeScript or restart broader verification.

It corrected the supplied harness issues:

- `edgePoint` now uses actual designated top/left viewport origins and verifies hit targets against the app surface/reader iframe, without requiring nonexistent reveal overlays.
- Next Chapter reachability now uses `x`, `y`, `width`, and `height`, clips to the actual viewport, and verifies the real button hit target.
- Prose touch-point selection now accommodates the requested direction/distance so native drag endpoints stay inside the viewport; it targets the embedded reader's actual prose.
- Chapter readiness requires a successful response for the manifest-mapped content path and distinct runtime content. Navigator selection must close the overlay.
- Runner wording now accurately says non-read requests are observed and cause a failure, not blocked. No request mocks were added.

Primary inspection confirmed the corrected edge/hit-target, geometry, successful-response, and observation code is present. Runtime behavior remains unverified because the build stopped before launching the browser test process. Browser executable availability was not assessed.

**Immediate resume action:** remove the unused `userEvent` destructuring from `OrdinaryReadingKeepsHiddenControlsHidden` (retain `canvas`), then run independent verification. This small source correction was intentionally left undone to respect the requested pause.

## Remaining work, in order

1. Inspect repository state and preserve user edits. Read [product goals](.opencode/docs/goals.md) and the [proof inventory](.opencode/docs/goal-proof.md) before mapping/verifying.
2. Fix the confirmed unused `userEvent` binding in `OrdinaryReadingKeepsHiddenControlsHidden`. The E2E tooling correction pass is complete; do not restart it or assume browser results exist. No unrelated feature changes.
3. Assign independent read-only verification to Verifier: production reader E2E, full Storybook interactions, build, and lint. Give each long command an explicit **600000ms** shell timeout. For interactive Windows browser work use only `browser_cli`, never a shell fallback. If browser/dependency environment is blocked, stop and ask the user to repair it.
4. Review the integrated app and browser-tooling changes independently. Check genuine native touch scrolling, cancellation/release follow-ups, iframe origins, chapter identity/top, owned server/context teardown, and route exit. Do not weaken failing goal assertions.
5. Reconcile actual behavior and evidence before proposing documentation changes. Follow `/discover-goals` for preview and explicit human approval before authoritative goal/proof writes. Route `AGENTS.md` maintenance to Worker with explicit `agent-maintenance` assignment.
6. Replace stale implementation-specific text in `docs/development-and-release.md` about MUI swipe recognition and the old failing cancellation cases. Add the verified E2E command, services/content scope, prerequisite/cleanup ownership, and exact selector support. A physical iOS checklist has already been added there.
7. Report each acceptance criterion as satisfied, incomplete, or unverified. Do not mark G1 `done` while required proof remains missing.

### Commands

Focused Storybook tag (supported; exact-title PowerShell quoting has a documented gap):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command ".\scripts\run-storybook-tests.ps1 -ExtraArgs '--includeTags','mobile-reader-g1'"
```

Final broader checks:

```powershell
npm run test-storybook
npm run test:e2e:mobile-reader
npm run build
npm run lint
git diff --check
```

Focused production Node selectors accepted by the new runner (confirm collection after tooling correction):

```powershell
node scripts/run-mobile-reader-e2e.cjs --test-name-pattern=G1[.]1
node scripts/run-mobile-reader-e2e.cjs --test-name-pattern=G1[.]2
```

The package/lock dependency change was installed locally with `--ignore-scripts`. The worker reported npm audit findings; no audit repair was authorized or performed. On the laptop, ordinary dependency/browser setup is the user's prerequisite, not a tester repair assignment.

## Documentation and proof rules

- `.opencode/docs/goals.md` currently has G1 `partial`, G1.1 `partial`, G1.2 `untested`; do not blindly advance those labels.
- Every leaf requires multiple independent automated tests including qualifying production-implementation E2E proof. Storybook mocks are supporting regression evidence, classified `unit` by this project's contract.
- **`goal-proof.md` is a current automated test-reference inventory, never a log.** Keep stable test IDs, exact commands, environment, required boundary scope, prerequisites/cleanup ownership, and proof gaps. No dates, history, run results/counts, temporary artifacts, session/tool details, or source line numbers.
- The existing inventory needs references for natural entry and the new production tests once inspected/verified. Do not relabel the fixture-based tests as E2E.
- Native physical iOS Safari scrolling, browser chrome, and OS-interrupted gesture recovery are still unverified. Chromium CDP touch input is stronger than DOM-dispatched events but is not device proof. A physical-device checklist is in the development guide; manual results supplement rather than replace the automated proof contract.

## Safety and scope

- Never stage, unstage, commit, push, or publish without an explicit user request.
- Do not run `pipeline.ps1`, deployment scripts, or `npm run deploy` as validation.
- Do not read secrets, log credentials, mutate hosted comments, or install/repair browsers from a tester assignment.
- Preserve HashRouter `/library/` compatibility, chapter URL/state synchronization, and metadata containing both `chapterId` and `chapter`.
- Leave book sources/generated `public/` data, encryption/supporter eligibility, OAuth redirects, Netlify functions, and side apps unchanged.
- Do not read large JSON in full; inspect schema/invariants programmatically and retain only fields needed by consumers. Do not read PNGs for this task.
