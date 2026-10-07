const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const testFile = path.join(root, 'tests', 'mobile-reader.e2e.cjs');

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

const parseTestNamePattern = (args) => {
  if (args.length === 0) return [];
  if (args.length === 1 && args[0].startsWith('--test-name-pattern=')) {
    return args;
  }
  if (args.length === 2 && args[0] === '--test-name-pattern' && args[1]) {
    return args;
  }
  throw new Error('only the focused Node test selector --test-name-pattern <regular-expression> is accepted');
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

const run = async () => {
  let previewServer;
  let testProcess;

  try {
    const chapters = loadPublishedStory();
    const testNamePattern = parseTestNamePattern(process.argv.slice(2));
    if (!fs.existsSync(testFile)) throw new Error('tests/mobile-reader.e2e.cjs is missing');

    runProductionBuild();

    const { preview } = await import('vite');
    previewServer = await preview({
      configFile: path.join(root, 'vite.config.ts'),
      preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
    });
    const address = previewServer.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Vite preview did not expose its owned local port');

    const baseUrl = `http://127.0.0.1:${address.port}/library/`;
    const chapterSummary = chapters.map(({ title }) => title).join(' → ');
    console.log(`Production preview: ${baseUrl}`);
    console.log(`Read-only published scope: SoWB, ${chapters.length} unsecured manifest chapters (${chapterSummary})`);
    console.log('No network requests are mocked; the fresh unauthenticated browser context observes and fails on non-read HTTP requests.');

    const nodeArgs = [
      '--test',
      '--test-timeout=600000',
      '--test-concurrency=1',
      ...testNamePattern,
      testFile,
    ];
    testProcess = spawn(process.execPath, nodeArgs, {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, MOBILE_READER_E2E_BASE_URL: baseUrl },
    });

    const code = await new Promise((resolve, reject) => {
      testProcess.once('error', reject);
      testProcess.once('exit', (exitCode, signal) => {
        if (signal) reject(new Error(`the focused Node test process exited from ${signal}`));
        else resolve(exitCode ?? 1);
      });
    });
    process.exitCode = code;
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    if (testProcess && testProcess.exitCode === null && testProcess.signalCode === null) {
      testProcess.kill();
    }
    if (previewServer) {
      previewServer.httpServer.closeAllConnections?.();
      await new Promise((resolve) => previewServer.httpServer.close(resolve));
    }
  }
};

void run();
