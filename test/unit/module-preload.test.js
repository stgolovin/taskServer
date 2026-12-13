import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('../../public', import.meta.url));
const IMPORT_RE = /from\s+'([^']+)'/g;

/** Every local ES module reachable from the app entry point. */
function collectModules(file, found = new Set()) {
  const resolved = path.resolve(file);
  if (found.has(resolved)) return found;
  found.add(resolved);

  const source = readFileSync(resolved, 'utf8');
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    const child = path.resolve(path.dirname(resolved), specifier);
    if (child.startsWith(publicDir) && existsSync(child)) collectModules(child, found);
  }
  return found;
}

function preloadedModules() {
  const html = readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  return [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((match) => match[1]);
}

describe('modulepreload in the shell', () => {
  it('preloads exactly the modules reachable from app.js', () => {
    const expected = [...collectModules(path.join(publicDir, 'app.js'))]
      .map((file) => `/${path.relative(publicDir, file)}`)
      .sort();

    assert.ok(expected.length > 10, 'module graph should not be tiny');
    assert.deepEqual(preloadedModules().sort(), expected);
  });

  it('does not preload duplicates', () => {
    const hrefs = preloadedModules();
    assert.equal(new Set(hrefs).size, hrefs.length);
  });
});
