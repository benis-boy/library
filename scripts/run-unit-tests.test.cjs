const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const test = require('node:test');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'homepage-unit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const launcher = join(root, 'scripts', 'run-unit-tests.mjs');
  mkdirSync(dirname(launcher));
  copyFileSync(join(__dirname, 'run-unit-tests.mjs'), launcher);

  function write(relative, source) {
    const file = join(root, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
  }

  return {
    root,
    write,
    add(relative, name, body = '') {
      write(relative, `import('node:test').then(({ test }) => test(${JSON.stringify(name)}, () => { ${body} }));`);
    },
    run(...args) {
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(process.execPath, [launcher, ...args], { cwd: root, env, encoding: 'utf8', timeout: 15_000 });
      assert.ifError(result.error);
      return result;
    },
  };
}

test('default discovery handles every extension and root, excluding generated, hidden, dependency and linked directories', (t) => {
  const f = fixture(t);
  f.add('scripts/nested/alpha.test.cjs', 'alpha picked');
  f.add('src/book samples/beta.test.js', 'beta picked');
  f.add('netlify/functions/nested/gamma.test.mjs', 'gamma picked');
  for (const dir of ['node_modules', 'dist', 'build', 'coverage', 'storybook-static', 'out', '.hidden']) {
    f.write(`src/nested/${dir}/poison.test.cjs`, 'throw new Error("excluded file ran");');
  }
  f.write('outside/poison.test.cjs', 'throw new Error("outside file ran");');
  f.write('tests/mobile-reader.e2e.cjs', 'throw new Error("browser suite ran");');
  f.write('scripts/run-mobile-reader-e2e.cjs', 'throw new Error("browser launcher ran");');
  f.write('src/ordinary.js', 'throw new Error("non-test file ran");');
  symlinkSync(join(f.root, 'outside'), join(f.root, 'scripts', 'linked'), 'junction');

  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const name of ['alpha', 'beta', 'gamma']) assert.match(result.stdout, new RegExp(`ok \\d+ - ${name} picked`));
  assert.match(result.stdout, /# tests 3\b/);
  assert.equal(f.run('scripts/linked').status, 1);
});

test('selections are literal, support both separators and spaces, and deduplicate overlapping files', (t) => {
  const f = fixture(t);
  f.add('src/book samples/literal[1].test.mjs', 'literal picked');
  f.add('src/book samples/literal1.test.mjs', 'other in directory');
  f.add('scripts/unselected.test.cjs', 'not selected', 'throw new Error("unexpected file");');

  const literal = f.run('src\\book samples\\literal[1].test.mjs');
  assert.equal(literal.status, 0, literal.stdout + literal.stderr);
  assert.match(literal.stdout, /ok \d+ - literal picked/);
  assert.doesNotMatch(literal.stdout, /other in directory/);

  const overlap = f.run('./src/book samples', 'src\\book samples\\literal[1].test.mjs');
  assert.equal(overlap.status, 0, overlap.stdout + overlap.stderr);
  assert.match(overlap.stdout, /ok \d+ - other in directory/);
  assert.match(overlap.stdout, /# tests 2\b/);
});

test('bad or empty selections fail before any tests run, even alongside a valid file', (t) => {
  const f = fixture(t);
  const valid = 'scripts/valid.test.cjs';
  f.add(valid, 'must not run');
  f.write('src/empty/note.txt', 'not a test');
  f.add('src/dist/excluded.test.js', 'must not run');
  f.add('outside/valid.test.cjs', 'must not run');
  f.add('tests/mobile-reader.e2e.cjs', 'must not run');
  f.add('scripts/run-mobile-reader-e2e.cjs', 'must not run');
  for (const invalid of ['scripts/typo.test.cjs', 'scripts/*.test.cjs', 'src/empty', 'src/empty/note.txt',
    'tests/mobile-reader.e2e.cjs', 'scripts/run-mobile-reader-e2e.cjs',
    'src/dist/excluded.test.js', 'outside/valid.test.cjs', 'scripts/../outside', join(f.root, valid), '--help']) {
    const result = f.run(valid, invalid);
    assert.equal(result.status, 1, invalid);
    assert.match(result.stderr, /Invalid test selection|No test files found/);
    assert.equal(result.stdout, '');
  }
});

test('an empty default suite is an error and a symlinked root ancestor is not a discovery root', (t) => {
  const f = fixture(t);
  f.add('outside/functions/ignored.test.cjs', 'must not run');
  symlinkSync(join(f.root, 'outside'), join(f.root, 'netlify'), 'junction');
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No unit test files found/);
  assert.equal(result.stdout, '');
  assert.equal(f.run('netlify/functions/ignored.test.cjs').status, 1);
});

test('test output is retained and a failing assertion gives a nonzero exit status', (t) => {
  const f = fixture(t);
  f.write('scripts/failing.test.cjs', `
    require('node:test')('intentional failure', () => {
      console.log('visible diagnostic');
      require('node:assert/strict').equal(1, 2);
    });
  `);
  const result = f.run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /visible diagnostic/);
  assert.match(result.stdout, /not ok \d+ - intentional failure/);
});
