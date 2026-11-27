import { allocateProductDiscount, calculateOrderProductDiscount, isDiscountableProduct } from '../src/services/orderProductDiscount.js';

const money = (value) => Number(Number(value || 0).toFixed(2));
const rate = (value) => Number(Number(value || 0).toFixed(6));
const codeOf = (item) => String(item.codigo ?? item.code ?? '').trim();
export const COUPON_PRICES_FOOTER = 'Descuento de tienda incluido en precios de productos; domicilio sin descuento. [CSM-P1]';

export function applySicarProductDiscount(items, order) {
  const bases = items.map((item) => isDiscountableProduct(item) ? money(item.importeCon) : 0);
  const amount = calculateOrderProductDiscount(order, bases.reduce((sum, value) => sum + value, 0));
  const shares = allocateProductDiscount(bases, amount);
  return { amount, items: items.map((item, index) => {
    if (!shares[index]) return item;
    const importeCon = money(item.importeCon - shares[index]);
    const importeSin = money(importeCon / (1 + Number(item.taxRatePct || 0) / 100));
    const diferencia = money(importeCon - item.importeCompra);
    return { ...item,
      // Normal prices are the customer's pre-coupon prices, not another SICAR price list.
      priceNorSin: item.priceSin, priceNorCon: item.priceCon,
      importeNorSin: item.importeSin, importeNorCon: item.importeCon,
      importeCon, importeSin,
      priceCon: rate(importeCon / item.quantity), priceSin: rate(importeSin / item.quantity),
      couponDiscountCon: shares[index], discountTotal: shares[index],
      discountPercent: rate(shares[index] / item.importeCon * 100), diferencia,
      utilidad: importeCon > 0 ? rate(diferencia / importeCon * 100) : 0,
    };
  }) };
}

export function resolveSicarCustomerQuote(quote, order, rewards = []) {
  const total = money(quote.total);
  const lineDiscountsIncluded = quote.lineDiscountsIncluded === true ||
    (order.sicarQuote?.lineDiscountsIncluded === true && Number(quote.cotId) > 0 &&
      Number(order.sicarQuote.cotId) === Number(quote.cotId));
  if (!lineDiscountsIncluded) {
    const productSubtotal = money(Math.max(total - Number(order.deliveryFee || 0), 0));
    const discount = calculateOrderProductDiscount(order, productSubtotal);
    return { ...quote, productSubtotal, discount, customerDiscount: discount,
      customerTotal: money(Math.max(total - discount, 0)), sicarTotal: total };
  }
  const originals = new Map();
  for (const item of order.items || []) {
    const code = codeOf(item);
    const prior = originals.get(code) || { quantity: 0, subtotal: 0 };
    const quantity = Number(item.cantidad ?? item.quantity ?? 0);
    prior.quantity += quantity;
    prior.subtotal += Number(item.subtotal ?? quantity * Number(item.precioUnitario ?? item.price ?? 0));
    originals.set(code, prior);
  }
  const rewardQty = new Map();
  for (const item of rewards) rewardQty.set(codeOf(item), (rewardQty.get(codeOf(item)) || 0) + Number(item.quantity || 0));
  let productSubtotal = 0;
  let netProducts = 0;
  const items = (quote.items || []).map((item) => {
    if (!isDiscountableProduct(item)) return item;
    const quantity = Math.max(Number(item.quantity || 0) - (rewardQty.get(codeOf(item)) || 0), 0);
    if (!quantity) return item;
    const original = originals.get(codeOf(item));
    const baseUnit = original?.quantity > 0 ? original.subtotal / original.quantity : Number(item.listPrice || 0);
    const baseTotal = money(baseUnit * quantity);
    productSubtotal = money(productSubtotal + baseTotal);
    netProducts = money(netProducts + Number(item.total || 0));
    return { ...item, couponBaseUnitPrice: rate(baseUnit), couponBaseTotal: baseTotal };
  });
  const discount = money(Math.max(productSubtotal - netProducts, 0));
  // SICAR already contains the discount. Never subtract it a second time.
  return { ...quote, items, lineDiscountsIncluded, productSubtotal, discount, customerDiscount: discount,
    customerTotal: total, sicarTotal: total };
}

export function needsCouponRepricing(quote, order, nextItems) {
  if (!quote.lineDiscountsIncluded) return false;
  const quantities = (items) => JSON.stringify(items.map((item) => [codeOf(item),
    Number(item.cantidad ?? item.quantity ?? 0)]).sort((a, b) => a[0].localeCompare(b[0])));
  if (quantities(order.items || []) === quantities(nextItems)) return false;
  return Math.abs(calculateOrderProductDiscount(order, quote.productSubtotal) - quote.customerDiscount) > 0.009;
}

export function buildCouponRepricingSql(cotId, snapshot, draft) {
  const id = Math.trunc(Number(cotId));
  if (!(id > 0) || !snapshot.items?.length || draft.missingCodes?.length) throw new Error('Cotizacion incompleta; no se puede recalcular el cupon.');
  const expectedIds = snapshot.items.map((item) => Number(item.artId)).sort((a, b) => a - b);
  const nextIds = draft.detailItems.map((item) => Number(item.artId)).sort((a, b) => a - b);
  if (JSON.stringify(expectedIds) !== JSON.stringify(nextIds)) throw new Error('Los articulos de la cotizacion cambiaron; revisa el cupon antes de sincronizar.');
  const n = (value) => Number(value || 0).toFixed(6);
  const m = (value) => money(value).toFixed(2);
  const matches = snapshot.items.map((item) => `(art_id = ${Number(item.artId)} AND cantidad = ${n(item.quantity)} AND importeCon = ${m(item.storedTotal ?? item.total)})`).join(' OR ');
  // Lock and compare before writing. Do not overwrite a concurrent operator edit.
  return `START TRANSACTION;
    SELECT art_id FROM detallecot WHERE cot_id = ${id} FOR UPDATE;
    SET @csm_coupon_ok = (SELECT COUNT(*) = ${expectedIds.length} AND SUM(CASE WHEN ${matches} THEN 1 ELSE 0 END) = ${expectedIds.length} FROM detallecot WHERE cot_id = ${id});
    ${draft.detailItems.map((item) => `UPDATE detallecot SET
      precioNorSin = ${n(item.priceNorSin)}, precioNorCon = ${n(item.priceNorCon)},
      precioSin = ${n(item.priceSin)}, precioCon = ${n(item.priceCon)},
      importeNorSin = ${m(item.importeNorSin)}, importeNorCon = ${m(item.importeNorCon)},
      importeSin = ${m(item.importeSin)}, importeCon = ${m(item.importeCon)},
      descPorcentaje = ${n(item.discountPercent)}, descTotal = ${m(item.discountTotal)},
      diferencia = ${m(item.diferencia)}, utilidad = ${n(item.utilidad)}
      WHERE cot_id = ${id} AND art_id = ${Number(item.artId)} AND @csm_coupon_ok = 1;`).join('\n')}
    UPDATE cotizacion SET subtotal = ${m(draft.subtotal)}, descuento = 0, total = ${m(draft.total)}
      WHERE cot_id = ${id} AND @csm_coupon_ok = 1;
    DELETE FROM cotizacionimp WHERE cot_id = ${id} AND @csm_coupon_ok = 1;
    ${draft.taxRows.map((tax, index) => `INSERT INTO cotizacionimp (cot_id, imp_id, total, monTotal, subtotal, monSubtotal, tras, orden)
      SELECT ${id}, ${Number(tax.impId)}, ${m(tax.taxTotal)}, NULL, ${m(tax.taxableSubtotal)}, NULL, ${Number(tax.tras)}, ${index} WHERE @csm_coupon_ok = 1;`).join('\n')}
    COMMIT;
    SELECT @csm_coupon_ok;`;
}
