const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { remote } = require('./pages-release.cjs');
const { validateGallery } = require('./gallery-release.cjs');

const root = path.resolve(__dirname, '..');
const python = process.platform === 'win32' ? 'python' : 'python3';
const split = value => value ? value.slice(0, -1).split('\0') : [];

function run(bin, args, env = process.env) {
  return spawnSync(bin, args, {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 5000,
    env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  });
}

function git(...args) {
  const result = run('git', args);
  if (args.includes('--check') && result.status === 2) return 'problems';
  if (result.status !== 0) {
    // Don't forward arbitrary Git output (e.g. a configured URL with credentials).
    throw new Error(`git ${args[0]} failed (${result.error?.code ?? result.status ?? result.signal}). Check the checkout and retry.`);
  }
  return result.stdout;
}

function inspectSource(read, { fail, show, note }) {
  const branch = read('branch', '--show-current').trim();
  const revision = read('rev-parse', '--short', 'HEAD').trim();
  note(`Source: ${JSON.stringify(branch || '(detached HEAD)')} at ${revision}.`);
  const sourceBranch = branch && !['gh-pages', 'netlify'].includes(branch);
  if (!sourceBranch) fail('Switch to the intended named source branch, not gh-pages or netlify.');
  if (read('remote', 'get-url', 'origin').trim() !== remote || read('remote', 'get-url', '--push', '--all', 'origin').trim() !== remote) {
    fail(`Unexpected origin fetch or push target. Expected ${remote}.`);
  } else {
    note(`Origin: ${remote} (local Git configuration; no network request).`);
  }

  const staged = split(read('diff', '--cached', '--name-only', '--no-renames', '-z'));
  const unstaged = split(read('diff', '--name-only', '--no-renames', '-z'));
  const untracked = split(read('ls-files', '--others', '--exclude-standard', '-z'));
  const ignoredPublic = split(read('ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', 'public'));
  show('Staged', staged);
  show('Unstaged', unstaged);
  show('Untracked', untracked);
  for (const [label, args] of [['unstaged', []], ['staged', ['--cached']]]) {
    if (read('diff', '--check', '--no-ext-diff', ...args)) {
      fail(`Whitespace errors or conflict markers in ${label} changes. Inspect with git diff --check${args.length ? ' --cached' : ''}.`);
    }
  }
  if (staged.length) fail('The index already has changes. Confirm ownership and intended commit scope before staging or committing.');
  if (ignoredPublic.length) {
    show('Ignored public paths', ignoredPublic);
    fail('Ignored files under public/ can ship without source review. Resolve these paths before publishing.');
  }

  const tracking = `refs/remotes/origin/${branch}`;
  const hasTracking = sourceBranch && read('for-each-ref', '--format=%(refname)', tracking).split(/\r?\n/).includes(tracking);
  let committed = [];
  if (hasTracking) {
    const [behind, ahead] = read('rev-list', '--left-right', '--count', `${tracking}...HEAD`).trim().split(/\s+/).map(Number);
    note(`Against cached origin/${branch}: ${ahead} ahead, ${behind} behind.`);
    if (behind) fail(`The branch is behind or diverged from cached origin/${branch}. Reconcile before pushing; do not force-push.`);
    committed = split(read('diff', '--name-only', '--no-renames', '-z', `${tracking}...HEAD`, '--'));
    show(`Committed changes since the merge base with cached origin/${branch}`, committed);
  } else if (sourceBranch) {
    note('REVIEW: No cached origin ref for this branch. Only checkout changes are listed; confirm committed release scope and push target separately.');
  }

  const changed = [...new Set([...staged, ...unstaged, ...untracked, ...committed])];
  const possibleSecrets = changed.filter(name => /(?:^|\/)(?:\.env(?:$|\.(?!example$|sample$|template$))|[^/]*\.secret$|(?:[^/]*_)?secret\.txt$|book-data\/)/i.test(name));
  if (possibleSecrets.length) {
    show('Private or environment paths to review', possibleSecrets);
    fail('Exclude private data and local environment files from the release. Content is not scanned or printed.');
  }
  const backend = changed.filter(name => /^(?:netlify\/|\.netlify(?:\/|$)|netlify\.toml$)/.test(name));
  if (backend.length) {
    show('Netlify paths', backend);
    note('REVIEW: Netlify is separate. If Pages depends on changed key delivery, verify the approved backend release first.');
  }
  const gallery = changed.filter(name => name.startsWith('public/assets/gallery/') || name === 'deployment/gallery-approvals.json');
  if (gallery.length) {
    show('Gallery release paths', gallery);
    note('REVIEW: New gallery images still require explicit human tag approval. Do not treat this report or a ledger edit as approval.');
  }
}

function checkTools(fail, note) {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 14)) fail(`Node ${process.versions.node} is too old; use Node 22.14+.`);
  const version = run(python, ['--version']);
  const pythonVersion = `${version.stdout ?? ''}${version.stderr ?? ''}`.match(/Python (\d+)\.(\d+)\.(\d+)/);
  if (version.status !== 0 || !pythonVersion || +pythonVersion[1] < 3 || (+pythonVersion[1] === 3 && +pythonVersion[2] < 10)) {
    fail(`Python 3.10+ is required on PATH as ${python} (found ${pythonVersion?.[0] ?? 'no working executable'}).`);
  } else {
    note(`Runtime: Node ${process.versions.node}; ${pythonVersion[0]}.`);
  }
  const modules = path.join(root, 'node_modules');
  const required = ['eslint/bin/eslint.js', 'vite/package.json', 'typescript/package.json', 'storybook/package.json',
    '@storybook/test-runner/package.json', 'playwright/package.json', 'gh-pages/bin/gh-pages.js'];
  const missing = required.filter(file => !fs.existsSync(path.join(modules, file)));
  if (missing.length) {
    fail(`Local release dependencies missing (${missing.join(', ')}). Run npm ci, then install Playwright Chromium and WebKit.`);
    return;
  }
  const { version: installed } = require(path.join(modules, 'playwright/package.json'));
  if (installed !== require('../package-lock.json').packages['node_modules/playwright'].version) {
    fail('Installed Playwright does not match package-lock.json. Run npm ci and reinstall the lockfile-matched browsers.');
    return;
  }
  for (const browser of ['chromium', 'webkit']) {
    const separateCache = browser === 'webkit' && process.env.READER_WEBKIT_BROWSERS_PATH;
    const env = separateCache ? { ...process.env, PLAYWRIGHT_BROWSERS_PATH: separateCache } : process.env;
    const result = run(process.execPath, ['-e', `process.stdout.write(require('./node_modules/playwright').${browser}.executablePath())`], env);
    if (result.status !== 0 || !result.stdout || !fs.existsSync(result.stdout)) {
      fail(`Playwright ${browser} executable not found in the release cache. Run npx playwright install ${browser}${separateCache ? ' with PLAYWRIGHT_BROWSERS_PATH set to READER_WEBKIT_BROWSERS_PATH' : ''}.`);
    } else {
      note(`Playwright ${browser}: executable present (not launched).`);
    }
  }
}

function preflight({ read = git, tools = checkTools, gallery = () => validateGallery(root), log = console.log } = {}) {
  let failures = 0;
  const fail = message => { failures++; log(`FAIL: ${message}`); };
  const show = (label, paths) => {
    log(`${label} (${paths.length}):`);
    for (const file of paths.slice(0, 100)) log(`  ${JSON.stringify(file)}`);
    if (paths.length > 100) log('  ... further paths omitted; inspect the full Git listing before staging.');
  };
  for (const [label, check] of [
    ['Source scan', () => inspectSource(read, { fail, show, note: log })],
    ['Build prerequisites', () => tools(fail, log)],
    ['Source gallery', () => { gallery(); log('Source gallery: manifest, assets and approval ledger match.'); }],
  ]) {
    try { check(); } catch (error) { fail(`${label}: ${error.message}`); }
  }
  log(failures ? `Release preflight failed (${failures} blockers). Resolve the failures above before continuing.`
    : 'Release preflight passed. Review the listed paths/diffs and any REVIEW items; npm run deploy still runs the full release gate.');
  return failures ? 1 : 0;
}

if (require.main === module) {
  if (process.argv.length !== 2) {
    console.log('FAIL: Use npm run preflight:release without arguments.');
    process.exitCode = 1;
  } else {
    process.exitCode = preflight();
  }
}

module.exports = { preflight };
