import { endAt, equalTo, get, limitToLast, onValue, orderByChild, query, ref, runTransaction, serverTimestamp, startAt, update } from 'firebase/database';
import { database } from '../firebase.js';
import { captureStoreOrderSource } from './storeOrderSource.js';
import { getDiscountedProductLines } from './orderProductDiscount.js';
import { boxOrderItem, linkMixedBoxLines, validateBoxCart } from './storeBoxSales.js';
import { STORE_CATALOG_PATH, resolveCatalogProductForBranch } from './storeCatalog.js';
import { requestRouteAction } from './routeSanMartinApi.js';
import { hoyISO } from '../components/Utils.js';
import { normalizeLocation } from './geo.js';
import {
  formatRouteSanMartinOrderNumber,
  getCarryoverRouteSanMartinOrders,
  getRouteSanMartinQuote,
  getRouteSanMartinSchedule,
  getRouteSanMartinShortfall,
  ROUTE_SAN_MARTIN_COUNTER_PATH,
  ROUTE_SAN_MARTIN_ORDER_PREFIX,
  isRouteSanMartinEnabled,
  ROUTE_SAN_MARTIN_PAUSED_MESSAGE,
} from './routeSanMartin.js';
import { buildStoreRewardRedemptionTextLines, normalizeStoreRewardRedemption } from './storeRewards.js';
import {
  buildFirstOrderRewardTextLines,
  normalizeFirstOrderRewardSnapshot,
} from './storeIncentiveCore.js';
import {
  buildStoreWelcomeCouponReservationState,
  isStoreWelcomeCouponCoupon,
} from './storeWelcomeCoupon.js';
import {
  buildOriginalOrderRecord,
  ORDER_ORIGINALS_PATH,
} from './orderArchive.js';
import { BAC_ONLINE_PAYMENT, BAC_PAYMENT_HOLD, isBacOnlinePayment, isBacPaymentHeld } from './bacPaymentCore.js';

export const ORDER_LIMIT_PER_DAY = 10000;
export const MANUAL_CHANNEL = 'manual';
export const STORE_CHANNEL = 'tienda_virtual';
export const STORE_ORDER_RETENTION_DAYS = 3;
export const SICAR_QUOTE_QUEUE_PATH = 'sicarQuoteQueue';
export const ORDER_FULFILLMENT_DELIVERY = 'delivery';
export const ORDER_FULFILLMENT_PICKUP = 'pickup';
export const ORDER_FULFILLMENT_ROUTE_SAN_MARTIN = 'ruta_san_martin';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const roundToHalf = (value) => Math.round(Number(value || 0) * 2) / 2;

const formatAmount = (value) => Number(value || 0).toFixed(2);
const formatDistanceAmount = (value) => Number(value || 0).toFixed(2).replace(/\.00$/, '');
const normalizeOrderDiscountBenefit = (value = {}, discount = 0) => {
  const source = String(value?.source || (Number(discount || 0) > 0 ? 'coupon' : 'none'))
    .trim()
    .toLowerCase();
  const percent = Math.min(Math.max(Number(value?.percent || 0), 0), 100);
  const amount = Math.max(0, Number(value?.amount ?? discount ?? 0));

  return {
    source,
    label: String(value?.label || (source === 'coupon' ? 'Cupon' : 'Descuento especial')).trim(),
    type: String(value?.type || (percent > 0 ? 'percent' : 'amount')).trim().toLowerCase(),
    percent,
    amount: Number(amount.toFixed(2)),
    savings: Math.max(0, Number(value?.savings ?? amount ?? 0)),
  };
};
const getOrderDiscountLabel = (benefit = {}, couponCode = '') => {
  if (benefit?.source === 'customer') {
    return `${benefit.label || 'Descuento especial'}${benefit.percent > 0 ? ` ${benefit.percent}%` : ''}`;
  }
  if (couponCode) {
    return `Cupon ${couponCode}`;
  }
  return benefit?.label || 'Descuento';
};
const getOrderDeliveryOriginalFee = (source = {}) =>
  Math.max(
    0,
    Number(source?.deliveryFeeOriginal ?? source?.originalDeliveryFee ?? source?.deliveryFee ?? 0)
  );
const hasFreeDeliveryApplied = (source = {}) =>
  Boolean(source?.deliveryFree) && getOrderDeliveryOriginalFee(source) > 0;

const removeTextAccents = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const normalizePaymentMethodLabel = (value = '') => {
  const normalized = removeTextAccents(value || '');

  // Before "tarjeta": a BAC online card is not paid with the POS on delivery.
  if (isBacOnlinePayment(value)) {
    return BAC_ONLINE_PAYMENT;
  }

  if (normalized.includes('efectivo')) {
    return 'EFECTIVO';
  }

  if (normalized.includes('pos') || normalized.includes('tarjeta')) {
    return 'POS / TARJETA';
  }

  if (normalized.includes('link')) {
    return 'LINK DE PAGO';
  }

  if (normalized.includes('transfer')) {
    return 'TRANSFERENCIA';
  }

  return String(value || '').trim().toUpperCase() || 'METODO DE PAGO';
};

const normalizeOrderStatus = (status) => removeTextAccents(status || 'Pendiente');

export const normalizeOrderFulfillmentType = (value = '') => {
  const normalized = removeTextAccents(value || '');

  if (normalized === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN || normalized.includes('ruta san martin')) {
    return ORDER_FULFILLMENT_ROUTE_SAN_MARTIN;
  }

  if (
    normalized.includes('pickup') ||
    normalized.includes('retiro') ||
    normalized.includes('recoger')
  ) {
    return ORDER_FULFILLMENT_PICKUP;
  }

  return ORDER_FULFILLMENT_DELIVERY;
};

export const isPickupOrder = (order = {}) =>
  normalizeOrderFulfillmentType(
    order?.fulfillmentType || order?.fulfillmentLabel || order?.tipoEntrega || ''
  ) === ORDER_FULFILLMENT_PICKUP;

const isFinalStoreStatus = (status) => {
  const normalizedStatus = normalizeOrderStatus(status);
  return (
    normalizedStatus.includes('entregado') ||
    normalizedStatus.includes('cancel') ||
    normalizedStatus.includes('anulad')
  );
};

const getFinishedOrderTimestamp = (order = {}) =>
  Number(
    order.timestampFinalizado ||
      order.timestampEntregadoMs ||
      order.timestampCanceladoMs ||
      order.timestampAnuladoMs ||
      order.timestamp ||
      0
  );

export const isExpiredFinalStoreOrder = (order = {}, now = Date.now(), retentionDays = STORE_ORDER_RETENTION_DAYS) => {
  if (order.canal !== STORE_CHANNEL || !isFinalStoreStatus(order.estado)) {
    return false;
  }

  const finishedAt = getFinishedOrderTimestamp(order);
  if (!finishedAt) {
    return false;
  }

  return now - finishedAt >= retentionDays * DAY_IN_MS;
};

export async function cleanupExpiredStoreOrders(retentionDays = STORE_ORDER_RETENTION_DAYS) {
  const snapshot = await get(ref(database, 'orders'));
  const data = snapshot.val() || {};
  const now = Date.now();
  const updates = {};

  Object.entries(data).forEach(([key, order]) => {
    if (isExpiredFinalStoreOrder(order, now, retentionDays)) {
      updates[`orders/${key}`] = null;
    }
  });

  if (Object.keys(updates).length === 0) {
    return 0;
  }

  await update(ref(database), updates);
  return Object.keys(updates).length;
}

const buildTimeLabel = () =>
  new Date().toLocaleTimeString('es-NI', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const ORDER_BRANCH_PREFIXES = Object.freeze({
  granada: 'GR',
  nindiri: 'NI',
  masaya: 'MY',
});

export const getOrderBranchPrefix = (branchId = 'granada') => {
  const cleanBranchId = String(branchId || 'granada').trim().toLowerCase() || 'granada';
  return ORDER_BRANCH_PREFIXES[cleanBranchId] || cleanBranchId.slice(0, 2).toUpperCase() || 'GR';
};

export const formatOrderNumber = (value, branchId = '') => {
  const order = value && typeof value === 'object' ? value : null;
  const explicitNumber = String(order?.orderNumber || order?.displayId || '').trim().toUpperCase();
  if (explicitNumber) {
    return explicitNumber;
  }

  const numericValue = Number(order?.id ?? value ?? 0);
  const resolvedBranchId = String(
    order?.storeBranchId || order?.storeBranchCode || branchId || 'granada'
  ).trim().toLowerCase();
  return `${getOrderBranchPrefix(resolvedBranchId)}-${String(numericValue || 0).padStart(3, '0')}`;
};

export const getOrderCounterPath = (date, branchId = 'granada') => {
  const cleanDate = String(date || '').trim();
  const cleanBranchId = String(branchId || 'granada').trim().toLowerCase() || 'granada';
  return cleanBranchId === 'granada'
    ? `orderCounters/${cleanDate}`
    : `orderCounters/${cleanDate}-${cleanBranchId}`;
};

export const subscribeOrderCounter = (date, branchId, onData, onError) => {
  const cleanBranchId = String(branchId || 'granada').trim().toLowerCase() || 'granada';
  return onValue(
    ref(database, getOrderCounterPath(date, cleanBranchId)),
    (snapshot) => {
      onData(Number(snapshot.val() || 0));
    },
    onError
  );
};

export const formatWeight = (value) => {
  const numeric = Number(value || 0);
  if (Number.isNaN(numeric) || numeric <= 0) {
    return '0';
  }

  return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(1).replace(/\.0$/, '');
};

const normalizeItemSpecialPromotion = (value = null) => {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const id = String(value.id || '').trim();
  const title = String(value.title || '').trim();
  const discountPct = Math.max(0, Number(value.discountPct || 0));

  if (!id && !title && discountPct <= 0) {
    return null;
  }

  return {
    id,
    title,
    discountPct: Number(discountPct.toFixed(2)),
  };
};

const normalizeStoreItems = (items = []) =>
  linkMixedBoxLines(items
    .flatMap(boxOrderItem)
    .map((item) => {
      const cantidad = roundToHalf(item.cantidad ?? item.quantity ?? 0);
      const precioUnitario = Number(item.precioUnitario ?? item.price ?? 0);
      const precioUnitarioOriginal = Number(
        item.precioUnitarioOriginal ?? item.originalUnitPrice ?? precioUnitario
      );
      const promocionEspecial = normalizeItemSpecialPromotion(
        item.promocionEspecial ?? item.specialPromotion ?? null
      );
      const subtotal = Number((cantidad * precioUnitario).toFixed(2));

      return {
        codigo: String(item.codigo ?? item.code ?? '').trim(),
        nombre: String(item.nombre ?? item.name ?? '').trim(),
        descripcion: String(item.descripcion ?? item.description ?? '').trim(),
        unidad: String(item.unidad ?? item.unit ?? 'lb').trim() || 'lb',
        cantidad,
        precioUnitario,
        precioUnitarioOriginal: Number(precioUnitarioOriginal.toFixed(2)),
        precioFijo:
          item.precioFijo === true || item.priceLocked === true || Boolean(promocionEspecial),
        promocionEspecial,
        subtotal,
        ...(item.ventaPorCaja ? { ventaPorCaja: item.ventaPorCaja } : {}),
      };
    })
    .filter((item) => item.codigo && item.nombre && item.cantidad > 0 && item.precioUnitario > 0));

export const buildStoreOrderText = (items = [], notes = '', summary = {}) => {
  const normalizedItems = normalizeStoreItems(items);
  const pricedItems = getDiscountedProductLines(normalizedItems, summary.discount);
  const totalLabel = String(summary.totalLabel || 'Total aproximado de pedido').trim();
  const subtotalLabel = String(summary.subtotalLabel || 'Subtotal estimado').trim();
  const lines = [];

  pricedItems.forEach((item) => {
    lines.push(
      `- ${formatWeight(item.cantidad)} ${item.unidad} ${item.nombre} [${item.codigo}] | C$${formatAmount(item.subtotalConDescuento)}${item.descuentoProducto > 0 ? ` | C$${formatAmount(item.precioUnitarioConDescuento)}/${item.unidad} con descuento` : ''}`
    );

    if (item.descripcion) {
      lines.push(`  Descripcion: ${item.descripcion}`);
    }
  });

  const cleanNotes = String(notes || '').trim();
  const rewardLines = buildStoreRewardRedemptionTextLines(summary.rewardRedemption);
  const firstOrderRewardLines = buildFirstOrderRewardTextLines(summary.firstOrderReward);

  if (rewardLines.length > 0) {
    lines.push('');
    lines.push(...rewardLines);
  }

  if (firstOrderRewardLines.length > 0) {
    lines.push('');
    lines.push(...firstOrderRewardLines);
  }

  if (cleanNotes) {
    lines.push('');
    lines.push(`Observaciones: ${cleanNotes}`);
  }

  const subtotal = normalizedItems.reduce((sum, item) => sum + item.subtotal, 0);
  const discount = Number(summary.discount || 0);
  const discountBenefit = normalizeOrderDiscountBenefit(summary.discountBenefit, discount);
  const total = Number(summary.total ?? Math.max(subtotal - discount, 0));
  const deliveryFee = Math.max(0, Number(summary.deliveryFee || 0));
  const deliveryFree = hasFreeDeliveryApplied(summary);

  if (subtotal > 0) {
    lines.push('');
    lines.push(`${subtotalLabel}: C$${formatAmount(subtotal)}`);
    if (discount > 0) {
      const discountLabel = getOrderDiscountLabel(discountBenefit, summary.couponCode);
      lines.push(`${discountLabel}: -C$${formatAmount(discount)}`);
    }
    if (deliveryFree) {
      lines.push('Servicio a domicilio: DELIVERY GRATIS');
    } else if (deliveryFee > 0) {
      lines.push(`Servicio a domicilio: C$${formatAmount(deliveryFee)}`);
    }
    lines.push(`${totalLabel}: C$${formatAmount(total)}`);
  }

  return lines.join('\n').trim();
};

export const buildStoreKitchenOrderText = (items = [], summary = {}) => {
  const normalizedItems = normalizeStoreItems(items);
  const totalLabel = String(summary.totalLabel || 'Total aproximado de pedido').trim();
  const subtotalLabel = String(summary.subtotalLabel || 'Subtotal estimado').trim();
  const observations = String(summary.observaciones || summary.notes || '').trim();
  const subtotal = Number(
    summary.subtotal ?? normalizedItems.reduce((sum, item) => sum + item.subtotal, 0)
  );
  const total = Number(summary.total ?? subtotal);
  const deliveryFee = Math.max(0, Number(summary.deliveryFee || 0));
  const deliveryDistanceKm = Math.max(0, Number(summary.deliveryDistanceKm || 0));
  const deliveryFree = hasFreeDeliveryApplied(summary);
  const discount = Math.max(0, Number(summary.discount || summary.couponDiscount || 0));
  const pricedItems = getDiscountedProductLines(normalizedItems, discount);
  const discountBenefit = normalizeOrderDiscountBenefit(summary.discountBenefit, discount);
  const paymentMethodLabel = normalizePaymentMethodLabel(summary.paymentMethod || summary.metodoPago);
  const lines = [];

  if (normalizeOrderFulfillmentType(summary.fulfillmentType) === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN) {
    lines.push(`RUTA SAN MARTIN - Entrega ${summary.scheduledDeliveryDate} ${summary.scheduledWindowLabel}`.trim());
    lines.push('');
  }

  if (discount > 0) {
    const discountLabel = getOrderDiscountLabel(discountBenefit, summary.couponCode);
    lines.push(`APLICA ${discountLabel.toUpperCase()}: -C$${formatAmount(discount)}`);
    lines.push('');
  }

  lines.push(
    ...pricedItems.map((item) => `- ${formatWeight(item.cantidad)} ${item.unidad} ${item.nombre}${item.ventaPorCaja ? ` (${item.ventaPorCaja.boxes} cajas${item.ventaPorCaja.type === 'mixed' ? ' mixtas' : ''} de ${item.ventaPorCaja.poundsPerBox} lb${item.ventaPorCaja.type === 'mixed' ? `; ${item.ventaPorCaja.poundsPerComponent} lb de este corte por caja` : ''})` : ''}${item.descuentoProducto > 0 ? ` | C$${formatAmount(item.precioUnitarioConDescuento)}/${item.unidad} con descuento | C$${formatAmount(item.subtotalConDescuento)}` : ''}`.trim())
  );
  const rewardLines = buildStoreRewardRedemptionTextLines(summary.rewardRedemption);
  const firstOrderRewardLines = buildFirstOrderRewardTextLines(summary.firstOrderReward);

  if (rewardLines.length > 0) {
    lines.push('');
    lines.push(...rewardLines);
  }

  if (firstOrderRewardLines.length > 0) {
    lines.push('');
    lines.push(...firstOrderRewardLines);
  }

  if (subtotal > 0) {
    lines.push('');
    lines.push(`${subtotalLabel}: C$${formatAmount(subtotal)}`);
    if (normalizeOrderFulfillmentType(summary.fulfillmentType) === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN) {
      lines.push('Servicio a domicilio: GRATIS - Ruta San Martin');
    } else if (deliveryFree) {
      lines.push('Servicio a domicilio: DELIVERY GRATIS');
    } else if (deliveryFee > 0) {
      const deliveryLabel = deliveryDistanceKm > 0
        ? `Servicio a domicilio (${formatDistanceAmount(deliveryDistanceKm)} km)`
        : 'Servicio a domicilio';
      lines.push(`${deliveryLabel}: C$${formatAmount(deliveryFee)}`);
    }
    if (discount > 0) {
      lines.push(`${getOrderDiscountLabel(discountBenefit, summary.couponCode)}: -C$${formatAmount(discount)}`);
      lines.push(`Metodo de pago: ${paymentMethodLabel}`);
    }
    lines.push(`${totalLabel}: C$${formatAmount(total)}`);
  }

  if (observations) {
    lines.push('');
    lines.push('Notas del cliente:');
    lines.push(observations);
  }

  return lines.join('\n').trim();
};

const buildOrderKey = (date, orderNumber) => `${date}-${String(orderNumber || '').trim()}`;

const mapOrdersSnapshot = (snapshot) =>
  Object.entries(snapshot.val() || {}).map(([firebaseKey, value]) => ({
    firebaseKey,
    ...value,
  }));

// Staff screens (Comanda, Cocina, Ruta): an order waiting for the BAC card, or
// cancelled because it was never paid, is not for the store to prepare.
const mapStaffOrdersSnapshot = (snapshot) =>
  mapOrdersSnapshot(snapshot).filter((order) => !isBacPaymentHeld(order));

export const sortOrdersByDateAndNumber = (orders = []) =>
  [...orders].sort((left, right) => {
    const dateDiff = String(right.fecha || '').localeCompare(String(left.fecha || ''));
    if (dateDiff !== 0) {
      return dateDiff;
    }

    return Number(right.id || 0) - Number(left.id || 0);
  });

export const subscribeOrdersForDate = (date, onData, onError) =>
  onValue(
    query(ref(database, 'orders'), orderByChild('fecha'), equalTo(String(date || '').trim())),
    (snapshot) => {
      onData(sortOrdersByDateAndNumber(mapStaffOrdersSnapshot(snapshot)));
    },
    onError
  );

export const subscribeRouteSanMartinCarryover = (todayKey, onData, onError) =>
  onValue(
    query(ref(database, 'orders'), orderByChild('fecha'), endAt(String(todayKey || '').trim())),
    (snapshot) => {
      onData(sortOrdersByDateAndNumber(getCarryoverRouteSanMartinOrders(mapStaffOrdersSnapshot(snapshot), todayKey)));
    },
    onError
  );

export const subscribeOrdersForBranch = (branchId, onData, onError, date = '') => {
  const cleanBranchId = String(branchId || '').trim().toLowerCase();
  const cleanDate = String(date || '').trim();
  if (!cleanBranchId) {
    onData([]);
    return () => {};
  }

  return onValue(
    query(ref(database, 'orders'), orderByChild('storeBranchId'), equalTo(cleanBranchId)),
    (snapshot) => {
      const orders = sortOrdersByDateAndNumber(mapStaffOrdersSnapshot(snapshot));
      onData(cleanDate ? orders.filter((order) => String(order.fecha || '') === cleanDate) : orders);
    },
    onError
  );
};

export const subscribeOrdersForStoreUser = (userKey, onData, onError, limit = 10) => {
  const cleanUserKey = String(userKey || '').trim();
  const limitNumber = Number(limit || 0);

  if (!cleanUserKey) {
    onData([]);
    return () => {};
  }

  const baseQuery = query(
    ref(database, 'orders'),
    orderByChild('storeUserKey'),
    equalTo(cleanUserKey)
  );

  return onValue(
    limitNumber > 0 ? query(baseQuery, limitToLast(Math.max(1, limitNumber))) : baseQuery,
    (snapshot) => {
      const orders = mapOrdersSnapshot(snapshot).sort((left, right) => Number(right.timestamp || 0) - Number(left.timestamp || 0));
      onData(orders);
    },
    onError
  );
};

export const subscribeOrdersForDriverCode = (driverCode, onData, onError) => {
  const cleanDriverCode = String(driverCode || '').trim();

  if (!cleanDriverCode) {
    onData([]);
    return () => {};
  }

  return onValue(
    query(ref(database, 'orders'), orderByChild('repartidorCodigo'), equalTo(cleanDriverCode)),
    (snapshot) => {
      onData(sortOrdersByDateAndNumber(mapOrdersSnapshot(snapshot)));
    },
    onError
  );
};

export async function fetchOrdersByDateRange(dateFrom, dateTo) {
  const startDate = String(dateFrom || '').trim();
  const endDate = String(dateTo || '').trim();

  const snapshot = await get(
    query(
      ref(database, 'orders'),
      orderByChild('fecha'),
      startAt(startDate || ''),
      endAt(endDate || '\uf8ff')
    )
  );

  return sortOrdersByDateAndNumber(mapOrdersSnapshot(snapshot));
}

const createLimitError = () => {
  const error = new Error('Se alcanzo el limite diario de pedidos');
  error.code = 'ORDER_LIMIT_REACHED';
  return error;
};

export async function createOrder(payload, options = {}) {
  const channel = options.channel || MANUAL_CHANNEL;
  const fecha = payload.fecha || hoyISO();
  const createdAt = Date.now();
  const fulfillmentType = normalizeOrderFulfillmentType(payload.fulfillmentType || payload.tipoEntrega);
  const pickupOrder = fulfillmentType === ORDER_FULFILLMENT_PICKUP;
  const routeSanMartinOrder = fulfillmentType === ORDER_FULFILLMENT_ROUTE_SAN_MARTIN;
  const storeBranchId = String(payload.storeBranchId || 'granada').trim().toLowerCase();
  const storeBranchCode = String(payload.storeBranchCode || storeBranchId).trim().toLowerCase();
  const storeBranchName = String(
    payload.storeBranchName || 'Carnes San Martin Granada'
  ).trim();
  const storeBranchAddress = String(payload.storeBranchAddress || '').trim();
  const storeBranchLocation = normalizeLocation(payload.storeBranchLocation);
  // Check live configuration before reserving an RS number, not the caller's snapshot.
  const routeBranch = routeSanMartinOrder
    ? { ...(await get(ref(database, `storeBranches/${storeBranchId}`))).val(), id: storeBranchId }
    : null;
  if (routeSanMartinOrder && !isRouteSanMartinEnabled(routeBranch)) {
    throw Object.assign(new Error(ROUTE_SAN_MARTIN_PAUSED_MESSAGE), { code: 'ROUTE_SAN_MARTIN_PAUSED' });
  }
  const routeQuote = routeSanMartinOrder
    ? getRouteSanMartinQuote({
        branch: routeBranch,
        destination: payload.ubicacion,
      })
    : null;
  if (routeSanMartinOrder && !routeQuote.available) {
    throw new Error('La direccion no tiene cobertura de Ruta San Martin.');
  }
  const routeSchedule = routeSanMartinOrder
    ? getRouteSanMartinSchedule(new Date(createdAt), String(payload.routeSlotId || ''), { branch: routeBranch, destination: payload.ubicacion })
    : null;
  if (routeSanMartinOrder && (!payload.routeSlotId || !routeSchedule?.slotId)) {
    throw new Error('Selecciona una franja disponible para Ruta San Martin.');
  }
  if ((payload.items || []).some(item => item.boxSale)) {
    const snapshot = await get(query(ref(database, STORE_CATALOG_PATH), orderByChild('active'), equalTo(true)));
    const liveCatalog = Object.values(snapshot.val() || {}).map(product => resolveCatalogProductForBranch(product, storeBranchId));
    validateBoxCart(payload.items, liveCatalog);
  }
  const normalizedItems = normalizeStoreItems(payload.items || []);
  const subtotal =
    normalizedItems.length > 0
      ? Number(normalizedItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2))
      : Number(payload.total || 0) || null;
  const couponDiscount = Math.max(
    0,
    Math.min(Number(payload.descuentoCupon || 0), Number(subtotal || 0))
  );
  if (routeSanMartinOrder && (
    normalizedItems.length === 0 || getRouteSanMartinShortfall(Number(subtotal || 0) - couponDiscount) > 0
  )) {
    throw new Error('Ruta San Martin requiere un minimo de C$1,000 en productos despues de descuentos.');
  }
  const counterRef = ref(database, routeSanMartinOrder
    ? ROUTE_SAN_MARTIN_COUNTER_PATH
    : getOrderCounterPath(fecha, storeBranchId));

  const transactionResult = await runTransaction(counterRef, (currentValue) => {
    const lastNumber = Number(currentValue || 0);
    const limit = routeSanMartinOrder ? Number.MAX_SAFE_INTEGER : ORDER_LIMIT_PER_DAY;
    if (!Number.isSafeInteger(lastNumber) || lastNumber < 0 || lastNumber >= limit) {
      return;
    }

    return lastNumber + 1;
  });

  if (!transactionResult.committed) {
    throw routeSanMartinOrder
      ? new Error('No se pudo asignar un numero de Ruta San Martin.')
      : createLimitError();
  }

  const id = Number(transactionResult.snapshot.val());
  if (!Number.isSafeInteger(id) || id < 1 || (!routeSanMartinOrder && id > ORDER_LIMIT_PER_DAY)) {
    throw routeSanMartinOrder
      ? new Error('No se pudo asignar un numero de Ruta San Martin.')
      : createLimitError();
  }

  const orderPrefix = routeSanMartinOrder ? ROUTE_SAN_MARTIN_ORDER_PREFIX : getOrderBranchPrefix(storeBranchId);
  const orderNumber = routeSanMartinOrder
    ? formatRouteSanMartinOrderNumber(id)
    : formatOrderNumber(id, storeBranchId);
  const shouldQueueSicarQuote =
    channel === STORE_CHANNEL || (channel === MANUAL_CHANNEL && normalizedItems.length > 0);
  // A BAC card order waits for the card: the server sends it to the kitchen
  // and queues the SICAR quote once the bank authorizes it (bacPaymentCore.js).
  const waitsForCard = channel === STORE_CHANNEL && isBacOnlinePayment(payload.metodoPago);
  const deliveryFee = pickupOrder || routeSanMartinOrder ? 0 : Math.max(0, Number(payload.deliveryFee || 0));
  const deliveryFeeOriginal = pickupOrder || routeSanMartinOrder
    ? 0
    : Math.max(0, Number(payload.deliveryFeeOriginal ?? payload.deliveryFee ?? 0));
  const deliveryFeeBase = pickupOrder || routeSanMartinOrder ? 0 : Math.max(0, Number(payload.deliveryFeeBase || 0));
  const deliveryFeeTax = pickupOrder || routeSanMartinOrder ? 0 : Math.max(0, Number(payload.deliveryFeeTax || 0));
  const deliveryFeeBaseOriginal = pickupOrder || routeSanMartinOrder
    ? 0
    : Math.max(0, Number(payload.deliveryFeeBaseOriginal ?? payload.deliveryFeeBase ?? 0));
  const deliveryFeeTaxOriginal = pickupOrder || routeSanMartinOrder
    ? 0
    : Math.max(0, Number(payload.deliveryFeeTaxOriginal ?? payload.deliveryFeeTax ?? 0));
  const deliveryFree = !pickupOrder && (routeSanMartinOrder || (payload.deliveryFree === true && deliveryFeeOriginal > 0));
  const deliveryDistanceKm = pickupOrder ? 0 : routeSanMartinOrder ? routeQuote.distanceKm : Math.max(0, Number(payload.deliveryDistanceKm || 0));
  const coverageRadiusKm = pickupOrder ? 0 : routeSanMartinOrder ? routeQuote.coverageRadiusKm : Math.max(0, Number(payload.coverageRadiusKm || 0));
  const scheduledDeliveryDate = routeSchedule?.deliveryDate || '';
  const scheduledEarliestAt = routeSchedule?.earliestAt || 0;
  const deliveryManualWithoutPin =
    !pickupOrder &&
    (payload.deliveryManualWithoutPin === true || payload.deliveryMode === 'manual_without_pin');
  const total =
    normalizedItems.length > 0
      ? Number(Math.max(Number(subtotal || 0) - couponDiscount + deliveryFee, 0).toFixed(2))
      : Number(payload.total || 0) || null;
  const coupon = payload.cupon && payload.cupon.code
    ? {
        code: String(payload.cupon.code || '').trim().toUpperCase(),
        title: String(payload.cupon.title || '').trim(),
        type: String(payload.cupon.type || '').trim(),
        value: Number(payload.cupon.value || 0),
        minimum: Math.max(0, Number(payload.cupon.minimum || 0)),
        maxUsesPerUser: Math.max(0, Math.trunc(Number(payload.cupon.maxUsesPerUser || 0))),
        assignedUserKey: String(payload.cupon.assignedUserKey || '').trim(),
        campaignId: String(payload.cupon.campaignId || '').trim(),
        autoApply: payload.cupon.autoApply === true,
        personal: payload.cupon.personal === true,
        welcomeCoupon: payload.cupon.welcomeCoupon === true,
        expiresAt: Math.max(0, Number(payload.cupon.expiresAt || 0)),
      }
    : null;
  const discountBenefit = normalizeOrderDiscountBenefit(payload.discountBenefit, couponDiscount);

  const normalizedFirstOrderReward = normalizeFirstOrderRewardSnapshot(payload.firstOrderReward);
  const rawPedidoTexto = String(payload.pedido || '').trim();
  const generatedKitchenPedidoTexto = buildStoreKitchenOrderText(normalizedItems, {
    couponCode: coupon?.code,
    subtotal,
    discount: couponDiscount,
    discountBenefit,
    deliveryFee,
    deliveryFeeOriginal,
    deliveryFree,
    deliveryDistanceKm,
    total,
    fulfillmentType,
    scheduledDeliveryDate,
    scheduledWindowLabel: routeSchedule?.windowLabel || '',
    metodoPago: payload.metodoPago,
    observaciones: payload.observaciones,
    rewardRedemption: payload.rewardRedemption,
    firstOrderReward: normalizedFirstOrderReward,
  });
  const pedidoTexto =
    normalizedItems.length > 0
      ? generatedKitchenPedidoTexto || rawPedidoTexto
      : rawPedidoTexto || generatedKitchenPedidoTexto;

  const normalizedRewardRedemption = normalizeStoreRewardRedemption(payload.rewardRedemption);

  const orderRecord = {
    cliente: String(payload.cliente || '').trim() || 'Cliente sin nombre',
    clienteCodigo:
      String(payload.clienteCodigo || '').trim() || (channel === STORE_CHANNEL ? 'TIENDA VIRTUAL' : '-'),
    clienteFirebaseKey: String(payload.clienteFirebaseKey || '').trim(),
    storeUserKey: String(payload.storeUserKey || '').trim(),
    direccion: pickupOrder
      ? `Pickup en ${storeBranchName}${storeBranchAddress ? ` | ${storeBranchAddress}` : ''}`
      : String(payload.direccion || '').trim() || '-',
    telefono: String(payload.telefono || '').trim(),
    referencia: pickupOrder ? '' : String(payload.referencia || '').trim(),
    ubicacion: pickupOrder ? null : normalizeLocation(payload.ubicacion || payload.location),
    pedido: pedidoTexto,
    observaciones: String(payload.observaciones || '').trim(),
    items: normalizedItems,
    manualNoteOnly:
      channel === MANUAL_CHANNEL && normalizedItems.length === 0 && Boolean(pedidoTexto),
    subtotalEstimado: subtotal,
    descuentoCupon: couponDiscount,
    deliveryFee,
    deliveryFeeOriginal,
    deliveryFeeBase,
    deliveryFeeTax,
    deliveryFeeBaseOriginal,
    deliveryFeeTaxOriginal,
    deliveryFree,
    deliveryPromotionLabel: deliveryFree ? String(payload.deliveryPromotionLabel || 'DELIVERY GRATIS').trim() : '',
    deliveryPromotionType: deliveryFree ? String(payload.deliveryPromotionType || 'free_delivery_day').trim() : '',
    deliveryPromotionDate: deliveryFree ? String(payload.deliveryPromotionDate || fecha).trim() : '',
    deliveryDistanceKm,
    coverageRadiusKm,
    deliveryFeeBracket: String(payload.deliveryFeeBracket || '').trim(),
    cupon: coupon,
    discountBenefit,
    rewardRedemption: normalizedRewardRedemption,
    firstOrderReward: normalizedFirstOrderReward,
    total,
    totalAproximado: shouldQueueSicarQuote,
    estado: 'Pendiente',
    metodoPago: waitsForCard ? BAC_ONLINE_PAYMENT : String(payload.metodoPago || 'Efectivo').trim() || 'Efectivo',
    cambioPara: String(payload.cambioPara || '').trim(),
    fecha,
    id,
    orderNumber,
    orderPrefix,
    canal: channel,
    canalLabel: channel === STORE_CHANNEL ? 'Tienda Virtual' : 'Ingreso Manual',
    ...captureStoreOrderSource(channel),
    deliveryMode: pickupOrder
      ? 'pickup'
      : deliveryManualWithoutPin
        ? 'manual_without_pin'
        : String(payload.deliveryMode || 'perfil').trim() || 'perfil',
    deliveryManualWithoutPin,
    deliveryFeePending: deliveryManualWithoutPin && payload.deliveryFeePending !== false,
    fulfillmentType,
    fulfillmentLabel: pickupOrder ? 'Pickup' : routeSanMartinOrder ? 'Ruta San Martin' : 'Delivery',
    ...(routeSanMartinOrder ? { scheduledDeliveryDate, scheduledEarliestAt } : {}),
    ...(routeSanMartinOrder ? {
      routeSlotId: routeSchedule.slotId,
      scheduledWindowEndAt: routeSchedule.windowEndAt,
      scheduledWindowLabel: routeSchedule.windowLabel,
    } : {}),
    storeTenantId: String(payload.storeTenantId || 'sanmartinsr').trim(),
    storeBranchId,
    storeBranchCode,
    storeBranchName,
    storeBranchShortName: String(payload.storeBranchShortName || '').trim(),
    storeBranchCity: String(payload.storeBranchCity || '').trim(),
    storeBranchAddress,
    storeBranchPhone: String(payload.storeBranchPhone || '').replace(/\D/g, ''),
    storeBranchWhatsapp: String(payload.storeBranchWhatsapp || '').replace(/\D/g, ''),
    storeBranchLocation,
    timestampIngreso: buildTimeLabel(),
    timestampIngresoMs: createdAt,
    justAdded: true,
    timestamp: createdAt,
    ...(waitsForCard ? { paymentHold: BAC_PAYMENT_HOLD } : {}),
  };

  if (shouldQueueSicarQuote) {
    orderRecord.sicarQuote = {
      status: 'pending',
      appOrderNumber: id,
      appOrderCode: orderNumber,
      orderDate: fecha,
      orderNumber: id,
      queuedAt: new Date(createdAt).toISOString(),
      storeBranchId,
      storeBranchCode,
      storeBranchName,
    };
  }

  if (channel === STORE_CHANNEL) {
    orderRecord.rewardPoints = {
      status: 'pending',
      estimatedPoints: Number(payload.estimatedRewardPoints || 0),
      updatedAt: new Date(createdAt).toISOString(),
    };
  }

  const orderKey = buildOrderKey(fecha, orderNumber);
  if (routeSanMartinOrder) {
    const { authorization } = await requestRouteAction('authorize', {
      orderKey, branchId: storeBranchId, location: orderRecord.ubicacion,
      slotId: routeSchedule.slotId, eligibleSubtotal: Number(subtotal || 0) - couponDiscount,
    });
    orderRecord.routeZoneId = authorization.zoneId;
    orderRecord.routeZoneName = authorization.zoneName;
    orderRecord.routeConfigRevision = authorization.revision;
  }
  const updates = {
    // The 30 minutes to pay count from the server's clock, not the phone's.
    [`orders/${orderKey}`]: waitsForCard ? { ...orderRecord, paymentHoldSince: serverTimestamp() } : orderRecord,
    [`${ORDER_ORIGINALS_PATH}/${fecha}/${orderKey}`]: buildOriginalOrderRecord(
      orderKey,
      orderRecord,
      createdAt
    ),
  };

  const storeUserKey = String(payload.storeUserKey || '').trim();
  const welcomeCouponReservation =
    channel === STORE_CHANNEL &&
    storeUserKey &&
    isStoreWelcomeCouponCoupon(coupon)
      ? buildStoreWelcomeCouponReservationState({
          welcomeCoupon:
            payload.welcomeCouponRecord || {
              assignedUserKey: storeUserKey,
              claimedAt: createdAt,
              amount: Number(coupon?.value || 0),
              minimumPurchase: Number(coupon?.minimum || 0),
              coupon,
            },
          orderKey,
          reservedAt: createdAt,
        })
      : null;

  if (welcomeCouponReservation) {
    updates[`storeUsers/${storeUserKey}/welcomeCoupon`] = welcomeCouponReservation;
  }

  if (shouldQueueSicarQuote && !waitsForCard) {
    updates[`${SICAR_QUOTE_QUEUE_PATH}/${orderKey}`] = {
      orderKey,
      fecha,
      id,
      orderNumber,
      orderPrefix,
      canal: channel,
      status: 'pending',
      requestedAt: createdAt,
      requestedAtIso: new Date(createdAt).toISOString(),
      attempts: 0,
      appOrderNumber: id,
      appOrderCode: orderNumber,
      storeBranchId,
      storeBranchCode,
      storeBranchName,
    };
  }

  await update(ref(database), updates);

  return {
    firebaseKey: orderKey,
    ...orderRecord,
    ...(waitsForCard ? { paymentHoldSince: createdAt } : {}),
  };
}
