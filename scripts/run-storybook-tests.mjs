#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORT = 6007;

export function buildRunnerArgs(port, extraArgs = []) {
  return [
    '--url', `http://127.0.0.1:${port}`,
    '--verbose',
    '--maxWorkers', '1',
    '--testTimeout', '30000',
    ...extraArgs,
  ];
}

export async function localBinary(packageName, preferredName) {
  const manifest = path.join(repoRoot, 'node_modules', packageName, 'package.json');
  try {
    await access(manifest);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
      throw new Error(`Could not access installed package ${packageName}: ${error.message}`, { cause: error });
    }
    throw new Error(`Required local package ${packageName} is not installed. Run npm ci first.`);
  }
  const packageRoot = path.dirname(manifest);
  let metadata;
  try {
    metadata = JSON.parse(await readFile(manifest, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read installed package ${packageName} metadata: ${error.message}`, { cause: error });
  }
  if (metadata.name !== packageName) {
    throw new Error(`Unexpected package metadata at ${manifest}: found ${metadata.name ?? 'unnamed package'}, expected ${packageName}.`);
  }
  const bin = metadata.bin;
  const relative = typeof bin === 'string' ? bin : bin?.[preferredName];
  if (!relative) throw new Error(`Installed package ${packageName} does not define a CLI entrypoint.`);
  const executable = path.resolve(packageRoot, relative);
  try {
    await access(executable);
  } catch (error) {
    throw new Error(`Installed package ${packageName} CLI entrypoint is missing: ${executable}`, { cause: error });
  }
  return executable;
}

function execute(executable, args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: repoRoot, stdio: 'inherit', signal });
    child.once('error', reject);
    child.once('close', (code, childSignal) => {
      if (code === 0) resolve(0);
      else if (code !== null) reject(Object.assign(new Error(`Command exited with status ${code}.`), { exitCode: code }));
      else reject(Object.assign(new Error(`Command terminated by ${childSignal ?? 'signal'}.`), { exitCode: 1 }));
    });
  });
}

export function ensurePortAvailable(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error) => {
      if (error.code === 'EADDRINUSE') reject(new Error(`Port ${port} is already in use; no process was stopped.`));
      else reject(error);
    });
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      probe.close((error) => error ? reject(error) : resolve());
    });
  });
}

export function startOwnedServer(binary, port, signal, spawnChild = spawn) {
  const child = spawnChild(process.execPath, [binary, 'storybook-static', '-a', '127.0.0.1', '-p', String(port), '-s'], {
    cwd: repoRoot,
    stdio: 'inherit',
    signal,
  });
  child.spawnError = null;
  child.closed = false;
  child.once('error', (error) => { child.spawnError = error; });
  child.once('close', () => { child.closed = true; });
  return child;
}

export async function waitUntilReady(child, port, signal) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('Storybook test run interrupted.');
    if (child.spawnError) throw new Error(`Could not start Storybook test server: ${child.spawnError.message}`, { cause: child.spawnError });
    if (child.exitCode !== null || child.signalCode !== null || child.closed) throw new Error('Storybook test server exited before becoming ready.');
    try {
      const response = await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // The owned server may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Storybook test server did not become ready on port ${port}.`);
}

export async function stopOwnedServer(child) {
  if (!child || child.closed) return;
  if (!child.pid) {
    await new Promise((resolve) => child.once('close', resolve));
    return;
  }
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  let timeout;
  await Promise.race([
    new Promise((resolve) => child.once('close', resolve)),
    new Promise((resolve) => { timeout = setTimeout(resolve, 5000); }),
  ]);
  clearTimeout(timeout);
  if (!child.closed && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await new Promise((resolve) => child.once('close', resolve));
  }
}

export async function runStorybookTests({
  port = DEFAULT_PORT,
  extraArgs = [],
  signal,
  runCommand = execute,
  checkPort = ensurePortAvailable,
  startServer = startOwnedServer,
  waitReady = waitUntilReady,
  stopServer = stopOwnedServer,
  resolveBinary = localBinary,
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid port: ${port}`);
  const storybook = await resolveBinary('storybook', 'storybook');
  const httpServer = await resolveBinary('http-server', 'http-server');
  const testRunner = await resolveBinary('@storybook/test-runner', 'test-storybook');

  await runCommand(process.execPath, [storybook, 'build'], { signal });
  await checkPort(port);

  let server;
  try {
    server = startServer(httpServer, port, signal);
    await waitReady(server, port, signal);
    await runCommand(process.execPath, [testRunner, ...buildRunnerArgs(port, extraArgs)], { signal });
  } finally {
    await stopServer(server);
  }
}

export function parseCliArgs(argv) {
  let port = DEFAULT_PORT;
  const extraArgs = [];
  let passthrough = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (passthrough) {
      extraArgs.push(argument);
      continue;
    }
    if (argument === '--') {
      passthrough = true;
      extraArgs.push(argument);
      continue;
    }
    if (argument === '--port') {
      const value = Number(argv[++index]);
      if (!Number.isInteger(value)) throw new Error('--port requires an integer value.');
      port = value;
    } else if (argument.startsWith('--port=')) {
      port = Number(argument.slice('--port='.length));
    } else {
      extraArgs.push(argument);
    }
  }
  return { port, extraArgs };
}

async function main() {
  const controller = new AbortController();
  const handleInterrupt = () => controller.abort('SIGINT');
  const handleTerminate = () => controller.abort('SIGTERM');
  process.once('SIGINT', handleInterrupt);
  process.once('SIGTERM', handleTerminate);
  try {
    await runStorybookTests({ ...parseCliArgs(process.argv.slice(2)), signal: controller.signal });
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return error.exitCode ?? 1;
  } finally {
    process.removeListener('SIGINT', handleInterrupt);
    process.removeListener('SIGTERM', handleTerminate);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
