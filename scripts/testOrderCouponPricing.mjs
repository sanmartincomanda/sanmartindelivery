import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { allocateProductDiscount, calculateOrderProductDiscount, getDiscountedProductLines } from '../src/services/orderProductDiscount.js';
import { applySicarProductDiscount, buildCouponRepricingSql, COUPON_PRICES_FOOTER, needsCouponRepricing, resolveSicarCustomerQuote } from './sicarCouponPricing.mjs';
import { buildGoldOnlineBasis } from '../src/services/goldOnlineRewards.js';

// Execute the bridge's real builders with in-memory SICAR responses. No live orders or SQL writes.
const source = await readFile(new URL('./sicarQuoteSync.mjs', import.meta.url), 'utf8');
const cleanImports = (code) => code.replace(/^import[\s\S]*?;\r?$/gm, '').replace(/\bexport /g, '');
const prefix = cleanImports(source.slice(0, source.indexOf('export function createSicarQuoteSyncManager')));
function inner(name, next) {
  const start = source.indexOf(`  const ${name} = `);
  assert.ok(start > 0, name);
  return source.slice(start, source.indexOf(`\n  const ${next} = `, start));
}
const article = (code, artId, price, tax = 0) => ({ code, artId, basePrice: price, taxRatePct: tax,
  impIds: tax ? [1] : [], purchasePrice: 30, unit: code === '00171' ? 'PZA' : 'LB', description: code });
const articles = new Map([['A', article('A', 1, 100)], ['B', article('B', 2, 200)], ['00171', article('00171', 3, 50)]]);
const context = vm.createContext({
  calculateOrderProductDiscount, getDiscountedProductLines, applySicarProductDiscount, COUPON_PRICES_FOOTER,
  buildGoldOnlineBasis,
  normalizeStoreRewardRedemption: (value) => value || null,
  normalizeFirstOrderRewardSnapshot: (value) => value || null,
  buildStoreRewardRedemptionTextLines: () => [], buildFirstOrderRewardTextLines: () => [],
  getSicarArticlesByCodes: async () => articles,
  sqlEscape: (value) => value.replaceAll("'", "''"),
  runMysqlQuery: async () => { throw new Error('Unexpected database access'); },
  resolveQuoteForeignKeys: async () => ({ userId: 1, vendorId: 7, currencyId: 1 }),
});
vm.runInContext(prefix + '\n' +
  inner('buildQuoteDraft', 'buildQuoteDetailValuesSql') +
  inner('buildQuoteDetailValuesSql', 'buildQuoteTaxValuesSql') +
  inner('buildQuoteTaxValuesSql', 'buildDetailTaxValuesSql') +
  inner('buildDetailTaxValuesSql', 'resolveQuoteForeignKeys') +
  inner('insertQuoteDraft', 'replaceQuoteDraft') +
  inner('getQuoteSnapshot', 'buildFirebaseOrderPatchFromQuote') +
  inner('buildFirebaseOrderPatchFromQuote', 'syncOrderQuoteInternal') +
  '\nglobalThis.api = {buildQuoteDraft, buildQuoteDetailValuesSql, getQuoteSnapshot, buildFirebaseOrderPatchFromQuote, buildOrderText, insertQuoteDraft};', context);
const { api } = context;
const item = (code, quantity, price) => ({ codigo: code, nombre: code, unidad: 'lb', cantidad: quantity,
  precioUnitario: price, subtotal: Number((quantity * price).toFixed(2)) });
const order = (overrides = {}) => ({ canal: 'tienda_virtual', fecha: '2026-11-26', id: 1,
  cupon: { code: 'PRUEBA10', type: 'percent', value: 10 }, descuentoCupon: 100,
  items: [item('A', 3, 100), item('B', 3.5, 200)], deliveryFee: 50, deliveryFeeBracket: 'under2km', ...overrides });
const clone = (value) => JSON.parse(JSON.stringify(value));
async function snapshot(draft, tagged = true) {
  context.runMysqlQuery = async (sql) => sql.includes('SELECT cot_id, fecha')
    ? [`8\t2026-11-26\t${draft.subtotal}\t0\t${draft.total}\t${tagged && draft.lineDiscountsIncluded ? COUPON_PRICES_FOOTER : ''}`]
    : draft.detailItems.map((r) => [r.artId, r.code, r.description, r.quantity, r.unit,
      r.priceNorSin, r.priceNorCon, r.priceSin, r.priceCon, r.importeNorSin, r.importeNorCon,
      r.importeSin, r.importeCon, r.discountPercent, r.discountTotal, r.impIds.join(',')].join('\t'));
  return api.getQuoteSnapshot({ cotId: 8 });
}

test('percentage reaches SICAR unit prices and leaves delivery unchanged', async () => {
  const draft = await api.buildQuoteDraft(order());
  assert.equal(draft.total, 950);
  assert.equal(draft.customerTotal, 950);
  assert.equal(draft.discount, 100);
  assert.equal(draft.detailItems.find((r) => r.code === 'A').priceCon, 90);
  assert.equal(draft.detailItems.find((r) => r.code === 'B').priceCon, 180);
  const delivery = draft.detailItems.find((r) => r.code === '00171');
  assert.equal(delivery.priceCon, 50);
  assert.equal(delivery.discountTotal, 0);
  const sql = api.buildQuoteDetailValuesSql('8', draft).join('\n');
  assert.match(sql, /90\.000000/);
  assert.match(sql, /180\.000000/);
});

test('reported order amounts: net products 732.13 plus delivery 39.10, never a second 73.21 discount', async () => {
  const input = order({ items: [item('A', 1.66, 363), item('B', 1.11, 190)], deliveryFee: 39.1 });
  let current = input;
  for (let i = 0; i < 3; i += 1) {
    const draft = await api.buildQuoteDraft(current);
    assert.equal(draft.detailItems.find((r) => r.code === 'A').importeCon, 542.32);
    assert.equal(draft.detailItems.find((r) => r.code === 'B').importeCon, 189.81);
    assert.equal(draft.total, 771.23);
    const quote = resolveSicarCustomerQuote(await snapshot(draft), current);
    const patch = api.buildFirebaseOrderPatchFromQuote(current, quote);
    assert.equal(patch.subtotalEstimado, 813.48);
    assert.equal(patch.descuentoCupon, 81.35);
    assert.equal(patch.total, 771.23);
    // Miembro Gold online base: products after the coupon, without IVA or delivery.
    assert.equal(patch.sicarQuote.goldBasis.eligibleAmount, 732.13);
    current = { ...current, ...clone(patch) };
  }
});

test('real snapshot -> Firebase -> SICAR is idempotent, with no double discount', async () => {
  let current = order();
  for (let n = 0; n < 4; n += 1) {
    const draft = await api.buildQuoteDraft(current);
    const quote = resolveSicarCustomerQuote(await snapshot(draft), current);
    const patch = api.buildFirebaseOrderPatchFromQuote(current, quote);
    assert.equal(patch.total, 950);
    assert.equal(patch.subtotalEstimado, 1000);
    assert.equal(patch.descuentoCupon, 100);
    assert.equal(patch.items[0].precioUnitario, 100, 'retain pre-coupon basis for old consumers');
    assert.match(patch.pedido, /C\$90\.00\/lb con descuento/);
    current = { ...current, ...clone(patch) };
  }
});

test('fixed coupon is prorated only across products, capped and preserves face value', async () => {
  const fixed = order({ cupon: { type: 'amount', value: 200 } });
  const draft = await api.buildQuoteDraft(fixed);
  assert.equal(draft.total, 850);
  assert.equal(draft.detailItems[0].priceCon, 80);
  assert.equal(calculateOrderProductDiscount({ ...fixed, descuentoCupon: 80 }, 1000), 200);
  const capped = await api.buildQuoteDraft(order({ cupon: { type: 'amount', value: 1500 } }));
  assert.equal(capped.total, 50);
  assert.equal(capped.discount, 1000);
});

test('100 percent can produce a zero pickup quotation without restoring the old total', async () => {
  const input = order({ cupon: { type: 'percent', value: 100 }, deliveryFee: 0 });
  const draft = await api.buildQuoteDraft(input);
  const quote = resolveSicarCustomerQuote(await snapshot(draft), input);
  const patch = api.buildFirebaseOrderPatchFromQuote(input, quote);
  assert.equal(draft.total, 0);
  assert.equal(quote.total, 0);
  assert.equal(patch.total, 0);
  assert.equal(patch.descuentoCupon, 1000);
});

test('free delivery and reward-only SKUs are never used as coupon bases', async () => {
  const input = order({ deliveryFree: true, deliveryFeeOriginal: 50, deliveryFee: 0,
    rewardRedemption: { items: [{ productCode: 'B', quantity: 1 }] }, items: [item('A', 10, 100)] });
  const draft = await api.buildQuoteDraft(input);
  assert.equal(draft.total, 900);
  assert.equal(draft.discount, 100);
  assert.equal(draft.detailItems.find((r) => r.code === '00171').importeCon, 0);
  assert.equal(draft.detailItems.find((r) => r.code === 'B').importeCon, 0);
});

test('paid product also given as reward receives a coupon only on paid quantity', async () => {
  const input = order({ rewardRedemption: { rewardName: 'Gold', items: [{ productCode: 'A', quantity: 1 }] } });
  const draft = await api.buildQuoteDraft(input);
  const row = draft.detailItems.find((r) => r.code === 'A');
  assert.equal(row.quantity, 4);
  assert.equal(row.importeCon, 270);
  assert.equal(row.discountTotal, 130);
  assert.equal(draft.total, 950);
  const quote = resolveSicarCustomerQuote(await snapshot(draft), input, [{ code: 'A', quantity: 1 }]);
  const patch = api.buildFirebaseOrderPatchFromQuote(input, quote);
  assert.equal(patch.items.find((r) => r.codigo === 'A').cantidad, 3);
  assert.equal(patch.subtotalEstimado, 1000);
  assert.equal(patch.total, 950);
  assert.equal((await api.buildQuoteDraft({ ...input, ...clone(patch) })).total, 950);
});

test('promotion/customer benefit winner is respected without stacking coupon', async () => {
  const promotion = order({ items: [item('A', 2, 90)], discountBenefit: { source: 'promotion' } });
  assert.equal((await api.buildQuoteDraft(promotion)).total, 230);
  const customer = order({ discountBenefit: { source: 'customer', type: 'percent', percent: 20 } });
  assert.equal((await api.buildQuoteDraft(customer)).total, 850);
});

test('tax included products and delivery retain balanced totals', async () => {
  articles.set('TAX', article('TAX', 4, 100, 15));
  const input = order({ items: [item('TAX', 2, 115)] });
  const draft = await api.buildQuoteDraft(input);
  assert.equal(draft.detailItems[0].priceCon, 103.5);
  assert.equal(draft.detailItems[0].importeSin, 180);
  assert.equal(draft.taxRows[1].taxTotal, 27);
  assert.equal(draft.total, 257);
});

test('old quotation without marker continues to subtract the coupon exactly once', async () => {
  const gross = await api.buildQuoteDraft(order({ cupon: null, descuentoCupon: 0 }));
  const quote = resolveSicarCustomerQuote(await snapshot(gross, false), order());
  assert.equal(quote.total, 1050);
  assert.equal(quote.customerTotal, 950);
  assert.equal(quote.productSubtotal, 1000);
});

test('cent allocation is exact, never negative, and excludes delivery and rewards', () => {
  assert.deepEqual(allocateProductDiscount([1, 1, 1], 1), [.34, .33, .33]);
  for (let i = 1; i <= 300; i += 1) {
    const bases = [i / 100, 10.19, 0, 27.33];
    const target = Math.min(17.29, Number(bases.reduce((a, b) => a + b, 0).toFixed(2)));
    const allocated = allocateProductDiscount(bases, target);
    assert.equal(Number(allocated.reduce((a, b) => a + b, 0).toFixed(2)), target);
    assert.ok(allocated.every((v, j) => v >= 0 && v <= bases[j]));
  }
  const lines = getDiscountedProductLines([item('A', 1, 100), item('00171', 1, 50), { ...item('B', 1, 200), sourceType: 'reward' }], 100);
  assert.equal(lines[0].precioUnitarioConDescuento, 0);
  assert.equal(lines[1].precioUnitarioConDescuento, 50);
  assert.equal(lines[2].descuentoProducto, 0);
});

test('fixed coupons are recalculated after weighing and SQL guards concurrent edits', async () => {
  const input = order({ cupon: { type: 'amount', value: 200 } });
  const newItems = [item('A', 1, 100), item('B', 3.5, 200)];
  const unadjusted = await api.buildQuoteDraft({ ...input, items: newItems, cupon: { type: 'percent', value: 20 } });
  const raw = await snapshot(unadjusted);
  const quote = resolveSicarCustomerQuote(raw, input);
  assert.equal(quote.customerDiscount, 160);
  assert.equal(needsCouponRepricing(quote, input, newItems), true);
  const corrected = await api.buildQuoteDraft({ ...input, items: newItems });
  assert.equal(corrected.total, 650);
  const sql = buildCouponRepricingSql(8, raw, corrected);
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /cantidad = 1\.000000/);
  assert.match(sql, /AND @csm_coupon_ok = 1/);
  assert.doesNotMatch(sql, /DELETE FROM detallecot\b|UPDATE clients|SET cantidad|cli_id/);
  assert.match(sql, /subtotal, monSubtotal/);
  const resolved = resolveSicarCustomerQuote(await snapshot(corrected), { ...input, items: newItems });
  assert.equal(resolved.customerDiscount, 200);
  assert.equal(needsCouponRepricing(resolved, { ...input, items: newItems }, newItems), false);
});

test('fractional weight and duplicate box SKU remain exact through resync', async () => {
  let input = order({ items: [item('A', 15, 89.25), item('A', 1.3, 100), item('B', 2.75, 199.99)] });
  const expected = (await api.buildQuoteDraft(input)).total;
  for (let i = 0; i < 3; i += 1) {
    const draft = await api.buildQuoteDraft(input);
    assert.equal(draft.total, expected);
    const quote = resolveSicarCustomerQuote(await snapshot(draft), input);
    input = { ...input, ...clone(api.buildFirebaseOrderPatchFromQuote(input, quote)) };
  }
});

test('SQL creation uses the net total, line discounts and durable marker, not a second header discount', async () => {
  const draft = await api.buildQuoteDraft(order());
  let query = '';
  context.runMysqlQuery = async (sql) => { query = sql; return ['8']; };
  const inserted = await api.insertQuoteDraft(order(), draft, { cliId: 42 });
  assert.equal(inserted.cotId, 8);
  assert.ok(query.includes(COUPON_PRICES_FOOTER));
  assert.match(query, /0\.00,\s+950\.00,/);
  assert.match(query, /90\.000000/);
  assert.match(query, /COMMIT/);
});

test('removing the printed footer does not double charge an already linked quotation', async () => {
  const input = order({ sicarQuote: { cotId: 8, lineDiscountsIncluded: true } });
  const raw = await snapshot(await api.buildQuoteDraft(input), false);
  assert.equal(resolveSicarCustomerQuote(raw, input).customerTotal, 950);
  assert.equal(resolveSicarCustomerQuote(raw, { ...input, sicarQuote: { cotId: 99, lineDiscountsIncluded: true } }).customerTotal, 860);
});

test('comanda displays net unit prices and editing weight recalculates percentage/fixed coupons', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const output = new URL('../tmp/coupon-view-test.mjs', import.meta.url);
  await build({
    stdin: { resolveDir: root, contents: `
      import assert from 'node:assert/strict';
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { JSDOM } from 'jsdom';
      import StoreOrderDetails from './src/components/StoreOrderDetails.jsx';
      import { buildStoreActualQuantitiesPatch } from './src/services/storeOrderEditor.js';
      const item = { codigo:'A', nombre:'Carne', cantidad:2, unidad:'lb', precioUnitario:100, subtotal:200 };
      const order = { items:[item], cupon:{ code:'PRUEBA10', type:'percent', value:10 }, descuentoCupon:20,
        deliveryFee:50, subtotalEstimado:200, total:230 };
      const before = JSON.stringify(order);
      const patch = buildStoreActualQuantitiesPatch(order, [{...item, cantidadReal:3}]);
      assert.equal(patch.descuentoCupon,30);
      assert.equal(patch.subtotalEstimado,300);
      assert.equal(patch.total,320);
      assert.equal(JSON.stringify(order),before);
      const doc = new JSDOM(renderToStaticMarkup(React.createElement(StoreOrderDetails,{pedido:{...order,...patch}}))).window.document;
      assert.equal(doc.querySelector('.store-order-line__price strong').textContent,'C$90.00 / lb');
      assert.equal(doc.querySelector('.store-order-line__price del').textContent.trim(),'C$100.00');
      assert.match(doc.body.textContent,/Importe: C\\$270.00/);
      assert.match(doc.body.textContent,/Servicio a domicilioC\\$50.00/);
      assert.equal(doc.querySelector('.store-order-summary__total strong').textContent,'C$320.00');
      const fixed = {...order,cupon:{type:'amount',value:200}};
      const reduced = buildStoreActualQuantitiesPatch(fixed,[{...item,cantidadReal:1}]);
      assert.equal(reduced.descuentoCupon,100);
      assert.equal(reduced.total,50);
      const increased = buildStoreActualQuantitiesPatch({...fixed,...reduced},[{...item,cantidadReal:3}]);
      assert.equal(increased.descuentoCupon,200);
      assert.equal(increased.total,150);
    ` }, bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' },
    outfile: fileURLToPath(output), define: { 'import.meta.env': '{}' },
  });
  await import(output.href);
});
