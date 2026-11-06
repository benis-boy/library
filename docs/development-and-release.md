# Development, verification, and release

For a change-by-change release decision map and copy/paste recipes, start with [Publishing: choose the safe path](../PUBLISHING.md).

This guide is for safely checking library, reader, gallery, settings, supporter-access, and comments changes before an intentional release. Local checks do not publish the site or provide proof that the separately hosted production services are configured correctly.

## Repository and release boundaries

- The shipped frontend is the Vite React/TypeScript SPA under `src/`; runtime book and gallery data is supplied under `public/`.
- `npm run build` runs `tsc -b && vite build`. `npm run lint` runs ESLint.
- There are no checked-in `.github` workflows and no root quality-test/CI script. Do not treat a successful push or a GitHub Pages hosting configuration as evidence that build, lint, or behavior checks ran. The repository alone also does not establish what build checks may be configured in an external hosting account.
- `npm run deploy` invokes `gh-pages -d dist`; its `predeploy` hook runs `npm run build`. It publishes the static app to the `gh-pages` branch, separately from the source branch. This is a release action, not a pretest.
- `pipeline.ps1` is a content regeneration and publishing tool, not a safe frontend pretest. Even without `--book` it processes gallery assets/manifest, updates general cache versions and `src/cacheVersions.json`, and may run strict gallery review. With `--book`, it also regenerates selected book outputs and book cache versions. Its `--commit` mode does `git add .`, may commit all staged and worktree changes, pushes the current branch, may force-update the orphan `origin/netlify` branch through `deployment/deploy-netlify.ps1`, and then runs the GitHub Pages deploy. A missing remote `netlify` branch makes the pipeline stop before the Pages deploy. Do not use `--commit` as routine verification.
- `netlify.toml` names the functions directory but has a placeholder `echo` build command; it does not build or start a local full stack. The existence of Netlify function source does not prove the hosted function deployment, environment variables, or endpoint configuration.
- `deployment/deploy-netlify.ps1` is also unsafe as a standalone pretest: it stages Netlify paths and commits (including any other already-staged work), deletes/recreates the local `netlify` branch in a temporary worktree, and force-pushes `origin/netlify`. It does not run the quality checks. Source `git push`, frontend Pages publishing, and backend branch publishing are distinct operations; none establishes that all regression tests passed.

## Safe frontend pretest

From the repository root, install dependencies and run the code checks (Bash, PowerShell, or another terminal):

```sh
npm ci
npm run build
npm run lint
```

These are local checks. `npm ci` replaces the local `node_modules` tree based on the lockfile; it does not stage or commit files. Review `git status` before and after any verification, and do not run the publishing pipeline or deployment commands just to validate changes.

There is no root unit-test script. Run the focused Node regression suites directly:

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

The mobile-reader G1 regression stories can be selected in the portable runner with `npm run test-storybook -- -- --includeTags mobile-reader-g1`; the legacy Windows runner remains available as `npm run test-storybook:windows -- -ExtraArgs '--includeTags','mobile-reader-g1'`. These `Reader Mode` stories use generated short chapter HTML, projected WtDR navigation metadata with secured access disabled only in the test response, and mocked comments. Synthetic touch sequences include client/page coordinates and frame-separated moves to cover MUI's DOM swipe-recognition path; programmatic scroller movement checks real DOM scroll-position changes and hidden-control persistence. This is Chromium frontend regression coverage, not native iOS Safari touch scrolling or production-service E2E proof. Each Next Chapter control is brought into the viewport and activated through `userEvent`; checks verify the chapter route, unique loaded-content marker, top position, and both hidden controls through every source-manifest chapter and the end screen. Generated comments rendered through the existing comments mock keep Next reachable before the end of the scroll range without inserting unmanaged DOM; they are not evidence about production comments. Awaited teardown leaves the reader route before restoring fetch, bookmark, history state, mock request logs, and observers. Header-cancellation, navigator-cancellation, and completed-release recovery are independent stories, so a failure in one does not suppress the other gesture follow-ups. Synthetic cancellation checks do not prove native touch-scroll recovery. The header-cancellation case retains an unresolved assertion: a fresh ordinary-content touch following a canceled header-edge gesture reveals the header in the synthetic Chromium harness. The independent navigator-cancellation case also fails: a fresh content touch and scroll following a canceled left-edge gesture leaves the navigator open. The completed/released gesture-recovery flow passes in the current harness.

The `App/Whole App` flows exercise navigation, reading, and gating; the `App/Notifications` and `Comments/Thread` flows use in-memory mocks. `FullAppHarness` substitutes a mock Patreon provider, and comments stories substitute a mock comments API. These flows check frontend behavior only, not real Patreon, Netlify, or Upstash integration. To explore these interactions manually, run `npm run storybook` and open `http://localhost:6006/`.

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

### Native iOS reader verification

Chromium touch input and synthetic Storybook events cannot establish behavior involving native Safari scrolling, browser chrome, or interrupted OS gestures. Check these on a physical iPhone/iPad using a deliberately available build; this checklist does not authorize publishing one:

1. Open an unsecured chapter with fresh reader state. Without toggling a mode or closing a menu, scroll down in the chapter. Both app controls should be hidden and content should continue scrolling.
2. Scroll down and back up to reread text, tap text, and pause/resume scrolling. Neither control should reappear.
3. Reveal the header from its designated top-edge region, then continue reading downward. Open the navigator deliberately with the header button, select a chapter, and resume reading. On iOS, use the button rather than assuming the browser's left-edge gesture belongs to the app.
4. Release and interrupt partial top-edge gestures, including a browser/OS interruption. A subsequent gesture beginning in ordinary content must scroll normally without revealing controls or leaving a blocking layer.
5. With controls hidden, use the reachable Next Chapter button repeatedly. Each destination must load its correct content at the top, preserve hidden controls, and allow continued scrolling through the final published chapter and story-end screen.

Use only reading/navigation actions; do not log in or mutate comments, reactions, or notifications for this check. Device observations supplement automated proof; do not turn the automated proof inventory into a device-test log.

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

Reopen the repository in its devcontainer (`Dev Containers: Reopen in Container`). The setup uses a maintained Node 22 Debian Bookworm image, adds Python 3, then runs `.devcontainer/setup.sh` as the non-root `vscode` user. The script installs exactly the lockfile dependencies with `npm ci`, followed by the Chromium revision selected by the locally installed Playwright package and its supported Linux system dependencies (`npx playwright install --with-deps chromium`). The image's passwordless `sudo` is used only inside the container for those apt dependencies. Setup does not run tests, start the app, or access secrets. It needs network access to the container registry, npm registry, and Playwright browser downloads; rebuilding after the base image or lockfile changes is safe and repeatable. No host Docker socket, privileged mode, repository-wide Docker build context, or secret mount is configured. The source-only setup does not need ignored `book-data/` or `admin.secret` files; it is not intended for content generation tools that require private source or encryption keys.

After creation, run this next-session verification set from the repository root. The seven Node commands cover the checked-in regression files; Python tests use disposable fixtures. None of these commands publishes or regenerates content:

```sh
node --test netlify/functions/patreon-oauth/patreon-oauth.test.cjs
node --test scripts/playwright-cli-config.test.cjs
node --test scripts/playwright-cli-capture.test.cjs
node --test scripts/playwright-cli-launcher.test.cjs
node --test scripts/run-storybook-tests.test.cjs
node --test src/storybook/bookFixtures.test.cjs
node --test scripts/localDevAuth.test.cjs
python3 -m unittest deployment.test_create_htmls
npm run build
npm run lint
npm run test-storybook
```

The existing host session reported 58 passing Node tests, three Python tests, build/lint, and a Storybook static build; Chromium interactions were blocked because host `libnspr4` was missing. Those are host results, not container verification. The container setup and browser interactions have not yet been run. `npm run test-storybook` is the full interaction check; if narrowing it to exact titles or paths is needed, consult the runner guidance above and the known CLI/PowerShell quoting gap rather than assuming a selector ran. Interaction stories use mocked authentication and comments; they do not validate live Patreon, Netlify, or Upstash services.

## Intentional release

Only publish after reviewing all source and generated-content changes, staged changes, branch/remotes, secrets/configuration, and the intended release target. `npm run deploy` publishes only the built frontend to `gh-pages`; the comments and OAuth functions are a separate Netlify deployment concern. `pipeline.ps1 --commit` can publish both kinds of output and affects more than its selected books, so use it only when that combined content/release workflow is deliberately intended. Netlify deployment setup and production environment variables must be verified in their hosting account; this checkout cannot confirm deployed settings or production service health.

For book-specific inputs and generated metadata, see [Adding a New Book](adding-a-new-book.md). For supporter eligibility and OAuth behavior, see [Patreon authentication](patreon-authentication.md).
