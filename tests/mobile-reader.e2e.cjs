const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { checkPolicy } = require('./navigator-policy.cjs');

const baseUrl = process.env.MOBILE_READER_E2E_BASE_URL;
if (!baseUrl) throw new Error('Run this file through scripts/run-mobile-reader-e2e.cjs to provide a production preview URL.');

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'navigation-data', 'SoWB_chapters.json'), 'utf8'));
const chapters = manifest.chapters;
const firstChapter = chapters[0];
const lastChapter = chapters.at(-1);
const routeFor = (chapter) => `#/reader/SoWB/${chapter.chapterId}`;
const control = (page, name) => page.locator(`[data-reader-control="${name}"]`);
const scroller = (page) => page.locator('.app-scroll-container');

const waitForControlState = async (page, headerOpen, navigatorOpen) => {
  await page.waitForFunction(
    ({ headerOpen: expectedHeader, navigatorOpen: expectedNavigator }) => {
      const header = document.querySelector('[data-reader-control="header"]');
      const navigator = document.querySelector('[data-reader-control="navigator"]');
      return (
        header?.getAttribute('data-reader-control-open') === String(expectedHeader) &&
        navigator?.getAttribute('data-reader-control-open') === String(expectedNavigator)
      );
    },
    { headerOpen, navigatorOpen },
    { timeout: 10000 }
  );
};

const waitForChapter = async (page, chapter, expectedPreviousFingerprint) => {
  await page.waitForFunction(
    ({ route, previousFingerprint }) => {
      if (window.location.hash !== route) return false;
      const frame = document.querySelector('iframe[title="Embedded Content"]');
      const text = frame?.contentDocument?.body?.innerText?.trim() ?? '';
      if (text.length < 30) return false;
      if (previousFingerprint) {
        let hash = 2166136261;
        for (let index = 0; index < text.length; index += 1) {
          hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
        }
        if (hash.toString(16) === previousFingerprint) return false;
      }
      return true;
    },
    { route: routeFor(chapter), previousFingerprint: expectedPreviousFingerprint },
    { timeout: 15000 }
  );

  const currentFingerprint = await page
    .frameLocator('iframe[title="Embedded Content"]')
    .locator('body')
    .evaluate((body) => {
      let hash = 2166136261;
      const text = body.innerText.trim();
      for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
      }
      return hash.toString(16);
    });

  const requestedChapter = decodeURIComponent(chapter.chapter.replace(/\\/g, '/'));
  await page.waitForFunction(async (expectedPath) => {
    const responses = await window.__mobileReaderObservedContentResponses();
    return responses.some(({ pathname, ok }) => pathname.endsWith(expectedPath) && ok);
  }, requestedChapter, { timeout: 10000 });

  await scroller(page).waitFor();
  await page.waitForFunction(() => {
    const element = document.querySelector('.app-scroll-container');
    return !!element && !element.hasAttribute('data-reader-restore-until');
  }, undefined, { timeout: 10000 });
  return currentFingerprint;
};

const waitForTop = async (page) => {
  await page.waitForFunction(() => {
    const element = document.querySelector('.app-scroll-container');
    return !!element && !element.hasAttribute('data-reader-restore-until') && element.scrollTop <= 1;
  }, undefined, { timeout: 10000 });
  await page.waitForTimeout(400);
  assert.ok((await scroller(page).evaluate((element) => element.scrollTop)) <= 1, 'the destination chapter must remain at its actual top after restoration settles');
};

const createReader = async (t, chapter = firstChapter, { desktop = false, beforeRead } = {}) => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    throw new Error('Could not launch the already-installed Playwright Chromium browser; this runner does not install browsers or repair the environment.', { cause: error });
  }

  const context = await browser.newContext({
    viewport: desktop ? { width: 1280, height: 800 } : { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: !desktop,
    hasTouch: !desktop,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (!desktop) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

  const nonReadRequests = [];
  const observedContentResponses = [];
  let observedManifest = false;
  // Fail before sending a write, not just after a hosted side effect.
  await context.route('**/*', async (route) => {
    const request = route.request();
    const method = request.method().toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      let pathname = '<unparseable URL>';
      try {
        pathname = new URL(request.url()).pathname;
      } catch {
        // Keep only a safe URL path in failure diagnostics; never retain query strings or bodies.
      }
      nonReadRequests.push({ method, pathname });
      return route.abort();
    }
    const url = new URL(request.url());
    if (url.origin !== new URL(baseUrl).origin) return route.abort();
    if (beforeRead && await beforeRead(url) === 'interrupt') return route.abort('failed');
    return route.continue();
  });
  page.on('response', (response) => {
    const request = response.request();
    if (request.method().toUpperCase() !== 'GET') return;
    let pathname = '';
    try {
      pathname = decodeURIComponent(new URL(response.url()).pathname).replace(/\\/g, '/');
    } catch {
      return;
    }
    if (pathname.endsWith('/navigation-data/SoWB_chapters.json') && response.ok()) observedManifest = true;
    if (pathname.includes('/book-data/SoWB/')) observedContentResponses.push({ pathname, ok: response.ok() });
  });
  await page.exposeFunction('__mobileReaderObservedContentResponses', () => observedContentResponses);

  t.after(async () => {
    await cdp.detach().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    assert.deepEqual(nonReadRequests, [], 'browser proof must not issue comments, reactions, auth, subscription, or other write requests');
  });

  await page.goto(`${baseUrl}${routeFor(chapter)}`, { waitUntil: 'domcontentloaded' });
  const fingerprint = await waitForChapter(page, chapter);
  await waitForControlState(page, true, desktop);
  assert.ok(observedManifest, 'the production reader must fetch its required real chapter metadata manifest');
  assert.ok(await scroller(page).evaluate((element) => element.scrollHeight > element.clientHeight), 'reader content must be scrollable');

  return { page, cdp, nonReadRequests, fingerprint };
};

const scrollerBounds = async (page) => scroller(page).boundingBox();

const readHeaderPaint = async (page) => control(page, 'header').evaluate((header) => {
  const bounds = header.getBoundingClientRect();
  return { top: bounds.top, bottom: bounds.bottom, height: bounds.height };
});

const readHeaderInputSnapshot = async (page) => control(page, 'header').evaluate((header) => {
  const raw = header.getAttribute('data-reader-header-input');
  if (raw === null) return { present: false, parsed: false, value: null };

  const sanitize = (value, depth = 0) => {
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      return /^[A-Za-z0-9_.:-]{1,48}$/.test(value) ? value : { stringLength: value.length };
    }
    if (depth >= 3) return { type: Array.isArray(value) ? 'array' : typeof value };
    if (Array.isArray(value)) return value.slice(0, 16).map((entry) => sanitize(entry, depth + 1));
    if (typeof value === 'object') {
      const entries = Object.entries(value)
        .filter(([key]) => /^[A-Za-z0-9_.:-]{1,48}$/.test(key))
        .slice(0, 24);
      return Object.fromEntries(entries.map(([key, entry]) => [key, sanitize(entry, depth + 1)]));
    }
    return { type: typeof value };
  };

  try {
    return { present: true, parsed: true, value: sanitize(JSON.parse(raw)) };
  } catch {
    return { present: true, parsed: false, value: null };
  }
});

const expectHeaderHiddenPaint = async (page) => {
  const paint = await readHeaderPaint(page);
  assert.ok(paint.height > 0, 'the reader header must retain its rendered layout height while hidden');
  assert.ok(paint.bottom <= 1, `the hidden header must be fully outside the painted viewport; bottom=${paint.bottom}`);
};

const performInsufficientUpwardGesture = async (cdp, page, distance = 40) => {
  assert.ok(distance > 0 && distance < 60, 'each separate correction must stay below the upward qualification distance');
  const before = await scroller(page).evaluate((element) => element.scrollTop);
  assert.ok(before > 0, 'an insufficient correction must start above the chapter top');
  const start = await findVisibleParagraphPoint(page, 'up', distance);
  await touchDrag(cdp, page, start, { x: start.x, y: start.y + distance });
  await page.waitForTimeout(230);
  const after = await scroller(page).evaluate((element) => element.scrollTop);
  assert.ok(after < before, 'the real upward touch correction must move the native reader scroller');
  await waitForControlState(page, false, false);
  await expectHeaderHiddenPaint(page);
  return after;
};

const reachTopThroughInsufficientGestures = async (cdp, page, stopBelow = 0) => {
  let position = await scroller(page).evaluate((element) => element.scrollTop);
  let gestures = 0;
  while (position > stopBelow) {
    assert.ok(gestures < 20, 'bounded native corrections must reach the chapter top');
    position = await performInsufficientUpwardGesture(cdp, page, 40);
    gestures += 1;
  }
  return position;
};

const assertHiddenTopHasNoHeaderGap = async (page) => {
  const geometry = await page.evaluate(() => {
    const scrollElement = document.querySelector('.app-scroll-container');
    const frame = document.querySelector('iframe[title="Embedded Content"]');
    const scrollBounds = scrollElement?.getBoundingClientRect();
    const frameBounds = frame?.getBoundingClientRect();
    const header = document.querySelector('[data-reader-control="header"]');
    const headerBounds = header?.getBoundingClientRect();
    return {
      scrollTop: scrollElement?.scrollTop,
      spacer: document.querySelector('[data-reader-header-spacer="true"]'),
      scrollTopY: scrollBounds?.top,
      frameTopY: frameBounds?.top,
      headerBottom: headerBounds?.bottom,
    };
  });
  assert.equal(geometry.scrollTop, 0, 'the native reader scroller must be at its actual clamped top');
  assert.equal(geometry.spacer, null, 'a hidden header must not leave a startup/header spacer at the top');
  assert.ok(geometry.headerBottom !== undefined && geometry.headerBottom <= 1, 'the header must be fully unpainted at the hidden top');
  assert.ok(
    geometry.scrollTopY !== undefined && geometry.frameTopY !== undefined && Math.abs(geometry.frameTopY - geometry.scrollTopY) <= 1,
    'the real chapter iframe must begin at the scroller top with no hidden-header layout gap'
  );
};

const performNativeQualificationGesture = async (t, cdp, page, label, origin = 'center') => {
  const startingTop = await scroller(page).evaluate((element) => element.scrollTop);
  assert.ok(startingTop >= 0 && startingTop <= 60, `${label}: qualification must begin within 60px of the clamped top`);
  const startingHeaderPaint = await readHeaderPaint(page);
  assert.ok(startingHeaderPaint.height > 0, `${label}: the header height must be measurable before native touch begins`);
  // Reserve enough real prose viewport for a release at least 75% through the
  // header, even if the +80px observation is just past the deadzone.
  const maximumReleaseDistance = 80 + Math.ceil(startingHeaderPaint.height * 0.75);
  const start = await findVisibleParagraphPoint(page, 'up', maximumReleaseDistance, origin);
  const snapshots = [];
  const capture = async (point, distance) => {
    const snapshot = {
      point,
      fingerTravel: distance,
      scrollTop: await scroller(page).evaluate((element) => element.scrollTop),
      paint: await readHeaderPaint(page),
      input: await readHeaderInputSnapshot(page),
    };
    snapshots.push(snapshot);
    t.diagnostic(`${label} header-input ${point}: ${JSON.stringify(snapshot)}`);
    return snapshot;
  };

  // Keep one real CDP touch contact active while moving through the deadzone,
  // reaching the clamped top, and continuing beyond it. No DOM-synthetic input
  // or programmatic scroll is used for the outcome transition.
  await dispatchTouch(cdp, page, 'touchStart', start.x, start.y);
  const touchStartSnapshot = await capture('touchstart', 0);
  assert.ok(touchStartSnapshot.input.present && touchStartSnapshot.input.parsed, `${label}: bounded header input diagnostics must be available after touchstart`);
  await dispatchTouch(cdp, page, 'touchMove', start.x, start.y + 35);
  const thirtyFiveSnapshot = await capture('+35', 35);
  assert.ok(thirtyFiveSnapshot.input.present && thirtyFiveSnapshot.input.parsed, `${label}: bounded header input diagnostics must parse after +35px`);
  await waitForControlState(page, false, false);
  await expectHeaderHiddenPaint(page);

  await dispatchTouch(cdp, page, 'touchMove', start.x, start.y + 55);
  const fiftyFiveSnapshot = await capture('+55', 55);
  assert.ok(fiftyFiveSnapshot.input.present && fiftyFiveSnapshot.input.parsed, `${label}: bounded header input diagnostics must parse after +55px`);
  assert.ok(fiftyFiveSnapshot.scrollTop <= 1, `${label}: the same gesture must reach the native top clamp; snapshots=${JSON.stringify(snapshots)}`);
  await waitForControlState(page, false, false);
  await expectHeaderHiddenPaint(page);
  await assertHiddenTopHasNoHeaderGap(page);

  await dispatchTouch(cdp, page, 'touchMove', start.x, start.y + 80);
  const eightySnapshot = await capture('+80', 80);
  assert.ok(eightySnapshot.input.present && eightySnapshot.input.parsed, `${label}: bounded header input diagnostics must parse after +80px`);
  const partialPaint = eightySnapshot.paint;
  const afterEighty = eightySnapshot.scrollTop;
  const openAfterEighty = await control(page, 'header').getAttribute('data-reader-control-open');
  const partialDiagnostic = `startingTop=${startingTop}, top=${partialPaint.top}, bottom=${partialPaint.bottom}, height=${partialPaint.height}, scrollTop=${afterEighty}, open=${openAfterEighty}, nativeTravel=80, snapshots=${JSON.stringify(snapshots)}`;
  assert.ok(partialPaint.top < 0 && partialPaint.bottom > 1 && partialPaint.bottom < partialPaint.height - 1,
    `${label}: expected partial header paint after +80px native travel; ${partialDiagnostic}`);
  assert.equal(afterEighty, 0, `${label}: continued input must remain clamped at the actual top; ${partialDiagnostic}`);

  const releaseDistance = 80 + Math.max(0, Math.ceil(partialPaint.height * 0.75 - partialPaint.bottom));
  assert.ok(releaseDistance <= maximumReleaseDistance, `${label}: the prose start point must reserve the dynamic release distance`);
  await dispatchTouch(cdp, page, 'touchMove', start.x, start.y + releaseDistance);
  const releasePaint = await readHeaderPaint(page);
  assert.ok(
    releasePaint.bottom > releasePaint.height * 0.5 && releasePaint.bottom < releasePaint.height - 1,
    `${label}: the still-active native gesture must paint past the 50% snap midpoint but remain partial before release; top=${releasePaint.top}, bottom=${releasePaint.bottom}, height=${releasePaint.height}, releaseTravel=${releaseDistance}`
  );

  await dispatchTouch(cdp, page, 'touchEnd', start.x, start.y + releaseDistance);
  await page.waitForFunction(() => {
    const header = document.querySelector('[data-reader-control="header"]');
    return header?.getAttribute('data-reader-control-open') === 'true' && header.getAttribute('data-reader-settling') === 'false';
  }, undefined, { timeout: 5000 });
  const settledPaint = await readHeaderPaint(page);
  assert.ok(Math.abs(settledPaint.top) <= 1, `${label}: the settled header must be fully painted at the visible endpoint`);
  assert.ok(settledPaint.bottom >= settledPaint.height - 1, `${label}: the settled visible header must retain its full painted height`);
  await waitForControlState(page, true, false);
};

const findVisibleParagraphPoint = async (page, direction, distance, origin = 'center') => {
  const frame = page.frameLocator('iframe[title="Embedded Content"]');
  const paragraphCount = await frame.locator('p').count();
  const bounds = await scrollerBounds(page);
  assert.ok(bounds, 'the actual reader scroll container must have a viewport');
  const viewportHeight = page.viewportSize()?.height;
  assert.ok(viewportHeight, 'the mobile browser viewport must be measurable');
  const minStartY = direction === 'down' ? 70 + distance : 70;
  const maxStartY = direction === 'down' ? viewportHeight - 30 : viewportHeight - 30 - distance;

  for (let index = 0; index < Math.min(paragraphCount, 100); index += 1) {
    const paragraph = frame.locator('p').nth(index);
    const box = await paragraph.boundingBox();
    if (!box || box.width < 80 || box.height < 18) continue;
    const x = origin === 'left' ? 30 : box.x + Math.min(box.width / 2, 160);
    const visibleStart = Math.max(box.y + 8, bounds.y + 70, minStartY);
    const visibleEnd = Math.min(box.y + box.height - 8, bounds.y + bounds.height - 30, maxStartY);
    if (origin === 'left') {
      if (x <= 0 || x >= 60 || x < box.x || x >= box.x + box.width || visibleStart > visibleEnd) continue;
    } else if (x <= 60 || x >= bounds.x + bounds.width - 20 || visibleStart > visibleEnd) {
      continue;
    }

    const point = { x, y: (visibleStart + visibleEnd) / 2 };
    const hitTarget = await page.evaluate(({ x: pointX, y: pointY }) => {
      const target = document.elementFromPoint(pointX, pointY);
      const frame = document.querySelector('iframe[title="Embedded Content"]');
      const frameBounds = frame?.getBoundingClientRect();
      const framePoint = frameBounds
        ? frame.contentDocument?.elementFromPoint(pointX - frameBounds.left, pointY - frameBounds.top)
        : null;
      return {
        inRevealSurface: !!target?.closest('[data-reader-reveal-surface="true"]'),
        embeddedContent: target?.matches('iframe[title="Embedded Content"]') ?? false,
        prose: !!framePoint?.closest('p'),
      };
    }, point);
    if (hitTarget.inRevealSurface && hitTarget.embeddedContent && hitTarget.prose) return point;
  }
  throw new Error(`Could not find visible prose with safe ${direction}-scroll endpoints for native touch input.`);
};

const dispatchTouch = async (cdp, page, type, x, y) => {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }],
  });
  await page.waitForTimeout(35);
};

const touchDrag = async (cdp, page, start, end, { cancel = false, steps = 7 } = {}) => {
  await dispatchTouch(cdp, page, 'touchStart', start.x, start.y);
  for (let index = 1; index <= steps; index += 1) {
    const fraction = index / steps;
    await dispatchTouch(
      cdp,
      page,
      'touchMove',
      start.x + (end.x - start.x) * fraction,
      start.y + (end.y - start.y) * fraction
    );
  }
  await dispatchTouch(cdp, page, cancel ? 'touchCancel' : 'touchEnd', end.x, end.y);
};

const assertScrollDirection = async (page, previousTop, direction) => {
  await page.waitForFunction(
    ({ previousTop: initialTop, direction: expectedDirection }) => {
      const element = document.querySelector('.app-scroll-container');
      if (!element) return false;
      return expectedDirection === 'down' ? element.scrollTop > initialTop + 20 : element.scrollTop < initialTop - 20;
    },
    { previousTop, direction },
    { timeout: 8000 }
  );
};

const scrollContent = async (cdp, page, direction, distance = 250) => {
  const before = await scroller(page).evaluate((element) => element.scrollTop);
  const start = await findVisibleParagraphPoint(page, direction, distance);
  const end = { x: start.x, y: start.y + (direction === 'down' ? -distance : distance) };
  const viewportHeight = page.viewportSize()?.height ?? 0;
  assert.ok(end.y > 60 && end.y < viewportHeight - 20, 'native touch movement must stay clear of designated reveal edges and within the mobile viewport');
  await touchDrag(cdp, page, start, end);
  await assertScrollDirection(page, before, direction);
  return await scroller(page).evaluate((element) => element.scrollTop);
};

const ensureHiddenByContentScroll = async (cdp, page) => {
  if ((await control(page, 'header').getAttribute('data-reader-control-open')) === 'true') {
    await scrollContent(cdp, page, 'down', 220);
  }
  await waitForControlState(page, false, false);
};

const openChapterNavigator = async (page) => {
  await page.getByRole('button', { name: 'Toggle chapter navigator' }).click();
  await waitForControlState(page, true, true);
  const navigationFrame = page.frameLocator('iframe[title="External HTML"]');
  await navigationFrame.locator('a').first().waitFor({ state: 'visible', timeout: 10000 });
  return navigationFrame;
};

const visitChapterFromNavigator = async (page, chapter, previousFingerprint) => {
  const navigationFrame = await openChapterNavigator(page);
  await navigationFrame.getByRole('link', { name: chapter.title, exact: false }).click();
  const fingerprint = await waitForChapter(page, chapter, previousFingerprint);
  await waitForControlState(page, true, false);
  return fingerprint;
};

for (const [direction, from, to] of [['forward', firstChapter, lastChapter], ['backward', lastChapter, firstChapter]]) {
  test(`G3 — jump ${direction} by touch`, async t => {
    const { page, fingerprint } = await createReader(t, from);
    const openAt = async chapter => {
      await page.getByRole('button', { name: 'Toggle chapter navigator' }).tap();
      await waitForControlState(page, true, true);
      const nav = page.frameLocator('iframe[title="External HTML"]');
      const highlighted = nav.locator('a.highlight');
      await highlighted.filter({ hasText: chapter.title }).waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await highlighted.count(), 1);
      return nav;
    };
    const nav = await openAt(from);
    await nav.getByRole('link', { name: to.title }).tap();
    const arrived = await waitForChapter(page, to, fingerprint);
    await waitForControlState(page, true, false);
    await openAt(to);
    await page.reload();
    assert.equal(await waitForChapter(page, to), arrived, 'direct route and tapped link must show identical content');
  });
}

// Compare the actual passage, not a scroll percentage. Keep chapter text in
// the browser and return only the paragraph index and viewport geometry.
const passage = (page, index) => page.evaluate((index) => {
  const frame = document.querySelector('iframe[title="Embedded Content"]');
  const frameTop = frame.getBoundingClientRect().top;
  const paragraphs = Array.from(frame.contentDocument.querySelectorAll('p[data-paragraph-index]'));
  const center = innerHeight / 2;
  const target = index === undefined ? paragraphs.find(p => p.getBoundingClientRect().bottom + frameTop >= center) : paragraphs[index];
  const rect = target.getBoundingClientRect();
  const bar = document.querySelector('[data-reader-control="header"]').getBoundingClientRect();
  return { index: paragraphs.indexOf(target), top: rect.top + frameTop, bottom: rect.bottom + frameTop,
    visibleTop: Math.max(0, bar.bottom), height: innerHeight, size: parseFloat(getComputedStyle(target).fontSize) };
}, index);

const expectPassage = async (page, original) => {
  const actual = await passage(page, original.index);
  assert.ok(actual.bottom > actual.visibleTop && actual.top < actual.height,
    `Lost paragraph across interruption: ${JSON.stringify({ original, actual })}`);
  assert.equal(new URL(page.url()).hash, routeFor(firstChapter));
  return actual;
};

async function readAtDepth(page, cdp) {
  for (let i = 0; i < 4; i++) await scrollContent(cdp, page, 'down', 380);
  await scrollContent(cdp, page, 'up', 200);
  await waitForControlState(page, true, false);
  await page.waitForTimeout(400);
  assert.ok(await scroller(page).evaluate(el => el.scrollTop > el.clientHeight));
  return passage(page);
}

for (const settings of [false, true]) {
  test(`G2.1 — Home then Continue retains the passage ${settings ? 'after a font change' : 'without changing settings'}`, async t => {
    const { page, cdp, fingerprint } = await createReader(t);
    const original = await readAtDepth(page, cdp);
    const home = page.getByRole('button', { name: 'Home', exact: true });
    await home.tap();
    await page.getByText("BenisBoy's Library", { exact: true }).waitFor();
    if (settings) {
      await page.getByRole('button', { name: 'Settings', exact: true }).tap();
      await page.getByRole('slider', { name: 'Font Size' }).press('End');
      await home.tap();
    }
    await page.getByRole('button', { name: 'Continue where you left off', exact: true }).tap();
    assert.equal(await waitForChapter(page, firstChapter), fingerprint);
    await page.waitForTimeout(500);
    const restored = await expectPassage(page, original);
    assert.equal(restored.size, settings ? 24 : original.size);
    await scrollContent(cdp, page, 'down', 240);
    await expectHeaderHiddenPaint(page);
  });
}

test('G2.1 — dismiss the navigator and rotate both ways without losing prose', async t => {
  const { page, cdp } = await createReader(t);
  const original = await readAtDepth(page, cdp);
  await openChapterNavigator(page);
  await page.touchscreen.tap(360, 400);
  await waitForControlState(page, true, false);
  await expectPassage(page, original);
  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(500);
    await expectPassage(page, original);
    await waitForControlState(page, true, false);
  }
  await scrollContent(cdp, page, 'down', 260);
  await expectHeaderHiddenPaint(page);
});

test('G3 — edge swipes preserve scrolling and explicit Back and Forward', async t => {
  const { page, cdp, fingerprint } = await createReader(t);
  const second = await visitChapterFromNavigator(page, chapters[1], fingerprint);
  const policy = await checkPolicy(page);
  assert.ok(policy.supportsX, 'Chromium must support horizontal overscroll policy');
  const left = { x: 1, y: 390 };
  const right = { x: page.viewportSize().width - 1, y: 390 };
  await touchDrag(cdp, page, left, right, { cancel: true });
  await waitForControlState(page, true, false);
  await touchDrag(cdp, page, left, { x: 1, y: 170 });
  await waitForControlState(page, false, false);
  await assertScrollDirection(page, 0, 'down');
  await touchDrag(cdp, page, left, right);
  await waitForControlState(page, false, true);
  await checkPolicy(page);
  assert.equal(new URL(page.url()).hash, routeFor(chapters[1]));
  await page.touchscreen.tap(330, 400);
  await waitForControlState(page, false, false);
  await control(page, 'navigator').waitFor({ state: 'hidden' });

  // Leave Forward available during dismissal. Explicit history buttons must
  // still work even though browser overscroll is disabled on the reader.
  await page.goBack();
  assert.equal(await waitForChapter(page, firstChapter, second), fingerprint);
  const original = await passage(page);
  await touchDrag(cdp, page, left, right);
  const drawer = control(page, 'navigator');
  await drawer.locator('.MuiDrawer-paper').waitFor({ state: 'visible' });
  await touchDrag(cdp, page, right, left, { cancel: true });
  assert.equal(await drawer.getAttribute('data-reader-control-open'), 'true');
  await touchDrag(cdp, page, right, { x: right.x - 25, y: right.y });
  assert.equal(await drawer.getAttribute('data-reader-control-open'), 'true');
  await touchDrag(cdp, page, right, left);
  await drawer.waitFor({ state: 'hidden' });
  await expectPassage(page, original);
  await page.goForward();
  assert.equal(await waitForChapter(page, chapters[1], fingerprint), second);
  await checkPolicy(page);
  await page.evaluate(() => { location.hash = '#/'; });
  await page.getByText("BenisBoy's Library", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorX), 'auto');
});

test('G3 — native picker bypasses unavailable navigator HTML', async t => {
  let interrupted = false;
  const { page, fingerprint } = await createReader(t, firstChapter, { beforeRead: url => {
    if (url.pathname.endsWith('/SoWB_navigation.html')) {
      interrupted = true;
      return 'interrupt';
    }
  } });
  const picker = page.getByRole('combobox', { name: 'Jump to chapter' });
  await picker.tap({ trial: true });
  assert.ok(interrupted);
  await picker.selectOption(lastChapter.chapterId);
  await waitForChapter(page, lastChapter, fingerprint);
  await waitForControlState(page, true, false);
});

test('G3 — fresh long list opens on the current link before the first drawer paint', async t => {
  const { page, cdp } = await createReader(t, lastChapter);
  // Only the navigation list is synthetic. Reload the real chapter directly,
  // with enough earlier entries that the current one starts far below the fold.
  await page.route('**/navigation-data/SoWB_navigation.html*', route => {
    const earlier = Array.from({ length: 80 }, (_, i) => `<li><a href="#">Earlier chapter ${i + 1}</a></li>`).join('');
    return route.fulfill({ contentType: 'text/html', body: `<ul>${earlier}<li><a href="#" onclick="loadContent('${lastChapter.chapterId}'); return false;">${lastChapter.title}</a></li></ul>` });
  });
  await page.reload();
  await waitForChapter(page, lastChapter);
  await waitForControlState(page, true, false);
  const nav = page.frameLocator('iframe[title="External HTML"]');
  await nav.locator('a').nth(80).waitFor({ state: 'attached' });
  await control(page, 'navigator').evaluate(drawer => {
    const observer = new MutationObserver(() => {
      if (drawer.dataset.readerControlOpen !== 'true') return;
      observer.disconnect();
      requestAnimationFrame(() => {
        const frame = drawer.querySelector('iframe');
        const link = frame.contentDocument.querySelector('a.highlight');
        const rect = link?.getBoundingClientRect();
        window.__firstDrawerPaint = {
          title: link?.textContent,
          visible: !!rect && rect.height > 0 && rect.top >= 0 && rect.bottom <= frame.clientHeight + 1,
          root: getComputedStyle(drawer).backgroundColor,
          backdrop: getComputedStyle(drawer.querySelector('.MuiBackdrop-root')).backgroundColor,
        };
      });
    });
    observer.observe(drawer, { attributes: true, attributeFilter: ['data-reader-control-open'] });
  });
  await touchDrag(cdp, page, { x: 195, y: 320 }, { x: 325, y: 320 });
  await waitForControlState(page, true, true);
  await page.waitForFunction(() => !!window.__firstDrawerPaint);
  assert.deepEqual(await page.evaluate(() => window.__firstDrawerPaint), {
    title: lastChapter.title, visible: true, root: 'rgba(0, 0, 0, 0)', backdrop: 'rgba(0, 0, 0, 0)',
  });
  await nav.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo(0, 0));
  await touchDrag(cdp, page, { x: 180, y: 320 }, { x: 80, y: 320 });
  await waitForControlState(page, true, false);
  await control(page, 'navigator').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Toggle chapter navigator' }).tap();
  await waitForControlState(page, true, true);
  assert.ok(await nav.locator('a.highlight').evaluate(a => a.getBoundingClientRect().bottom <= a.ownerDocument.defaultView.innerHeight + 1));
});

test('G3 — inset swipe and isolated drawer dismissal preserve the passage', async t => {
  const { page, cdp } = await createReader(t);
  await scrollContent(cdp, page, 'down', 350);
  await expectHeaderHiddenPaint(page);
  const original = await passage(page);
  const swipe = (x, end, cancel = false) => touchDrag(cdp, page, { x, y: 320 }, { x: end, y: 320 }, { cancel });
  await swipe(12, 210, true);
  await swipe(90, 140);
  await swipe(90, 230, true);
  await waitForControlState(page, false, false);
  for (const dismiss of ['list', 'backdrop', 'tap', 'close']) {
    await swipe(195, 330);
    await waitForControlState(page, false, true);
    const close = page.getByRole('button', { name: 'Close chapter navigator' });
    await close.tap({ trial: true });
    if (dismiss === 'list') await swipe(184, 88);
    if (dismiss === 'backdrop') await swipe(325, 250);
    if (dismiss === 'tap') await page.touchscreen.tap(310, 320);
    if (dismiss === 'close') await close.tap();
    await waitForControlState(page, false, false);
    await control(page, 'navigator').waitFor({ state: 'hidden' });
    await expectPassage(page, original);
  }
  await scrollContent(cdp, page, 'up', 200);
  await waitForControlState(page, true, false);
  await openChapterNavigator(page);
});

const secondChapterRequest = url => decodeURIComponent(url.pathname).endsWith(chapters[1].chapter.replace(/\\/g, '/'));

test('G2.2 — retry an interrupted chapter and resume reading the destination', async t => {
  let attempts = 0;
  const { page, cdp, fingerprint } = await createReader(t, firstChapter, {
    beforeRead: url => secondChapterRequest(url) && ++attempts === 1 ? 'interrupt' : undefined,
  });
  const statuses = [];
  page.on('response', response => {
    if (secondChapterRequest(new URL(response.url()))) statuses.push(response.status());
  });
  await scrollContent(cdp, page, 'down', 250);
  await clickReachableNextChapter(page);
  const retry = page.getByRole('alert').getByRole('button', { name: 'Retry loading chapter' });
  await retry.waitFor();
  assert.equal(attempts, 1);
  await retry.evaluate(button => {
    window.retryEvents = [];
    for (const type of ['touchstart', 'touchend', 'touchcancel', 'click']) {
      document.addEventListener(type, e => window.retryEvents.push([type, button.contains(e.target), e.target.tagName]),
        { capture: true, once: true });
    }
  });
  try {
    await retry.tap();
    await waitForChapter(page, chapters[1], fingerprint);
    assert.equal(attempts, 2);
    assert.deepEqual(statuses, [200]);
  } catch (error) {
    const state = await page.evaluate(() => ({
      events: window.retryEvents, hash: location.hash, loading: document.querySelector('[data-reader-load-state]')?.dataset.readerLoadState,
      identity: document.querySelector('iframe[title="Embedded Content"]')?.contentDocument?.documentElement?.dataset.readerDocument,
      top: document.querySelector('.app-scroll-container')?.scrollTop,
    }));
    t.diagnostic(JSON.stringify({ attempts, statuses, state }));
    throw error;
  }
  await waitForTop(page);
  await expectHeaderHiddenPaint(page);
  await scrollContent(cdp, page, 'down', 250);
  await waitForControlState(page, false, false);
});

test('G2.2 — a late chapter response cannot replace a newer navigator choice', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { page, cdp, fingerprint } = await createReader(t, firstChapter, {
    beforeRead: url => secondChapterRequest(url) ? gate : undefined,
  });
  const pending = page.waitForRequest(request => secondChapterRequest(new URL(request.url())));
  try {
    const nav = await openChapterNavigator(page);
    await nav.getByRole('link', { name: chapters[1].title }).tap();
    await pending;
    await page.locator('[data-reader-load-state="loading"]').waitFor();
    await waitForControlState(page, true, false);
    assert.equal(await visitChapterFromNavigator(page, firstChapter), fingerprint);
    const stale = page.waitForResponse(response => secondChapterRequest(new URL(response.url())));
    release();
    assert.equal(await (await stale).finished(), null);
    assert.equal(await waitForChapter(page, firstChapter), fingerprint, 'late response replaced the selected chapter');
    // The drawer reports closed when its exit begins. Require the chapter to
    // actually receive input after the transition, not just a closed flag.
    await page.waitForFunction(() => {
      const frame = document.querySelector('iframe[title="Embedded Content"]');
      return frame && document.elementFromPoint(innerWidth / 2, innerHeight / 2) === frame;
    }, undefined, { timeout: 3000 });
    await scrollContent(cdp, page, 'down', 260);
    assert.equal(await waitForChapter(page, firstChapter), fingerprint);
    await expectHeaderHiddenPaint(page);
  } finally {
    release();
  }
});

const clickReachableNextChapter = async (page) => {
  const button = page.getByRole('button', { name: 'Next Chapter', exact: true });
  await button.scrollIntoViewIfNeeded();
  await button.waitFor({ state: 'visible' });
  const buttonBounds = await button.boundingBox();
  const containerBounds = await scrollerBounds(page);
  assert.ok(buttonBounds && containerBounds, 'Next Chapter must be an actual rendered control within the app reader');
  const viewport = page.viewportSize();
  assert.ok(viewport, 'the mobile viewport must be measurable before clicking Next Chapter');
  assert.ok(
    buttonBounds.y >= Math.max(0, containerBounds.y) - 1 &&
      buttonBounds.y + buttonBounds.height <= Math.min(viewport.height, containerBounds.y + containerBounds.height) + 1,
    'Next Chapter must be physically reachable in the visible reader viewport before it is clicked'
  );
  const buttonReceivesInput = await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    const buttonElement = document.querySelector('button[aria-label="Next Chapter"]') ||
      Array.from(document.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === 'Next Chapter');
    return !!buttonElement && !!target && (target === buttonElement || buttonElement.contains(target));
  }, { x: buttonBounds.x + buttonBounds.width / 2, y: buttonBounds.y + buttonBounds.height / 2 });
  assert.ok(buttonReceivesInput, 'the visible Next Chapter button must not be covered at its real input point');
  await button.click();
  return await page.evaluate(() => {
    const state = window.history.state;
    if (!state || typeof state !== 'object') return { present: false, chapterId: null };
    const candidates = [state, state.usr].filter((candidate) => candidate && typeof candidate === 'object');
    for (const candidate of candidates) {
      if (!Object.prototype.hasOwnProperty.call(candidate, 'readerChapterArrival')) continue;
      const marker = candidate.readerChapterArrival;
      const chapterValue = typeof marker === 'string'
        ? marker.split('/').filter(Boolean).at(-1)
        : marker && typeof marker === 'object'
          ? marker.chapterId
          : null;
      return {
        present: true,
        chapterId: typeof chapterValue === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(chapterValue) ? chapterValue : null,
      };
    }
    return { present: false, chapterId: null };
  });
};

const readBookmarkSummary = async (page, storageKey) => page.evaluate((key) => {
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return {
      chapter: typeof value?.chapter === 'string' ? value.chapter : null,
      scrollTop: Number.isFinite(value?.scrollTop) ? value.scrollTop : null,
    };
  } catch {
    return null;
  }
}, storageKey);

test('G1.1.1 — fresh reader controls accept touch and Home leaves the chapter', async (t) => {
  const { page } = await createReader(t);
  // Check actionability without opening Patreon or initiating real OAuth.
  for (const name of ['Toggle chapter navigator', 'Patreon', 'Login with Patreon']) {
    await page.getByRole('button', { name, exact: true }).tap({ trial: true });
  }
  await page.getByRole('button', { name: 'Home', exact: true }).tap();
  await page.waitForFunction(() => location.hash === '#/' && !document.querySelector('iframe[title="Embedded Content"]'));
});

test('G1.1.2 — downward touch tracks while held and settles visible after a short drag', async (t) => {
  const { page, cdp } = await createReader(t);
  const start = await findVisibleParagraphPoint(page, 'down', 40);
  await dispatchTouch(cdp, page, 'touchStart', start.x, start.y);
  await dispatchTouch(cdp, page, 'touchMove', start.x, start.y - 40);
  await page.waitForFunction(() => document.querySelector('[data-reader-control="header"]').getBoundingClientRect().top < -1);
  const partial = await readHeaderPaint(page);
  assert.ok(partial.bottom > partial.height / 2, 'short native drag should leave most of the header painted');
  await waitForControlState(page, false, false);
  await page.waitForTimeout(250);
  assert.deepEqual(await readHeaderPaint(page), partial, 'inactivity must not settle a held touch');
  await dispatchTouch(cdp, page, 'touchEnd', start.x, start.y - 40);
  await waitForControlState(page, true, false);
  assert.ok(Math.abs((await readHeaderPaint(page)).top) <= 1);
});

test('G1.1.4 — desktop wheel over chapter prose recovers at the clamped top', async (t) => {
  const { page } = await createReader(t, firstChapter, { desktop: true });
  const start = await findVisibleParagraphPoint(page, 'down', 100);
  await page.mouse.move(start.x, start.y);
  await page.mouse.wheel(0, 90);
  await waitForControlState(page, false, true);
  await expectHeaderHiddenPaint(page);
  const top = await scroller(page).evaluate((element) => element.scrollTop);
  assert.ok(top > 0 && top < 60, `expected a short return to top, got ${top}`);
  await page.mouse.wheel(0, -top);
  await waitForTop(page);
  await assertHiddenTopHasNoHeaderGap(page);
  const prose = await findVisibleParagraphPoint(page, 'up', 0);
  await page.mouse.move(prose.x, prose.y);
  await page.mouse.wheel(0, -60);
  await page.waitForTimeout(250);
  await assertHiddenTopHasNoHeaderGap(page);
  await page.mouse.wheel(0, -120);
  await waitForControlState(page, true, true);
  assert.ok(Math.abs((await readHeaderPaint(page)).top) <= 1);
});

test('G1.1.5 — qualified upward touch recovers at two distinct prose depths', async (t) => {
  const { page, cdp } = await createReader(t);
  let previous = 0;
  for (const distance of [320, 440]) {
    const depth = await scrollContent(cdp, page, 'down', distance);
    assert.ok(depth > previous + 100 && depth > 180, 'each recovery must start deeper than the last and clear of the clamp');
    await expectHeaderHiddenPaint(page);
    await waitForControlState(page, false, false);
    const recovered = await scrollContent(cdp, page, 'up', 180);
    assert.ok(recovered > 0, 'recovery must not require reaching the top');
    await waitForControlState(page, true, false);
    assert.ok(Math.abs((await readHeaderPaint(page)).top) <= 1);
    previous = depth;
  }
});

test('G1.1 — first prose scroll naturally hides both controls; ordinary scrolling and text interaction keep them hidden', async (t) => {
  const { page, cdp } = await createReader(t);

  // The first action after opening the chapter is a native touch drag on real prose.
  // No mode toggle, navigator close, or other control action prepares this transition.
  const firstDownPosition = await scrollContent(cdp, page, 'down', 260);
  assert.ok(firstDownPosition > 0, 'the first down-content scroll must actually move the production reader');
  await waitForControlState(page, false, false);

  const furtherDownPosition = await scrollContent(cdp, page, 'down', 230);
  assert.ok(furtherDownPosition > firstDownPosition, 'ordinary downward reading scroll must continue to work after controls hide');
  await waitForControlState(page, false, false);

  const upwardPosition = await scrollContent(cdp, page, 'up', 40);
  assert.ok(upwardPosition < furtherDownPosition, 'ordinary upward reading scroll must remain usable');
  await waitForControlState(page, false, false);
  await page.waitForTimeout(260);
  await waitForControlState(page, false, false);

  const prosePoint = await findVisibleParagraphPoint(page, 'up', 0);
  await page.mouse.click(prosePoint.x, prosePoint.y);
  await waitForControlState(page, false, false);
  assert.ok((await scroller(page).evaluate((element) => element.scrollHeight)) > (await scroller(page).evaluate((element) => element.clientHeight)));
});

test('G1.1 — qualified prose scrolling restores the header; the navigator remains deliberately requested', async (t) => {
  const { page, cdp } = await createReader(t);
  await scrollContent(cdp, page, 'down', 260);
  await waitForControlState(page, false, false);

  const prosePoint = await findVisibleParagraphPoint(page, 'up', 25);
  await touchDrag(cdp, page, prosePoint, { x: prosePoint.x, y: prosePoint.y + 25 }, { cancel: true, steps: 2 });
  await waitForControlState(page, false, false);
  const afterCancel = await scrollContent(cdp, page, 'down', 220);
  assert.ok(afterCancel > 0, 'a canceled prose gesture must not capture or lock subsequent actual prose scrolling');
  await waitForControlState(page, false, false);

  await scrollContent(cdp, page, 'up', 180);
  await waitForControlState(page, true, false);
  await openChapterNavigator(page);
  await waitForControlState(page, true, true);
});

test('G1.1.4 — native top-boundary travel stays gap-free below threshold, then recovers across the clamp and from a fresh top gesture', async (t) => {
  const { page, cdp } = await createReader(t);
  await scrollContent(cdp, page, 'down', 260);
  await waitForControlState(page, false, false);
  await expectHeaderHiddenPaint(page);

  // Separate, completed 40px corrections must not aggregate into qualification.
  // Stop within one threshold of the top, then cross the remaining boundary and
  // continue upward on one uninterrupted native touch gesture.
  let position = await scroller(page).evaluate((element) => element.scrollTop);
  let corrections = 0;
  while (position > 45) {
    assert.ok(corrections < 20, 'separate insufficient native gestures must reach the top neighborhood');
    position = await performInsufficientUpwardGesture(cdp, page, Math.min(40, position - 20));
    corrections += 1;
  }
  if (position <= 0) {
    await scrollContent(cdp, page, 'down', 40);
    position = await scroller(page).evaluate((element) => element.scrollTop);
  }
  assert.ok(position > 0 && position <= 60, 'the boundary-crossing gesture must start above, but within 60px of, the top');

  // Ensure the same uninterrupted gesture itself reaches the top and continues
  // beyond the clamp; the preceding setup did not programmatically reposition.
  await performNativeQualificationGesture(t, cdp, page, 'continuous boundary gesture');

  // A downward prose gesture hides controls again. Return to the top using only
  // independent sub-threshold real touch corrections, then qualify a fresh touch
  // begun at scrollTop zero.
  await scrollContent(cdp, page, 'down', 180);
  await waitForControlState(page, false, false);
  await reachTopThroughInsufficientGestures(cdp, page, 0);
  await assertHiddenTopHasNoHeaderGap(page);
  await performNativeQualificationGesture(t, cdp, page, 'fresh gesture beginning at the top');
});

test('G1.1.4 — left-side native top-boundary recovery has no screen-origin gate', async (t) => {
  const { page, cdp } = await createReader(t);
  await scrollContent(cdp, page, 'down', 260);
  await waitForControlState(page, false, false);
  await expectHeaderHiddenPaint(page);

  let position = await scroller(page).evaluate((element) => element.scrollTop);
  let corrections = 0;
  while (position > 45) {
    assert.ok(corrections < 20, 'separate insufficient native gestures must reach the top neighborhood');
    position = await performInsufficientUpwardGesture(cdp, page, Math.min(40, position - 20));
    corrections += 1;
  }
  if (position <= 0) {
    await scrollContent(cdp, page, 'down', 40);
    position = await scroller(page).evaluate((element) => element.scrollTop);
  }
  assert.ok(position > 0 && position <= 60, 'the left-origin boundary gesture must start above, but within 60px of, the top');

  await performNativeQualificationGesture(t, cdp, page, 'left-side continuous boundary gesture', 'left');
  await waitForControlState(page, true, false);

  await scrollContent(cdp, page, 'down', 180);
  await waitForControlState(page, false, false);
  await reachTopThroughInsufficientGestures(cdp, page, 0);
  await assertHiddenTopHasNoHeaderGap(page);
  await performNativeQualificationGesture(t, cdp, page, 'left-side fresh gesture beginning at the top', 'left');
  await waitForControlState(page, true, false);
});

test('G1.2 — revisiting a real chapter from the navigator then using Next Chapter starts the destination at its top', async (t) => {
  assert.ok(chapters.length >= 2, 'the published story must contain a real destination chapter');
  const { page, cdp, fingerprint: initialFingerprint } = await createReader(t);

  const visitedFingerprint = await visitChapterFromNavigator(page, chapters[1], initialFingerprint);
  const secondPosition = await scrollContent(cdp, page, 'down', 280);
  assert.ok(secondPosition > 0, 'the visited destination must have a real non-top scroll position before returning');
  await waitForControlState(page, false, false);

  await scrollContent(cdp, page, 'up', 180);
  await waitForControlState(page, true, false);
  const firstFingerprint = await visitChapterFromNavigator(page, firstChapter, visitedFingerprint);
  assert.notEqual(firstFingerprint, visitedFingerprint, 'the menu must have loaded distinct first-chapter content');
  await ensureHiddenByContentScroll(cdp, page);

  await clickReachableNextChapter(page);
  const nextFingerprint = await waitForChapter(page, chapters[1], firstFingerprint);
  assert.equal(nextFingerprint, visitedFingerprint, 'Next Chapter must load the same real chapter identity previously visited from the menu');
  await waitForControlState(page, false, false);
  await waitForTop(page);
});

test('G1.2 — reachable Next Chapter traverses every published SoWB chapter and the real end screen with controls hidden', async (t) => {
  const { page, cdp, fingerprint: firstFingerprint } = await createReader(t);
  let currentFingerprint = firstFingerprint;

  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index];
    if (index > 0) {
      await waitForTop(page);
    }

    await scrollContent(cdp, page, 'down', 250);
    await waitForControlState(page, false, false);
    const fingerprint = await page.frameLocator('iframe[title="Embedded Content"]').locator('body').evaluate((body) => {
      let hash = 2166136261;
      const text = body.innerText.trim();
      for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
      }
      return hash.toString(16);
    });
    assert.equal(fingerprint, currentFingerprint, `chapter ${chapter.chapterId} must contain its actual loaded content, not a stale iframe document`);

    await clickReachableNextChapter(page);
    if (index + 1 < chapters.length) {
      const nextChapter = chapters[index + 1];
      currentFingerprint = await waitForChapter(page, nextChapter, fingerprint);
      await waitForControlState(page, false, false);
      await waitForTop(page);
    } else {
      await page.waitForFunction(() => window.location.hash === '#/reader/end', undefined, { timeout: 10000 });
      await page.getByText("You've Reached the End of the Book", { exact: false }).waitFor({ state: 'visible' });
      await waitForControlState(page, false, false);
      await waitForTop(page);
    }
  }

  assert.equal(lastChapter.chapterId, chapters.at(-1).chapterId, 'the end transition must follow the last real manifest chapter');
});

test('G1.2 — reloading after Next Chapter resumes the saved destination bookmark', async (t) => {
  assert.ok(chapters.length >= 2, 'the published story must provide a real Next Chapter destination');
  const { page, cdp, fingerprint: firstFingerprint } = await createReader(t);
  const destination = chapters[1];
  const storageKey = 'reader_scroll:SoWB';

  await scrollContent(cdp, page, 'down', 260);
  await waitForControlState(page, false, false);
  const arrivalAtClick = await clickReachableNextChapter(page);
  assert.equal(arrivalAtClick.present, true, 'Next Chapter must record its own arrival marker in browser history state');
  assert.equal(arrivalAtClick.chapterId, destination.chapterId, 'the arrival marker must identify the actual destination chapter');

  const destinationFingerprint = await waitForChapter(page, destination, firstFingerprint);
  assert.notEqual(destinationFingerprint, firstFingerprint, 'Next Chapter must load a distinct real chapter document');
  await waitForControlState(page, false, false);
  await waitForTop(page);

  const consumedArrival = await page.evaluate(() => {
    const state = window.history.state;
    if (!state || typeof state !== 'object') return false;
    const candidates = [state, state.usr].filter((candidate) => candidate && typeof candidate === 'object');
    return candidates.every((candidate) => !Object.prototype.hasOwnProperty.call(candidate, 'readerChapterArrival'));
  });
  assert.equal(consumedArrival, true, 'the matching destination arrival marker must be consumed without replacing unrelated browser history state');

  await scrollContent(cdp, page, 'down', 250);
  await waitForControlState(page, false, false);
  await page.waitForFunction(async ({ key, chapterId }) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return false;
    try {
      const value = JSON.parse(raw);
      return value?.chapter === chapterId && Number.isFinite(value.scrollTop) && value.scrollTop > 0;
    } catch {
      return false;
    }
  }, { key: storageKey, chapterId: destination.chapterId }, { timeout: 10000 });
  const savedBookmark = await readBookmarkSummary(page, storageKey);
  assert.equal(savedBookmark?.chapter, destination.chapterId, 'the saved bookmark must belong to the loaded destination');
  assert.ok(Number.isFinite(savedBookmark?.scrollTop) && savedBookmark.scrollTop > 0, 'native reading must save a nonzero destination bookmark');

  const hiddenHeaderHeight = (await readHeaderPaint(page)).height;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const reloadedFingerprint = await waitForChapter(page, destination);
  assert.equal(reloadedFingerprint, destinationFingerprint, 'reload must retain the actual destination chapter identity and content');
  await waitForControlState(page, true, false);
  await page.waitForFunction(() => {
    const element = document.querySelector('.app-scroll-container');
    const header = document.querySelector('[data-reader-control="header"]');
    return !!element && !element.hasAttribute('data-reader-restore-until') && header?.getAttribute('data-reader-settling') === 'false';
  }, undefined, { timeout: 10000 });
  await page.waitForTimeout(300);

  const restoredTop = await scroller(page).evaluate((element) => element.scrollTop);
  assert.ok(restoredTop > 0, 'reload must restore a nonzero reading position rather than forcibly returning to chapter top');
  assert.ok(
    Math.abs(restoredTop - savedBookmark.scrollTop) <= hiddenHeaderHeight + 20,
    `reload should preserve the saved reading position within the declared header-layout variance; saved=${savedBookmark.scrollTop}, restored=${restoredTop}, headerHeight=${hiddenHeaderHeight}`
  );
  const bookmarkAfterReload = await readBookmarkSummary(page, storageKey);
  assert.equal(bookmarkAfterReload?.chapter, destination.chapterId, 'reload must retain the destination bookmark chapter');
  assert.ok(Number.isFinite(bookmarkAfterReload?.scrollTop) && bookmarkAfterReload.scrollTop > 0, 'reload must retain a nonzero destination bookmark');
});
