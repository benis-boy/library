const assert = require('node:assert/strict');

// The control allows the same edge contact as the CSS variants. Otherwise an
// app-level rejection could be mistaken for a browser claiming the gesture.
const modes = ['control', 'selective', 'overscroll', 'combined'];

async function checkPolicy(page, mode) {
  const state = await page.evaluate(() => {
    const doc = document.querySelector('iframe[title="Embedded Content"]').contentDocument;
    const scroller = document.querySelector('.app-scroll-container');
    const css = element => element.ownerDocument.defaultView.getComputedStyle(element);
    return {
      actions: [scroller, doc.documentElement, doc.body].map(el => css(el).touchAction),
      supportsX: CSS.supports('overscroll-behavior-x', 'none'),
      overscroll: [document.documentElement, document.body, document.getElementById('root'), scroller,
        doc.documentElement, doc.body].map(el => css(el).getPropertyValue('overscroll-behavior-x')),
    };
  });
  const selective = mode === 'selective' || mode === 'combined';
  const overscroll = mode === 'overscroll' || mode === 'combined';
  assert.deepEqual(state.actions, Array(3).fill(selective ? 'pan-y pinch-zoom' : 'auto'));
  if (state.supportsX) {
    assert.deepEqual(state.overscroll, Array(6).fill(overscroll ? 'none' : 'auto'));
  } else {
    assert.deepEqual(state.overscroll, Array(6).fill(''));
    console.log(`${mode}: CSS.supports(overscroll-behavior-x: none) is false; no horizontal overscroll policy available`);
  }
  return state;
}

module.exports = { modes, checkPolicy };
