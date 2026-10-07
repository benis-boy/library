const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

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

const createReader = async (t, chapter = firstChapter) => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    throw new Error('Could not launch the already-installed Playwright Chromium browser; this runner does not install browsers or repair the environment.', { cause: error });
  }

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

  const nonReadRequests = [];
  const observedContentResponses = [];
  let observedManifest = false;
  page.on('request', (request) => {
    const method = request.method().toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      let pathname = '<unparseable URL>';
      try {
        pathname = new URL(request.url()).pathname;
      } catch {
        // Keep only a safe URL path in failure diagnostics; never retain query strings or bodies.
      }
      nonReadRequests.push({ method, pathname });
    }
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
  await waitForControlState(page, true, false);
  assert.ok(observedManifest, 'the production reader must fetch its required real chapter metadata manifest');
  assert.ok(await scroller(page).evaluate((element) => element.scrollHeight > element.clientHeight), 'reader content must be scrollable');

  return { page, cdp, nonReadRequests, fingerprint };
};

const scrollerBounds = async (page) => scroller(page).boundingBox();

const findVisibleParagraphPoint = async (page, direction, distance) => {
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
    const x = box.x + Math.min(box.width / 2, 160);
    const visibleStart = Math.max(box.y + 8, bounds.y + 70, minStartY);
    const visibleEnd = Math.min(box.y + box.height - 8, bounds.y + bounds.height - 30, maxStartY);
    if (x <= 60 || x >= bounds.x + bounds.width - 20 || visibleStart > visibleEnd) continue;

    const point = { x, y: (visibleStart + visibleEnd) / 2 };
    const hitTarget = await page.evaluate(({ x: pointX, y: pointY }) => {
      const target = document.elementFromPoint(pointX, pointY);
      return {
        inRevealSurface: !!target?.closest('[data-reader-reveal-surface="true"]'),
        embeddedContent: target?.matches('iframe[title="Embedded Content"]') ?? false,
      };
    }, point);
    if (hitTarget.inRevealSurface && hitTarget.embeddedContent) return point;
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

const edgePoint = async (page, name) => {
  const surface = page.locator('[data-reader-reveal-surface="true"]');
  await surface.waitFor({ state: 'attached', timeout: 5000 });
  const bounds = await surface.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(bounds && viewport, 'the delegated reveal surface and mobile viewport must be measurable');
  const point = name === 'header' ? { x: 180, y: 2 } : { x: 2, y: 180 };
  assert.ok(point.x >= bounds.x && point.x < bounds.x + bounds.width && point.y >= bounds.y && point.y < bounds.y + bounds.height, `${name} reveal origin must be inside the app root`);
  assert.ok(point.x < viewport.width && point.y < viewport.height, `${name} reveal origin must be inside the browser viewport`);
  if (name === 'header') assert.ok(point.y <= 60, 'header reveal must begin at the designated top-edge origin');
  if (name === 'navigator') assert.ok(point.x <= 60 && point.y > 60, 'navigator reveal must begin at the designated left-edge origin, outside the header origin');
  const hitTarget = await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    return {
      inRevealSurface: !!target?.closest('[data-reader-reveal-surface="true"]'),
      embeddedContent: target?.matches('iframe[title="Embedded Content"]') ?? false,
    };
  }, point);
  assert.ok(hitTarget.inRevealSurface || hitTarget.embeddedContent, `${name} gesture must hit the app surface or actual reader iframe, not an automation-only overlay`);
  return point;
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
};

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

  const upwardPosition = await scrollContent(cdp, page, 'up', 180);
  assert.ok(upwardPosition < furtherDownPosition, 'ordinary upward reading scroll must remain usable');
  await waitForControlState(page, false, false);

  const prosePoint = await findVisibleParagraphPoint(page, 'up', 0);
  await page.mouse.click(prosePoint.x, prosePoint.y);
  await waitForControlState(page, false, false);
  assert.ok((await scroller(page).evaluate((element) => element.scrollHeight)) > (await scroller(page).evaluate((element) => element.clientHeight)));
});

test('G1.1 — canceled gestures preserve reading scroll; only designated header and navigator origins reveal controls', async (t) => {
  const { page, cdp } = await createReader(t);
  await scrollContent(cdp, page, 'down', 260);
  await waitForControlState(page, false, false);

  const topOrigin = await edgePoint(page, 'header');
  await touchDrag(cdp, page, topOrigin, { x: topOrigin.x, y: topOrigin.y + 25 }, { cancel: true, steps: 2 });
  await waitForControlState(page, false, false);
  const afterCancel = await scrollContent(cdp, page, 'down', 220);
  assert.ok(afterCancel > 0, 'a canceled edge gesture must not capture or lock subsequent actual prose scrolling');
  await waitForControlState(page, false, false);

  const headerOrigin = await edgePoint(page, 'header');
  await touchDrag(cdp, page, headerOrigin, { x: headerOrigin.x, y: headerOrigin.y + 180 });
  await waitForControlState(page, true, false);

  // Swiping in the ordinary content direction hides it again; direction alone never reveals it.
  await scrollContent(cdp, page, 'down', 220);
  await waitForControlState(page, false, false);

  const navigatorOrigin = await edgePoint(page, 'navigator');
  await touchDrag(cdp, page, navigatorOrigin, { x: navigatorOrigin.x + 180, y: navigatorOrigin.y });
  await waitForControlState(page, false, true);
});

test('G1.2 — revisiting a real chapter from the navigator then using Next Chapter starts the destination at its top', async (t) => {
  assert.ok(chapters.length >= 2, 'the published story must contain a real destination chapter');
  const { page, cdp, fingerprint: initialFingerprint } = await createReader(t);

  const visitedFingerprint = await visitChapterFromNavigator(page, chapters[1], initialFingerprint);
  const secondPosition = await scrollContent(cdp, page, 'down', 280);
  assert.ok(secondPosition > 0, 'the visited destination must have a real non-top scroll position before returning');
  await waitForControlState(page, false, false);

  const headerOrigin = await edgePoint(page, 'header');
  await touchDrag(cdp, page, headerOrigin, { x: headerOrigin.x, y: headerOrigin.y + 180 });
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
