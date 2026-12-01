import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { CHRISTMAS_MENU_2026 } from '../src/services/storeSeasonalCampaigns.js';

const source = await readFile('src/components/ConfiguracionView.jsx','utf8');
const component = source.slice(source.indexOf('function ProductPromotionsManager('), source.indexOf('function PopupAdsManager('));
assert.ok(component.length > 1000);
await mkdir('tmp',{recursive:true});
await build({stdin:{contents:`
  import React, {useState,useMemo} from 'react';
  import {normalizeStoreProductDiscountAssignments,getStoreProductPromotionDiscountRange} from './src/services/storeProductPromotionCore.js';
  import {CHRISTMAS_MENU_2026} from './src/services/storeSeasonalCampaigns.js';
  const getStoreProductPromotionStatus = () => 'active';
  const getPromotionStatusLabel = () => 'Activa';
  const formatAdminDateTime = value => value;
  const formatCurrencyAmount = value => 'C$ '+value;
  ${component}
  export default ProductPromotionsManager;
`,resolveDir:process.cwd(),loader:'jsx'},bundle:true,packages:'external',platform:'node',format:'cjs',outfile:'tmp/collections-ui-test.cjs'});
const dom = new JSDOM('<div id="test"></div>',{url:'https://admintv.sanmartinsr.com',pretendToBeVisual:true});
globalThis.window=dom.window;
globalThis.document=dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
const require=createRequire(import.meta.url);
const Manager=require('../tmp/collections-ui-test.cjs').default;
const {createElement:h,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const node=document.querySelector('#test');
const root=createRoot(node);
let form={...CHRISTMAS_MENU_2026}, saved, edited;
const props={promotions:[CHRISTMAS_MENU_2026],products:[{code:'A',name:'Corte de prueba',price:100}],
  updatePromotionForm:(key,value)=>{form={...form,[key]:value};},
  savePromotion:event=>{event.preventDefault();saved=form;},editPromotion:value=>{edited=value;},
  togglePromotion:()=>{},removePromotion:()=>{},clearExpiredPromotions:()=>{},resetPromotionForm:()=>{}};
const render=()=>act(async()=>root.render(h(Manager,{...props,promotionForm:form})));
await render();
assert.match(node.textContent,/sin descuento/);
assert.doesNotMatch(node.textContent,/Porcentaje inicial|Descuento por articulo/);
assert.equal(node.querySelectorAll('input[aria-label^="Porcentaje"]').length,0);
await act(async()=>node.querySelector('input[type="checkbox"]').click());
assert.deepEqual(form.productCodes,['A']);
await render();
assert.match(node.textContent,/Precio vigente/);
assert.equal(node.querySelector('input[type="checkbox"]').checked,true);
await act(async()=>node.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
assert.deepEqual(saved.productCodes,['A']);
assert.equal(saved.discountPct,0);
await act(async()=>node.querySelector('button[aria-label^="Quitar"]').click());
assert.deepEqual(form.productCodes,[]);
await render();
await act(async()=>[...node.querySelectorAll('button')].find(button=>button.textContent==='Menú Navideño').click());
assert.equal(edited.id,CHRISTMAS_MENU_2026.id);
form={...form,type:'discount',discountPct:10,productCodes:['A'],productDiscounts:[{code:'A',discountPct:10}]};
await render();
assert.match(node.textContent,/Porcentaje inicial|Descuento por articulo/);
assert.doesNotMatch(node.textContent,/Precio vigente/);
await act(async()=>root.unmount());
console.log('PASS admin UI: empty collection, selecting/removing products, zero-price-change submit, menu shortcut, and discount controls preserved.');
