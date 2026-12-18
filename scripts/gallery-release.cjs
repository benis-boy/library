const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function check(ok, message) {
  if (!ok) throw new Error(`Gallery: ${message}`);
}

function checkDirectory(dir, files, directories = []) {
  check(fs.lstatSync(dir).isDirectory(), `expected directory: ${dir}`);
  const expected = new Set([...files, ...directories]);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const correctType = directories.includes(entry.name) ? entry.isDirectory() : entry.isFile();
    check(correctType && expected.delete(entry.name), `unexpected entry: ${path.join(dir, entry.name)}`);
  }
  check(!expected.size, `missing from ${dir}: ${[...expected].join(', ')}`);
}

function validateGallery(root, dist) {
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'deployment/gallery-approvals.json'), 'utf8'));
  const { baseline, approved } = ledger;
  check(ledger.version === 1 && [baseline, approved].every(value =>
    value && typeof value === 'object' && !Array.isArray(value)), 'invalid approval ledger');

  const galleries = [path.join(root, 'public/assets/gallery')];
  if (dist !== undefined) galleries.push(path.join(dist, 'assets/gallery'));
  const manifests = galleries.map(dir => {
    checkDirectory(dir, ['gallery.json'], ['full', 'thumb']);
    return fs.readFileSync(path.join(dir, 'gallery.json'));
  });
  if (dist !== undefined) check(manifests[0].equals(manifests[1]), 'built gallery.json differs from source');
  const { version, images, dashboardTileImageIds = [] } = JSON.parse(manifests[0].toString('utf8'));
  check(version === 1 && Array.isArray(images) && images.length, 'invalid or empty manifest');

  const ids = new Set();
  for (const { id, tags, entryAddedAt } of images) {
    check(typeof id === 'string' && /^[a-f0-9]{8}$/.test(id) && !ids.has(id), `invalid or duplicate id: ${id}`);
    ids.add(id);
    check(typeof entryAddedAt === 'string' && Number.isFinite(Date.parse(entryAddedAt)), `invalid date: ${id}`);
    check(Array.isArray(tags) && tags.length && tags.every(tag =>
      typeof tag === 'string' && /^(?:[csa]:)?[a-z0-9][a-z0-9_-]*$/.test(tag)), `missing or invalid tags: ${id}`);
    if (!Object.hasOwn(baseline, id)) {
      const timestamp = approved[id]?.approvedAt;
      check(typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)), `missing strict approval: ${id}`);
    }
  }
  check(Object.keys(baseline).length + Object.keys(approved).length === ids.size,
    'approval records must match manifest IDs exactly');
  check(Array.isArray(dashboardTileImageIds) && dashboardTileImageIds.every(id => ids.has(id)),
    'invalid dashboard tile image reference');

  const files = images.map(({ id }) => `${id}.webp`);
  for (const kind of ['full', 'thumb']) {
    for (const dir of galleries) {
      checkDirectory(path.join(dir, kind), files);
      for (const image of images) {
        const { id } = image;
        check(image[`${kind}Src`] === `assets/gallery/${kind}/${id}.webp`, `invalid ${kind} reference: ${id}`);
        const file = path.join(dir, kind, `${id}.webp`);
        const bytes = fs.readFileSync(file);
        const hash = createHash('sha256').update(bytes).digest('hex');
        check(bytes.length && hash === (baseline[id] ?? approved[id])?.[`${kind}Sha256`],
          `asset does not match approval: ${file}`);
      }
    }
  }
}

module.exports = { validateGallery };
