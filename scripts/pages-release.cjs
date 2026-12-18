const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual, stripVTControlCharacters } = require('node:util');
const { stopTree } = require('./reader-watchdog.cjs');
const { validateGallery } = require('./gallery-release.cjs');
const { inventory, seal, site, verifyLive } = require('./pages-assets.cjs');

const root = path.resolve(__dirname, '..');
const remote = 'https://github.com/benis-boy/library.git';
const git = (...args) => execFileSync('git', args, {
  cwd: root, timeout: 30000, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim();

function sourceRevision(read = git) {
  if (read('status', '--porcelain', '--untracked-files=all') || read('ls-files', '--others', '--ignored', '--exclude-standard', 'public')) {
    throw new Error('Release requires a clean source checkout without ignored public files');
  }
  const branch = read('branch', '--show-current');
  if (!branch || ['netlify', 'gh-pages'].includes(branch)) throw new Error('Expected a source branch');
  if (read('remote', 'get-url', 'origin') !== remote || read('remote', 'get-url', '--push', '--all', 'origin') !== remote) {
    throw new Error('Unexpected Pages repository; check origin');
  }
  const revision = read('rev-parse', 'HEAD');
  const ref = `refs/heads/${branch}`;
  if (read('ls-remote', '--exit-code', 'origin', ref) !== `${revision}\t${ref}`) {
    throw new Error('Push the reviewed source branch separately before publishing');
  }
  return revision;
}

// Bound each sequential process including startup and shutdown. Never rely on
// an npm lifecycle hook for validation: --ignore-scripts can bypass hooks.
function command(label, executable, args, { timeout = 300000, reader } = {}) {
  console.log(`\n== ${label} ==`);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (reader?.webkit && env.READER_WEBKIT_BROWSERS_PATH) env.PLAYWRIGHT_BROWSERS_PATH = env.READER_WEBKIT_BROWSERS_PATH;
  const child = spawn(executable, args, {
    cwd: root, env, detached: process.platform !== 'win32', windowsHide: true,
    stdio: reader ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let tail = '';
    let readerPassed = false;
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', chunk => {
        (stream === child.stdout ? process.stdout : process.stderr).write(chunk);
        tail = (tail + chunk).slice(-65536);
      });
    }
    const stop = reason => {
      try { stopTree(child); } catch (error) { console.error('Cleanup failed:', error.message); }
      child.stdout.destroy();
      child.stderr.destroy();
      if (child.connected) child.disconnect();
      child.unref();
      clearTimeout(timer);
      reject(new Error(`${label}: ${reason}`));
    };
    const interrupt = () => stop('interrupted');
    const timer = setTimeout(() => stop('deadline exceeded'), timeout);
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    child.on('error', error => stop(error.message));
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      if (code !== 0 || (reader && !readerPassed)) reject(new Error(`${label} failed (${signal ?? code}); no verified success`));
      else resolve(stripVTControlCharacters(tail));
    });
    if (reader) {
      child.on('message', event => { if (event.type === 'result') readerPassed = event.ok === true; });
      child.send({ ...reader, repeat: 1 });
    }
  });
}

function checkCollection(kind, output, expected) {
  if (kind === 'Node') {
    const counts = Object.fromEntries([...output.matchAll(/^# (tests|pass|fail|skipped|cancelled|todo) (\d+)$/gm)].map(m => [m[1], Number(m[2])]));
    if (counts.tests > 0 && counts.tests === counts.pass &&
        ['fail', 'skipped', 'cancelled', 'todo'].every(key => counts[key] === 0)) return;
  } else if (kind === 'Python') {
    if (/Ran [1-9]\d* tests? in .+\s+OK\s*$/.test(output)) return;
  } else if (kind === 'Storybook') {
    const tests = output.match(/Tests:\s+(\d+) passed, (\d+) total/);
    if (tests && Number(tests[1]) > 0 && tests[1] === tests[2] && Number(tests[1]) === expected) return;
  }
  throw new Error(`${kind}: incomplete, skipped or empty collection`);
}

async function validate(snapshot, revision, run = command) {
  const node = process.execPath;
  await run('Lint', node, ['node_modules/eslint/bin/eslint.js', '.']);
  checkCollection('Node', await run('Node tests', node, ['scripts/run-unit-tests.mjs']));
  checkCollection('Python', await run('Python fixtures', process.platform === 'win32' ? 'python' : 'python3',
    ['-B', '-m', 'unittest', 'discover', '-s', 'deployment', '-p', 'test_*.py']));
  await run('Production build', node, [process.env.npm_execpath, 'run', 'build']);
  const dist = path.join(root, 'dist');
  validateGallery(root, dist);
  fs.cpSync(dist, snapshot, { recursive: true });
  const files = seal(snapshot, revision);
  for (const webkit of [false, true]) {
    await run(webkit ? 'WebKit compatibility' : 'Chromium production journeys', node,
      ['scripts/run-mobile-reader-e2e.cjs', '--reader-worker'], { reader: { webkit, prebuiltDir: snapshot }, timeout: 600000 });
  }
  const stories = await run('Full Storybook interactions', node, ['scripts/run-storybook-tests.mjs'], { timeout: 600000 });
  const { entries } = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static/index.json'), 'utf8'));
  checkCollection('Storybook', stories, Object.values(entries).filter(entry => entry.type === 'story').length);
  return files;
}

async function release(publish, hooks = {}) {
  const source = hooks.source ?? sourceRevision;
  const revision = publish ? source() : 'local-check';
  const snapshot = fs.mkdtempSync(path.join(os.tmpdir(), 'library-pages-'));
  try {
    const files = await (hooks.validate ?? validate)(snapshot, revision);
    if (!isDeepStrictEqual(files, inventory(snapshot))) throw new Error('Release artifact changed during validation');
    if (!publish) return 'Local release validation passed. Nothing published.';
    if (source() !== revision) throw new Error('Source revision changed during validation');
    try {
      await (hooks.run ?? command)('Publish validated Pages artifact', process.execPath,
        ['node_modules/gh-pages/bin/gh-pages.js', '-d', snapshot, '-r', remote, '-b', 'gh-pages']);
      await (hooks.verify ?? verifyLive)(files);
    } catch (error) {
      throw new Error(`Publication unconfirmed; Pages may already have changed. Do not automatically republish. ${error.message}`);
    }
    return `Verified ${site} — source ${revision}, ${Object.keys(files).length} live files matched.`;
  } finally {
    fs.rmSync(snapshot, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (require.main === module) {
  const mode = process.argv[2];
  if (process.argv.length !== 3 || !['check', 'publish'].includes(mode)) throw new Error('Use npm run check:release or npm run deploy without arguments');
  release(mode === 'publish').then(console.log).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { checkCollection, sourceRevision, validate, release, command, remote };
