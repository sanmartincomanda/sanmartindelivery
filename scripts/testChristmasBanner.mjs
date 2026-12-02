import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import sharp from 'sharp';
import { BOX_HOME_SECTION_ID } from '../src/services/storeBoxAnnouncement.js';
import { getChristmasBannerIndex, isChristmasDiscountBannerActive } from '../src/components/storefront/retailChristmasBanner.js';

const boxes = { id: BOX_HOME_SECTION_ID };
const sale = { id: 'promo-christmas' };
const regular = { id: 'res-diaria' };
for (const sections of [[boxes, sale, regular], [sale, boxes, regular],
  [sale, boxes, regular, { id: 'promo-second' }, regular],
  [boxes, sale, { id: 'store-home-combos' }, regular]]) {
  const before = JSON.stringify(sections);
  const index = getChristmasBannerIndex(sections);
  assert.ok(index >= sections.indexOf(boxes));
  assert.ok(index >= sections.indexOf(sale));
  assert.equal(index, sections.length - 2);
  assert.equal(JSON.stringify(sections), before);
}
assert.equal(getChristmasBannerIndex([]), -1);
assert.equal(getChristmasBannerIndex([regular]), 0);
assert.equal(isChristmasDiscountBannerActive(Date.parse('2026-11-30T23:59:59-06:00')), false);
assert.equal(isChristmasDiscountBannerActive(Date.parse('2026-12-01T00:00:00-06:00')), true);
assert.equal(isChristmasDiscountBannerActive(Date.parse('2026-12-28T23:59:59-06:00')), true);
assert.equal(isChristmasDiscountBannerActive(Date.parse('2026-12-29T00:00:00-06:00')), false);
await build({entryPoints:['src/components/storefront/RetailChristmasBanner.jsx'],bundle:true,packages:'external',
  platform:'node',format:'cjs',loader:{'.css':'empty'},outfile:'tmp/christmas-banner-test.cjs'});
const dom = new JSDOM('<div id="test"></div>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
const Banner = createRequire(import.meta.url)('../tmp/christmas-banner-test.cjs').default;
const { createElement: h, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const node = document.querySelector('#test');
const root = createRoot(node);
let clicks = 0;
await act(async () => root.render(h(Banner, { now: Date.parse('2026-12-02T12:00:00-06:00'), onBrowse: () => clicks++ })));
assert.equal(node.querySelectorAll('button').length, 1);
assert.match(node.querySelector('button').getAttribute('aria-label'), /8%.*28 de diciembre/);
assert.equal(node.querySelector('img').getAttribute('loading'), 'lazy');
assert.equal(node.querySelector('img').getAttribute('width'), '1920');
assert.equal(node.querySelector('img').getAttribute('height'), '640');
assert.match(node.querySelector('img').getAttribute('srcset'), /960w.*1920w/);
await act(async () => node.querySelector('button').click());
assert.equal(clicks, 1);
await act(async () => root.render(h(Banner, { now: Date.parse('2026-12-29T06:00:00Z') })));
assert.equal(node.textContent, '');
await act(async () => root.unmount());
const source = await readFile('src/components/TiendaVirtualView.jsx', 'utf8');
assert.match(source, /!isDashboard && sectionIndex === christmasBannerIndex/);
assert.match(source, /RetailChristmasBanner onBrowse=\{\(\) => setQuickTarget\('promotions'\)\}/);
assert.equal(source.match(/<RetailChristmasBanner /g)?.length, 1);
const css = await readFile('src/components/storefront/retailChristmas.css', 'utf8');
assert.match(css, /height: auto; aspect-ratio: 3 \/ 1; object-fit: contain/);
assert.match(css, /prefers-reduced-motion/);
for (const [file, width, budget] of [['descuentos-navidad-2026.webp',1920,150000], ['descuentos-navidad-2026-small.webp',960,60000]]) {
  const path = `public/tienda/editorial/${file}`;
  const meta = await sharp(path).metadata();
  assert.equal(meta.width, width);
  assert.equal(meta.width / meta.height, 3);
  assert.ok((await stat(path)).size < budget);
}
console.log('PASS Christmas banner: after all offers/boxes, unchanged section order, accessible CTA, Nicaragua expiry, responsive uncropped assets and size budgets.');
