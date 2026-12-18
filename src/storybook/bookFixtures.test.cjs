const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');

// Load only the assigned fixture glue, without mounting React or a browser.
function loadTs(relativePath, imports = {}, globals = {}) {
  const filename = path.join(root, relativePath);
  const source = readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  });
  const context = vm.createContext({
    exports: {}, URL, Request, Response, TextEncoder, Uint8Array, btoa,
    require(id) {
      if (Object.hasOwn(imports, id)) return imports[id];
      if (id.startsWith('node:')) return require(id);
      throw new Error(`Unexpected fixture dependency: ${id}`);
    },
    ...globals,
  });
  vm.runInContext(outputText, context, { filename });
  return { exports: context.exports, get: (expression) => vm.runInContext(expression, context) };
}

const fixtures = loadTs('src/storybook/bookFixtures.ts').exports;

function loadConfig() {
  return loadTs('.storybook/main.ts', {
    vite: { mergeConfig: (base, override) => ({ ...base, ...override }) },
    '../src/storybook/bookFixtures.ts': fixtures,
  }).exports.default;
}

function loadHarness() {
  const forwarded = [];
  const originalFetch = async (...args) => {
    forwarded.push(args);
    return new Response('unrelated request');
  };
  const window = { fetch: originalFetch, crypto: webcrypto, location: { href: 'http://storybook.local/iframe.html' } };
  const harness = loadTs('src/storybook/FullAppHarness.tsx', {
    react: {}, 'react/jsx-runtime': {}, 'react-router-dom': {}, '../App': {},
    '../context/ConfigurationProvider': {}, '../context/LibraryProvider': {},
    '../context/ConfigurationContext': {}, './commentsApiMock': {}, './MockPatreonProvider': {},
    '../comments/comment-load-cache': loadTs('src/comments/comment-load-cache.ts').exports,
    './bookFixtures': fixtures,
  }, { window });
  return { ...harness, window, originalFetch, forwarded };
}

test('Reader Mode inherits portrait while App sizing cases and desktop resets keep their own viewports', async () => {
  const { preVisit } = loadTs('.storybook/test-runner.ts').exports.default;
  const { toId, storyNameFromExport } = await import('storybook/internal/csf');
  const visits = [];
  const page = { setViewportSize: async ({ width, height }) => visits.push([width, height]) };
  for (const [suite, story] of [
    ['Reader Mode', 'NewStoryWithoutAnOverride'],
    ['App/Whole App', 'TouchHeaderControlsMatchAt375x812'],
    ['App/Whole App', 'TouchHeaderControlsMatchAt390x844'],
    ['App/Whole App', 'DesktopReaderWheelRecoversAtTheClampedTop'],
  ]) {
    await preVisit(page, { id: toId(suite, storyNameFromExport(story)) });
  }
  assert.deepEqual(visits, [[390, 844], [375, 812], [390, 844], [1280, 720]]);
});

test('fixture navigation exposes exactly resolvable metadata and synthetic chapter HTML', () => {
  for (const book of ['PSSJ', 'WtDR', 'SoWB']) {
    const manifest = fixtures.getStorybookChapterManifest(book);
    assert.equal(manifest.bookId, book);
    assert.equal(manifest.chapters.length, book === 'WtDR' ? 4 : 2);
    const links = [...fixtures.createStorybookNavigationHtml(book).matchAll(/loadContent\('([^']+)'(, true)?\)/g)];
    assert.equal(links.length, manifest.chapters.length);
    assert.equal(new Set(links.map((link) => link[1])).size, links.length);
    links.forEach((link, index) => {
      const entry = manifest.chapters[index];
      assert.equal(link[1], entry.chapterId);
      assert.match(entry.chapterId, /^[0-9a-f]{8}$/);
      assert.equal(Boolean(link[2]), entry.isSecured);
      assert.equal(entry.isSecured, book === 'WtDR' && index === 3);
      assert.equal(Object.hasOwn(entry, 'html'), false);
      const fixture = fixtures.getStorybookFixtureChapter(book, entry.chapter);
      assert.equal(fixture.title, entry.title);
      assert.equal(fixture.isSecured, entry.isSecured);
      assert.match(fixture.html, new RegExp(`Synthetic ${book} chapter ${index + 1}, distinct paragraph 1,`));
      assert.equal((fixture.html.match(/<p>/g) || []).length, book === 'PSSJ' && index === 0 ? 13 : 3);
      assert.equal(new URL(fixtures.getStorybookChapterSourceUrl(book, entry.chapter), 'http://storybook.local').pathname,
        `/storybook-book-data/${entry.chapter}`);
    });
  }
});

test('fixture static navigation has no production copy collision and matches dev middleware', async () => {
  const config = loadConfig();
  const vite = await config.viteFinal({});
  assert.equal(vite.base, '/');
  assert.equal(vite.publicDir, false, 'Vite must not independently copy public navigation');
  const plugin = vite.plugins[0];
  const assets = new Map();
  plugin.generateBundle.call({ emitFile: (asset) => assets.set(asset.fileName, asset.source) });
  assert.equal(assets.size, 3);
  for (const mount of config.staticDirs) {
    assert.notEqual(typeof mount, 'string', 'a whole-public mount reintroduces the collision');
    assert.notEqual(mount.from, '../public/navigation-data');
    assert.notEqual(mount.from, '../public/book-data');
    for (const asset of assets.keys()) {
      const destination = mount.to.replace(/^\//, '');
      assert.ok(destination && asset !== destination && !asset.startsWith(`${destination}/`),
        `static copy target ${mount.to} can overwrite ${asset}`);
    }
  }
  assert.ok(config.staticDirs.some((mount) => mount.to === '/assets'), 'preserve gallery assets');
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    let middleware;
    plugin[hook]({ middlewares: { use: (handler) => { middleware = handler; } } });
    for (const book of ['PSSJ', 'WtDR', 'SoWB']) {
      let body;
      middleware({ url: `/navigation-data/${book}_navigation.html?v=fixture` }, {
        setHeader: (name, value) => assert.equal(value, 'text/html; charset=utf-8'),
        end: (value) => { body = value; },
      }, () => assert.fail('fixture navigation must not fall through to public'));
      assert.equal(body, assets.get(`navigation-data/${book}_navigation.html`));
      assert.equal(body, fixtures.createStorybookNavigationHtml(book));
    }
    let passedThrough = false;
    middleware({ url: '/assets/gallery/gallery.json' }, {}, () => { passedThrough = true; });
    assert.equal(passedThrough, true);
  }
});

test('fixture fetch resolves reader paths Request inputs and source queries without production fallback', async () => {
  const harness = loadHarness();
  const restore = harness.get('installBookFixtureFetchMock')(harness.originalFetch);
  try {
    for (const book of ['PSSJ', 'WtDR', 'SoWB']) {
      const metadata = await harness.window.fetch(`/navigation-data/${book}_chapters.json?v=fixture`);
      assert.deepEqual(await metadata.json(), JSON.parse(JSON.stringify(fixtures.getStorybookChapterManifest(book))));
      for (const chapter of fixtures.storybookBookFixtures[book]) {
        for (const input of [
          `book-data/${book}/../${chapter.chapter}?v=fixture`,
          new Request(`http://storybook.local/book-data/${book}/../${chapter.chapter}?v=fixture`),
          new URL(`http://storybook.local${fixtures.getStorybookChapterSourceUrl(book, chapter.chapter)}?v=fixture#source`),
        ]) {
          assert.equal(await (await harness.window.fetch(input)).text(), chapter.html);
        }
      }
    }
    assert.equal((await harness.window.fetch('/book-data/PSSJ/missing.html?v=1')).status, 404);
    assert.equal((await harness.window.fetch('/storybook-book-data/PSSJ/missing.html?v=1')).status, 404);
    assert.equal(harness.forwarded.length, 0);
    const init = { headers: { 'X-Fixture': 'preserved' } };
    await harness.window.fetch('/unrelated', init);
    assert.equal(harness.forwarded[0][0], '/unrelated');
    assert.equal(harness.forwarded[0][1], init);
  } finally {
    restore();
  }
  assert.equal(harness.window.fetch, harness.originalFetch);
});

test('fixture secure wrapper encrypts reader content with real compatible crypto and restores fetch', async () => {
  const harness = loadHarness();
  const restoreFixtures = harness.get('installBookFixtureFetchMock')(harness.originalFetch);
  const fixtureFetch = harness.window.fetch;
  const restoreSecure = harness.get('installSecureChapterFetchMock')(fixtureFetch);
  const chapter = fixtures.storybookBookFixtures.WtDR[3];
  try {
    const response = await harness.window.fetch(`book-data/WtDR/../${chapter.chapter}?v=fixture`);
    const ciphertext = await response.text();
    assert.equal(response.ok, true);
    assert.notEqual(ciphertext, chapter.html);
    assert.match(ciphertext, /^[A-Za-z0-9+/=]+$/);
    // The production reader uses a 16-byte IV prefix and these PBKDF2 parameters.
    const bytes = Buffer.from(ciphertext, 'base64');
    const material = await webcrypto.subtle.importKey('raw', new TextEncoder().encode('storybook-wtdr-key'), 'PBKDF2', false, ['deriveKey']);
    const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('salt_'), iterations: 100000, hash: 'SHA-256' }, material,
      { name: 'AES-CBC', length: 256 }, false, ['decrypt']);
    const plaintext = await webcrypto.subtle.decrypt({ name: 'AES-CBC', iv: bytes.subarray(0, 16) }, key, bytes.subarray(16));
    assert.equal(new TextDecoder().decode(plaintext), chapter.html);
    assert.equal(await (await harness.window.fetch(fixtures.getStorybookChapterSourceUrl('WtDR', chapter.chapter))).text(), chapter.html);
    assert.equal(harness.forwarded.length, 0);
  } finally {
    restoreSecure();
    assert.equal(harness.window.fetch, fixtureFetch);
    restoreFixtures();
  }
  assert.equal(harness.window.fetch, harness.originalFetch);
});

test('fixture encryption source failures remain retryable rather than poisoning the cache', async () => {
  const harness = loadHarness();
  let attempts = 0;
  const chapter = fixtures.storybookBookFixtures.WtDR[3];
  const fetchSource = async () => ++attempts === 1
    ? new Response('temporary source failure', { status: 503 })
    : new Response(chapter.html);
  const encrypt = harness.get('getEncryptedSecureChapter');
  const publicPath = `/book-data/${chapter.chapter}`;
  await assert.rejects(encrypt(fetchSource, publicPath), /Failed to load Storybook source chapter/);
  assert.match(await encrypt(fetchSource, publicPath), /^[A-Za-z0-9+/=]+$/);
  assert.equal(attempts, 2);
});

test('fixture crypto key failures remain retryable rather than poisoning the cache', async () => {
  const harness = loadHarness();
  harness.window.crypto = { subtle: { importKey: async () => { throw new Error('temporary crypto failure'); } } };
  const getKey = harness.get('getEncryptionKey');
  await assert.rejects(getKey('retry-key'), /temporary crypto failure/);
  harness.window.crypto = webcrypto;
  const key = await getKey('retry-key');
  assert.equal(key.algorithm.name, 'AES-CBC');
  assert.equal(key.algorithm.length, 256);
});
