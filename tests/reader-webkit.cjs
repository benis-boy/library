// Windows WebKit compatibility checks, not native iOS panning or Safari proof.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { webkit, devices } = require('playwright');
const { checkPolicy } = require('./navigator-policy.cjs');
const { chapters } = require('../public/navigation-data/SoWB_chapters.json');

const base = new URL(process.env.MOBILE_READER_E2E_BASE_URL);
assert.equal(base.hostname, '127.0.0.1');
const route = chapter => `#/reader/SoWB/${chapter.chapterId}`;
const reader = '.app-scroll-container';
const frame = 'iframe[title="Embedded Content"]';
const header = '[data-reader-control="header"]';
const menu = '[data-reader-control="navigator"]';

async function ready(page, chapter) {
  await page.waitForFunction(({ reader, frame, hash, identity }) => {
    const scroller = document.querySelector(reader);
    const doc = document.querySelector(frame)?.contentDocument;
    return location.hash === hash && doc?.documentElement?.dataset.readerDocument === identity &&
      doc.body.innerText.trim().length > 30 && doc.querySelector('style[data-reader-settings]') &&
      scroller.scrollHeight > scroller.clientHeight && !scroller.hasAttribute('data-reader-arrival') &&
      !scroller.hasAttribute('data-reader-restore-until');
  }, { reader, frame, hash: route(chapter), identity: encodeURIComponent(`SoWB:${chapter.chapterId}`) });
}

async function geometry(page) {
  return page.evaluate(({ reader, frame, header, menu }) => {
    const scroller = document.querySelector(reader);
    const bar = document.querySelector(header);
    const rect = bar.getBoundingClientRect();
    return {
      top: scroller.scrollTop, height: rect.height, painted: rect.bottom,
      prose: document.querySelector(frame).getBoundingClientRect().top,
      open: bar.dataset.readerControlOpen === 'true', inert: bar.inert,
      settling: bar.dataset.readerSettling === 'true',
      menu: document.querySelector(menu).dataset.readerControlOpen === 'true',
      pageTop: window.scrollY,
    };
  }, { reader, frame, header, menu });
}

async function endpoint(page, visible) {
  const state = await geometry(page);
  assert.equal(state.open, visible, JSON.stringify(state));
  assert.equal(state.inert, !visible);
  assert.equal(state.settling, false);
  assert.equal(state.menu, false);
  assert.equal(state.pageTop, 0);
  assert.ok(Math.abs(state.painted - (visible ? state.height : 0)) <= 1, JSON.stringify(state));
  return state;
}

// Wait for scroll dispatch, React layout and spacer compensation before sampling.
async function move(page, delta) {
  await page.locator(reader).evaluate(async (el, dy) => {
    el.scrollTop += dy;
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  }, delta);
}

// WebKit has no Chromium CDP drag channel. A synthetic contact holds a run
// across discrete scroll samples and exercises the actual iframe listeners.
async function contact(page, type, x, y) {
  return page.frameLocator(frame).locator('p').first().evaluate((p, { type, x, y }) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const rect = window.frameElement.getBoundingClientRect();
    const points = [{ identifier: 1, clientX: x - rect.left, clientY: y - rect.top }];
    Object.defineProperty(event, 'touches', { value: type === 'touchend' || type === 'touchcancel' ? [] : points });
    Object.defineProperty(event, 'changedTouches', { value: points });
    p.dispatchEvent(event);
    return event.defaultPrevented;
  }, { type, x, y });
}

async function openReader(t, profile) {
    const browser = await webkit.launch();
    t.after(() => browser.close());
    const context = await browser.newContext({ ...devices[profile], serviceWorkers: 'block' });
    const errors = [];
    await context.route('**/*', route => {
      const request = route.request();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        errors.push(`Blocked ${request.method()}`);
        return route.abort();
      }
      return new URL(request.url()).origin === base.origin ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base.href}${route(chapters[0])}`, { waitUntil: 'domcontentloaded' });
    await ready(page, chapters[0]);
    return { page, errors };
}

test('WebKit: navigator CSS and modeled edge input', async t => {
  const { page, errors } = await openReader(t, 'iPhone 13');
  await checkPolicy(page);
  for (const [x, end] of [[1, 'touchend'], [19, 'touchend'], [20, 'touchcancel'], [20, 'touchend']]) {
    assert.equal(await contact(page, 'touchstart', x, 300), false);
    await contact(page, 'touchmove', x + 80, 300);
    const opens = x === 20 && end === 'touchend';
    assert.equal(await contact(page, end, x + 80, 300), opens);
    if (!opens) await endpoint(page, true);
  }
  await page.locator(`${menu}[data-reader-control-open="true"]`).waitFor();
  await page.getByRole('button', { name: 'Close chapter navigator' }).tap();
  await page.locator(menu).waitFor({ state: 'hidden' });
  await endpoint(page, true);
  assert.deepEqual(errors, []);
});

for (const [profile, directTap] of [['iPhone SE', true], ['iPhone SE', false], ['iPhone 13', false], ['iPhone 13 landscape', false]]) {
  test(`WebKit ${profile}: reader tracking, boundary, navigator and Next Chapter (${directTap ? 'direct tap' : 'scroll first'})`, async t => {
    const { page, errors } = await openReader(t, profile);
    const initial = await endpoint(page, true);
    assert.ok(Math.abs(initial.prose - initial.height) <= 1);
    const toggle = page.getByRole('button', { name: 'Toggle chapter navigator' });
    await toggle.tap({ trial: true });
    await contact(page, 'touchstart', 150, 250);
    await move(page, 24);
    const partial = await geometry(page);
    assert.ok(Math.abs(partial.painted - (initial.height - 24)) <= 1, JSON.stringify(partial));
    assert.ok(partial.inert && !partial.menu && !partial.settling);
    await move(page, 450);
    const deep = await endpoint(page, false);
    assert.ok(deep.top > 300);
    await move(page, -60);
    await endpoint(page, false);
    await move(page, -20);
    const reveal = await geometry(page);
    assert.ok(Math.abs(reveal.painted - 20) <= 1, JSON.stringify(reveal));
    assert.ok(Math.abs(reveal.prose - deep.prose - 80) <= 1, 'spacer must not displace prose');
    await move(page, -initial.height);
    await endpoint(page, true);
    await move(page, initial.height);
    await contact(page, 'touchend', 150, 250);
    await endpoint(page, false);

    // Separate corrections cannot accumulate into a reveal. No gap at zero.
    for (let i = 0; i < 12 && (await geometry(page)).top > 0; i++) {
      await contact(page, 'touchstart', 150, 120);
      await move(page, -50);
      await contact(page, 'touchend', 150, 170);
      await endpoint(page, false);
    }
    const top = await endpoint(page, false);
    assert.equal(top.top, 0);
    assert.ok(Math.abs(top.prose) <= 1);
    await contact(page, 'touchstart', 20, 100);
    await contact(page, 'touchmove', 120, 100);
    await contact(page, 'touchend', 120, 100);
    await page.locator(`${menu}[data-reader-control-open="true"]`).waitFor();
    await page.getByRole('button', { name: 'Close chapter navigator' }).tap();
    await page.locator(menu).waitFor({ state: 'hidden' });
    await endpoint(page, false);
    await contact(page, 'touchstart', 20, 100);
    assert.equal(await contact(page, 'touchmove', 20, 160), true);
    await endpoint(page, false);
    await contact(page, 'touchmove', 20, 160 + initial.height);
    await contact(page, 'touchend', 20, 160 + initial.height);
    await page.locator(`${header}[data-reader-control-open="true"]`).waitFor();
    await endpoint(page, true);
    await toggle.tap();
    const navigation = page.frameLocator('iframe[title="External HTML"]');
    await navigation.getByRole('link', { name: chapters[0].title }).first().tap();
    await page.locator(`${menu}[data-reader-control-open="false"]`).waitFor({ state: 'attached' });
    const next = page.getByRole('button', { name: 'Next Chapter', exact: true });
    await page.evaluate(({ header, reader }) => {
      const bar = document.querySelector(header);
      const scroller = document.querySelector(reader);
      const record = (phase = 'motion') => {
        const sample = JSON.parse(bar.dataset.readerHeaderInput || '{}');
        const open = bar.dataset.readerControlOpen === 'true';
        if (!open) window.nextTrace.hidden = true;
        if (window.nextTrace.hidden && open) window.nextTrace.reopened = true;
        if (phase === 'click') window.nextTrace.clickedHidden = !open && bar.getBoundingClientRect().bottom <= 1;
        window.nextTrace.samples.push({ phase, event: sample.event, upward: sample.upward, progress: sample.progress,
          top: scroller.scrollTop, height: scroller.scrollHeight, arrival: scroller.hasAttribute('data-reader-arrival'), open });
        if (window.nextTrace.samples.length > 30) window.nextTrace.samples.shift();
      };
      window.nextTrace = { samples: [], hidden: false, reopened: false, clickedHidden: false };
      new MutationObserver(() => record()).observe(bar, { attributes: true, attributeFilter: ['data-reader-header-input', 'data-reader-control-open'] });
      document.addEventListener('click', () => record('click'), { capture: true, once: true });
    }, { header, reader });
    await move(page, 300);
    await endpoint(page, false);
    const before = await page.frameLocator(frame).locator('body').innerText();
    // Keep the original SE timing: tap() handles scrolling without a separate
    // pre-positioning step. The other cases verify an already reachable button.
    if (!directTap) {
      await next.scrollIntoViewIfNeeded();
      await endpoint(page, false);
    }
    await next.tap();
    await ready(page, chapters[1]);
    await page.waitForTimeout(450); // include the delayed bookmark restore
    const trace = await page.evaluate(() => window.nextTrace);
    assert.ok(trace.clickedHidden && !trace.reopened, `Header exposed during Next: ${JSON.stringify(trace)}`);
    const arrival = await endpoint(page, false);
    assert.equal(arrival.top, 0);
    assert.ok(Math.abs(arrival.prose) <= 1);
    assert.notEqual(await page.frameLocator(frame).locator('body').innerText(), before);
    assert.deepEqual(errors, []);
  });
}
