const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

// Exercise the actual supervisor, build, preview and test process boundaries
// with disposable input, no browser installation or project build required.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-watchdog-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  function write(name, data) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }
  for (const name of ['run-mobile-reader-e2e.cjs', 'reader-watchdog.cjs']) {
    write(`scripts/${name}`, fs.readFileSync(path.join(__dirname, name)));
  }
  const chapters = ['12345678', 'abcdef12'].map(id => ({ chapterId: id, title: id, chapter: id, isSecured: false }));
  write('public/navigation-data/SoWB_chapters.json', JSON.stringify({ bookId: 'SoWB', chapters }));
  for (const chapter of chapters) write(`public/book-data/${chapter.chapter}`, 'fixture');
  write('package.json', JSON.stringify({ private: true, scripts: { build: 'node build.cjs' } }));
  write('build.cjs', `
    const fs = require('node:fs');
    fs.appendFileSync('builds', '1');
    if (process.env.HANG_BUILD) {
      fs.writeFileSync('builder', String(process.pid));
      setTimeout(() => process.exit(2), 20000);
    }
  `);
  write('node_modules/vite/index.js', `
    exports.preview = async () => {
      const server = require('node:http').createServer();
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      require('node:fs').writeFileSync('preview', JSON.stringify({ port: server.address().port, pid: process.pid }));
      if (process.env.HANG_CLOSE) server.close = () => {};
      return { httpServer: server };
    };
  `);
  write('tests/reader-webkit.cjs', `
    const fs = require('node:fs');
    const test = require('node:test');
    test('direct tap', () => {
      fs.appendFileSync('runs', '1');
      if (process.env.FAIL_TEST) throw new Error('intentional failure');
      if (process.env.HANG_TEST) {
        const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)']);
        fs.writeFileSync('hung', JSON.stringify([process.pid, child.pid]));
        return new Promise(() => setTimeout(() => process.exit(2), 20000));
      }
    });
    test('must not be selected', () => { throw new Error('selector lost'); });
  `);
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const run = (env = {}, args = [], selector = 'direct tap') => {
    const childEnv = { ...process.env, ...env };
    delete childEnv.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ['scripts/run-mobile-reader-e2e.cjs', '--stress', '--webkit',
      `--test-name-pattern=${selector}`, ...args], {
      cwd: root, env: childEnv, encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  };
  const released = async () => {
    const { pid, port } = JSON.parse(read('preview'));
    assertGone(pid);
    const probe = net.createServer();
    await new Promise((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(port, '127.0.0.1', () => probe.close(resolve));
    });
  };
  return { run, read, released };
}

function assertGone(pid) {
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, `PID ${pid} survived`);
}

test('stress builds once, repeats only the selected test and releases the preview', async t => {
  const f = fixture(t);
  const result = f.run({}, ['--repeat=2']);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /completed=2 passed=2 failed=0 timedOut=0 unfinished=0/);
  assert.equal(f.read('builds'), '1');
  assert.equal(f.read('runs'), '11');
  await f.released();
});

test('a hung iteration terminates the owned tree, releases the port and stops further attempts', async t => {
  const f = fixture(t);
  const unrelated = net.createServer();
  await new Promise(resolve => unrelated.listen(0, '127.0.0.1', resolve));
  t.after(() => unrelated.close());
  const result = f.run({ HANG_TEST: '1' }, ['--repeat=10', '--iteration-timeout-ms=2000', '--total-timeout-ms=10000']);
  assert.equal(result.status, 124, result.output);
  assert.match(result.output, /Iteration timeout/);
  assert.match(result.output, /completed=0 passed=0 failed=0 timedOut=1 unfinished=9/);
  for (const pid of JSON.parse(f.read('hung'))) assertGone(pid);
  assert.equal(f.read('runs'), '1');
  await f.released();
  assert.ok(unrelated.listening);
});

test('total deadline stops a blocked synchronous build before any iteration starts', t => {
  const f = fixture(t);
  const result = f.run({ HANG_BUILD: '1' }, ['--repeat=2', '--total-timeout-ms=3000']);
  assert.equal(result.status, 124, result.output);
  assert.match(result.output, /Overall timeout .*build\/preview startup/);
  assert.match(result.output, /completed=0 passed=0 failed=0 timedOut=0 unfinished=2/);
  assertGone(Number(f.read('builder')));
  assert.throws(() => f.read('preview'), { code: 'ENOENT' });
});

test('overall timeout covers a stalled preview shutdown even after a passing test', async t => {
  const f = fixture(t);
  const result = f.run({ HANG_CLOSE: '1' }, ['--repeat=1', '--total-timeout-ms=5000']);
  assert.equal(result.status, 124, result.output);
  assert.match(result.output, /Overall timeout .*preview shutdown/);
  assert.match(result.output, /completed=1 passed=1 failed=0 timedOut=0 unfinished=0/);
  await f.released();
});

test('test failure and empty selection fail closed without starting the remaining iterations', async t => {
  const f = fixture(t);
  for (const pattern of ['direct tap', 'no matching case']) {
    const result = f.run({ FAIL_TEST: '1' }, ['--repeat=3'], pattern);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /completed=1 passed=0 failed=1 timedOut=0 unfinished=2/);
    assert.match(result.output, pattern === 'direct tap' ? /intentional failure/ : /Incomplete test collection/);
    await f.released();
  }
  assert.equal(f.read('runs'), '1');
});

test('invalid bounds are rejected before building', t => {
  const f = fixture(t);
  for (const arg of ['--repeat=0', '--repeat=101', '--iteration-timeout-ms=-1', '--total-timeout-ms=Infinity']) {
    const result = f.run({}, [arg]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /must be 1/);
  }
  assert.throws(() => f.read('builds'), { code: 'ENOENT' });
});
