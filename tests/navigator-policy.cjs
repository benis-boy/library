const assert = require('node:assert/strict');

async function checkPolicy(page) {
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
  assert.deepEqual(state.actions, Array(3).fill('auto'));
  if (state.supportsX) {
    assert.deepEqual(state.overscroll, Array(6).fill('none'));
  } else {
    assert.deepEqual(state.overscroll, Array(6).fill(''));
    console.log('CSS.supports(overscroll-behavior-x: none) is false; no horizontal overscroll policy available');
  }
  return state;
}

module.exports = { checkPolicy };
