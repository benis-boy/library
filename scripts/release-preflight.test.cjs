const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { preflight } = require('./release-preflight.cjs');
const expectedRemote = 'https://github.com/benis-boy/library.git\n';

function report(overrides = {}, extra = {}) {
  const outputs = {
    'branch --show-current': 'dev\n', 'rev-parse --short HEAD': 'abcdef0\n',
    'remote get-url origin': expectedRemote, 'remote get-url --push --all origin': expectedRemote,
    'diff --cached --name-only --no-renames -z': '', 'diff --name-only --no-renames -z': 'package.json\0',
    'diff --check --no-ext-diff': '', 'diff --check --no-ext-diff --cached': '',
    'ls-files --others --exclude-standard -z': 'docs/next step.md\0',
    'ls-files --others --ignored --exclude-standard -z -- public': '',
    'for-each-ref --format=%(refname) refs/remotes/origin/dev': 'refs/remotes/origin/dev\n',
    'rev-list --left-right --count refs/remotes/origin/dev...HEAD': '0\t1\n',
    'diff --name-only --no-renames -z refs/remotes/origin/dev...HEAD --': 'src/App.tsx\0',
    ...overrides,
  };
  const lines = [];
  const status = preflight({
    read: (...args) => {
      assert.ok(Object.hasOwn(outputs, args.join(' ')), `Unexpected Git command: ${args.join(' ')}`);
      return outputs[args.join(' ')];
    },
    tools: () => {}, gallery: () => {}, log: line => lines.push(line), ...extra,
  });
  return { status, out: lines.join('\n') };
}

test('preflight permits unstaged changes and reports candidate scope without modifying Git or going online', () => {
  const { status, out } = report();
  assert.equal(status, 0, out);
  assert.match(out, /Staged \(0\)/);
  assert.match(out, /Unstaged \(1\):\n  "package\.json"/);
  assert.match(out, /Untracked \(1\):\n  "docs\/next step\.md"/);
  assert.match(out, /cached origin\/dev: 1 ahead, 0 behind/);
  assert.match(out, /"src\/App\.tsx"/);
  assert.match(out, /npm run deploy still runs the full release gate/);
});

test('independent blockers appear together in the report without leaking a misconfigured credential', () => {
  const { status, out } = report({
    'remote get-url origin': 'https://credential@example.com/repo\n',
    'diff --cached --name-only --no-renames -z': 'book-data/my draft.md\0',
    'diff --check --no-ext-diff': 'problems',
    'ls-files --others --ignored --exclude-standard -z -- public': 'public/.env.local\0',
    'rev-list --left-right --count refs/remotes/origin/dev...HEAD': '2\t1\n',
  }, {
    tools: fail => fail('Install WebKit.'),
    gallery: () => { throw new Error('Gallery: missing strict approval: 1234abcd'); },
  });
  assert.equal(status, 1);
  for (const message of ['Unexpected origin', 'index already has changes', 'git diff --check', 'public/.env.local',
    'do not force-push', 'book-data/my draft.md', 'Install WebKit', 'missing strict approval', '8 blockers']) {
    assert.ok(out.includes(message), out);
  }
  assert.doesNotMatch(out, /credential|example\.com/);
});

test('without an origin baseline the report identifies unknown scope and separate host/review decisions', () => {
  const { status, out } = report({
    'for-each-ref --format=%(refname) refs/remotes/origin/dev': '',
    'diff --name-only --no-renames -z': 'netlify/functions/patreon-oauth/patreon-oauth.js\0public/assets/gallery/gallery.json\0',
  });
  assert.equal(status, 0, out);
  assert.match(out, /No cached origin ref/);
  assert.doesNotMatch(out, /"src\/App\.tsx"/);
  assert.match(out, /verify the approved backend release first/);
  assert.match(out, /explicit human tag approval/);
});

test('CLI failures use nonzero exit and stdout, not just stderr', () => {
  const script = path.join(__dirname, 'release-preflight.cjs');
  const result = spawnSync(process.execPath, [script, '--unknown'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^FAIL: Use npm run preflight:release/);
  assert.equal(result.stderr, '');
});
