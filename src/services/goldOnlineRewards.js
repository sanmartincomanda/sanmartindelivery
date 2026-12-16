// Miembro Gold for online orders placed from the activation (owner decisions
// 1, 6 and 13, docs/gold-sicar-qr-plan.md section 13b):
//   - formula 2: subtotal after discounts, without IVA, services or delivery;
//   - a cancelled order may leave the balance negative;
//   - one purchase earns once: goldEarnRegistry/order_{orderKey} is shared
//     with the in-store QR, whichever comes first.
// Orders placed before activationAt, or while it is 0, keep today's rules.
// No Firebase imports: the integrator, the quote sync and the tests share it.

import { allocateProductDiscount, isDiscountableProduct } from './orderProductDiscount.js';
import { computeEligibleAmountV2, GOLD_FORMULA_VERSION, MANAGUA_OFFSET_MS, roundMoney } from './goldInvoiceCore.js';

export const goldOrderPurchaseKey = (orderKey) => `order_${String(orderKey || '').trim()}`;

// RTDB keys cannot hold . # $ [ ] / and the registry key adds 6 characters.
export const isSafeOrderKey = (value) => /^[A-Za-z0-9_-]{1,200}$/.test(String(value || ''));

// When the customer placed the order: its creation time, or the start of its
// day in Managua for an order without one.
export const resolveOrderPlacedAt = (order = {}) => {
  const timestamp = Number(order?.timestamp ?? order?.timestampIngresoMs);
  if (Number.isFinite(timestamp) && timestamp > 0) return timestamp;
  const match = String(order?.fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - MANAGUA_OFFSET_MS : 0;
};

export const isGoldOnlineOrder = (order = {}, goldSettings = {}) => {
  const activationAt = Number(goldSettings?.activationAt) || 0;
  if (!(activationAt > 0)) return false;
  const placedAt = resolveOrderPlacedAt(order);
  return placedAt > 0 && placedAt >= activationAt;
};

// ---------------------------------------------------------------------------
// MAPEO PENDIENTE DEL DIAGNÓSTICO DE SICAR (A6 detallev, A7 cotizacion).
// The IVA-free base of an online order, from the SICAR quote the quote sync
// already reads (getQuoteSnapshot in scripts/sicarQuoteSync.mjs):
//   - netAmount: detallecot.importeSin after the line's own discount
//     (item.subtotalWithoutTax); item.total is the same line with IVA;
//   - service: articulo.servicio <> 0 (the integrator already treats
//     servicio = 0 as a physical product);
//   - delivery: the delivery service codes;
//   - the store coupon of a quote without [CSM-P1] is not in the SICAR lines:
//     it is a discount with IVA on the products (resolveSicarCustomerQuote),
//     so it is spread over the discountable lines like applySicarProductDiscount
//     and each share is taken without IVA at that line's own rate;
//   - cotizacion.descuento (a header discount typed in SICAR) is not used: the
//     online total does not use it today either.
// If the diagnostic shows other columns or another meaning for these, only
// this function (and the query that feeds it) changes. The mapping name is
// stored with every basis so later audits know which one produced it.
// ---------------------------------------------------------------------------
export const GOLD_ONLINE_BASIS_MAPPING = 'detallecot-importeSin-2026-12';

const money = (value) => roundMoney(Number(value) || 0);

export const buildGoldOnlineBasis = (quote = {}, { isDeliveryCode = () => false, computedAt = Date.now() } = {}) => {
  const items = Array.isArray(quote?.items) ? quote.items : [];
  const codeOf = (item) => String(item?.code ?? item?.codigo ?? '').trim();
  const isDelivery = (item) => Boolean(isDeliveryCode(codeOf(item))) || item?.isDelivery === true;
  const couponGross = quote?.lineDiscountsIncluded === true ? 0 : Math.max(0, money(quote?.customerDiscount ?? 0));
  const bases = items.map((item) => (isDiscountableProduct(item) && !isDelivery(item) ? Math.max(0, money(item?.total)) : 0));
  const shares = allocateProductDiscount(bases, couponGross);
  let couponNet = 0;
  const lines = items.map((item, index) => {
    const gross = Math.max(0, money(item?.total));
    const net = Math.max(0, money(item?.subtotalWithoutTax));
    const shareNet = gross > 0 ? money((shares[index] * net) / gross) : 0;
    couponNet = money(couponNet + shareNet);
    return {
      netAmount: money(net - shareNet),
      service: item?.service === true,
      delivery: isDelivery(item),
    };
  });
  const { eligibleAmount, basis } = computeEligibleAmountV2(lines);
  return {
    formulaVersion: GOLD_FORMULA_VERSION,
    mapping: GOLD_ONLINE_BASIS_MAPPING,
    cotId: Number(quote?.cotId) || 0,
    eligibleAmount,
    basis: { ...basis, couponDiscount: money(couponGross), couponDiscountNet: couponNet },
    computedAt: Number(computedAt) || 0,
  };
};

// The basis the quote sync stored with the final SICAR quote, or null when the
// order has none yet (or it belongs to another quote).
export const readOnlineGoldBasis = (order = {}) => {
  const quote = order?.sicarQuote || {};
  const basis = quote.goldBasis;
  if (!basis || typeof basis !== 'object') return null;
  if (Number(basis.formulaVersion) !== GOLD_FORMULA_VERSION) return null;
  const eligibleAmount = Number(basis.eligibleAmount);
  if (!Number.isFinite(eligibleAmount) || eligibleAmount < 0) return null;
  const quoteId = Number(quote.cotId) || 0;
  if (quoteId > 0 && Number(basis.cotId) !== quoteId) return null;
  return { ...basis, eligibleAmount: money(eligibleAmount) };
};
