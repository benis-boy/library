const { fork, spawnSync } = require('node:child_process');
const path = require('node:path');

// Keep both clocks outside the process that builds, owns Vite and runs tests.
// A blocked event loop, a hung browser.close() or inherited stdio cannot
// prevent this process from enforcing the deadline.
function stopTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const result = spawnSync(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'], { timeout: 5000, windowsHide: true });
    if (result.status !== 0) {
      console.error(`Tree cleanup could not be confirmed for owned PID ${child.pid}: ${result.error || result.stderr}`);
      child.kill('SIGKILL');
    }
  } else {
    // The worker starts a new session; never signal the caller's group.
    try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

function supervise(worker, options) {
  const { repeat, iterationMs, totalMs } = options;
  const counts = { passed: 0, failed: 0, timedOut: 0 };
  let active = false;
  let phase = 'build/preview startup';
  let iterationTimer;
  let stopCode;
  const child = fork(worker, ['--reader-worker'], {
    detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const stop = (code, reason) => {
    if (stopCode) return;
    stopCode = code;
    if (active && code === 124) counts.timedOut++;
    console.error(`${reason} during ${phase}; stopping owned process tree ${child.pid}`);
    try { stopTree(child); } catch (error) { console.error('Cleanup failed:', error.message); }
    // A failed OS termination must not leave the supervisor hanging either.
    setTimeout(() => {
      console.error('Worker exit not confirmed within cleanup grace period');
      finish(code);
      process.exit(code);
    }, 3000).unref();
  };
  const totalTimer = setTimeout(() => stop(124, `Overall timeout (${totalMs} ms)`), totalMs);
  const interrupt = () => stop(130, 'Interrupted');
  const terminate = () => stop(143, 'Terminated');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);

  function finish(code) {
    clearTimeout(totalTimer);
    clearTimeout(iterationTimer);
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    const completed = counts.passed + counts.failed;
    const unfinished = repeat - completed - counts.timedOut;
    console.log(`Reader iterations: requested=${repeat} completed=${completed} passed=${counts.passed} failed=${counts.failed} timedOut=${counts.timedOut} unfinished=${unfinished}`);
    process.exitCode = stopCode || code || (completed !== repeat || counts.failed ? 1 : 0);
  }

  child.on('message', message => {
    if (stopCode) return;
    if (message.type === 'start') {
      active = true;
      phase = `iteration ${message.index}/${repeat}`;
      iterationTimer = setTimeout(() => stop(124, `Iteration timeout (${iterationMs} ms)`), iterationMs);
    } else if (message.type === 'result') {
      clearTimeout(iterationTimer);
      active = false;
      counts[message.ok ? 'passed' : 'failed']++;
      phase = message.index === repeat ? 'preview shutdown' : 'between iterations';
    }
  });
  child.on('error', error => stop(1, error.message));
  child.once('close', (code, signal) => finish(signal ? 1 : code ?? 1));
  child.send(options);
}

module.exports = { supervise, stopTree };
