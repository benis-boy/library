const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { release, sourceRevision, checkCollection, command } = require('./pages-release.cjs');
const { seal, verifyLive, site } = require('./pages-assets.cjs');

function build(dir, revision) {
  fs.mkdirSync(path.join(dir, 'assets/gallery'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<script src="/library/assets/index-abc.js"></script>');
  fs.writeFileSync(path.join(dir, 'assets/index-abc.js'), 'const n = 7;');
  fs.writeFileSync(path.join(dir, 'assets/gallery/gallery.json'), '{\r\n}\r\n');
  fs.writeFileSync(path.join(dir, 'assets/gallery/a #1.webp'), Buffer.from([0, 13, 10, 255]));
  return seal(dir, revision);
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-live-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = build(dir, 'revision');
  const request = async url => {
    assert.equal(url.origin, new URL(site).origin);
    assert.ok(url.pathname.startsWith('/library/'));
    const name = decodeURIComponent(url.pathname.slice('/library/'.length)) || 'index.html';
    assert.ok(Object.hasOwn(files, name));
    return new Response(name.endsWith('gallery.json') ? '{\n}\n' : fs.readFileSync(path.join(dir, name)));
  };
  return { files, request };
}

test('live verification waits for the right release and compares every file including encoded URLs and LF text', async t => {
  const { files, request } = fixture(t);
  const seen = new Set();
  let attempts = 0;
  await verifyLive(files, { retryMs: 1, timeoutMs: 3000, request: url => {
    if (++attempts === 1) return new Response('old release');
    seen.add(url.pathname);
    return request(url);
  } });
  assert.equal(seen.size, Object.keys(files).length);
  assert.ok(seen.has('/library/assets/gallery/a%20%231.webp'));
});

test('HTTP errors, stale HTML, altered binary and missing release markers fail closed', async t => {
  const { files, request } = fixture(t);
  for (const [suffix, response] of [
    ['index-abc.js', () => new Response('', { status: 404 })],
    ['/library/', () => new Response('previous version')],
    ['.webp', () => new Response(Buffer.from([0, 10, 255]))],
    ['pages-release.json', () => { throw new Error('offline'); }],
  ]) {
    await assert.rejects(verifyLive(files, { retryMs: 100, timeoutMs: 40,
      request: url => url.pathname.endsWith(suffix) ? response() : request(url),
    }), /Live Pages verification failed/);
  }
});

test('source gate requires the clean pushed source branch on the intended remote', () => {
  const origin = 'https://github.com/benis-boy/library.git';
  const git = overrides => (...args) => {
    const key = args.join(' ');
    const commands = {
      'status --porcelain --untracked-files=all': '', 'ls-files --others --ignored --exclude-standard public': '',
      'branch --show-current': 'dev', 'remote get-url origin': origin, 'remote get-url --push --all origin': origin,
      'rev-parse HEAD': 'abc', 'ls-remote --exit-code origin refs/heads/dev': 'abc\trefs/heads/dev', ...overrides,
    };
    assert.ok(Object.hasOwn(commands, key), key);
    return commands[key];
  };
  assert.equal(sourceRevision(git()), 'abc');
  for (const bad of [
    { 'status --porcelain --untracked-files=all': 'M file' },
    { 'ls-files --others --ignored --exclude-standard public': 'public/untracked.local' },
    { 'branch --show-current': 'gh-pages' }, { 'branch --show-current': '' },
    { 'remote get-url --push --all origin': 'different' },
    { 'ls-remote --exit-code origin refs/heads/dev': 'other\trefs/heads/dev' },
  ]) assert.throws(() => sourceRevision(git(bad)), /Release requires|Expected a source|Unexpected Pages|Push the reviewed/);
});

test('check mode never contacts a remote; failed validation or source drift never reaches upload', async () => {
  let calls = 0;
  const forbidden = () => { calls++; throw new Error('unexpected release action'); };
  const hooks = { source: forbidden, validate: build, run: forbidden, verify: forbidden };
  await release(false, hooks);
  hooks.source = () => 'abc';
  await assert.rejects(release(true, { ...hooks, validate() { throw new Error('lint failed'); } }), /lint failed/);
  await assert.rejects(release(true, { ...hooks, validate(dir, revision) {
    const hashes = build(dir, revision);
    fs.writeFileSync(path.join(dir, 'index.html'), 'changed');
    return hashes;
  } }), /artifact changed/);
  let revision = 0;
  await assert.rejects(release(true, { ...hooks, source: () => String(++revision) }), /revision changed/);
  assert.equal(calls, 0);
});

test('only the validated snapshot is transferred once and both upload and verification must succeed', async () => {
  for (const failure of ['upload', 'verify', null]) {
    const calls = [];
    let snapshot;
    const result = release(true, {
      source: () => 'abc',
      validate(dir, revision) { snapshot = dir; return build(dir, revision); },
      run(label, executable, args) {
        assert.equal(args[args.indexOf('-d') + 1], snapshot);
        assert.equal(args.at(-1), 'gh-pages');
        calls.push('upload');
        if (failure === 'upload') throw new Error('upload failed');
      },
      verify(files) {
        assert.ok(files['pages-release.json']);
        calls.push('verify');
        if (failure === 'verify') throw new Error('verify failed');
      },
    });
    if (failure) await assert.rejects(result, new RegExp(`Publication unconfirmed.*${failure} failed`));
    else await result;
    assert.equal(fs.existsSync(snapshot), false);
    assert.deepEqual(calls, failure === 'upload' ? ['upload'] : ['upload', 'verify']);
  }
});

test('successful processes without complete test collection are insufficient', () => {
  for (const kind of ['Node', 'Python', 'Storybook']) assert.throws(() => checkCollection(kind, ''), /incomplete/);
  const tap = '# tests 3\n# pass 3\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0';
  checkCollection('Node', tap);
  assert.throws(() => checkCollection('Node', tap.replace('skipped 0', 'skipped 1')));
  assert.throws(() => checkCollection('Python', 'Ran 2 tests in 0.1s\nOK (skipped=1)'));
  assert.throws(() => checkCollection('Storybook', 'Tests: 4 passed, 4 total', 5));
  assert.throws(() => checkCollection('Storybook', 'Tests: 1 skipped, 4 passed, 5 total', 5));
});

test('release subprocesses fail on nonzero exit, missing reader result or timeout', async () => {
  await assert.rejects(command('fixture', process.execPath, ['-e', 'process.exit(7)'], { timeout: 5000 }), /failed \(7\)/);
  await assert.rejects(command('fixture', process.execPath, ['-e', 'process.once("message",()=>{})'],
    { reader: {}, timeout: 5000 }), /no verified success/);
  await assert.rejects(command('fixture', process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeout: 500 }), /deadline exceeded/);
});

test('retired combined switch fails before preparation even as a book value', () => {
  const script = path.resolve(__dirname, '../pipeline.ps1');
  const source = fs.readFileSync(script, 'utf8');
  assert.doesNotMatch(source, /git add|git push|deploy-netlify|^npm run deploy/m);
  assert.ok(source.indexOf("$args -contains '--commit'") >= 0);
  if (process.platform !== 'win32') return;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-File', script, '--book', '--commit'],
    { cwd: os.tmpdir(), timeout: 10000, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /--commit has been retired/);
});
