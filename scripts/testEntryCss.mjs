// Checks a built dist/ so every lazily loaded chunk, and above all the public
// storefront, ships with its CSS:
//   npm run test:entry-css            (checks ./dist)
//   ENTRY_CSS_DIST=DIR npm run test:entry-css   (checks another build)
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuild, verifyPreloadCss } from './lib/preloadCss.mjs';

const table = (files) => `const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=${JSON.stringify(files)})))=>i.map(i=>d[i]);`;
const FILES = [
  'assets/PublicStoreApp-AAAAAAAA.js', 'assets/TiendaVirtualView-BBBBBBBB.js', 'assets/TiendaVirtualView-CCCCCCCC.css',
  'assets/sanMartinTheme-DDDDDDDD.css', 'assets/App-EEEEEEEE.js', 'assets/App-FFFFFFFF.css', 'assets/StoreOrderDetails-GGGGGGGG.css',
];
const build = (body) => ({
  entryName: 'index-11111111.js',
  chunks: [{ name: 'index-11111111.js', javascript: `${table(FILES)}${body}` }],
  cssFiles: ['TiendaVirtualView-CCCCCCCC.css', 'sanMartinTheme-DDDDDDDD.css', 'App-FFFFFFFF.css', 'StoreOrderDetails-GGGGGGGG.css'],
});

test('separate preload lists keep the storefront CSS', () => {
  const result = verifyPreloadCss(build(
    'const a=()=>x(()=>import("./PublicStoreApp-AAAAAAAA.js"),__vite__mapDeps([0,1,2,3,6])),' +
    'b=()=>x(()=>import("./App-EEEEEEEE.js").then(e=>e.A),__vite__mapDeps([4,3,5]));'
  ));
  assert.equal(result.checked, 2);
});

test('one folded preload list for the store and App fails (the ae5f67f bug)', () => {
  assert.throws(() => verifyPreloadCss(build(
    'const V=x(L?()=>import("./PublicStoreApp-AAAAAAAA.js"):()=>import("./App-EEEEEEEE.js").then(e=>e.A),__vite__mapDeps([4,3,5]));'
  )), /PublicStoreApp-AAAAAAAA\.js is loaded through another import's preload list/);
});

test('a chunk loaded without its own stylesheet fails', () => {
  assert.throws(() => verifyPreloadCss(build(
    'const a=()=>x(()=>import("./PublicStoreApp-AAAAAAAA.js"),__vite__mapDeps([0,1,2,3,6])),' +
    'b=()=>x(()=>import("./App-EEEEEEEE.js"),__vite__mapDeps([4,3]));'
  )), /without its stylesheet assets\/App-FFFFFFFF\.css/);
});

test('a storefront without TiendaVirtualView CSS fails', () => {
  assert.throws(() => verifyPreloadCss(build(
    'const a=()=>x(()=>import("./PublicStoreApp-AAAAAAAA.js"),__vite__mapDeps([0,1,3,6]));'
  )), /without TiendaVirtualView CSS/);
});

test('a storefront without the order line styles fails', () => {
  assert.throws(() => verifyPreloadCss(build(
    'const a=()=>x(()=>import("./PublicStoreApp-AAAAAAAA.js"),__vite__mapDeps([0,1,2,3]));'
  )), /without StoreOrderDetails CSS/);
});

const distDir = resolve(process.env.ENTRY_CSS_DIST || "dist");
test(`built files in ${distDir} load every chunk with its CSS`, async () => {
  const result = verifyPreloadCss(await readBuild(distDir));
  console.log(`Entry CSS: ${result.checked} import() call sites checked; storefront CSS: ${result.storefrontCss.join(', ')}`);
});
