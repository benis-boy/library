import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { run } from 'node:test';
import { tap } from 'node:test/reporters';

const root = join(import.meta.dirname, '..');
const testRoots = ['scripts', 'src', 'netlify/functions'];
const excluded = new Set(['node_modules', 'build', 'dist', 'out', 'coverage', 'storybook-static']);
const isTest = (name) => ['.test.cjs', '.test.js', '.test.mjs'].some((suffix) => name.endsWith(suffix));
const isAllowedDirectory = (entry) => entry.isDirectory() &&
  !entry.name.startsWith('.') && !excluded.has(entry.name.toLowerCase());

const entries = (directory) => readdirSync(directory, { withFileTypes: true });

// Walk each component, including the netlify parent. Use the actual names so
// platform-specific path aliases cannot bypass the directory exclusions.
function locate(parts) {
  let path = root;
  let entry;
  for (const [index, name] of parts.entries()) {
    entry = entries(path).find((child) => child.name === name);
    if (!entry || (!isAllowedDirectory(entry) && !(index === parts.length - 1 && entry.isFile()))) {
      return undefined;
    }
    path = join(path, entry.name);
  }
  return { path, entry };
}

function collect(directory, files) {
  for (const entry of entries(directory)) {
    const path = join(directory, entry.name);
    if (isAllowedDirectory(entry)) collect(path, files);
    else if (entry.isFile() && isTest(entry.name)) files.add(path);
  }
}

function selectFiles(args) {
  const files = new Set();
  if (!args.length) {
    for (const testRoot of testRoots) {
      const target = locate(testRoot.split('/'));
      if (target?.entry.isDirectory()) collect(target.path, files);
    }
  } else {
    for (const arg of args) {
      const invalid = () => new Error(`Invalid test selection ${JSON.stringify(arg)}: expected a test file or allowed directory under ${testRoots.join(', ')}.`);
      const segments = arg.split(/[\\/]+/).filter(Boolean);
      const parts = segments.filter((segment) => segment !== '.');
      const relative = parts.join('/');
      if (/^(?:[\\/]|[a-z]:)/i.test(arg) || parts.includes('..') ||
          !testRoots.some((dir) => relative === dir || relative.startsWith(`${dir}/`))) {
        throw invalid();
      }

      const target = locate(parts);
      if (!target) throw invalid();
      if (target.entry.isDirectory()) {
        const selected = new Set();
        collect(target.path, selected);
        if (!selected.size) throw new Error(`No test files found in ${JSON.stringify(arg)}.`);
        for (const path of selected) files.add(path);
      } else if (isTest(target.entry.name) && !/[\\/]$/.test(arg) && segments.at(-1) !== '.') {
        files.add(target.path);
      } else {
        throw invalid();
      }
    }
  }
  if (!files.size) throw new Error('No unit test files found.');
  return [...files].sort();
}

try {
  // Explicit files (not CLI globs) keep names literal and avoid shell and
  // command-line length limits. Node still runs the files in isolation.
  const tests = run({ files: selectFiles(process.argv.slice(2)), cwd: root });
  let success = false;
  tests.on('test:summary', (summary) => {
    if (summary.file === undefined) success = summary.success;
  });
  await pipeline(tap(tests), process.stdout, { end: false });
  if (!success) process.exitCode = 1;
} catch (error) {
  console.error(`Unit tests: ${error.message}`);
  process.exitCode = 1;
}
