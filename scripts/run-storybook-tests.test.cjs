const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { createServer } = require('node:net');
const { spawn } = require('node:child_process');

let runnerPromise;
function loadRunner() {
  runnerPromise ??= import(pathToFileURL(path.join(__dirname, 'run-storybook-tests.mjs')).href);
  return runnerPromise;
}

test('runner arguments preserve passthrough and selector boundaries containing spaces', async () => {
  const { buildRunnerArgs } = await loadRunner();
  const supplied = ['--', '--testNamePattern=Whole App / Reader flow', 'tag with spaces', 'literal;not-a-shell-command'];

  assert.deepEqual(buildRunnerArgs(6200, supplied), [
    '--url', 'http://127.0.0.1:6200',
    '--verbose',
    '--maxWorkers', '1',
    '--testTimeout', '30000',
    ...supplied,
  ]);
});

test('local CLI resolution reads installed bin metadata for export-only packages', async () => {
  const { localBinary } = await loadRunner();

  assert.equal(await localBinary('storybook', 'storybook'), path.join(__dirname, '..', 'node_modules/storybook/dist/bin/dispatcher.js'));
});

test('local CLI resolution distinguishes a missing package from an invalid installed package', async () => {
  const { localBinary } = await loadRunner();

  await assert.rejects(localBinary('not-installed-here', 'not-installed-here'), /not-installed-here is not installed/);
  await assert.rejects(localBinary('@storybook/test-runner', 'not-a-bin-name'), /does not define a CLI entrypoint/);
});

test('CLI parsing stops interpreting runner arguments after the passthrough delimiter', async () => {
  const { parseCliArgs } = await loadRunner();

  assert.deepEqual(parseCliArgs(['--port', '6120', '--', '--port', '7000', 'story with spaces']), {
    port: 6120,
    extraArgs: ['--', '--port', '7000', 'story with spaces'],
  });
});

test('occupied port rejects without starting or stopping a server', async () => {
  const { runStorybookTests } = await loadRunner();
  const events = [];

  await assert.rejects(runStorybookTests({
    resolveBinary: (name) => name,
    runCommand: async (...args) => events.push(['command', ...args]),
    checkPort: async () => { throw new Error('Port 6007 is already in use; no process was stopped.'); },
    startServer: () => { events.push(['start']); },
    stopServer: () => { events.push(['stop']); },
  }), /Port 6007 is already in use/);

  assert.equal(events.filter(([event]) => event === 'command').length, 1);
  assert.equal(events.some(([event]) => event === 'start' || event === 'stop'), false);
});

test('port conflict detection leaves the existing listener running', async () => {
  const { ensurePortAvailable } = await loadRunner();
  const existing = createServer();
  await new Promise((resolve) => existing.listen(0, '127.0.0.1', resolve));
  const port = existing.address().port;

  try {
    await assert.rejects(ensurePortAvailable(port), /already in use; no process was stopped/);
    assert.equal(existing.listening, true);
  } finally {
    await new Promise((resolve, reject) => existing.close((error) => error ? reject(error) : resolve()));
  }
});

test('runner failure propagates its exit status and cleans up the owned server', async () => {
  const { runStorybookTests } = await loadRunner();
  const events = [];
  const server = { owned: true };

  await assert.rejects(runStorybookTests({
    port: 6123,
    extraArgs: ['--', '--testNamePattern=Reader flow with spaces'],
    resolveBinary: (name) => `/local/${name}`,
    runCommand: async (executable, args) => {
      events.push(['command', executable, args]);
      if (args[0] === '/local/@storybook/test-runner') {
        throw Object.assign(new Error('Command exited with status 7.'), { exitCode: 7 });
      }
    },
    checkPort: async (port) => events.push(['port', port]),
    startServer: (binary, port) => {
      events.push(['start', binary, port]);
      return server;
    },
    waitReady: async (actualServer, port) => events.push(['ready', actualServer, port]),
    stopServer: async (actualServer) => events.push(['stop', actualServer]),
  }), (error) => error.exitCode === 7);

  assert.deepEqual(events.map(([event]) => event), ['command', 'port', 'start', 'ready', 'command', 'stop']);
  assert.deepEqual(events[4][2].slice(-2), ['--', '--testNamePattern=Reader flow with spaces']);
  assert.deepEqual(events[5], ['stop', server]);
});

test('build failure propagates without binding a server', async () => {
  const { runStorybookTests } = await loadRunner();
  let portChecked = false;

  await assert.rejects(runStorybookTests({
    resolveBinary: (name) => name,
    runCommand: async () => { throw Object.assign(new Error('Command exited with status 4.'), { exitCode: 4 }); },
    checkPort: async () => { portChecked = true; },
    startServer: () => assert.fail('server must not start if build fails'),
  }), (error) => error.exitCode === 4);
  assert.equal(portChecked, false);
});

test('server startup failure cleans up only the server started by this run', async () => {
  const { runStorybookTests } = await loadRunner();
  const ownedServer = { owned: true };
  let stopped;

  await assert.rejects(runStorybookTests({
    resolveBinary: (name) => name,
    runCommand: async () => {},
    checkPort: async () => {},
    startServer: () => ownedServer,
    waitReady: async () => { throw new Error('server failed to start'); },
    stopServer: async (server) => { stopped = server; },
  }), /server failed to start/);
  assert.equal(stopped, ownedServer);
});

test('successful run stops its owned server after tests complete', async () => {
  const { runStorybookTests } = await loadRunner();
  const events = [];
  const ownedServer = { owned: true };

  await runStorybookTests({
    resolveBinary: (name) => name,
    runCommand: async (executable, args) => events.push(['command', args[0]]),
    checkPort: async () => {},
    startServer: () => ownedServer,
    waitReady: async () => {},
    stopServer: async (server) => events.push(['stop', server]),
  });

  assert.deepEqual(events, [
    ['command', 'storybook'],
    ['command', '@storybook/test-runner'],
    ['stop', ownedServer],
  ]);
});

test('aborted server child handles its error event and is awaited during cleanup', async () => {
  const { startOwnedServer, waitUntilReady, stopOwnedServer } = await loadRunner();
  const controller = new AbortController();
  const server = startOwnedServer('unused', 1, controller.signal, (executable, _args, options) =>
    spawn(executable, ['-e', 'setInterval(() => {}, 1000)'], options));

  try {
    await new Promise((resolve, reject) => {
      if (server.pid) resolve();
      else {
        server.once('spawn', resolve);
        server.once('error', reject);
      }
    });
    controller.abort();
    await assert.rejects(waitUntilReady(server, 1, controller.signal), /interrupted/);
    await stopOwnedServer(server);
    assert.equal(server.closed, true);
    assert.equal(server.spawnError?.name, 'AbortError');
  } finally {
    if (!server.closed) {
      server.kill('SIGKILL');
      await new Promise((resolve) => server.once('close', resolve));
    }
  }
});

test('server spawn error is captured and can be cleaned up without an unhandled event', async () => {
  const { startOwnedServer, waitUntilReady, stopOwnedServer } = await loadRunner();
  const server = startOwnedServer('unused', 1, undefined, () => spawn('/path/that/does/not/exist/storybook-server'));

  await assert.rejects(waitUntilReady(server, 1), /Could not start Storybook test server/);
  await stopOwnedServer(server);
  assert.equal(server.closed, true);
  assert.match(server.spawnError.message, /ENOENT/);
});
