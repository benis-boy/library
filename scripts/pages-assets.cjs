const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const site = 'https://benis-boy.github.io/library/';
const marker = 'pages-release.json';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Git may store Windows text with LF. Never normalize binary assets.
function digest(name, bytes) {
  return sha(/\.(?:html|json|css|js|svg|txt)$/i.test(name)
    ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replaceAll('\r\n', '\n') : bytes);
}

function inventory(dir) {
  const files = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(dir, file).split(path.sep).join('/');
    if (entry.name.startsWith('.') || (!entry.isFile() && !entry.isDirectory())) {
      throw new Error(`Unexpected hidden file or link in release: ${name}`);
    }
    if (entry.isFile()) files[name] = digest(name, fs.readFileSync(file));
  }
  return files;
}

function seal(dir, revision) {
  const files = inventory(dir);
  if (!files['index.html'] || !files['assets/gallery/gallery.json'] || files[marker]) {
    throw new Error('Incomplete build or conflicting release marker');
  }
  const index = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const entry = index.match(/src="\/library\/(assets\/index-[\w-]+\.js)"/)?.[1];
  if (!entry || !files[entry]) throw new Error('Missing production entry bundle');
  const artifact = sha(JSON.stringify(Object.entries(files).sort()));
  const body = JSON.stringify({ revision, artifact }) + '\n';
  fs.writeFileSync(path.join(dir, marker), body, { flag: 'wx' });
  files[marker] = sha(body);
  return files;
}

async function verifyLive(files, { request = fetch, timeoutMs = 300000, retryMs = 10000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  const pending = new Set(Object.keys(files));
  const check = async name => {
    const url = new URL(name === 'index.html' ? '' : name.split('/').map(encodeURIComponent).join('/'), site);
    url.searchParams.set('release', `${files[marker].slice(0, 12)}-${Date.now()}`);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('verification deadline reached');
    const response = await request(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(Math.min(15000, remaining)) });
    if (response.status !== 200) throw new Error(`${name}: HTTP ${response.status}`);
    if (digest(name, Buffer.from(await response.arrayBuffer())) !== files[name]) throw new Error(`${name}: content mismatch`);
    pending.delete(name);
  };

  let lastError;
  // Wait for this exact release, not a 200 from the previous deployment.
  // Retry stale files only; never push again. Recheck the marker and root last.
  do {
    try {
      await check(marker);
      await check('index.html');
      const queue = [...pending];
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (queue.length && Date.now() < deadline) {
          try { await check(queue.pop()); } catch (error) { lastError = error; }
        }
      }));
      if (!pending.size) {
        await check('index.html');
        await check(marker);
        return;
      }
    } catch (error) { lastError = error; }
    console.warn(`Waiting for Pages: ${lastError?.message ?? 'deadline reached'} (${pending.size} files pending)`);
    await delay(Math.min(retryMs, Math.max(0, deadline - Date.now())));
  } while (Date.now() < deadline);
  throw new Error(`Live Pages verification failed: ${lastError?.message ?? 'deadline reached'}`);
}

module.exports = { inventory, seal, site, verifyLive };
