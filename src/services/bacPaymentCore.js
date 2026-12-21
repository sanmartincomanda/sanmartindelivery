// BAC card payments (Powertranz): the rules the store and the server share.
// Pure module, no Firebase: netlify/functions/_shared/bacPayments.mjs imports it
// too, so the reserve the customer sees is the one the server asks the bank for.
//
// An order paid with BAC is created on hold (`paymentHold: 'bac'`): the kitchen
// does not see it, SICAR does not quote it and the store asks for the card.
// When the bank authorizes the card, or the customer switches to another
// payment method, the server lifts the hold. If neither happens within
// BAC_ORDER_WINDOW_MINUTES the server cancels the order and closes the hold
// (`'bac_closed'`), which keeps it out of the kitchen for good.

export const BAC_ONLINE_PAYMENT = 'TARJETA EN LINEA BAC';
export const BAC_PAYMENT_HOLD = 'bac';
export const BAC_PAYMENT_HOLD_CLOSED = 'bac_closed';
export const BAC_ORDER_WINDOW_MINUTES = 30;
export const BAC_DEFAULT_MARGIN_PERCENT = 10;
export const BAC_DEFAULT_MAX_SCHEDULE_DAYS = 3;

// What the customer can switch to while the card is not authorized. These are
// the values the store saves in `metodoPago` for each choice.
export const BAC_SWITCH_METHODS = Object.freeze(['TARJETA', 'LINK DE PAGO', 'EFECTIVO']);

const WEIGHT_UNITS = new Set([
  'lb', 'lbs', 'libra', 'libras', 'kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos',
  'oz', 'onza', 'onzas', 'g', 'gr', 'gramo', 'gramos',
]);
const DELIVERY_SERVICE_ITEM_CODES = new Set(['00171', '00172', '00247', '00248', '00249']);

const normalizeText = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

export const roundBacMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const isBacOnlinePayment = (value) => normalizeText(value).toUpperCase() === BAC_ONLINE_PAYMENT;

// Waiting for the card: the store offers to pay, the sweep looks for it.
export const isBacPaymentWaiting = (order = {}) => order?.paymentHold === BAC_PAYMENT_HOLD;

// Any hold, open or closed: staff screens leave these orders out.
export const isBacPaymentHeld = (order = {}) =>
  order?.paymentHold === BAC_PAYMENT_HOLD || order?.paymentHold === BAC_PAYMENT_HOLD_CLOSED;

// Weighed products carry the margin. Delivery service lines, gifts, boxes sold
// at a fixed price and products sold by unit do not.
export const isBacWeighedItem = (item = {}) => {
  const code = String(item?.codigo ?? item?.code ?? '').trim();
  const sourceType = normalizeText(item?.sourceType);
  if (DELIVERY_SERVICE_ITEM_CODES.has(code) || sourceType === 'delivery' || sourceType === 'reward') return false;
  if (item?.ventaPorCaja || item?.boxSale) return false;
  return WEIGHT_UNITS.has(normalizeText(item?.unidad ?? item?.unit));
};

const itemAmount = (item = {}) => {
  const subtotal = Number(item?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  return Number(item?.cantidad ?? item?.quantity ?? 0) * Number(item?.precioUnitario ?? item?.price ?? 0);
};

// reservedAmount = estimated total + marginPercent of the weighed products.
export const computeBacReserve = (order = {}, marginPercent = BAC_DEFAULT_MARGIN_PERCENT) => {
  const estimatedTotal = roundBacMoney(order.total);
  const items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});
  const weighedSubtotal = roundBacMoney(items.filter(isBacWeighedItem).reduce((sum, item) => sum + Math.max(0, itemAmount(item)), 0));
  const margin = Number(marginPercent);
  const marginAmount = roundBacMoney((weighedSubtotal * margin) / 100);
  return {
    estimatedTotal,
    weighedSubtotal,
    marginPercent: margin,
    marginAmount,
    reservedAmount: roundBacMoney(estimatedTotal + marginAmount),
  };
};

// When the order stops waiting for the card.
export const bacOrderDeadline = (order = {}) => {
  const since = Number(order?.paymentHoldSince || order?.timestampIngresoMs || order?.timestamp || 0);
  return since > 0 ? since + BAC_ORDER_WINDOW_MINUTES * 60_000 : 0;
};

export const bacManaguaDate = (now = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(now));

// The order's stage as the payment rules read it ("Listo" counts as prepared).
export const bacOrderStage = (estado) => {
  const stage = normalizeText(estado || 'Pendiente');
  return stage === 'listo' ? 'preparado' : stage;
};
export const isBacOrderCancelled = (order) => ['cancel', 'anulad'].some((word) => bacOrderStage(order?.estado).includes(word));

// Whether the final weighed total can be charged now. Comanda asks it to charge
// as soon as an order is ready; the server asks again before charging. The
// final total must have been saved after the card was authorized: a total the
// customer wrote when creating the order never counts.
export const bacCaptureReadiness = (payment, order, now = Date.now()) => {
  if (!payment || payment.status !== 'authorized') return { ready: false, reason: 'NOT_AUTHORIZED' };
  if (!order || isBacOrderCancelled(order)) return { ready: false, reason: 'ORDER_CANCELLED' };
  if (!['preparado', 'enviado', 'entregado'].includes(bacOrderStage(order.estado))) return { ready: false, reason: 'NOT_PREPARED' };
  if (order.totalAproximado !== false) return { ready: false, reason: 'TOTAL_NOT_FINAL' };
  const finalAt = Date.parse(String(order.totalActualizadoAt || ''));
  if (!Number.isFinite(finalAt) || finalAt <= Number(payment.authorizedAt || 0)) return { ready: false, reason: 'TOTAL_NOT_FINAL' };
  if (String(order.sicarQuote?.status || '') === 'pending') return { ready: false, reason: 'SICAR_PENDING' };
  const total = roundBacMoney(order.total);
  if (!(total > 0)) return { ready: false, reason: 'NOTHING_TO_CAPTURE' };
  if (total > Number(payment.reservedAmount) + 0.004) return { ready: false, reason: 'OVER_LIMIT', total };
  if (now > Number(payment.captureDeadline || 0)) return { ready: false, reason: 'AUTHORIZATION_EXPIRED', total };
  return { ready: true, total };
};

export const bacScheduleAllowed = (scheduledDeliveryDate, todayIso, maxScheduleDays = BAC_DEFAULT_MAX_SCHEDULE_DAYS) => {
  const match = String(scheduledDeliveryDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const today = String(todayIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !today) return true;
  const days = Math.round(
    (Date.UTC(+match[1], +match[2] - 1, +match[3]) - Date.UTC(+today[1], +today[2] - 1, +today[3])) / 86_400_000
  );
  return days <= maxScheduleDays;
};
