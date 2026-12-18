const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { createInterface } = require('node:readline');
const { supervise } = require('./reader-watchdog.cjs');

const root = path.resolve(__dirname, '..');

const fail = (message) => {
  console.error(`Mobile reader E2E prerequisite failed: ${message}`);
  process.exitCode = 1;
};

const loadPublishedStory = () => {
  const manifestPath = path.join(root, 'public', 'navigation-data', 'SoWB_chapters.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('the required public/navigation-data/SoWB_chapters.json production manifest is missing');
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.bookId !== 'SoWB' || !Array.isArray(manifest.chapters) || manifest.chapters.length < 2) {
    throw new Error('SoWB must have an ordered production chapter manifest containing at least two chapters');
  }

  const chapterIds = new Set();
  for (const chapter of manifest.chapters) {
    if (
      typeof chapter.chapterId !== 'string' ||
      !/^[0-9a-f]{8}$/i.test(chapter.chapterId) ||
      chapterIds.has(chapter.chapterId) ||
      typeof chapter.chapter !== 'string' ||
      !chapter.chapter.trim() ||
      typeof chapter.title !== 'string' ||
      !chapter.title.trim() ||
      chapter.isSecured !== false
    ) {
      throw new Error('every SoWB story chapter must have a unique route token, path, title, and unsecured production content');
    }
    chapterIds.add(chapter.chapterId);

    const chapterPath = path.resolve(root, 'public', 'book-data', ...chapter.chapter.split(/[\\/]/));
    const contentRoot = path.resolve(root, 'public', 'book-data');
    if (!chapterPath.startsWith(`${contentRoot}${path.sep}`) || !fs.existsSync(chapterPath)) {
      throw new Error(`the authored production chapter referenced by ${chapter.chapterId} is missing from public/book-data`);
    }
  }

  return manifest.chapters;
};

const parseOptions = (args) => {
  const stress = args[0] === '--stress';
  const options = { webkit: false, repeat: stress ? 10 : 1, iterationMs: stress ? 120000 : 600000, totalMs: 900000 };
  const limits = { '--repeat': ['repeat', 100], '--iteration-timeout-ms': ['iterationMs', 1800000], '--total-timeout-ms': ['totalMs', 3600000] };
  const seen = new Set();
  for (let i = stress ? 1 : 0; i < args.length; i++) {
    const [key, value] = args[i].split(/=(.*)/s);
    if (seen.has(key)) throw new Error(`duplicate option ${key}`);
    seen.add(key);
    if (key === '--webkit' && value === undefined) options.webkit = true;
    else if (key === '--test-name-pattern') {
      options.pattern = value ?? args[++i];
      if (!options.pattern?.trim()) throw new Error('empty test selector');
      new RegExp(options.pattern);
    } else if (Object.hasOwn(limits, key) && (stress || key !== '--repeat')) {
      const [field, max] = limits[key];
      if (!/^[1-9]\d*$/.test(value) || Number(value) > max) throw new Error(`${key} must be 1–${max}`);
      options[field] = Number(value);
    } else throw new Error(`unsupported option ${key}`);
  }
  return options;
};

const runProductionBuild = () => {
  console.log('Building the shipped Vite app before browser verification…');
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(command, ['run', 'build'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm run build exited with status ${result.status}`);
};

const runIteration = async (testFile, pattern, baseUrl) => {
  const nodeArgs = ['--test', '--test-reporter=tap', '--test-timeout=600000', '--test-concurrency=1'];
  if (pattern) nodeArgs.push(`--test-name-pattern=${pattern}`);
  nodeArgs.push(testFile);
  const child = spawn(process.execPath, nodeArgs, {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, MOBILE_READER_E2E_BASE_URL: baseUrl },
  });
  let empty = false;
  let passed = false;
  let skipped = false;
  // Node can report the file itself as a pass after an empty nested TAP plan.
  createInterface({ input: child.stdout }).on('line', line => {
    console.log(line);
    if (/^1\.\.0\b/.test(line)) empty = true;
    if (/^# pass [1-9]/.test(line)) passed = true;
    if (/^# (?:skipped|cancelled|todo) [1-9]/.test(line)) skipped = true;
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', status => resolve(status ?? 1));
  });
  if (code) return code;
  if (!passed || empty || skipped) {
    console.error('Incomplete test collection: missing passes, empty selection or skipped cases.');
    return 1;
  }
  return 0;
};

const run = async ({ webkit, repeat, pattern, prebuiltDir }) => {
  let previewServer;

  try {
    const chapters = loadPublishedStory();
    const testFile = path.join(root, 'tests', webkit ? 'reader-webkit.cjs' : 'mobile-reader.e2e.cjs');
    if (!fs.existsSync(testFile)) throw new Error(`${testFile} is missing`);

    // Only the release supervisor supplies a private snapshot over IPC.
    // Standalone commands always build their own production preview.
    if (!prebuiltDir) runProductionBuild();

    const { preview } = await import('vite');
    previewServer = await preview({
      configFile: path.join(root, 'vite.config.ts'),
      ...(prebuiltDir && { build: { outDir: prebuiltDir } }),
      preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
    });
    const address = previewServer.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Vite preview did not expose its owned local port');

    const baseUrl = `http://127.0.0.1:${address.port}/library/`;
    if (prebuiltDir) {
      const marker = fs.readFileSync(path.join(prebuiltDir, 'pages-release.json'), 'utf8');
      const response = await fetch(`${baseUrl}pages-release.json`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
      if (!response.ok || await response.text() !== marker) throw new Error('Preview is not serving the release snapshot');
    }
    const chapterSummary = chapters.map(({ title }) => title).join(' → ');
    console.log(`Production preview: ${baseUrl}`);
    console.log(`Read-only published scope: SoWB, ${chapters.length} unsecured manifest chapters (${chapterSummary})`);
    if (webkit) console.log('Playwright WebKit compatibility only, not iOS Safari. Taps plus modeled scroll and touch input.');
    console.log('Fresh unauthenticated context; real local chapters; non-read HTTP requests are blocked and fail the test.');

    for (let index = 1; index <= repeat; index++) {
      process.send({ type: 'start', index });
      console.log(`Reader iteration ${index}/${repeat}`);
      const code = await runIteration(testFile, pattern, baseUrl);
      process.send({ type: 'result', index, ok: code === 0 });
      if (code) {
        process.exitCode = code;
        break;
      }
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    if (previewServer) {
      previewServer.httpServer.closeAllConnections?.();
      await new Promise((resolve) => previewServer.httpServer.close(resolve));
    }
  }
};

if (process.argv[2] === '--reader-worker' && process.send) {
  process.once('message', options => run(options).catch(error => fail(error.message)));
} else {
  try {
    supervise(__filename, parseOptions(process.argv.slice(2)));
  } catch (error) {
    fail(error.message);
  }
}
