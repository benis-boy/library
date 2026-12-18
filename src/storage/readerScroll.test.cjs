const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function storage() {
  const values = new Map();
  const localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const api = {};
  const source = readFileSync(join(__dirname, 'appStorage.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  vm.runInNewContext(outputText, {
    window: { localStorage }, exports: api,
    require(id) {
      assert.equal(id, '../constants');
      return { SourceTypes: ['SoWB'] };
    },
  });
  return { api, localStorage };
}

const bookmark = { chapter: '5834f88d', scrollTop: 840, scrollHeight: 9000, clientHeight: 844, updatedAt: 1 };
const passage = { index: 7, fraction: 0.35, width: 374, font: '17px Lexend' };

test('a passage round-trips with its book and is removed on a new offset-only save', () => {
  const { api } = storage();
  const saved = { ...bookmark, passage };
  api.setReaderScroll('SoWB', saved);
  assert.deepEqual(JSON.parse(JSON.stringify(api.getReaderScroll('SoWB'))), saved);
  assert.equal(api.getReaderScroll('WtDR'), null);
  api.setReaderScroll('SoWB', bookmark);
  assert.deepEqual(JSON.parse(JSON.stringify(api.getReaderScroll('SoWB'))), bookmark);
});

test('legacy and malformed passage data retain the original numeric bookmark', () => {
  const { api, localStorage } = storage();
  for (const invalid of [undefined, null, { index: -1 }, { index: 1.5 }, { index: '7' },
    { fraction: 1.5 }, { fraction: -0.1 }, { width: 0 }, { font: 17 }]) {
    localStorage.setItem('reader_scroll:SoWB', JSON.stringify({ ...bookmark, passage: invalid && { ...passage, ...invalid } }));
    const value = api.getReaderScroll('SoWB');
    assert.equal(value.passage, undefined);
    assert.equal(value.scrollTop, bookmark.scrollTop);
    assert.equal(value.chapter, bookmark.chapter);
  }
});
