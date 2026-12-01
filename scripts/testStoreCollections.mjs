import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getRetailCollections, getCollectionSections } from '../src/components/storefront/retailCollections.js';
import { getRetailHomeSections, getRetailHomeSectionProducts } from '../src/components/storefront/retailHomePromotions.js';
import { CHRISTMAS_MENU_2026 } from '../src/services/storeSeasonalCampaigns.js';
import { getStoreProductPromotionDiscountPct, isStorePromotionInWindow } from '../src/services/storeProductPromotionCore.js';

// Exercise production normalization, saving and pricing with an in-memory database.
const source = readFileSync(new URL('../src/services/storeProductPromotions.js', import.meta.url), 'utf8')
  .replace("import { get, ref, set, update } from 'firebase/database';", `
    export const writes = [];
    const ref = (_, path) => path;
    const set = async (path, data) => writes.push({path, data});
  `)
  .replace("import { database } from '../firebase';", 'const database = {};')
  .replaceAll("'./storeProductPromotionCore'", JSON.stringify(new URL('../src/services/storeProductPromotionCore.js', import.meta.url).href));
const { normalizeStoreProductPromotion, applyStoreProductPromotionsToCatalog,
  getStoreProductPromotionStatus, saveStoreProductPromotion, writes } =
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const now = Date.parse('2026-12-15T12:00:00-06:00');
const menu = normalizeStoreProductPromotion({ ...CHRISTMAS_MENU_2026,
  productCodes: ['B', 'A', 'BOX', 'INACTIVE', 'MISSING'],
  discountPct: 50, productDiscounts: [{code:'A', discountPct:70}],
});
assert.equal(menu.discountPct, 0);
assert.ok(menu.productDiscounts.every(item => item.discountPct === 0));
assert.equal(getStoreProductPromotionDiscountPct({type:'collection',discountPct:50,productCodes:['A']}, 'A'), 0);
const products = [
  {code:'A', price:100, branchId:'granada', active:true},
  {code:'B', price:250, branchId:'granada', active:true},
  {code:'BOX', price:3000, boxSale:true, active:true, branchId:'granada'},
  {code:'INACTIVE', price:10, active:false},
];
const priced = applyStoreProductPromotionsToCatalog(products, [menu], now);
assert.deepEqual(priced.map(p=>p.price), products.map(p=>p.price));
assert.ok(priced.every(p=>!p.hasSpecialPromotion && !p.specialPromotion));
const discount = {id:'real_discount', productCodes:['A'],discountPct:10};
const withDiscount = applyStoreProductPromotionsToCatalog(products, [menu,discount], now);
assert.equal(withDiscount[0].price,90);
assert.equal(withDiscount[0].specialPromotion.id,'real_discount');
assert.equal(products[0].price,100, 'Do not mutate the original catalog');
for (const branch of ['granada','nindiri']) {
  const collections = getRetailCollections([menu], priced, branch, now);
  assert.deepEqual(collections[0].products.map(p=>p.code), ['B','A','BOX']);
  assert.equal(collections[0].categoryId, 'selection-menu_navideno_2026');
}
for (const branch of ['masaya','',undefined]) assert.equal(getRetailCollections([menu],priced,branch,now).length,0);
for (const patch of [{active:false},{deleted:true},{startsAt:'2027-01-02'},{endsAt:'2026-12-01'}]) {
  assert.equal(getRetailCollections([{...menu,...patch}],priced,'granada',now).length,0);
}
assert.equal(isStorePromotionInWindow({...menu, startsAt:'invalid'}, now),false);
assert.equal(getStoreProductPromotionStatus(menu,Date.parse(menu.startsAt)-1),'scheduled');
assert.equal(getStoreProductPromotionStatus(menu,Date.parse(menu.startsAt)),'active');
assert.equal(getStoreProductPromotionStatus(menu,Date.parse(menu.endsAt)-1),'active');
assert.equal(getStoreProductPromotionStatus(menu,Date.parse(menu.endsAt)),'expired');
assert.equal(getStoreProductPromotionStatus(CHRISTMAS_MENU_2026,now),'active');
const saved = await saveStoreProductPromotion(CHRISTMAS_MENU_2026);
assert.equal(saved.productCodes.length,0, 'An empty editorial selection is allowed');
assert.equal(writes.length,1);
await assert.rejects(saveStoreProductPromotion({id:'invalid',productCodes:[],discountPct:10}));
await assert.rejects(saveStoreProductPromotion({id:'invalid',productCodes:['A'],discountPct:0}));
assert.equal(writes.length,1,'Invalid discounts must not be saved');
const sections = getCollectionSections(getRetailCollections([menu],priced,'granada',now));
const existingSections = [{id:'promo-black_meat_november',title:'Black November',products:[products[0]]},
  {id:'store-home-box-sales',products:[products[2]]}, {id:'regular',products}];
const visible = getRetailHomeSections([...existingSections,...sections],false);
assert.equal(visible[0].id,sections[0].id);
assert.equal(new Set(visible.map(s=>s.id)).size,visible.length);
assert.equal(getRetailHomeSectionProducts(sections[0],false,1).length,3);
assert.deepEqual(getRetailHomeSections(existingSections,false).map(s=>s.id),existingSections.map(s=>s.id));
const empty = getRetailCollections([CHRISTMAS_MENU_2026],priced,'granada',now);
assert.equal(empty.length,1);
assert.equal(empty[0].products.length,0,'Do not invent products for the empty menu');
const css = readFileSync(new URL('../src/components/storefront/retailChristmas.css', import.meta.url),'utf8');
assert.match(css,/prefers-reduced-motion/);
assert.match(css,/min-height: 44px/);
const seed = readFileSync(new URL('./seedChristmasMenu.mjs',import.meta.url),'utf8');
assert.match(seed,/runTransaction/);
assert.match(seed,/current \? undefined : CHRISTMAS_MENU_2026/);
console.log('PASS: collections preserve prices; real promotions, branches, dates, empty menu, safe saves, home order, motion and idempotent seeding.');
