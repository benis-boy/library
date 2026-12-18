const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { validateGallery } = require('./gallery-release.cjs');

const hash = data => createHash('sha256').update(data).digest('hex');

test('grandfathered fingerprints are exactly the 26 published pairs at c6ac2cf', () => {
  const { baseline } = require('../deployment/gallery-approvals.json');
  assert.equal(hash(JSON.stringify(Object.entries(baseline).sort())),
    'cf2f725700a1272c5bd965bf319641da730d64b75ba929b84961b4f46bd3e86e');
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dist = path.join(root, 'dist');
  const source = path.join(root, 'public/assets/gallery');
  const built = path.join(dist, 'assets/gallery');
  const id = '1234abcd';
  const date = '2026-01-01T12:00:00Z';
  const image = { id, entryAddedAt: date, tags: ['c:hero'] };
  const manifest = { version: 1, images: [image], dashboardTileImageIds: [id] };
  const ledger = { version: 1, baseline: {}, approved: { [id]: { approvedAt: date } } };
  fs.mkdirSync(path.join(root, 'deployment'));
  for (const kind of ['full', 'thumb']) {
    image[`${kind}Src`] = `assets/gallery/${kind}/${id}.webp`;
    ledger.approved[id][`${kind}Sha256`] = hash(kind);
    for (const dir of [source, built]) {
      fs.mkdirSync(path.join(dir, kind), { recursive: true });
      fs.writeFileSync(path.join(dir, kind, `${id}.webp`), kind);
    }
  }
  function save() {
    fs.writeFileSync(path.join(root, 'deployment/gallery-approvals.json'), JSON.stringify(ledger));
    for (const dir of [source, built]) fs.writeFileSync(path.join(dir, 'gallery.json'), JSON.stringify(manifest));
  }
  save();
  return { source, built, image, manifest, ledger, save, validate: () => validateGallery(root, dist) };
}

test('retagging is independent of approval; saved tags alone never count', t => {
  const { image, ledger, save, validate } = fixture(t);
  validate();
  image.tags = ['new', 'a:artist'];
  save();
  validate();
  delete ledger.approved[image.id].approvedAt;
  save();
  assert.throws(validate, /missing strict approval/);
  ledger.approved = {};
  save();
  assert.throws(validate, /missing strict approval/);
});

test('rejects invalid manifest references, tags, missing or duplicate entries', t => {
  const { manifest, image, save, validate } = fixture(t);
  for (const tags of [[], [' '], ['c:'], [null]]) {
    image.tags = tags;
    save();
    assert.throws(validate, /tags/);
  }
  image.tags = ['valid'];
  manifest.dashboardTileImageIds.push('deadbeef');
  save();
  assert.throws(validate, /dashboard/);
  manifest.dashboardTileImageIds.pop();
  image.thumbSrc = image.fullSrc;
  save();
  assert.throws(validate, /invalid thumb/);
  manifest.images.push(image);
  save();
  assert.throws(validate, /duplicate/);
  manifest.images = [];
  save();
  assert.throws(validate, /empty/);
});

test('checks both trees, including stale builds, orphan originals and unlisted WebP files', t => {
  const { source, built, save, validate } = fixture(t);
  fs.writeFileSync(path.join(built, 'gallery.json'), '{}');
  assert.throws(validate, /differs/);
  save();
  for (const dir of [source, built]) {
    for (const name of ['full/original.PNG', 'thumb/12345678.webp', 'orphan.jpg']) {
      fs.writeFileSync(path.join(dir, name), 'orphan');
      assert.throws(validate, /unexpected entry/);
      fs.unlinkSync(path.join(dir, name));
    }
    for (const kind of ['full', 'thumb']) {
      const file = path.join(dir, kind, '1234abcd.webp');
      fs.writeFileSync(file, 'replacement');
      assert.throws(validate, /does not match approval/);
      fs.unlinkSync(file);
      assert.throws(validate, /missing from/);
      fs.writeFileSync(file, kind);
    }
  }
  validate();
});
