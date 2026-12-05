import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Vite loads the CSS of a lazily imported chunk only through the preload list
// of the import() call site. If the minifier folds two import() calls into one
// preload call, one of them silently loses its CSS: that is how the storefront
// lost its design on 2026-12-04 (ae5f67f). These checks run on the built files.

const IMPORT_PATTERN = /import\("\.\/([^"]+\.js)"\)/g;
const MAP_DEPS_PATTERN = /__vite__mapDeps\(\[([0-9,]*)\]\)/g;
const HASHED_NAME = /-[A-Za-z0-9_-]{8}\.(js|css)$/;
// Longest gap seen between an import() and its own preload list, for example
// `.then(e=>e.A),`. Anything farther away is not the same call.
const MAX_CALL_GAP = 200;

export const baseName = (fileName = '') => fileName.replace(HASHED_NAME, '');

const parseDependencyTable = (javascript) => {
  const table = javascript.match(/m\.f=(\[[^\]]*\])/)?.[1];
  return table ? JSON.parse(table) : [];
};

// Returns every import() call site with the files its preload list loads.
export function findPreloadCalls(javascript) {
  const table = parseDependencyTable(javascript);
  const calls = [];
  for (const match of javascript.matchAll(IMPORT_PATTERN)) {
    const after = match.index + match[0].length;
    MAP_DEPS_PATTERN.lastIndex = after;
    const deps = MAP_DEPS_PATTERN.exec(javascript);
    if (!deps) continue;
    const gap = javascript.slice(after, deps.index);
    if (gap.length > MAX_CALL_GAP || gap.includes(';')) continue;
    const files = deps[1]
      .split(',')
      .filter(Boolean)
      .map((index) => table[Number(index)])
      .filter(Boolean);
    calls.push({ target: `assets/${match[1]}`, files });
  }
  return calls;
}

// chunks: [{ name: 'App-xxxxxxxx.js', javascript }]; cssFiles: ['App-xxxxxxxx.css', ...]
export function verifyPreloadCss({ entryName, chunks, cssFiles }) {
  const cssByBase = new Map(cssFiles.map((name) => [baseName(name), name]));
  const seen = new Set();
  let checked = 0;
  for (const { name, javascript } of chunks) {
    if (seen.has(javascript)) continue; // legacy alias copies
    seen.add(javascript);
    for (const call of findPreloadCalls(javascript)) {
      checked += 1;
      assert.ok(
        call.files.includes(call.target),
        `${name}: ${call.target} is loaded through another import's preload list, so its CSS may never load.`
      );
      const ownCss = cssByBase.get(baseName(call.target.replace('assets/', '')));
      if (ownCss) {
        assert.ok(
          call.files.includes(`assets/${ownCss}`),
          `${name}: ${call.target} is loaded without its stylesheet assets/${ownCss}.`
        );
      }
    }
  }

  const entry = chunks.find((chunk) => chunk.name === entryName);
  assert.ok(entry, `Entry ${entryName} not found in dist/assets.`);
  const store = findPreloadCalls(entry.javascript).find((call) => baseName(call.target) === 'assets/PublicStoreApp');
  assert.ok(store, 'The entry no longer preloads PublicStoreApp.');
  // TiendaVirtualView: the store itself. sanMartinTheme: shared theme (Gold).
  // StoreOrderDetails: cart, checkout and order lines, styled this way since
  // before 2026-12 (see PublicStoreApp.jsx).
  for (const stylesheet of ['TiendaVirtualView', 'sanMartinTheme', 'StoreOrderDetails']) {
    assert.ok(
      store.files.some((file) => file.endsWith('.css') && baseName(file) === `assets/${stylesheet}`),
      `The storefront would load without ${stylesheet} CSS.`
    );
  }
  return { checked, storefrontCss: store.files.filter((file) => file.endsWith('.css')) };
}

// Reads dist/ as built: the entry named in index.html, every chunk and CSS file.
export async function readBuild(distDir) {
  const assetsDir = join(distDir, 'assets');
  const names = await readdir(assetsDir);
  const html = await readFile(join(distDir, 'index.html'), 'utf8');
  const entryName = html.match(/<script\b[^>]*\bsrc="\/assets\/([^"/]+\.js)"/)?.[1];
  const chunks = await Promise.all(
    names.filter((name) => name.endsWith('.js')).map(async (name) => ({
      name,
      javascript: await readFile(join(assetsDir, name), 'utf8'),
    }))
  );
  return { entryName, chunks, cssFiles: names.filter((name) => name.endsWith('.css')) };
}
