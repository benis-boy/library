# Development, verification, and release

For a change-by-change release decision map and copy/paste recipes, start with [Publishing: choose the safe path](../PUBLISHING.md).

This guide is for safely checking library, reader, gallery, settings, supporter-access, and comments changes before an intentional release. Local checks do not publish the site or provide proof that the separately hosted production services are configured correctly.

## Repository and release boundaries

- The shipped frontend is the Vite React/TypeScript SPA under `src/`; runtime book and gallery data is supplied under `public/`.
- `npm run build` runs `tsc -b && vite build`. `npm run lint` runs ESLint.
- There are no checked-in `.github` workflows. `npm test` runs Node suites only. Do not treat a successful push or a GitHub Pages hosting configuration as evidence that build, lint, or behavior checks ran. The repository alone also does not establish what build checks may be configured in an external hosting account.
- `npm run check:release` runs the entire local Pages validation without publishing. `npm run deploy` runs that validation itself, publishes the checked snapshot and verifies the live files. A successful publish needs no duplicate manual checks. See [the Pages contract](../PUBLISHING.md#pages-one-command-one-result).
- Before staging a release, run `npm run preflight:release`. This fast, read-only scope and prerequisite check includes actionable failure details on stdout and returns nonzero on blockers. It does not build, run tests, stage, push or publish. See [the automatic preflight](../PUBLISHING.md#2-safe-common-workflow).
- `pipeline.ps1` prepares content only and rejects `--commit` before generation. Even without `--book` it processes gallery assets/manifest, updates general cache versions and `src/cacheVersions.json`, and may require strict gallery review. With `--book`, it also regenerates selected book outputs and book cache versions. Never run it as a frontend pretest.
- `netlify.toml` names the functions directory but has a placeholder `echo` build command; it does not build or start a local full stack. The existence of Netlify function source does not prove the hosted function deployment, environment variables, or endpoint configuration.
- `deployment/deploy-netlify.ps1` is also unsafe as a standalone pretest: it stages Netlify paths and commits (including any other already-staged work), deletes/recreates the local `netlify` branch in a temporary worktree, and force-pushes `origin/netlify`. It does not run the quality checks. Source `git push`, frontend Pages publishing, and backend branch publishing are distinct operations; none establishes that all regression tests passed.

## Safe frontend pretest

From the repository root with Node 22.14+ and Python 3.10+, install dependencies and run the complete local gate (use `--with-deps` for browser libraries on supported Linux hosts):

```sh
npm ci
npx playwright install chromium webkit
npm run check:release
```

`npm ci` replaces the local `node_modules` tree based on the lockfile. For a separate WebKit cache, set `READER_WEBKIT_BROWSERS_PATH` to its installation directory. The local gate runs lint, Node, Python fixtures, production build and gallery validation, both reader engines and the full Storybook suite. Use the focused commands below for diagnosis, not as additional mandatory release steps. Test the gate itself with `npm test -- scripts/pages-release.test.cjs scripts/gallery-release.test.cjs` and `python -m unittest deployment.test_gallery_approvals`. These use synthetic artifacts and simulated upload/HTTP results, not live publication.

### Offline Node tests

With Node 22.14 or later and project dependencies already installed, run all Node suites or select files and directories from the repository root:

```sh
npm test
npm test -- netlify/functions
npm test -- scripts/run-unit-tests.test.cjs src/storybook/bookFixtures.test.cjs
```

`scripts/run-unit-tests.mjs` discovers `.test.cjs`, `.test.js` and `.test.mjs` files under `scripts`, `src` and `netlify/functions`. It skips links, hidden directories, `node_modules`, `build`, `dist`, `out`, `coverage` and `storybook-static`. Use literal relative paths with on-disk spelling, either slash style and quotes around spaces. Overlapping selections run once. A typo or empty selection stops the whole run before execution; no discovered tests or a failing suite also returns nonzero.

Run only in a trusted checkout: matching files, including untracked ones, execute as code. The runner uses Node built-ins and does not install dependencies or launch Storybook interactions or browser E2E. Some suites use local subprocesses and loopback sockets. For focused checks you can still invoke Node directly:

```powershell
node --test netlify/functions/patreon-oauth/patreon-oauth.test.cjs
node --test scripts/playwright-cli-config.test.cjs
node --test scripts/playwright-cli-capture.test.cjs
node --test scripts/playwright-cli-launcher.test.cjs
node --test scripts/run-storybook-tests.test.cjs
node --test src/storybook/bookFixtures.test.cjs
```

For the optional local-auth/build boundary, run only its focused cases (the exact selector is also the verification used for that contract):

```sh
node --test --test-name-pattern='^(accepts only a structurally valid local Patreon token|development endpoint fails closed for absent or malformed optional credentials|development endpoint serves validated token without caching and ignores other requests|development endpoint rejects hostile or malformed Host before loading credentials|development endpoint rejects hostile or malformed Origin and fetch metadata before loading credentials|development endpoint accepts only explicit local hosts and same-origin browser requests|Vite registers the credential reader only for development serving)$' scripts/localDevAuth.test.cjs
```

The OAuth test uses mocked Patreon responses; it does not call Patreon or prove the live OAuth configuration.

### Behavior checks in Storybook

Interaction tests are meaningful `play` flows in `src/**/*.stories.tsx`. The portable Node runner builds Storybook, serves `storybook-static` on loopback port 6007 by default, runs the interaction suite, and cleans up only the server it started. Node.js and npm dependencies from `npm ci` are required. The default command is structurally cross-platform (Linux/WSL and Windows); Linux runner behavior is exercised by focused tests, but Windows runtime verification has not been performed:

```sh
npm run test-storybook
```

The runner builds before checking/starting its server. If port 6007 is occupied it stops with an error and leaves the existing process alone; use `--port <number>` to choose another port. Runner flags are passed as individual process arguments without shell evaluation, so passthrough and values containing spaces remain intact. For example, use the installed CLI's supported selectors with `npm run test-storybook -- -- <runner options>`; the `--` after the npm separator is passed through to Jest. Confirm supported runner options with `node_modules/.bin/test-storybook --help`. The former Windows-only PowerShell runner remains available as `npm run test-storybook:windows`.

Storybook interaction stories use small, deterministic synthetic chapter fixtures in `src/storybook/bookFixtures.ts`. Their navigation HTML is served by Vite middleware during development and emitted as static assets for the interaction runner; metadata and chapter source responses are intercepted by the story harness. Fixtures are not added to the app's `public/` runtime content. Storybook no longer imports ignored `book-data/*_raw` files or serves the root `book-data/` directory, so these flows do not require private/local chapter data. Mocked authentication does not require credentials.

Install a browser for Storybook's Playwright-based interaction runner if one is not already installed:

```sh
npx playwright install chromium
```

Linux machines may need the browser system libraries as well; Playwright provides `npx playwright install --with-deps chromium` for supported Linux distributions, though installing system packages can require elevated privileges. The optional source-only devcontainer below installs these as part of first-time setup.

The mobile-reader G1 regression stories can be selected in the portable runner with `npm run test-storybook -- -- --includeTags mobile-reader-g1`; the legacy Windows runner remains available as `npm run test-storybook:windows -- -ExtraArgs '--includeTags','mobile-reader-g1'`. The Reader Mode stories cover the approved reader motion policy with generated synthetic chapter HTML, projected metadata, and mocked comments. Coverage checks scroll-linked intermediate travel, distance-only upward qualification and waiting, diagonal movement, endpoint snapping, coalesced compensation/reversal, multi-touch cancellation, recovery at multiple depths, top-boundary continuation and fresh gestures, wheel-run completion and reversal, independent navigator behavior, and Next Chapter preservation. These remain fixture-based Chromium interactions using programmatic scrolling/synthetic touch; they do not prove native iOS Safari or Android Chrome boundary, momentum, or OS-gesture behavior, nor production-service integration.

The `App/Whole App` flows exercise navigation, reading, and gating; the `App/Notifications` and `Comments/Thread` flows use in-memory mocks. `FullAppHarness` substitutes a mock Patreon provider and clears the comment-load cache when installing and removing a mock comments dataset. This isolates stories that reuse the same chapter and reader. In notification interactions, scope clicks to the notification article: a matching comment can also be mounted behind the dialog. These flows check frontend behavior only, not real Patreon, Netlify, or Upstash integration. To explore these interactions manually, run `npm run storybook` and open `http://localhost:6006/`.

Storybook copies only selected public assets (`assets/`, `homepage-preview.png`, and `pfp.png`); it does not copy production navigation or chapters over the synthetic fixtures. This keeps fixture data out of the shipped frontend and avoids copying root book sources into `storybook-static`. Do not treat the mock stories as real Patreon, Netlify, or Upstash integration evidence.

## Run the shipped frontend locally

Start Vite from the root:

```powershell
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173/library/#/`. Vite's base path is `/library/`, and routing uses `HashRouter`; reader routes have the form `/library/#/reader/:bookId/:chapter?`. `npm run dev:browser` instead listens on port 5173 and opens the app. For a production-bundle smoke check, run `npm run build`, then `npm run preview -- --host 127.0.0.1` and open `http://127.0.0.1:4173/library/#/`.

The local app uses checked-in runtime content and can exercise frontend loading, routes, library/reader/gallery/settings UI, and local browser state. A source-only checkout can build without `admin.secret`: production builds do not read or bundle this optional, gitignored local login fixture. On Vite development `localhost` or `127.0.0.1`, clicking login asks a dev-only, loopback-restricted endpoint to load and validate the file at the repository root. If it is absent or invalid, login stays unauthenticated and shows a generic console warning; local development deliberately does not fall back to live Patreon OAuth. If present and valid, the fixture still bypasses live eligibility verification and is not an isolated comments identity. Do not create, copy, log, or publish credentials for ordinary pretesting. A production bundle served with `npm run preview` does not enable that development endpoint: login starts real Patreon OAuth with the production GitHub Pages redirect, not a localhost callback. Code exchanges still target the hosted OAuth function.

The endpoint requires a loopback socket and an explicit `localhost` or `127.0.0.1` Host (with an optional port in 1–65535); IPv6 Host names are not enabled, matching the provider's hostname policy. An Origin header, when present, must match the request's scheme, hostname, and port. Fetch metadata, when present, must indicate `same-origin` or `none`; cross-site and same-site requests are denied before reading credentials. Ordinary same-origin GETs without Origin remain supported. Responses are not cached and expose no CORS permission.

This `admin.secret` file is only a trusted, developer-provided saved local Patreon verifier response used for optional development login. Validation checks its structure only, not a signature or live eligibility. Fabricated fields do not establish a real signed comments identity or valid decryption keys; a saved real identity can still act against the hosted comments service. It is distinct from the deployment encryption key files. Actual encryption keys remain required for intentionally encrypting paid book data; optional local authentication does not change the content-publishing requirements.

### Bounded reader stress runs

Use the reader runner instead of starting Vite and looping `node --test` by hand. It builds once, uses a single owned loopback preview, runs each iteration in a new Node test process and stops at the first failure or timeout. A focused run does not replace full regression checks.

```powershell
npm run test:stress:reader '--' --webkit --repeat=10 '--test-name-pattern=direct tap'
npm run test:stress:reader '--' --repeat=5 '--test-name-pattern=G2.2.*retry' --iteration-timeout-ms=60000 --total-timeout-ms=300000
```

Chromium is the default. Stress runs default to 10 iterations (1–100), 2 minutes per iteration and 15 minutes overall. `test:e2e:mobile-reader` and `test:reader:webkit` use the same supervisor for one iteration with a 10-minute iteration limit and 15-minute total. Both deadline options take positive integer milliseconds (maximum 30 minutes per iteration, 60 minutes overall). The total clock includes the build, preview startup, all iterations and shutdown. The first deadline wins. Allow time for cleanup beyond that deadline before any external job limit.

`scripts/reader-watchdog.cjs` runs outside the build and preview worker. On timeout it targets that worker's process tree (Windows) or dedicated process group (POSIX) and exits **124**. A cleanup warning means termination was not confirmed. The summary separates completed passes and failures, the timed-out iteration, and unfinished work. A timeout during startup or shutdown still fails the run even if no iteration timed out. Empty selections and skipped tests are not passes. Check the individual TAP titles as well as the iteration counts.

`npm test -- scripts/run-mobile-reader-e2e.test.cjs` uses disposable fixtures, including a hanging test with a child process and a stalled preview shutdown. It checks that the owned port can be rebound. It never launches the app or a browser.

### Reading continuity across interruptions (G2)

Use `npm run test:e2e:mobile-reader` for both motion and continuity. The G2 journeys locate a paragraph in the middle of real public SoWB prose, then check that the same paragraph is visible after dismissing navigation, rotating the viewport, and using Home → Continue with and without a font-size change. The reader must still accept a new touch pan. A matching chapter URL alone is not enough. The interruption tests also abort one local chapter request for Retry and hold another until a newer navigator selection has loaded, then release the stale request. These are controlled network conditions, not live outage tests.

`npm run test-storybook` includes the mocked inbox, attachment and paragraph-comment return paths. They check the original or intentionally targeted passage, dismissal of overlays, hit testing and resumed scrolling. The G1 tag alone does not collect them. In Windows PowerShell, use `npm run test-storybook '--' '--includeTags' 'mobile-reader-g1'` for the narrower reader set and confirm collection.

Bookmarks retain the original numeric offsets and may also store a paragraph index, fraction, width and font description. They contain no prose. `npm test -- src/storage/readerScroll.test.cjs` checks the legacy and malformed-anchor fallback. Explicit Next Chapter arrivals and notification targets are not ordinary bookmark resumes.

### WebKit compatibility before native iOS verification

On Windows or WSL, use the project's Playwright version and install its WebKit binary in the same environment that runs the tests:

```sh
npx playwright install webkit
npm run test:reader:webkit
```

Linux may also need WebKit's system libraries. If using `PLAYWRIGHT_BROWSERS_PATH`, set it consistently for installation and execution. Keep Chromium installed for the independent `test:e2e:mobile-reader` checks.

`tests/reader-webkit.cjs` uses the same loopback production build and public SoWB chapters as the Chromium runner. It runs iPhone SE and iPhone 13 portrait profiles and iPhone 13 landscape. Fresh contexts block service workers, external requests and writes. The tests use browser taps for navigation, programmatic scroll displacement and synthetic iframe contacts for header tracking, qualification, top recovery and edge arbitration. They check actual layout and control state, not native finger delivery. Blocking external assets also means these checks do not certify remote font loading.

[Playwright WebKit](https://playwright.dev/docs/browsers#webkit) is a patched engine, not branded Safari. Neither Windows nor WSL can run [Xcode's iOS Simulator](https://developer.apple.com/xcode/system-requirements/). If an authorized Mac becomes available, serve the same production build there on loopback, open the reader URL in Safari and choose [Develop → Enter Responsive Design Mode → Open with Simulator](https://developer.apple.com/documentation/safari-developer-tools/responsive-design-mode). Test inside **Simulator Safari**, not the viewport preset. Use [Safari Web Inspector](https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios) to compare the checklist below with the toolbar expanded/collapsed, in both orientations, and during interrupted drags. Check the actual visible viewport, first and last prose, and the timeline for long frames or unexpected scroll jumps. Simulator does not reproduce phone GPU performance. A cloud Mac or device service requires separate access and approval before transferring code or exposing a preview.

Keep both SE navigation cases: one lets the browser automation scroll the target into view during `tap()`, the other scrolls it into view first. Inspect `nextTrace` failure samples relative to `click` so positioning before a tap is not confused with destination restoration. On Simulator, also compare the reader's `100vh` bounds and the navigator's `100dvh` bounds to `visualViewport.height` as Safari's toolbar changes. [WebKit's viewport units](https://webkit.org/blog/12445/new-webkit-features-in-safari-15-4/) can differ when browser controls take up space; fixed profile dimensions do not simulate this.

From Windows/WSL without a Mac, [hosted iOS Simulator Safari](https://docs.saucelabs.com/web-apps/live-testing/live-cross-browser-testing/#test-on-a-mobile-browser) is an alternative to local Xcode. Select a virtual iOS device rather than a desktop Safari viewport. A local-only preview would need a separately approved private connection restricted to that preview. Do not expose the workspace or dev server.

Reserve physical-device testing for one consolidated final pass after automated checks and other work are complete. A simulated result cannot certify physical smoothness or replace device evidence.

### Native iOS reader verification

The production-preview automated reader command is `npm run test:e2e:mobile-reader`. It builds the shipped frontend and exercises real public SoWB content without chapter mocks. The browser context blocks service workers, external requests and non-read HTTP requests before sending them. Use the unfiltered command for mobile-reader verification; confirm actual collected tests before treating any forwarded selector as isolated coverage. Chromium native panning is not physical iOS/Android proof, and unsecured SoWB does not cover supporter-access boundaries.

The frontend tester owns these checks, not the product/test author. The startup check taps Home but only checks actionability for external Patreon controls. Chromium/CDP touch cases include intermediate paint during a held downward drag and recovery at different prose depths. The desktop case wheels over the embedded chapter itself: at the top, no outer scroll delta is available and iframe wheel events do not bubble to the parent document.

Reader fixture regressions also cover keyboard focus followed by touch reading and input immediately after chapter arrival. The latter distinguishes commit/loading/document lifecycle from the legacy timed readiness indicator. The two App scroll-behavior stories install scrollable reader fixtures before route entry and restore their fetch/bookmark/history state after leaving the reader. A Next Chapter assertion includes loading and delayed restoration, not merely the first new iframe body.

After production-preview mobile-reader acceptance, run tagged and full Storybook regression: shared DataViewer restoration also interacts with access-denied/auth-race, settings, and retry flows. The one-shot Next Chapter story retains a bookmark/history checkpoint across a fresh reader remount; the separate production-preview reload test uses an actual browser reload. Storybook also covers qualification through post-release momentum and separate sub-threshold touch contacts. Native boundary diagnosis may read the scalar `data-reader-header-input` header snapshot after touch start and each observation movement, including listener mode and event cancelability/default-prevention; preserve native CDP panning and existing paint/gap assertions rather than substituting DOM events or treating diagnostics as proof.

Boundary recovery has a narrow product-owned exception to native panning: a fully hidden header, actual reader origin, initial `scrollTop` within 60px, and initial dominant upward-reading intent on a cancelable move can claim that contact before browser panning is committed. Its small content movement uses the actual reader scroller; ordinary downward/deep/UI/horizontal gestures stay native. Check eligibility/ownership/default-prevention diagnostics at native observation points, along with actual zero/gap and header paint. Fixture stories model owned input without adding a second fake content pan; the observation-only delayed-clamp case begins uncancelable. Retain native CDP input in production-preview tests and do not lower qualification or weaken paint assertions to accommodate missing delivery.

Vertical header recovery has no horizontal screen-origin restriction, including left-side prose. Navigator protection is based on initial horizontal intent rather than a blanket x-coordinate exclusion. Supporting direct-motion stories hold a synthetic contact while inspecting paint; a completed standalone programmatic scroll may legitimately snap before an intermediate-paint assertion. The momentum story explicitly models one contact plus inertia: its local fixture suppresses browser completion artifacts generated by its own programmatic position updates, then delivers one modeled completion to the unchanged product handler. It asserts actual combined distance from one origin to avoid fractional scroll-position rounding; this fixture does not establish native compositor momentum or modify E2E/native completion handling.

Chromium touch input and synthetic Storybook events cannot establish behavior involving native Safari scrolling, browser chrome, or interrupted OS gestures. Check these on a physical iPhone/iPad using a deliberately available build; this checklist does not authorize publishing one:

1. Open an unsecured chapter with fresh reader state. Without toggling a mode or closing a menu, scroll down in the chapter. Both app controls should be hidden and content should continue scrolling.
2. Scroll down, make upward corrections below the distance threshold, tap text, and pause/resume scrolling. These actions must leave both controls hidden; sufficient upward travel may restore only the header, as checked below.
3. Scroll upward in several short corrections below the 60px continuous-travel qualification distance; the hidden header must remain unpainted. Then make a sufficiently long upward movement at a deep reading position and verify that the header tracks it, settles fully visible, and leaves the navigator closed. Open the navigator deliberately with the header button, select a chapter, and resume reading.
   - Reload a late chapter on iOS Safari and Android Chrome. Swipe right from the middle of the prose with the header visible, then repeat with it hidden. Check that only the drawer slides in, without a stationary block or dimming behind it, and that the highlighted chapter is already visible. Scroll the list vertically; swipe left from a chapter link or tap the backdrop over an interactive paragraph. Verify no link or comment activates, the passage is unchanged and the next pan works. Repeat with a short, diagonal, reversed or interrupted opening motion; the drawer should stay closed.
   - With a prior history entry, check the device's Back gesture at its normal screen edge. It should navigate normally without opening the drawer. Return and tap the book title in the visible header to jump directly to a distant readable chapter using the native picker. Check the destination and reopen the drawer to check its highlight.
4. With the header hidden, reach the content top through separate insufficient upward runs and verify there is no header gap. Continue upward in the same gesture beyond the clamped top, then in a fresh gesture starting at the top; each qualifying run should recover the header. Interrupt/cancel and reverse boundary gestures, verify an unqualified run does not reveal it, and confirm ordinary prose scrolling remains native and unblocked.
5. With controls hidden, use the reachable Next Chapter button repeatedly. Each destination must load its correct content at the top, preserve hidden controls, and allow continued scrolling through the final published chapter and story-end screen.

Repeat the reading/navigation checklist on physical Android Chrome as well as iOS Safari. Use only reading/navigation actions; do not log in or mutate comments, reactions, or notifications for this check. Device observations supplement automated proof; do not turn the automated proof inventory into a device-test log.

**Opt-in navigator experiment (touch readers only).** On a build containing the experiment, put `?navigatorGesture=selective` before the hash, e.g. `/library/?navigatorGesture=selective#/reader/SoWB/5834f88d`. Reload for each mode. Nothing is stored. An absent or unknown value retains the standard edge exclusion. The four experimental values enable opening from the left edge; none changes the close gesture or adds history entries.

| Value | Reader CSS change |
| --- | --- |
| `control` | None; distinguishes browser takeover from the app ignoring the edge. |
| `selective` | `touch-action: pan-y pinch-zoom` on the scroller and in the chapter document. |
| `overscroll` | `overscroll-behavior-x: none` on the page roots, scroller and in the chapter document. |
| `combined` | Both changes. |

Use the same device, orientation and chapter sequence for each run. Start on the first chapter, use the list to open the second, then swipe from the extreme left. Look for even a partial previous-page preview. If `control` does not trigger browser Back, that run cannot demonstrate suppression. Check the browser Back button separately. After going back, compare right-edge Forward with the drawer open and closed, without choosing another chapter. Reject a variant if a failed swipe activates a link, the drawer and history both move, a vertical edge pan stops working, or selection, zoom, normal taps or explicit Back/Forward break. Remove the query and reload to return to normal.

`npm run test:e2e:mobile-reader` and `npm run test:reader:webkit` include the `Navigator experiment` cases. Chromium injects touch input and checks explicit history traversal. Windows WebKit checks styles and modeled events, not the iOS gesture recognizer. When `CSS.supports` rejects horizontal overscroll, the probe reports that limitation and still checks gesture handling. Neither engine proves physical-device history swipe suppression.

**Decision boundary:** do not use these modes to promise ownership of a system edge. [WebKit's iOS transition delegate](https://github.com/WebKit/WebKit/blob/856c2f8ce289ad76656b861138d15621bb803d49/Source/WebKit/UIProcess/ios/ViewGestureControllerIOS.mm#L115-L124) defers to page conflicts only after the edge recognizer fails. [WebKit's rationale](https://github.com/WebKit/WebKit/commit/0fa3ad653470b5fa739117073187ad54d3c974f7) explicitly gives an actual edge swipe priority over `touch-action: none`. The [touch event deferral code](https://github.com/WebKit/WebKit/blob/856c2f8ce289ad76656b861138d15621bb803d49/Source/WebKit/UIProcess/ios/WKContentViewInteraction.mm#L1672-L1681) also prioritizes native navigation. CSS can affect gestures initiated farther inside the page; neither a canceled page touch nor an absent history animation on one device establishes a universal override. Retain an opening action away from both edges, without canceling the start of vertical pans.

The comments client has a hardcoded hosted Netlify function URL in both dev and preview. Comments mutations can change real Upstash-backed data; opening the notification inbox can also POST a mark-checked update, so browsing that UI is not necessarily read-only. Do not attempt comment/reaction/notification actions expecting an isolated test service. There is no configured local OAuth callback, comments endpoint override/proxy, Netlify dev command, isolated Redis database, or disposable test identity in this repository. Running the local function with production Upstash credentials would not isolate its data. Use Storybook mocks for safe frontend interaction checks. A true isolated full-stack test needs explicitly configured test-only auth and comments endpoints, redirect/callback settings, data store, and cleanup before it can be safely documented or run.

### Validation evidence (2026-10-01)

- `npm run build` and `npm run lint`: passed.
- OAuth Node suite: 11 tests passed; browser configuration Node suite: 1 test passed.
- Full Storybook interaction suite: 3 suites, 16 tests passed, including all seven whole-app reading/navigation/access-gate stories.
- Build advisories: outdated Browserslist data and chunks above 500 kB; Storybook also suggests migrating to its Vitest addon. These were warnings, not failures.
- No ordinary dev/preview browser smoke or real Patreon/Netlify/Upstash integration was performed. The passed interaction suite uses local Storybook with mocked service boundaries.

### Source-only Linux validation (2026-10-19)

- Node v22.23.3 / npm 10.9.9; `npm ci` completed. Its audit reported 30 vulnerabilities (9 moderate, 21 high); no dependency upgrades were applied.
- Latest combined Node regression run, including optional-auth request restrictions: 58 tests passed, none failed or skipped. An earlier 51-test run required a rerun after three timing/output failures in existing capture/launcher cases.
- Python chapter-generator suite: 3 tests passed earlier in this setup session; unchanged thereafter.
- `npm run lint` and `npm run build-storybook`: passed. Built navigation was checked against fixture output for all three books (2 PSSJ, 4 WtDR, and 2 SoWB entries).
- Browser system dependency `libnspr4` was missing; Chromium could not launch. Browser interactions were not collected, and no current full interaction pass or Windows runtime pass is claimed. (The system dependency was not repaired in this task.)
- After the optional-auth change, independent `npm run build` and `npm run lint` checks passed. A scan of built JavaScript found no local credential filename, reader, or endpoint identifiers. No credential file was created or inspected. Build warnings remain for stale Browserslist data and large chunks.

## Source-only devcontainer and next-session handoff

Reopen the repository in its devcontainer (`Dev Containers: Reopen in Container`). The setup uses a maintained Node 22 Debian Bookworm image, adds Python 3, then runs `.devcontainer/setup.sh` as the non-root `vscode` user. The script installs exactly the lockfile dependencies with `npm ci`, then `npx playwright install --with-deps chromium webkit`. The image's passwordless `sudo` is used only inside the container for those apt dependencies. Setup does not run tests, start the app, or access secrets. It needs network access to the container registry, npm registry, and Playwright browser downloads; rebuilding after the base image or lockfile changes is safe and repeatable. No host Docker socket, privileged mode, repository-wide Docker build context, or secret mount is configured. The source-only setup does not need ignored `book-data/` or `admin.secret` files; it is not intended for content generation tools that require private source or encryption keys.

After creation, run the local gate from the repository root:

```sh
npm run check:release
```

The existing host session reported 58 passing Node tests, three Python tests, build/lint, and a Storybook static build; Chromium interactions were blocked because host `libnspr4` was missing. Those are host results, not container verification. The container setup and browser interactions have not yet been run. `npm run test-storybook` is the full interaction check; if narrowing it to exact titles or paths is needed, consult the runner guidance above and the known CLI/PowerShell quoting gap rather than assuming a selector ran. Interaction stories use mocked authentication and comments; they do not validate live Patreon, Netlify, or Upstash services.

## Intentional release

Only publish after reviewing source and generated changes, branch/remotes, secrets/configuration and the release target. Push reviewed source separately. With Pages approval, run `npm run deploy` once. Nonzero means publication is unverified; a push may already have occurred. Netlify deployment and verification of the hosted functions remain separate.

For book-specific inputs and generated metadata, see [Adding a New Book](adding-a-new-book.md). For supporter eligibility and OAuth behavior, see [Patreon authentication](patreon-authentication.md).
