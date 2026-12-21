import { equalTo, get, onValue, orderByChild, query, ref, startAt, update } from 'firebase/database';
import {
  ensureAuthenticatedFirebaseSession,
  getAuthenticatedFirebaseDatabase,
  refreshAuthenticatedFirebaseSession,
} from './firebaseScriptAuth.mjs';
import { buildSicarCustomerTextFields } from './sicarCustomerFields.mjs';
import { calculateOrderProductDiscount, getDiscountedProductLines } from '../src/services/orderProductDiscount.js';
import { applySicarProductDiscount, buildCouponRepricingSql, COUPON_PRICES_FOOTER, needsCouponRepricing, resolveSicarCustomerQuote } from './sicarCouponPricing.mjs';
import { buildGoldOnlineBasis } from '../src/services/goldOnlineRewards.js';
import {
  buildStoreRewardRedemptionTextLines,
  normalizeStoreRewardRedemption,
} from '../src/services/storeRewards.js';
import {
  buildFirstOrderRewardTextLines,
  normalizeFirstOrderRewardSnapshot,
} from '../src/services/storeIncentiveCore.js';

const STORE_CHANNEL = 'tienda_virtual';
const MANUAL_CHANNEL = 'manual';
const STORE_ORDERS_PATH = 'orders';
const CLIENTS_PATH = 'clients';
const STORE_USERS_PATH = 'storeUsers';
const QUOTE_QUEUE_PATH = 'sicarQuoteQueue';
const LINKED_QUOTES_PATH = 'sicarLinkedQuotes';
const LINKED_QUOTES_REFRESH_MS = 5000;
const AUTO_SYNC_RETRY_INITIAL_MS = 5000;
const AUTO_SYNC_RETRY_MAX_MS = 300000;
const DEFAULT_CLIENT_ID = 1;
const DEFAULT_USER_ID = 1;
const DEFAULT_VENDOR_ID = 7;
const DEFAULT_CURRENCY_ID = 1;
const DEFAULT_CURRENCY_ABBR = 'NIO';
const DEFAULT_CURRENCY_EXCHANGE = 1;
const DEFAULT_ZERO_TAX_IMP_ID = 4;
const STORE_CUSTOMER_COMMENT = 'Cliente tienda virtual';

const roundMoney = (value) => Number(Number(value || 0).toFixed(2));
const roundQuantity = (value) => Number(Number(value || 0).toFixed(3));
const roundRate = (value) => Number(Number(value || 0).toFixed(6));
const truncateMoney = (value) => Math.trunc(Number(value || 0) * 100) / 100;
const formatMoney = (value) => roundMoney(value).toFixed(2);
const formatQuantity = (value) => roundQuantity(value).toFixed(3);
const formatRate = (value) => roundRate(value).toFixed(6);
const normalizeText = (value = '') =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const normalizeCode = (value = '') => String(value ?? '').trim();
const formatAppOrderCode = (order = {}) => {
  const explicitCode = String(order?.orderNumber || '').trim().toUpperCase();
  if (explicitCode) {
    return explicitCode;
  }

  const branchId = String(order?.storeBranchId || order?.storeBranchCode || 'granada').trim().toLowerCase();
  const branchPrefix = { granada: 'GR', nindiri: 'NI', masaya: 'MY' }[branchId] || branchId.slice(0, 2).toUpperCase() || 'GR';
  return `${branchPrefix}-${String(Number(order?.id || 0)).padStart(3, '0')}`;
};
const normalizeEmail = (value = '') => String(value ?? '').trim().toLowerCase();
const normalizePhone = (value = '') => String(value ?? '').replace(/[^\d+]/g, '').trim();
const isFirebasePermissionDeniedError = (error) =>
  /permission[_\s-]*denied/i.test(String(error?.message || error || '').trim());
const normalizePaymentMethodLabel = (value = '') => {
  const normalized = removeTextAccents(value || '');

  // Before "tarjeta": a BAC online card is not paid with the POS on delivery.
  if (normalized.replace(/\s+/g, ' ').trim() === 'tarjeta en linea bac') {
    return 'TARJETA EN LINEA BAC';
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
const toComparableValue = (value) => {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return String(value);
};

const formatWeightLabel = (value) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '0';
  }

  return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(1).replace(/\.0$/, '');
};

const normalizeStoreUnitLabel = (value = '') => {
  const unit = String(value || '').trim().toUpperCase();
  if (unit.includes('LB')) {
    return 'lb';
  }
  return 'unidad';
};

const formatStoreQuantityLabel = (quantity, unit) =>
  String(unit || '').trim().toLowerCase() === 'unidad'
    ? String(Number(quantity || 0))
    : formatWeightLabel(quantity);

const normalizeOrderSpecialPromotion = (value = null) => {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const id = normalizeCode(value.id || '');
  const title = normalizeText(value.title || '');
  const discountPct = roundMoney(value.discountPct || 0);

  if (!id && !title && discountPct <= 0) {
    return null;
  }

  return {
    id,
    title,
    discountPct,
  };
};

const removeTextAccents = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const normalizeOrderStatus = (status) => removeTextAccents(status || 'pendiente');

const isFinalStoreStatus = (status) => {
  const normalizedStatus = normalizeOrderStatus(status);
  return (
    normalizedStatus.includes('entregado') ||
    normalizedStatus.includes('cancel') ||
    normalizedStatus.includes('anulad')
  );
};

const formatDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getLinkedQuoteSeedStartDate = (daysBack = 90) => {
  const baseDate = new Date();
  baseDate.setHours(0, 0, 0, 0);
  baseDate.setDate(baseDate.getDate() - Math.max(1, Number(daysBack || 90)));
  return formatDateKey(baseDate);
};

const escapeSqlText = (value, sqlEscape) => `'${sqlEscape(String(value || ''))}'`;

const parseImpIds = (value = '') =>
  String(value || '')
    .split(',')
    .map((entry) => Number(String(entry || '').trim()))
    .filter((entry) => Number.isFinite(entry) && entry > 0);

const normalizeOrderItems = (items = []) =>
  (Array.isArray(items) ? items : [])
    .map((item) => ({
      code: String(item?.codigo ?? item?.code ?? '').trim(),
      name: String(item?.nombre ?? item?.name ?? '').trim(),
      description: String(item?.descripcion ?? item?.description ?? '').trim(),
      unit: String(item?.unidad ?? item?.unit ?? 'lb').trim() || 'lb',
      quantity: roundQuantity(item?.cantidad ?? item?.quantity ?? 0),
      unitPrice: roundRate(item?.precioUnitario ?? item?.price ?? 0),
      originalUnitPrice: roundMoney(
        item?.precioUnitarioOriginal ?? item?.originalUnitPrice ?? item?.precioUnitario ?? item?.price ?? 0
      ),
      fixedPrice:
        item?.precioFijo === true ||
        item?.priceLocked === true ||
        Boolean(item?.promocionEspecial?.id || item?.specialPromotion?.id),
      specialPromotion: normalizeOrderSpecialPromotion(
        item?.promocionEspecial ?? item?.specialPromotion ?? null
      ),
      subtotal: roundMoney(item?.subtotal ?? 0),
    }))
    .filter((item) => item.code && item.quantity > 0);

const isQuoteEligibleOrder = (order = {}) => {
  const channel = String(order?.canal || '').trim();
  if (channel === STORE_CHANNEL) {
    return true;
  }

  return channel === MANUAL_CHANNEL && normalizeOrderItems(order?.items).length > 0;
};

const buildCustomerVisibleOrderSignature = (source = {}) =>
  JSON.stringify({
    subtotal: roundMoney(source?.subtotalEstimado ?? source?.subtotal ?? 0).toFixed(2),
    discount: roundMoney(source?.descuentoCupon ?? source?.discount ?? 0).toFixed(2),
    deliveryFee: roundMoney(source?.deliveryFee ?? 0).toFixed(2),
    total: roundMoney(source?.total ?? source?.customerTotal ?? 0).toFixed(2),
    items: (Array.isArray(source?.items) ? source.items : []).map((item) => ({
      code: normalizeCode(item?.codigo ?? item?.code ?? item?.name ?? item?.nombre ?? ''),
      qty: roundQuantity(item?.cantidadReal ?? item?.cantidad ?? item?.quantity ?? 0).toFixed(3),
      price: roundMoney(item?.precioUnitario ?? item?.price ?? 0).toFixed(2),
      subtotal: roundMoney(item?.subtotal ?? item?.total ?? 0).toFixed(2),
    })),
  });

const DELIVERY_SERVICE_CODES_BY_BRACKET = {
  under2km: '00171',
  under35km: '00172',
  under4km: '00247',
  under6km: '00248',
  above6km: '00249',
  above8km: '00249',
};
const DELIVERY_SERVICE_CODES = new Set(
  Object.values(DELIVERY_SERVICE_CODES_BY_BRACKET).map((code) => normalizeCode(code)).filter(Boolean)
);
const isDeliveryServiceCode = (value = '') => DELIVERY_SERVICE_CODES.has(normalizeCode(value));
const getOrderDeliveryOriginalFee = (order = {}) =>
  roundMoney(order?.deliveryFeeOriginal ?? order?.deliveryFee ?? 0);
const hasFreeDeliveryApplied = (order = {}) =>
  Boolean(order?.deliveryFree) && getOrderDeliveryOriginalFee(order) > 0;

const resolveDeliveryServiceBracketKey = (order = {}) => {
  const explicitKey = String(order?.deliveryFeeBracket || '').trim();
  if (explicitKey && DELIVERY_SERVICE_CODES_BY_BRACKET[explicitKey]) {
    return explicitKey;
  }

  const distanceKm = Number(order?.deliveryDistanceKm || 0);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return '';
  }

  if (distanceKm <= 1.85) return 'under2km';
  if (distanceKm <= 3.1) return 'under35km';
  if (distanceKm <= 3.9) return 'under4km';
  if (distanceKm <= 5.5) return 'under6km';
  if (distanceKm <= 8) return 'above6km';
  return 'above8km';
};

const buildDeliveryServiceOrderItem = (order = {}) => {
  const deliveryFee = getOrderDeliveryOriginalFee(order);
  if (deliveryFee <= 0) {
    return null;
  }

  const bracketKey = resolveDeliveryServiceBracketKey(order);
  const code = DELIVERY_SERVICE_CODES_BY_BRACKET[bracketKey] || '';
  if (!code) {
    throw new Error('No se pudo determinar el SKU de servicio a domicilio para este pedido.');
  }

  return {
    code,
    name: 'SERVICIO A DOMICILIO',
    description: 'Servicio a domicilio',
    unit: 'unidad',
    quantity: 1,
    unitPrice: deliveryFee,
    subtotal: deliveryFee,
    isDelivery: true,
    isComplimentary: hasFreeDeliveryApplied(order),
    deliveryFeeBracket: bracketKey,
  };
};

const normalizeRewardOrderItems = (rewardRedemption = {}) => {
  const normalizedRewardRedemption = normalizeStoreRewardRedemption(rewardRedemption);
  if (!normalizedRewardRedemption) {
    return [];
  }

  return (Array.isArray(normalizedRewardRedemption.items) ? normalizedRewardRedemption.items : [])
    .map((item) => ({
      code: String(item?.productCode || '').trim(),
      name: String(item?.productName || item?.choiceLabel || '').trim(),
      description: '',
      unit: 'unidad',
      quantity: roundQuantity(item?.quantity || 0),
      unitPrice: 0,
      subtotal: 0,
      rewardId: String(normalizedRewardRedemption.rewardId || '').trim(),
      rewardName: String(normalizedRewardRedemption.rewardName || '').trim(),
      rewardKind: 'membership',
      isReward: true,
    }))
    .filter((item) => item.code && item.quantity > 0);
};

const normalizeFirstOrderRewardItems = (firstOrderReward = null) => {
  const reward = normalizeFirstOrderRewardSnapshot(firstOrderReward);
  if (!reward) {
    return [];
  }

  return [{
    code: reward.sku,
    name: reward.itemName,
    description: '',
    unit: 'unidad',
    quantity: 1,
    unitPrice: 0,
    subtotal: 0,
    rewardId: reward.campaignId,
    rewardName: 'Regalia primera compra',
    rewardKind: 'first_order',
    isReward: true,
    isFirstOrderReward: true,
  }];
};

const normalizeComplimentaryOrderItems = (order = {}) => [
  ...normalizeRewardOrderItems(order.rewardRedemption),
  ...normalizeFirstOrderRewardItems(order.firstOrderReward),
];

const mergeDuplicateQuoteDetailItems = (items = []) => {
  const mergedByArticle = new Map();

  (Array.isArray(items) ? items : []).forEach((item) => {
    const key = Number(item?.artId || 0) > 0
      ? `art:${Number(item.artId)}`
      : `code:${normalizeCode(item?.code)}`;
    const existing = mergedByArticle.get(key);
    const sourceType = String(item?.sourceType || 'order').trim() || 'order';

    if (!existing) {
      mergedByArticle.set(key, {
        ...item,
        sourceTypes: new Set([sourceType]),
        orderQuantity: sourceType === 'order' ? roundQuantity(item.quantity) : 0,
        rewardQuantity: sourceType === 'reward' ? roundQuantity(item.quantity) : 0,
        deliveryQuantity: sourceType === 'delivery' ? roundQuantity(item.quantity) : 0,
        rewardNames: new Set(item?.rewardName ? [String(item.rewardName).trim()] : []),
        rewardKinds: new Set(item?.rewardKind ? [String(item.rewardKind).trim()] : []),
      });
      return;
    }

    existing.quantity = roundQuantity(existing.quantity + item.quantity);
    existing.orderQuantity = roundQuantity(
      existing.orderQuantity + (sourceType === 'order' ? item.quantity : 0)
    );
    existing.rewardQuantity = roundQuantity(
      existing.rewardQuantity + (sourceType === 'reward' ? item.quantity : 0)
    );
    existing.deliveryQuantity = roundQuantity(
      existing.deliveryQuantity + (sourceType === 'delivery' ? item.quantity : 0)
    );
    existing.sourceTypes.add(sourceType);
    if (item?.rewardName) {
      existing.rewardNames.add(String(item.rewardName).trim());
    }
    if (item?.rewardKind) {
      existing.rewardKinds.add(String(item.rewardKind).trim());
    }

    [
      'importeCompra',
      'importeNorSin',
      'importeNorCon',
      'importeSin',
      'importeCon',
    ].forEach((field) => {
      existing[field] = roundMoney(Number(existing[field] || 0) + Number(item[field] || 0));
    });

    existing.impIds = Array.from(
      new Set([...(existing.impIds || []), ...(item.impIds || [])].map(Number).filter(Boolean))
    );
    existing.order = Math.min(Number(existing.order || 0), Number(item.order || 0));
  });

  return Array.from(mergedByArticle.values()).map((item) => {
    const quantity = roundQuantity(item.quantity);
    const sourceTypes = Array.from(item.sourceTypes || []);
    const discountTotal = roundMoney(Math.max(item.importeNorCon - item.importeCon, 0));
    const discountPercent = item.importeNorCon > 0
      ? roundRate((discountTotal / item.importeNorCon) * 100)
      : 0;
    const diferencia = roundMoney(item.importeCon - item.importeCompra);
    const utilidad = item.importeCon > 0
      ? roundRate((diferencia / item.importeCon) * 100)
      : 0;
    const rewardName = Array.from(item.rewardNames || []).filter(Boolean).join(', ');
    const rewardKinds = Array.from(item.rewardKinds || []);
    const rewardUnitLabel = item.rewardQuantity === 1 ? 'UNIDAD' : 'UNIDADES';
    const rewardNote = item.rewardQuantity > 0
      ? `${rewardKinds.includes('first_order') ? 'REGALIA PRIMERA COMPRA' : 'CANJE MEMBRESIA GOLD'}: ${formatStoreQuantityLabel(item.rewardQuantity, 'unidad')} ${rewardUnitLabel} AL 100%`
      : '';

    return {
      ...item,
      quantity,
      purchasePrice: quantity > 0 ? roundMoney(item.importeCompra / quantity) : 0,
      priceNorSin: quantity > 0 ? roundMoney(item.importeNorSin / quantity) : 0,
      priceNorCon: quantity > 0 ? roundMoney(item.importeNorCon / quantity) : 0,
      priceSin: quantity > 0 ? roundRate(item.importeSin / quantity) : 0,
      priceCon: quantity > 0 ? roundRate(item.importeCon / quantity) : 0,
      diferencia,
      utilidad,
      discountPercent,
      discountTotal,
      sourceType: sourceTypes.length === 1 ? sourceTypes[0] : 'mixed',
      rewardName,
      characteristics: [normalizeText(item.characteristics), rewardNote].filter(Boolean).join(' | '),
    };
  });
};

const calculateOrderCouponDiscount = calculateOrderProductDiscount;

const getOrderDiscountLabel = (order = {}) => {
  const benefit = order?.discountBenefit || {};
  const source = String(benefit?.source || '').trim().toLowerCase();
  const label = normalizeText(benefit?.label || '');
  const percent = Math.min(Math.max(Number(benefit?.percent || 0), 0), 100);

  if (source === 'customer') {
    return `${label || 'Descuento especial'}${percent > 0 ? ` ${percent}%` : ''}`;
  }

  if (order?.cupon?.code) {
    return `Cupon ${String(order.cupon.code).trim()}`;
  }

  return label || 'Descuento';
};

const deriveQuotedProductSubtotal = (quote = {}, order = {}) => {
  const explicitProductSubtotal = roundMoney(quote?.productSubtotal || 0);
  if (explicitProductSubtotal > 0) {
    return explicitProductSubtotal;
  }

  return roundMoney(
    Math.max(
      roundMoney(quote?.sicarTotal ?? quote?.total ?? 0) - roundMoney(order?.deliveryFee || 0),
      0
    )
  );
};

const buildOrderText = (items = [], notes = '', summary = {}) => {
  const normalizedItems = normalizeOrderItems(items);
  const subtotal = roundMoney(
    summary.subtotal ?? normalizedItems.reduce((sum, item) => sum + Number(item.subtotal || 0), 0)
  );
  const total = roundMoney(summary.total ?? subtotal);
  const discount = roundMoney(summary.discount || 0);
  const pricedItems = getDiscountedProductLines(normalizedItems.map((item) => ({ ...item, price: item.unitPrice })), discount);
  const totalLabel = String(summary.totalLabel || 'Total aproximado de pedido').trim();
  const subtotalLabel = String(summary.subtotalLabel || 'Subtotal estimado').trim();
  const deliveryFee = roundMoney(summary.deliveryFee || 0);
  const deliveryFree = hasFreeDeliveryApplied(summary);
  const deliveryDistanceKm = Number(summary.deliveryDistanceKm || 0);
  const paymentMethodLabel = normalizePaymentMethodLabel(summary.paymentMethod || summary.metodoPago);
  const lines = [];
  const rewardLines = buildStoreRewardRedemptionTextLines(summary.rewardRedemption);
  const firstOrderRewardLines = buildFirstOrderRewardTextLines(summary.firstOrderReward);
  const cleanNotes = normalizeText(notes || summary.notes || '');
  const discountLabel = getOrderDiscountLabel(summary.order || summary);

  if (discount > 0) {
    lines.push(`APLICA ${discountLabel.toUpperCase()}: -C$${formatMoney(discount)}`);
    lines.push('');
  }

  lines.push(
    ...pricedItems.map(
      (item) => `- ${formatStoreQuantityLabel(item.quantity, item.unit)} ${item.unit} ${item.name}${item.descuentoProducto > 0 ? ` | C$${formatMoney(item.precioUnitarioConDescuento)}/${item.unit} con descuento | C$${formatMoney(item.subtotalConDescuento)}` : ''}`.trim()
    )
  );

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
    lines.push(`${subtotalLabel}: C$${formatMoney(subtotal)}`);
    if (deliveryFree) {
      lines.push('Servicio a domicilio: DELIVERY GRATIS');
    } else if (deliveryFee > 0) {
      const deliveryLabel =
        deliveryDistanceKm > 0
          ? `Servicio a domicilio (${formatWeightLabel(deliveryDistanceKm)} km)`
          : 'Servicio a domicilio';
      lines.push(`${deliveryLabel}: C$${formatMoney(deliveryFee)}`);
    }
    if (discount > 0) {
      lines.push(`${discountLabel}: -C$${formatMoney(discount)}`);
      lines.push(`Metodo de pago: ${paymentMethodLabel}`);
    }
    lines.push(`${totalLabel}: C$${formatMoney(total)}`);
  }

  if (cleanNotes) {
    lines.push('');
    lines.push('Notas del cliente:');
    lines.push(cleanNotes);
  }

  return lines.join('\n').trim();
};

const buildCustomerQuoteMessage = (order = {}, quote = {}) => {
  const orderNumber = formatAppOrderCode(order);
  const customerDiscount = roundMoney(
    quote?.customerDiscount ?? quote?.discount ?? order?.descuentoCupon ?? 0
  );
  const customerTotal = roundMoney(
    quote?.customerTotal ?? Math.max(roundMoney(quote?.total || 0) - customerDiscount, 0)
  );
  const storeName = normalizeText(order?.storeBranchName || 'Carnes San Martin Granada');
  const rewardItems = normalizeComplimentaryOrderItems(order);
  const rewardQuantityByCode = rewardItems.reduce((map, item) => {
    const code = normalizeCode(item.code);
    map.set(code, roundQuantity(Number(map.get(code) || 0) + Number(item.quantity || 0)));
    return map;
  }, new Map());
  const lines = [
    `Hola ${String(order?.cliente || 'cliente').trim()}.`,
    `Tu pedido #${orderNumber} en ${storeName} fue actualizado.`,
    '',
    'Detalle actualizado:',
  ];

  (Array.isArray(quote.items) ? quote.items : [])
    .filter((item) => !isDeliveryServiceCode(item?.code || ''))
    .forEach((item) => {
      const rewardQuantity = Number(rewardQuantityByCode.get(normalizeCode(item.code)) || 0);
      const paidQuantity = roundQuantity(Math.max(Number(item.quantity || 0) - rewardQuantity, 0));
      if (paidQuantity <= 0) {
        return;
      }

      const paidTotal = roundMoney(
        rewardQuantity > 0 && !quote.lineDiscountsIncluded
          ? paidQuantity * Number(order?.items?.find(
              (orderItem) => normalizeCode(orderItem?.codigo ?? orderItem?.code) === normalizeCode(item.code)
            )?.precioUnitario || item.price || 0)
          : item.total
      );
      lines.push(
        `- ${formatStoreQuantityLabel(paidQuantity, item.storeUnit)} ${item.storeUnit} ${item.name} [${item.code}] | C$${formatMoney(paidTotal)}`
      );
    });

  const rewardLines = buildStoreRewardRedemptionTextLines(order.rewardRedemption);
  const firstOrderRewardLines = buildFirstOrderRewardTextLines(order.firstOrderReward);
  if (rewardLines.length > 0) {
    lines.push('');
    lines.push(...rewardLines);
  }

  if (firstOrderRewardLines.length > 0) {
    lines.push('');
    lines.push(...firstOrderRewardLines);
  }

  lines.push('');
  if (customerDiscount > 0) {
    lines.push(`${getOrderDiscountLabel(order)}: -C$${formatMoney(customerDiscount)}`);
  }
  if (hasFreeDeliveryApplied(order)) {
    lines.push('Servicio a domicilio: DELIVERY GRATIS');
  } else if (roundMoney(order?.deliveryFee || 0) > 0) {
    lines.push(`Servicio a domicilio: C$${formatMoney(order.deliveryFee)}`);
  }
  lines.push(`Total actualizado: C$${formatMoney(customerTotal)}`);

  if (order?.observaciones) {
    lines.push(`Observaciones: ${String(order.observaciones).trim()}`);
  }

  return lines.filter(Boolean).join('\n').trim();
};

const buildQuoteFingerprint = (quote = {}) =>
  JSON.stringify({
    cotId: Number(quote?.cotId || 0),
    subtotal: roundMoney(quote?.subtotal || 0),
    discount: roundMoney(quote?.discount || 0),
    total: roundMoney(quote?.total || 0),
    customerTotal: roundMoney(quote?.customerTotal || 0),
    items: (Array.isArray(quote?.items) ? quote.items : []).map((item) => ({
      code: String(item?.code || '').trim(),
      quantity: roundQuantity(item?.quantity || 0),
      unit: String(item?.storeUnit || item?.unit || '').trim().toLowerCase(),
      price: roundMoney(item?.price || 0),
      total: roundMoney(item?.total || 0),
    })),
  });

export function createSicarQuoteSyncManager({ runMysqlQuery, sqlEscape, branchId = 'granada' }) {
  const database = getAuthenticatedFirebaseDatabase();
  const assignedBranchId = String(branchId || 'granada').trim().toLowerCase() || 'granada';
  const getOrderBranchId = (order = {}) => {
    const explicitBranchId = String(order?.storeBranchId || order?.storeBranchCode || '')
      .trim()
      .toLowerCase();
    if (explicitBranchId) {
      return explicitBranchId;
    }

    const orderCode = String(order?.orderNumber || order?.appOrderCode || '')
      .trim()
      .toUpperCase();
    if (orderCode.startsWith('NI-')) return 'nindiri';
    if (orderCode.startsWith('MY-')) return 'masaya';
    return 'granada';
  };
  const isAssignedBranch = (order = {}) => getOrderBranchId(order) === assignedBranchId;
  const getBranchScopedQuery = (path) => {
    const targetRef = ref(database, path);

    // Granada keeps the unfiltered read temporarily so legacy records without branch metadata still sync.
    if (assignedBranchId === 'granada') {
      return targetRef;
    }

    return query(targetRef, orderByChild('storeBranchId'), equalTo(assignedBranchId));
  };
  const getLinkedQuoteSeedQuery = () => {
    if (assignedBranchId !== 'granada') {
      return getBranchScopedQuery(STORE_ORDERS_PATH);
    }

    return query(
      ref(database, STORE_ORDERS_PATH),
      orderByChild('fecha'),
      startAt(getLinkedQuoteSeedStartDate())
    );
  };
  const updateDatabaseRef = async (targetRef, payload) => {
    try {
      await update(targetRef, payload);
    } catch (error) {
      if (!isFirebasePermissionDeniedError(error)) {
        throw error;
      }

      await refreshAuthenticatedFirebaseSession();
      await update(targetRef, payload);
    }
  };
  const state = {
    couponPricingVersion: '2026-11-26-product-lines-v1',
    branchId: assignedBranchId,
    listening: false,
    processing: false,
    refreshingLinkedQuotes: false,
    pendingCount: 0,
    syncedCount: 0,
    watchedQuotesCount: 0,
    lastRunAt: '',
    lastLinkedRefreshAt: '',
    lastAutoApplyAt: '',
    lastSuccessAt: '',
    lastError: '',
    lastProcessedOrderKey: '',
    lastQuoteId: 0,
    retryAttempt: 0,
    nextRetryAt: '',
  };

  const runningOrderPromises = new Map();
  let queueListenerStarted = false;
  let queueUnsubscribe = null;
  let autoSyncEnabled = false;
  let autoSyncStarting = false;
  let autoSyncRetryTimer = null;
  let autoSyncRetryDelayMs = AUTO_SYNC_RETRY_INITIAL_MS;
  let processRequested = false;
  let linkedQuotesRefreshTimer = null;
  let linkedQuotesRefreshing = false;

  const updateOrderQuoteStatus = async (orderKey, patch = {}) => {
    if (!orderKey || !patch || typeof patch !== 'object') {
      return;
    }

    await updateDatabaseRef(ref(database, `${STORE_ORDERS_PATH}/${orderKey}/sicarQuote`), patch);
  };

  const syncLinkedQuoteWatch = async (orderKey, order = {}, quote = {}, options = {}) => {
    if (!orderKey || !quote?.cotId) {
      return;
    }

    const nowIso = new Date().toISOString();
    const fingerprint = buildQuoteFingerprint(quote);
    const watchRef = ref(database, `${LINKED_QUOTES_PATH}/${orderKey}`);
    let existingWatch = {};
    try {
      const existingSnapshot = await get(watchRef);
      existingWatch = existingSnapshot.val() || {};
    } catch (error) {
      if (!isFirebasePermissionDeniedError(error)) {
        throw error;
      }
    }
    const hasObservedFingerprint = Boolean(String(existingWatch?.lastObservedFingerprint || '').trim());
    const patch = {
      cotId: Number(quote.cotId || 0),
      storeBranchId: getOrderBranchId(order),
      appOrderNumber: Number(order.id || 0),
      appOrderCode: formatAppOrderCode(order),
      orderDate: String(quote.orderDate || order.fecha || '').trim(),
      customerName: String(order.cliente || '').trim(),
      orderStatus: String(order.estado || 'Pendiente').trim(),
      subtotal: deriveQuotedProductSubtotal(quote, order),
      discount: roundMoney(quote.discount || 0),
      total: roundMoney(quote.total || 0),
      customerTotal: roundMoney(quote.customerTotal || 0),
      grossTotal: roundMoney(quote.sicarTotal || quote.total || 0),
      autoApply: true,
      updatedAt: nowIso,
    };

    if (options.applyToFirebase === true) {
      patch.lastObservedFingerprint = fingerprint;
      patch.lastObservedAt = nowIso;
      patch.lastAppliedFingerprint = fingerprint;
      patch.lastAppliedAt = nowIso;
    } else if (!hasObservedFingerprint) {
      patch.lastObservedFingerprint = fingerprint;
      patch.lastObservedAt = nowIso;

      if (order?.totalAproximado === false) {
        patch.lastAppliedFingerprint = fingerprint;
        patch.lastAppliedAt = nowIso;
      }
    }

    await updateDatabaseRef(watchRef, patch);
  };

  const seedLinkedQuoteWatchesFromOrders = async () => {
    if (assignedBranchId !== 'granada') {
      return;
    }

    const snapshot = await get(getLinkedQuoteSeedQuery());
    const orders = snapshot.val() || {};
    const updates = {};
    const nowIso = new Date().toISOString();

    Object.entries(orders).forEach(([orderKey, order]) => {
      const cotId = Number(order?.sicarQuote?.cotId || 0);
      if (!isAssignedBranch(order) || !isQuoteEligibleOrder(order) || cotId <= 0) {
        return;
      }

      if (isFinalStoreStatus(order?.estado)) {
        updates[`${LINKED_QUOTES_PATH}/${orderKey}`] = null;
        return;
      }

      updates[`${LINKED_QUOTES_PATH}/${orderKey}/cotId`] = cotId;
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/storeBranchId`] = getOrderBranchId(order);
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/appOrderNumber`] = Number(order?.id || 0);
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/orderDate`] = String(order?.fecha || '').trim();
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/customerName`] = String(order?.cliente || '').trim();
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/orderStatus`] = String(order?.estado || 'Pendiente').trim();
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/autoApply`] = true;
      updates[`${LINKED_QUOTES_PATH}/${orderKey}/updatedAt`] = nowIso;
    });

    if (Object.keys(updates).length > 0) {
      await updateDatabaseRef(ref(database), updates);
    }
  };

  const markQueueAsError = async (orderKey, queueEntry = {}, error) => {
    const now = Date.now();
    const errorMessage = String(error?.message || error || 'No se pudo sincronizar la cotizacion con SICAR.').trim();
    await updateDatabaseRef(ref(database), {
      [`${QUOTE_QUEUE_PATH}/${orderKey}`]: {
        ...queueEntry,
        status: 'error',
        attempts: Number(queueEntry?.attempts || 0) + 1,
        lastAttemptAt: now,
        lastAttemptAtIso: new Date(now).toISOString(),
        error: errorMessage,
      },
      [`${STORE_ORDERS_PATH}/${orderKey}/sicarQuote`]: {
        status: 'error',
        error: errorMessage,
        lastAttemptAt: new Date(now).toISOString(),
      },
    });
  };

  const clearQueueEntry = async (orderKey) => {
    try {
      await updateDatabaseRef(ref(database), {
        [`${QUOTE_QUEUE_PATH}/${orderKey}`]: null,
      });
    } catch (error) {
      if (!isFirebasePermissionDeniedError(error)) {
        throw error;
      }
    }
  };

  const getOrderByKey = async (orderKey) => {
    const snapshot = await get(ref(database, `${STORE_ORDERS_PATH}/${orderKey}`));
    const value = snapshot.val();
    return value ? { firebaseKey: orderKey, ...value } : null;
  };

  const getFirebaseClientRecord = async (clientKey = '') => {
    const cleanKey = normalizeCode(clientKey);
    if (!cleanKey) {
      return null;
    }

    try {
      const snapshot = await get(ref(database, `${CLIENTS_PATH}/${cleanKey}`));
      const value = snapshot.val();
      return value ? { firebaseKey: cleanKey, ...value } : null;
    } catch (error) {
      if (isFirebasePermissionDeniedError(error)) {
        return null;
      }
      throw error;
    }
  };

  const getStoreUserRecord = async (storeUserKey = '') => {
    const cleanKey = normalizeCode(storeUserKey);
    if (!cleanKey) {
      return null;
    }

    try {
      const snapshot = await get(ref(database, `${STORE_USERS_PATH}/${cleanKey}`));
      const value = snapshot.val();
      return value ? { firebaseKey: cleanKey, ...value } : null;
    } catch (error) {
      if (isFirebasePermissionDeniedError(error)) {
        return null;
      }
      throw error;
    }
  };

  const buildStoreUserFullAddress = (storeUser = {}) => {
    const baseAddress = normalizeText(storeUser?.direccion);
    const reference = normalizeText(storeUser?.referencia);
    return reference ? `${baseAddress} | Ref: ${reference}` : baseAddress;
  };

  const parseSicarCustomerRow = (line = '') => {
    const parts = String(line || '').split('\t');
    return {
      cliId: Number(parts[0] || 0),
      clave: normalizeCode(parts[1]),
      name: normalizeText(parts[2]),
      address: normalizeText(parts[3]),
      phone: normalizeText(parts[4]),
      mobile: normalizeText(parts[5]),
      email: normalizeEmail(parts[6]),
      rfc: normalizeText(parts[7]),
      status: Number(parts[8] || 0),
    };
  };

  const getSicarCustomerById = async (cliId) => {
    const cleanCliId = Number(cliId || 0);
    if (cleanCliId <= 0) {
      return null;
    }

    const rows = await runMysqlQuery(`
      SELECT
        cli_id,
        COALESCE(clave, ''),
        COALESCE(nombre, ''),
        COALESCE(domicilio, ''),
        COALESCE(telefono, ''),
        COALESCE(celular, ''),
        COALESCE(mail, ''),
        COALESCE(rfc, ''),
        COALESCE(status, 0)
      FROM cliente
      WHERE cli_id = ${cleanCliId}
      LIMIT 1;
    `);

    return rows.length > 0 ? parseSicarCustomerRow(rows[0]) : null;
  };

  const getSicarCustomerByClave = async (clave = '') => {
    const cleanClave = normalizeCode(clave);
    if (!cleanClave) {
      return null;
    }

    const rows = await runMysqlQuery(`
      SELECT
        cli_id,
        COALESCE(clave, ''),
        COALESCE(nombre, ''),
        COALESCE(domicilio, ''),
        COALESCE(telefono, ''),
        COALESCE(celular, ''),
        COALESCE(mail, ''),
        COALESCE(rfc, ''),
        COALESCE(status, 0)
      FROM cliente
      WHERE clave = ${escapeSqlText(cleanClave, sqlEscape)}
      LIMIT 1;
    `);

    return rows.length > 0 ? parseSicarCustomerRow(rows[0]) : null;
  };

  const getActiveSicarCustomerByPhone = async (phone = '') => {
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      return null;
    }

    const rows = await runMysqlQuery(`
      SELECT
        cli_id,
        COALESCE(clave, ''),
        COALESCE(nombre, ''),
        COALESCE(domicilio, ''),
        COALESCE(telefono, ''),
        COALESCE(celular, ''),
        COALESCE(mail, ''),
        COALESCE(rfc, ''),
        COALESCE(status, 0)
      FROM cliente
      WHERE status = 1
        AND (
          REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(telefono, ''), ' ', ''), '-', ''), '(', ''), ')', '') = ${escapeSqlText(cleanPhone, sqlEscape)}
          OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(celular, ''), ' ', ''), '-', ''), '(', ''), ')', '') = ${escapeSqlText(cleanPhone, sqlEscape)}
        )
      ORDER BY cli_id ASC
      LIMIT 1;
    `);

    return rows.length > 0 ? parseSicarCustomerRow(rows[0]) : null;
  };

  const buildDesiredSicarCustomer = (order = {}, firebaseClient = null, storeUser = null) => {
    const orderAddress = normalizeText(order?.direccion);
    const profileAddress = buildStoreUserFullAddress(storeUser) || normalizeText(firebaseClient?.direccion);
    const preferredAddress = profileAddress || orderAddress || '-';

    return {
      firebaseClientKey: normalizeCode(order?.clienteFirebaseKey),
      storeUserKey: normalizeCode(order?.storeUserKey),
      code: normalizeCode(order?.clienteCodigo || storeUser?.codigo || firebaseClient?.codigo),
      name: normalizeText(order?.cliente || storeUser?.nombre || firebaseClient?.nombre),
      address: preferredAddress,
      phone: normalizePhone(order?.telefono || storeUser?.telefono || firebaseClient?.telefono || firebaseClient?.celular),
      email: normalizeEmail(storeUser?.mail || storeUser?.email || firebaseClient?.mail || firebaseClient?.email),
      linkedCliId:
        Number(storeUser?.sicarCliId || 0) ||
        Number(firebaseClient?.sicarCliId || 0) ||
        Number(order?.sicarQuote?.cliId || 0),
      shouldOverwriteAddress: normalizeText(order?.deliveryMode) !== 'otra',
    };
  };

  const createSicarCustomer = async (customer = {}) => {
    let rows = [];
    const customerFields = buildSicarCustomerTextFields({
      fullAddress: customer.address,
      commentPrefix: STORE_CUSTOMER_COMMENT,
    });

    try {
      rows = await runMysqlQuery(`
        START TRANSACTION;
        INSERT INTO cliente (
          nombre,
          domicilio,
          noExt,
          noInt,
          localidad,
          ciudad,
          estado,
          pais,
          codigoPostal,
          colonia,
          rfc,
          curp,
          telefono,
          celular,
          mail,
          comentario,
          status,
          limite,
          precio,
          diasCredito,
          retener,
          desglosarIEPS,
          notificar,
          clave
        ) VALUES (
          ${escapeSqlText(customer.name || 'Cliente tienda virtual', sqlEscape)},
          ${escapeSqlText(customerFields.domicilio || '-', sqlEscape)},
          '',
          '',
          '',
          '',
          '',
          'NICARAGUA',
          '',
          '',
          '',
          '',
          ${escapeSqlText(customer.phone || '', sqlEscape)},
          ${escapeSqlText(customer.phone || '', sqlEscape)},
          ${escapeSqlText(customer.email || '', sqlEscape)},
          ${escapeSqlText(customerFields.comentario || STORE_CUSTOMER_COMMENT, sqlEscape)},
          1,
          0,
          1,
          0,
          0,
          0,
          1,
          ${customer.code ? escapeSqlText(customer.code, sqlEscape) : 'NULL'}
        );
        SELECT LAST_INSERT_ID();
        COMMIT;
      `);
    } catch (error) {
      const errorMessage = String(error?.message || error || '').trim();
      const isDuplicateCode =
        customer.code &&
        errorMessage.toLowerCase().includes('duplicate entry') &&
        errorMessage.toLowerCase().includes('clave_unique');

      if (!isDuplicateCode) {
        throw error;
      }

      const existing = await getSicarCustomerByClave(customer.code);
      if (existing?.cliId) {
        return {
          ...existing,
          created: false,
          matchedBy: 'duplicate-code',
        };
      }

      throw error;
    }

    const insertedId = Number(rows[rows.length - 1] || 0);
    if (insertedId <= 0) {
      throw new Error('No se pudo crear el cliente en SICAR antes de generar la cotizacion.');
    }

    const inserted = await getSicarCustomerById(insertedId);
    if (!inserted?.cliId) {
      throw new Error('SICAR no devolvio el cliente creado para la cotizacion.');
    }

    return {
      ...inserted,
      created: true,
      matchedBy: 'created',
    };
  };

  const updateSicarCustomer = async (existingCustomer = {}, desiredCustomer = {}) => {
    const nextAddress =
      desiredCustomer.shouldOverwriteAddress || !normalizeText(existingCustomer?.address)
        ? desiredCustomer.address || existingCustomer?.address || '-'
        : existingCustomer?.address || '-';
    const customerFields = buildSicarCustomerTextFields({
      fullAddress: nextAddress,
      commentPrefix: STORE_CUSTOMER_COMMENT,
    });

    const desiredPatch = {
      nombre: desiredCustomer.name || existingCustomer?.name || 'Cliente tienda virtual',
      domicilio: customerFields.domicilio || '-',
      telefono: desiredCustomer.phone || existingCustomer?.phone || '',
      celular: desiredCustomer.phone || existingCustomer?.mobile || '',
      mail: desiredCustomer.email || existingCustomer?.email || '',
      comentario: customerFields.comentario || STORE_CUSTOMER_COMMENT,
      status: 1,
      notificar: 1,
      clave: desiredCustomer.code || existingCustomer?.clave || '',
    };

    const comparableExisting = {
      nombre: normalizeText(existingCustomer?.name),
      domicilio: normalizeText(existingCustomer?.address),
      telefono: normalizeText(existingCustomer?.phone),
      celular: normalizeText(existingCustomer?.mobile),
      mail: normalizeEmail(existingCustomer?.email),
      comentario: STORE_CUSTOMER_COMMENT,
      status: Number(existingCustomer?.status || 0),
      notificar: 1,
      clave: normalizeCode(existingCustomer?.clave),
    };

    const changedFields = Object.entries(desiredPatch).filter(([field, value]) => {
      if (field === 'clave' && !value) {
        return false;
      }
      return toComparableValue(comparableExisting[field]) !== toComparableValue(value);
    });

    if (changedFields.length === 0) {
      return {
        ...existingCustomer,
        created: false,
        matchedBy: 'existing',
      };
    }

    const assignments = changedFields
      .map(([field, value]) =>
        `${field} = ${typeof value === 'number' ? Number(value) : escapeSqlText(value, sqlEscape)}`
      )
      .join(', ');

    await runMysqlQuery(`
      UPDATE cliente
      SET ${assignments}
      WHERE cli_id = ${Number(existingCustomer.cliId || 0)}
      LIMIT 1;
    `);

    const refreshed = await getSicarCustomerById(existingCustomer.cliId);
    return {
      ...(refreshed || existingCustomer),
      created: false,
      matchedBy: 'existing',
    };
  };

  const syncCustomerLinksToFirebase = async (orderKey, order = {}, sicarCustomer = {}) => {
    if (!orderKey || !sicarCustomer?.cliId) {
      return;
    }

    const nowIso = new Date().toISOString();
    const criticalUpdates = {
      [`${STORE_ORDERS_PATH}/${orderKey}/sicarQuote/cliId`]: Number(sicarCustomer.cliId || 0),
      [`${STORE_ORDERS_PATH}/${orderKey}/sicarQuote/clientCode`]: normalizeCode(sicarCustomer.clave),
      [`${STORE_ORDERS_PATH}/${orderKey}/sicarQuote/clientName`]: normalizeText(sicarCustomer.name),
      [`${STORE_ORDERS_PATH}/${orderKey}/sicarQuote/customerLinkedAt`]: nowIso,
    };
    const auxiliaryUpdates = {};

    if (order?.storeUserKey) {
      auxiliaryUpdates[`${STORE_USERS_PATH}/${order.storeUserKey}/sicarCliId`] = Number(sicarCustomer.cliId || 0);
      auxiliaryUpdates[`${STORE_USERS_PATH}/${order.storeUserKey}/sicarClave`] = normalizeCode(sicarCustomer.clave);
      auxiliaryUpdates[`${STORE_USERS_PATH}/${order.storeUserKey}/sicarStatus`] = Number(sicarCustomer.status || 1);
      auxiliaryUpdates[`${STORE_USERS_PATH}/${order.storeUserKey}/sicarLastSyncedAt`] = nowIso;
    }

    if (order?.clienteFirebaseKey) {
      auxiliaryUpdates[`${CLIENTS_PATH}/${order.clienteFirebaseKey}/sicarCliId`] = Number(sicarCustomer.cliId || 0);
      auxiliaryUpdates[`${CLIENTS_PATH}/${order.clienteFirebaseKey}/sicarClave`] = normalizeCode(sicarCustomer.clave);
      auxiliaryUpdates[`${CLIENTS_PATH}/${order.clienteFirebaseKey}/sicarStatus`] = Number(sicarCustomer.status || 1);
      auxiliaryUpdates[`${CLIENTS_PATH}/${order.clienteFirebaseKey}/sicarLastSyncedAt`] = nowIso;
    }

    await updateDatabaseRef(ref(database), criticalUpdates);

    if (assignedBranchId === 'granada' && Object.keys(auxiliaryUpdates).length > 0) {
      try {
        await updateDatabaseRef(ref(database), auxiliaryUpdates);
      } catch (error) {
        if (!isFirebasePermissionDeniedError(error)) {
          throw error;
        }
      }
    }
  };

  const ensureSicarCustomerForOrder = async (orderKey, order = {}) => {
    const [firebaseClient, storeUser] = await Promise.all([
      getFirebaseClientRecord(order?.clienteFirebaseKey),
      getStoreUserRecord(order?.storeUserKey),
    ]);

    const desiredCustomer = buildDesiredSicarCustomer(order, firebaseClient, storeUser);
    if (!desiredCustomer.name) {
      throw new Error('Falta el nombre del cliente para crear la cotizacion SICAR.');
    }

    let existingCustomer = null;

    if (desiredCustomer.linkedCliId > 0) {
      existingCustomer = await getSicarCustomerById(desiredCustomer.linkedCliId);
    }

    if (!existingCustomer && desiredCustomer.code) {
      if (/^\d+$/.test(desiredCustomer.code)) {
        existingCustomer = await getSicarCustomerById(desiredCustomer.code);
      }

      if (!existingCustomer) {
        existingCustomer = await getSicarCustomerByClave(desiredCustomer.code);
      }
    }

    if (!existingCustomer && desiredCustomer.phone) {
      existingCustomer = await getActiveSicarCustomerByPhone(desiredCustomer.phone);
    }

    const sicarCustomer = existingCustomer
      ? await updateSicarCustomer(existingCustomer, desiredCustomer)
      : await createSicarCustomer(desiredCustomer);

    await syncCustomerLinksToFirebase(orderKey, order, sicarCustomer);
    return sicarCustomer;
  };

  const getQuoteByOrderReference = async (order = {}) => {
    const explicitQuoteId = Number(order?.sicarQuote?.cotId || 0);
    if (explicitQuoteId > 0) {
      const rows = await runMysqlQuery(`
        SELECT cot_id, fecha, subtotal, descuento, total
        FROM cotizacion
        WHERE cot_id = ${explicitQuoteId}
        LIMIT 1;
      `);

      if (rows.length > 0) {
        const [cotId, fecha, subtotal, descuento, total] = rows[0].split('\t');
        return {
          cotId: Number(cotId || 0),
          fecha: String(fecha || '').trim(),
          subtotal: roundMoney(subtotal),
          discount: roundMoney(descuento),
          total: roundMoney(total),
        };
      }
    }

    return null;
  };

  const getSicarArticlesByCodes = async (codes = []) => {
    const uniqueCodes = Array.from(
      new Set(
        (Array.isArray(codes) ? codes : [])
          .map((code) => String(code || '').trim())
          .filter(Boolean)
      )
    );

    if (uniqueCodes.length === 0) {
      return new Map();
    }

    const codeList = uniqueCodes.map((code) => escapeSqlText(code, sqlEscape)).join(', ');
    const rows = await runMysqlQuery(`
      SELECT
        a.art_id,
        a.clave,
        a.descripcion,
        UPPER(TRIM(COALESCE(u.nombre, 'PZA'))),
        ROUND(a.precioCompra, 6),
        ROUND(a.preCompraProm, 6),
        ROUND(a.precio1, 6),
        ROUND(a.precio1 * (1 + COALESCE(tax.taxRatePct, 0) / 100), 6),
        COALESCE(tax.taxRatePct, 0),
        COALESCE(tax.impIds, ''),
        COALESCE(d.nombre, ''),
        COALESCE(c.nombre, ''),
        COALESCE(a.caracteristicas, '')
      FROM articulo a
      LEFT JOIN unidad u ON u.uni_id = a.unidadVenta
      LEFT JOIN categoria c ON c.cat_id = a.cat_id
      LEFT JOIN departamento d ON d.dep_id = c.dep_id
      LEFT JOIN (
        SELECT
          ai.art_id,
          ROUND(
            SUM(
              CASE
                WHEN COALESCE(imp.status, 1) = 1
                  AND COALESCE(imp.tras, 0) = 1
                  AND UPPER(COALESCE(imp.tipoFactor, 'Tasa')) = 'TASA'
                THEN COALESCE(imp.impuesto, 0)
                ELSE 0
              END
            ),
            6
          ) AS taxRatePct,
          GROUP_CONCAT(
            DISTINCT CASE WHEN COALESCE(imp.status, 1) = 1 THEN imp.imp_id ELSE NULL END
            ORDER BY imp.imp_id
            SEPARATOR ','
          ) AS impIds
        FROM articuloimpuesto ai
        INNER JOIN impuesto imp ON imp.imp_id = ai.imp_id
        GROUP BY ai.art_id
      ) tax ON tax.art_id = a.art_id
      WHERE a.status = 1
        AND a.clave IN (${codeList})
      ORDER BY a.clave ASC;
    `);

    const map = new Map();
    rows.forEach((row) => {
      const parts = row.split('\t');
      map.set(String(parts[1] || '').trim(), {
        artId: Number(parts[0] || 0),
        code: String(parts[1] || '').trim(),
        description: String(parts[2] || '').trim(),
        unit: String(parts[3] || '').trim() || 'PZA',
        purchasePrice: roundRate(parts[4]),
        purchaseAveragePrice: roundRate(parts[5]),
        basePrice: roundRate(parts[6]),
        priceWithTax: roundRate(parts[7]),
        taxRatePct: roundRate(parts[8]),
        impIds: parseImpIds(parts[9]),
        department: String(parts[10] || '').trim(),
        category: String(parts[11] || '').trim(),
        characteristics: String(parts[12] || '').trim(),
      });
    });

    return map;
  };

  const buildQuoteDraft = async (order = {}) => {
    const orderItems = normalizeOrderItems(order.items);
    const deliveryItem = buildDeliveryServiceOrderItem(order);
    const rewardItems = normalizeComplimentaryOrderItems(order);
    const sourceItems = [...orderItems, ...(deliveryItem ? [deliveryItem] : []), ...rewardItems];
    const articleMap = await getSicarArticlesByCodes(sourceItems.map((item) => item.code));
    const missingCodes = [];
    const rawDetailItems = [];

    sourceItems.forEach((item, index) => {
      const article = articleMap.get(item.code);
      if (!article) {
        if (item.isDelivery === true) {
          throw new Error(`No existe en SICAR el articulo ${item.code} para servicio a domicilio.`);
        }
        if (item.isReward === true) {
          const rewardLabel = item.isFirstOrderReward ? 'de la regalia de primera compra' : 'del canje Miembro Gold';
          throw new Error(`No existe en SICAR el articulo ${item.code} ${rewardLabel}.`);
        }
        missingCodes.push(item.code);
        return;
      }

      const quantity = roundQuantity(item.quantity);
      const taxRatePct = roundRate(article.taxRatePct || 0);
      const hasTransferredTax = taxRatePct > 0;
      const isReward = item.isReward === true;
      const isDelivery = item.isDelivery === true;
      const isComplimentaryDelivery = isDelivery && item.isComplimentary === true;
      const isZeroPricedLine = isReward || isComplimentaryDelivery;
      const articleBasePrice = roundMoney(article.basePrice || 0);
      const articleGrossPrice = roundMoney(
        hasTransferredTax ? articleBasePrice * (1 + taxRatePct / 100) : articleBasePrice
      );
      const explicitStoreUnitTotal =
        !isReward && quantity > 0
          ? roundRate(
              Number(item.subtotal || 0) > 0
                ? Number(item.subtotal || 0) / quantity
                : Number(item.unitPrice || 0)
            )
          : 0;
      const shouldKeepStorePrice =
        !isReward &&
        explicitStoreUnitTotal > 0 &&
        (
          isDelivery ||
          item.fixedPrice === true ||
          Boolean(item.specialPromotion?.id || item.specialPromotion?.title) ||
          Math.abs(explicitStoreUnitTotal - articleGrossPrice) > 0.009
        );
      const sourceGrossPrice = shouldKeepStorePrice && explicitStoreUnitTotal > 0
        ? roundRate(explicitStoreUnitTotal)
        : articleGrossPrice;
      const sourceBasePrice = isZeroPricedLine
        ? 0
        : roundMoney(
            hasTransferredTax
              ? sourceGrossPrice / (1 + taxRatePct / 100)
              : sourceGrossPrice
          );
      const priceNorSin = articleBasePrice;
      const priceNorCon = articleGrossPrice;
      const priceSin = isZeroPricedLine ? 0 : truncateMoney(sourceBasePrice);
      const priceCon = isZeroPricedLine ? 0 : roundRate(sourceGrossPrice);
      const purchaseBase = roundRate(article.purchaseAveragePrice || article.purchasePrice || 0);
      const purchasePrice = roundMoney(
        hasTransferredTax ? purchaseBase * (1 + taxRatePct / 100) : purchaseBase
      );
      const importeCompra = roundMoney(purchasePrice * quantity);
      const importeNorSin = roundMoney(priceNorSin * quantity);
      const importeNorCon = roundMoney(priceNorCon * quantity);
      const initialImporteSin = isZeroPricedLine ? 0 : roundMoney(priceSin * quantity);
      const initialImporteCon = isZeroPricedLine ? 0 : roundMoney(priceCon * quantity);
      const initialPriceSin = quantity > 0 ? roundMoney(initialImporteSin / quantity) : 0;
      const initialPriceCon = quantity > 0 ? roundMoney(initialImporteCon / quantity) : 0;
      const initialDiscountTotal = isZeroPricedLine
        ? roundMoney(importeNorCon)
        : roundMoney(Math.max(importeNorCon - initialImporteCon, 0));
      const initialDiscountPercent =
        importeNorCon > 0 ? roundRate((initialDiscountTotal / importeNorCon) * 100) : 0;
      const diferencia = roundMoney(initialImporteCon - importeCompra);
      const utilidad = initialImporteCon > 0 ? roundRate((diferencia / initialImporteCon) * 100) : 0;
      const taxImpIds = (Array.isArray(article.impIds) ? article.impIds : []).filter((impId) => Number(impId) === 1);

      rawDetailItems.push({
        order: index,
        artId: article.artId,
        code: article.code,
        description: article.description,
        storeName: item.name || article.description,
        storeDescription: item.description,
        quantity,
        storeUnit: normalizeStoreUnitLabel(item.unit),
        unit: article.unit || (normalizeStoreUnitLabel(item.unit) === 'unidad' ? 'PZA' : 'LB'),
        characteristics: article.characteristics || '',
        purchasePrice,
        priceNorSin,
        priceNorCon,
        priceSin: initialPriceSin,
        priceCon: initialPriceCon,
        importeCompra,
        importeNorSin,
        importeNorCon,
        importeSin: initialImporteSin,
        importeCon: initialImporteCon,
        diferencia,
        utilidad,
        taxRatePct,
        impIds: taxImpIds,
        department: article.department,
        category: article.category,
        sourceType: isReward ? 'reward' : isDelivery ? 'delivery' : 'order',
        rewardName: isReward ? String(item.rewardName || '').trim() : '',
        discountPercent: initialDiscountPercent,
        discountTotal: initialDiscountTotal,
        couponDiscountCon: 0,
      });
    });

    // SICAR usa (cot_id, art_id) como llave del detalle. Si el cliente compra el
    // mismo SKU que canjea, se conserva una sola linea con la cantidad total y
    // el importe del premio completamente descontado.
    // Allocate before merging: a purchased SKU can also contain a free reward.
    const couponPricing = applySicarProductDiscount(rawDetailItems, order);
    const detailItems = mergeDuplicateQuoteDetailItems(couponPricing.items);

    if (detailItems.length === 0) {
      throw new Error('No se pudo crear la cotizacion porque ningun SKU del pedido existe en SICAR.');
    }

    const couponDiscount = couponPricing.amount;

    const subtotal = roundMoney(detailItems.reduce((sum, item) => sum + item.importeSin, 0));
    const grossTotal = roundMoney(detailItems.reduce((sum, item) => sum + item.importeCon, 0));
    const customerTotal = grossTotal;
    const taxableSubtotal = roundMoney(
      detailItems.reduce((sum, item) => sum + (item.impIds.length > 0 ? item.importeSin : 0), 0)
    );
    const transferredTaxTotal = roundMoney(
      detailItems.reduce((sum, item) => sum + (item.impIds.length > 0 ? item.importeCon - item.importeSin : 0), 0)
    );
    const taxRows = [
      {
        impId: DEFAULT_ZERO_TAX_IMP_ID,
        taxTotal: 0,
        taxableSubtotal: 0,
        tras: 0,
      },
      {
        impId: 1,
        taxTotal: transferredTaxTotal,
        taxableSubtotal,
        tras: 1,
      },
    ];

    return {
      orderDate: String(order.fecha || '').trim(),
      subtotal,
      total: grossTotal,
      sicarTotal: grossTotal,
      discount: couponDiscount,
      customerDiscount: couponDiscount,
      customerTotal,
      lineDiscountsIncluded: couponDiscount > 0,
      detailItems,
      taxRows,
      missingCodes,
    };
  };

  const buildQuoteDetailValuesSql = (cotIdExpression, draft = {}) =>
    draft.detailItems.map((item) => `
      (
        ${cotIdExpression},
        ${item.artId},
        ${escapeSqlText(item.code, sqlEscape)},
        ${escapeSqlText(item.description, sqlEscape)},
        ${formatQuantity(item.quantity)},
        ${escapeSqlText(item.unit, sqlEscape)},
        ${formatMoney(item.purchasePrice)},
        ${formatMoney(item.priceNorSin)},
        ${formatMoney(item.priceNorCon)},
        ${formatRate(item.priceSin)},
        ${formatRate(item.priceCon)},
        ${formatMoney(item.importeCompra)},
        ${formatMoney(item.importeNorSin)},
        ${formatMoney(item.importeNorCon)},
        ${formatMoney(item.importeSin)},
        ${formatMoney(item.importeCon)},
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        NULL,
        ${formatMoney(item.diferencia)},
        ${formatRate(item.utilidad)},
        ${formatRate(item.discountPercent || 0)},
        ${formatMoney(item.discountTotal || 0)},
        ${escapeSqlText(item.characteristics || '', sqlEscape)},
        ${item.order}
      )
    `);

  const buildQuoteTaxValuesSql = (cotIdExpression, draft = {}) =>
    draft.taxRows.map((item, index) => `
      (
        ${cotIdExpression},
        ${Number(item.impId || 0)},
        ${formatMoney(item.taxTotal)},
        NULL,
        ${formatMoney(item.taxableSubtotal)},
        NULL,
        ${Number(item.tras || 0)},
        ${index}
      )
    `);

  const buildDetailTaxValuesSql = (cotIdExpression, draft = {}) => {
    const seen = new Set();
    return draft.detailItems.flatMap((item) =>
      (Array.isArray(item.impIds) ? item.impIds : [])
        .filter((impId) => Number(impId || 0) === 1)
        .filter((impId) => {
          const key = `${Number(item.artId || 0)}:${Number(impId || 0)}`;
          if (seen.has(key)) {
            return false;
          }
          seen.add(key);
          return true;
        })
        .map((impId) => `(${cotIdExpression}, ${item.artId}, ${Number(impId)})`)
    );
  };

  const resolveQuoteForeignKeys = async () => {
    const rows = await runMysqlQuery(`
      SELECT
        COALESCE(
          (SELECT usu_id FROM usuario WHERE usu_id = ${DEFAULT_USER_ID} AND status = 1 LIMIT 1),
          (SELECT MIN(usu_id) FROM usuario WHERE status = 1)
        ),
        COALESCE(
          (SELECT vnd_id FROM vendedor WHERE vnd_id = ${DEFAULT_VENDOR_ID} AND status = 1 LIMIT 1),
          (SELECT MIN(vnd_id) FROM vendedor WHERE status = 1)
        ),
        COALESCE(
          (SELECT mon_id FROM moneda WHERE mon_id = ${DEFAULT_CURRENCY_ID} AND status = 1 LIMIT 1),
          (SELECT MIN(mon_id) FROM moneda WHERE status = 1)
        );
    `);
    const [userId, vendorId, currencyId] = String(rows[0] || '').split('\t').map(Number);
    if (userId <= 0 || vendorId <= 0 || currencyId <= 0) {
      throw new Error('SICAR no tiene usuario, vendedor o moneda activos para crear cotizaciones.');
    }
    return { userId, vendorId, currencyId };
  };

  const insertQuoteDraft = async (order = {}, draft = {}, sicarCustomer = null) => {
    const header = '';
    const footer = draft.lineDiscountsIncluded ? COUPON_PRICES_FOOTER : '';
    const targetCliId = Number(sicarCustomer?.cliId || DEFAULT_CLIENT_ID || 1);
    const detailValues = buildQuoteDetailValuesSql('@cotId', draft);
    const quoteTaxValues = buildQuoteTaxValuesSql('@cotId', draft);
    const detailTaxValues = buildDetailTaxValuesSql('@cotId', draft);
    const foreignKeys = await resolveQuoteForeignKeys();

    const rows = await runMysqlQuery(`
      START TRANSACTION;
      INSERT INTO cotizacion (
        fecha,
        header,
        footer,
        subtotal,
        descuento,
        total,
        monSubtotal,
        monDescuento,
        monTotal,
        monAbr,
        monTipoCambio,
        peso,
        status,
        img,
        caracteristicas,
        desglosado,
        mosDescuento,
        mosPeso,
        impuestos,
        mosFirma,
        leyendaImpuestos,
        mosParidad,
        bloqueada,
        mosDetallePaq,
        mosClaveArt,
        folioMovil,
        serieMovil,
        totalSipa,
        mosPreAntDesc,
        usu_id,
        cli_id,
        mon_id,
        vnd_id
      ) VALUES (
        ${escapeSqlText(draft.orderDate, sqlEscape)},
        ${escapeSqlText(header, sqlEscape)},
        ${escapeSqlText(footer, sqlEscape)},
        ${formatMoney(draft.subtotal)},
        0.00,
        ${formatMoney(draft.sicarTotal ?? draft.total)},
        NULL,
        NULL,
        NULL,
        ${escapeSqlText(DEFAULT_CURRENCY_ABBR, sqlEscape)},
        ${formatRate(DEFAULT_CURRENCY_EXCHANGE)},
        0.0000,
        1,
        1,
        0,
        0,
        0,
        1,
        1,
        1,
        1,
        0,
        0,
        0,
        1,
        NULL,
        NULL,
        NULL,
        NULL,
        ${foreignKeys.userId},
        ${targetCliId},
        ${foreignKeys.currencyId},
        ${foreignKeys.vendorId}
      );
      SET @cotId = LAST_INSERT_ID();
      INSERT INTO detallecot (
        cot_id,
        art_id,
        clave,
        descripcion,
        cantidad,
        unidad,
        precioCompra,
        precioNorSin,
        precioNorCon,
        precioSin,
        precioCon,
        importeCompra,
        importeNorSin,
        importeNorCon,
        importeSin,
        importeCon,
        monPrecioNorSin,
        monPrecioNorCon,
        monPrecioSin,
        monPrecioCon,
        monImporteNorSin,
        monImporteNorCon,
        monImporteSin,
        monImporteCon,
        diferencia,
        utilidad,
        descPorcentaje,
        descTotal,
        caracteristicas,
        orden
      ) VALUES ${detailValues.join(',')};
      INSERT INTO cotizacionimp (
        cot_id,
        imp_id,
        total,
        monTotal,
        subtotal,
        monSubtotal,
        tras,
        orden
      ) VALUES ${quoteTaxValues.join(',')};
      ${detailTaxValues.length > 0 ? `INSERT INTO detallecotimpuesto (cot_id, art_id, imp_id) VALUES ${detailTaxValues.join(',')};` : ''}
      SELECT @cotId;
      COMMIT;
    `);

    const insertedRow = rows[rows.length - 1];
    const cotId = Number(insertedRow || 0);
    if (!cotId) {
      throw new Error('SICAR no devolvio el numero de cotizacion creada.');
    }

    return {
      cotId,
      missingCodes: draft.missingCodes || [],
    };
  };

  const replaceQuoteDraft = async (quoteId, draft = {}, sicarCustomer = null) => {
    const cleanQuoteId = Number(quoteId || 0);
    if (cleanQuoteId <= 0) {
      throw new Error('No existe una cotizacion SICAR enlazada para actualizar.');
    }

    const header = '';
    const footer = draft.lineDiscountsIncluded ? COUPON_PRICES_FOOTER : '';
    const targetCliId = Number(sicarCustomer?.cliId || DEFAULT_CLIENT_ID || 1);
    const detailValues = buildQuoteDetailValuesSql(cleanQuoteId, draft);
    const quoteTaxValues = buildQuoteTaxValuesSql(cleanQuoteId, draft);
    const detailTaxValues = buildDetailTaxValuesSql(cleanQuoteId, draft);
    const foreignKeys = await resolveQuoteForeignKeys();

    await runMysqlQuery(`
      START TRANSACTION;
      DELETE FROM detallecotimpuesto
      WHERE cot_id = ${cleanQuoteId};
      DELETE FROM cotizacionimp
      WHERE cot_id = ${cleanQuoteId};
      DELETE FROM detallecot
      WHERE cot_id = ${cleanQuoteId};
      UPDATE cotizacion
      SET fecha = ${escapeSqlText(draft.orderDate, sqlEscape)},
          header = ${escapeSqlText(header, sqlEscape)},
          footer = ${escapeSqlText(footer, sqlEscape)},
          subtotal = ${formatMoney(draft.subtotal)},
          descuento = 0.00,
          total = ${formatMoney(draft.sicarTotal ?? draft.total)},
          monAbr = ${escapeSqlText(DEFAULT_CURRENCY_ABBR, sqlEscape)},
          monTipoCambio = ${formatRate(DEFAULT_CURRENCY_EXCHANGE)},
          peso = 0.0000,
          status = 1,
          img = 1,
          caracteristicas = 0,
          desglosado = 0,
          mosDescuento = 0,
          mosPeso = 1,
          impuestos = 1,
          mosFirma = 1,
          leyendaImpuestos = 1,
          mosParidad = 0,
          bloqueada = 0,
          mosDetallePaq = 0,
          mosClaveArt = 0,
          mosPreAntDesc = 1,
          usu_id = ${foreignKeys.userId},
          cli_id = ${targetCliId},
          mon_id = ${foreignKeys.currencyId},
          vnd_id = ${foreignKeys.vendorId}
      WHERE cot_id = ${cleanQuoteId};
      INSERT INTO detallecot (
        cot_id,
        art_id,
        clave,
        descripcion,
        cantidad,
        unidad,
        precioCompra,
        precioNorSin,
        precioNorCon,
        precioSin,
        precioCon,
        importeCompra,
        importeNorSin,
        importeNorCon,
        importeSin,
        importeCon,
        monPrecioNorSin,
        monPrecioNorCon,
        monPrecioSin,
        monPrecioCon,
        monImporteNorSin,
        monImporteNorCon,
        monImporteSin,
        monImporteCon,
        diferencia,
        utilidad,
        descPorcentaje,
        descTotal,
        caracteristicas,
        orden
      ) VALUES ${detailValues.join(',')};
      INSERT INTO cotizacionimp (
        cot_id,
        imp_id,
        total,
        monTotal,
        subtotal,
        monSubtotal,
        tras,
        orden
      ) VALUES ${quoteTaxValues.join(',')};
      ${detailTaxValues.length > 0 ? `INSERT INTO detallecotimpuesto (cot_id, art_id, imp_id) VALUES ${detailTaxValues.join(',')};` : ''}
      COMMIT;
    `);

    return {
      cotId: cleanQuoteId,
      missingCodes: draft.missingCodes || [],
    };
  };

  const assignCustomerToQuote = async (quoteId, sicarCustomer = {}) => {
    const cleanQuoteId = Number(quoteId || 0);
    const cleanCliId = Number(sicarCustomer?.cliId || 0);
    if (cleanQuoteId <= 0 || cleanCliId <= 0) {
      return;
    }

    await runMysqlQuery(`
      UPDATE cotizacion
      SET cli_id = ${cleanCliId}
      WHERE cot_id = ${cleanQuoteId}
        AND cli_id <> ${cleanCliId};
    `);
  };

  const getQuoteSnapshot = async (quoteReference = {}) => {
    const quoteId = Number(quoteReference?.cotId || 0);
    if (quoteId <= 0) {
      throw new Error('No existe una cotizacion SICAR enlazada para este pedido.');
    }

    const headerRows = await runMysqlQuery(`
      SELECT cot_id, fecha, subtotal, descuento, total, COALESCE(footer, '')
      FROM cotizacion
      WHERE cot_id = ${quoteId}
      LIMIT 1;
    `);

    if (headerRows.length === 0) {
      throw new Error('La cotizacion SICAR enlazada ya no existe.');
    }

    const [cotId, fecha, subtotal, descuento, total, footer] = headerRows[0].split('\t');
    const detailRows = await runMysqlQuery(`
      SELECT
        dc.art_id,
        dc.clave,
        dc.descripcion,
        dc.cantidad,
        dc.unidad,
        dc.precioNorSin,
        dc.precioNorCon,
        dc.precioSin,
        dc.precioCon,
        dc.importeNorSin,
        dc.importeNorCon,
        dc.importeSin,
        dc.importeCon,
        COALESCE(dc.descPorcentaje, 0),
        COALESCE(dc.descTotal, 0),
        COALESCE(tax.impIds, ''),
        COALESCE(art.servicio, 0)
      FROM detallecot dc
      LEFT JOIN articulo art ON art.art_id = dc.art_id
      LEFT JOIN (
        SELECT
          cot_id,
          art_id,
          GROUP_CONCAT(imp_id ORDER BY imp_id SEPARATOR ',') AS impIds
        FROM detallecotimpuesto
        WHERE cot_id = ${quoteId}
        GROUP BY cot_id, art_id
      ) tax ON tax.cot_id = dc.cot_id AND tax.art_id = dc.art_id
      WHERE dc.cot_id = ${quoteId}
      ORDER BY dc.orden ASC;
    `);

    const items = detailRows.map((row) => {
      const parts = row.split('\t');
      const quantity = roundQuantity(parts[3]);
      const normalPriceWithoutTax = roundMoney(parts[5]);
      const normalPrice = roundMoney(parts[6]);
      const storedPriceWithoutTax = roundMoney(parts[7]);
      const storedPrice = roundMoney(parts[8]);
      const normalSubtotalWithoutTax = roundMoney(parts[9]);
      const normalTotal = roundMoney(parts[10]);
      const storedSubtotalWithoutTax = roundMoney(parts[11]);
      const storedTotal = roundMoney(parts[12]);
      const discountPercent = roundRate(parts[13]);
      const discountTotal = roundMoney(parts[14]);
      const effectiveTotalFromDiscount =
        discountTotal > 0 ? roundMoney(Math.max(normalTotal - discountTotal, 0)) : storedTotal;
      const effectiveTotal =
        discountTotal > 0
          ? roundMoney(
              storedTotal > 0
                ? Math.min(storedTotal, effectiveTotalFromDiscount || storedTotal)
                : effectiveTotalFromDiscount
            )
          : storedTotal;
      const effectiveSubtotalWithoutTaxFromDiscount =
        discountTotal > 0 && normalTotal > 0
          ? roundMoney(normalSubtotalWithoutTax * (effectiveTotal / normalTotal))
          : storedSubtotalWithoutTax;
      const effectiveSubtotalWithoutTax =
        discountTotal > 0
          ? roundMoney(
              storedSubtotalWithoutTax > 0
                ? Math.min(
                    storedSubtotalWithoutTax,
                    effectiveSubtotalWithoutTaxFromDiscount || storedSubtotalWithoutTax
                  )
                : effectiveSubtotalWithoutTaxFromDiscount
            )
          : storedSubtotalWithoutTax;

      return {
        artId: Number(parts[0] || 0),
        code: String(parts[1] || '').trim(),
        name: String(parts[2] || '').trim(),
        description: String(parts[2] || '').trim(),
        quantity,
        unit: String(parts[4] || '').trim() || 'PZA',
        storeUnit: normalizeStoreUnitLabel(parts[4]),
        listPriceWithoutTax: normalPriceWithoutTax,
        listPrice: normalPrice,
        priceWithoutTax:
          quantity > 0 ? roundMoney(effectiveSubtotalWithoutTax / quantity) : storedPriceWithoutTax,
        price: quantity > 0 ? roundMoney(effectiveTotal / quantity) : storedPrice,
        subtotalWithoutTax: effectiveSubtotalWithoutTax,
        total: effectiveTotal,
        storedTotal,
        discountPercent,
        discountTotal,
        impIds: parseImpIds(parts[15]),
        // articulo.servicio: 0 is a physical product (Miembro Gold formula 2).
        service: Number(parts[16] || 0) !== 0,
      };
    });

    const headerDiscount = roundMoney(descuento);
    const computedSubtotalWithoutTax = roundMoney(
      items.reduce((sum, item) => sum + roundMoney(item.subtotalWithoutTax || 0), 0)
    );
    const computedTotal = roundMoney(items.reduce((sum, item) => sum + roundMoney(item.total || 0), 0));
    const headerTotal = items.length > 0 ? computedTotal : roundMoney(total);

    return {
      cotId: Number(cotId || 0),
      orderDate: String(fecha || '').trim(),
      subtotal: roundMoney(headerTotal + headerDiscount),
      netSubtotal: computedSubtotalWithoutTax > 0 ? computedSubtotalWithoutTax : roundMoney(subtotal),
      discount: headerDiscount,
      total: headerTotal,
      lineDiscountsIncluded: String(footer || '').includes('[CSM-P1]'),
      items,
    };
  };

  const buildFirebaseOrderPatchFromQuote = (order = {}, quote = {}, missingCodes = [], sicarCustomer = null) => {
    const existingItemsByCode = new Map(
      (Array.isArray(order.items) ? order.items : [])
        .map((item) => [normalizeCode(item?.codigo ?? item?.code ?? ''), item])
        .filter(([code]) => Boolean(code))
    );
    const rewardQuantityByCode = normalizeComplimentaryOrderItems(order).reduce((map, item) => {
      const code = normalizeCode(item.code);
      map.set(code, roundQuantity(Number(map.get(code) || 0) + Number(item.quantity || 0)));
      return map;
    }, new Map());
    const grossTotal = roundMoney(quote?.sicarTotal || quote?.total || 0);
    const productSubtotal = deriveQuotedProductSubtotal(
      { ...quote, sicarTotal: grossTotal },
      order
    );
    const customerDiscount = roundMoney(
      quote?.customerDiscount ??
        quote?.discount ??
        calculateOrderCouponDiscount(order, productSubtotal)
    );
    const customerTotal = roundMoney(
      quote?.customerTotal ?? Math.max(grossTotal - customerDiscount, 0)
    );

    const items = (Array.isArray(quote.items) ? quote.items : [])
      .filter((item) => {
        const normalizedCode = normalizeCode(item?.code || '');
        if (!normalizedCode) {
          return false;
        }

        if (isDeliveryServiceCode(normalizedCode)) {
          return false;
        }
        return true;
      })
      .map((item) => {
        const normalizedCode = normalizeCode(item.code);
        const existingItem = existingItemsByCode.get(normalizedCode) || null;
        const rewardQuantity = Number(rewardQuantityByCode.get(normalizedCode) || 0);
        const paidQuantity = roundQuantity(
          Math.max(Number(item.quantity || 0) - rewardQuantity, 0)
        );

        if (rewardQuantity > 0 && (!existingItem || paidQuantity <= 0)) {
          return null;
        }

        const existingPromotion = normalizeOrderSpecialPromotion(
          existingItem?.promocionEspecial ?? existingItem?.specialPromotion ?? null
        );
        const safeDescription =
          existingItem?.description && existingItem.description !== item.name
            ? existingItem.description
            : '';
        const requestedQuantity = roundQuantity(
          existingItem?.cantidadSolicitada ??
            existingItem?.requestedQuantity ??
            existingItem?.cantidad ??
            item.quantity
        );
        const actualQuantity = rewardQuantity > 0 ? paidQuantity : roundQuantity(item.quantity);
        const shouldPreserveStorePrice =
          (rewardQuantity > 0 && Boolean(existingItem)) ||
          existingItem?.precioFijo === true ||
          existingItem?.priceLocked === true ||
          Boolean(existingPromotion) ||
          (
            order?.totalAproximado !== false &&
            Number(existingItem?.precioUnitario ?? 0) > 0 &&
            Number(item?.listPrice || 0) > 0 &&
            Number(existingItem?.precioUnitario ?? 0) < Number(item.listPrice || 0)
          );
        const resolvedUnitPrice = roundRate(
          quote.lineDiscountsIncluded
            ? item.couponBaseUnitPrice ?? existingItem?.precioUnitario ?? item.price ?? 0
            : shouldPreserveStorePrice
            ? existingItem?.precioUnitario ?? item.price ?? 0
            : item.price ?? 0
        );
        const nextItem = {
          codigo: item.code,
          nombre: item.name,
          descripcion: safeDescription,
          unidad: item.storeUnit,
          cantidadSolicitada: requestedQuantity,
          cantidadReal: actualQuantity,
          cantidad: actualQuantity,
          precioUnitario: resolvedUnitPrice,
          subtotal: quote.lineDiscountsIncluded ? item.couponBaseTotal ?? roundMoney(actualQuantity * resolvedUnitPrice) : roundMoney(actualQuantity * resolvedUnitPrice),
          sourceType: 'order',
        };

        if (Number(existingItem?.precioUnitarioOriginal ?? 0) > 0) {
          nextItem.precioUnitarioOriginal = roundMoney(existingItem.precioUnitarioOriginal);
        } else if (shouldPreserveStorePrice && Number(item?.listPrice || 0) > 0) {
          nextItem.precioUnitarioOriginal = roundMoney(item.listPrice);
        }

        if (shouldPreserveStorePrice) {
          nextItem.precioFijo = true;
        }

        if (existingPromotion) {
          nextItem.promocionEspecial = existingPromotion;
        }

        if (Number(existingItem?.quantityStep || 0) > 0) {
          nextItem.quantityStep = Number(existingItem.quantityStep);
        }

        if (Number(existingItem?.minQuantity || 0) > 0) {
          nextItem.minQuantity = Number(existingItem.minQuantity);
        }

        return nextItem;
      })
      .filter(Boolean);
    const nowIso = new Date().toISOString();
    const nextCustomerSignature = buildCustomerVisibleOrderSignature({
      items,
      subtotalEstimado: productSubtotal,
      descuentoCupon: customerDiscount,
      deliveryFee: order.deliveryFee,
      total: customerTotal,
    });
    const currentCustomerSignature = buildCustomerVisibleOrderSignature(order);
    const customerVisibleChange = nextCustomerSignature !== currentCustomerSignature;
    const currentCustomerUpdateRevision = String(order?.sicarQuote?.customerUpdateRevision || '').trim();
    const customerUpdateRevision = customerVisibleChange ? nowIso : currentCustomerUpdateRevision;

    return {
      items,
      pedido: buildOrderText(items, order.observaciones, {
        subtotal: productSubtotal,
        total: customerTotal,
        discount: customerDiscount,
        deliveryFee: order.deliveryFee,
        deliveryFeeOriginal: order.deliveryFeeOriginal,
        deliveryFree: order.deliveryFree,
        deliveryDistanceKm: order.deliveryDistanceKm,
        metodoPago: order.metodoPago,
        totalLabel: 'Total actualizado de pedido',
        subtotalLabel: 'Subtotal actualizado',
        rewardRedemption: order.rewardRedemption,
        firstOrderReward: order.firstOrderReward,
        order,
      }),
      subtotalEstimado: productSubtotal,
      descuentoCupon: customerDiscount,
      discountBenefit: order?.discountBenefit
        ? {
            ...order.discountBenefit,
            amount: customerDiscount,
            savings: customerDiscount,
          }
        : null,
      total: customerTotal,
      totalAproximado: false,
      totalActualizadoPorSicar: true,
      totalActualizadoAt: nowIso,
      sicarQuote: {
        lineDiscountsIncluded: quote.lineDiscountsIncluded === true,
        status: missingCodes.length > 0 ? 'partial' : 'linked',
        cotId: quote.cotId,
        appOrderNumber: Number(order.id || 0),
        appOrderCode: formatAppOrderCode(order),
        orderDate: quote.orderDate,
        cliId: Number(sicarCustomer?.cliId || order?.sicarQuote?.cliId || 0),
        clientCode: normalizeCode(sicarCustomer?.clave || order?.sicarQuote?.clientCode || ''),
        clientName: normalizeText(sicarCustomer?.name || order?.cliente || ''),
        subtotal: productSubtotal,
        discount: customerDiscount,
        total: grossTotal,
        grossTotal,
        customerTotal,
        missingCodes,
        lastSyncedAt: nowIso,
        lastAppliedAt: nowIso,
        customerUpdateRevision,
        customerUpdatePending:
          customerVisibleChange || Boolean(order?.sicarQuote?.customerUpdatePending),
        // IVA-free base for Miembro Gold formula 2, used only for orders placed
        // from the activation (storeRewardsSync). Inert data before that.
        goldBasis: buildGoldOnlineBasis(quote, { isDeliveryCode: isDeliveryServiceCode }),
      },
    };
  };

  const syncOrderQuoteInternal = async (orderKey, options = {}) => {
    await ensureAuthenticatedFirebaseSession();

    const applyToFirebase = options.applyToFirebase === true;
    const order = await getOrderByKey(orderKey);

    if (!order) {
      throw new Error('No se encontro el pedido en Firebase.');
    }

    if (!isAssignedBranch(order)) {
      throw new Error(`El pedido pertenece a ${getOrderBranchId(order)} y este integrador procesa ${assignedBranchId}.`);
    }

    if (!isQuoteEligibleOrder(order)) {
      throw new Error('El pedido necesita al menos un articulo con codigo SICAR para crear la cotizacion.');
    }

    const sicarCustomer = await ensureSicarCustomerForOrder(orderKey, order);
    let quoteReference = await getQuoteByOrderReference(order);
    let missingCodes = [];
    let createdQuote = false;
    const draft = await buildQuoteDraft(order);

    if (!quoteReference) {
      const created = await insertQuoteDraft(order, draft, sicarCustomer);
      createdQuote = true;
      missingCodes = Array.isArray(created.missingCodes) ? created.missingCodes : [];
      quoteReference = { cotId: created.cotId };
    } else {
      const replaced = await replaceQuoteDraft(quoteReference.cotId, draft, sicarCustomer);
      missingCodes = Array.isArray(replaced.missingCodes) ? replaced.missingCodes : [];
    }

    if (!quoteReference?.cotId) {
      throw new Error('No se pudo localizar la cotizacion SICAR para este pedido.');
    }

    const quote = await getQuoteSnapshot(quoteReference);
    const customerQuote = resolveSicarCustomerQuote(quote, order, normalizeComplimentaryOrderItems(order));
    const quoteStatus = missingCodes.length > 0 ? 'partial' : 'synced';
    const quoteMetaPatch = {
      lineDiscountsIncluded: customerQuote.lineDiscountsIncluded === true,
      status: quoteStatus,
      cotId: customerQuote.cotId,
      appOrderNumber: Number(order.id || 0),
      appOrderCode: formatAppOrderCode(order),
      orderDate: customerQuote.orderDate,
      cliId: Number(sicarCustomer?.cliId || 0),
      clientCode: normalizeCode(sicarCustomer?.clave),
      clientName: normalizeText(sicarCustomer?.name || order?.cliente),
      subtotal: roundMoney(customerQuote.productSubtotal || 0),
      discount: roundMoney(customerQuote.discount || 0),
      total: roundMoney(customerQuote.total || 0),
      grossTotal: roundMoney(customerQuote.sicarTotal || customerQuote.total || 0),
      customerTotal: roundMoney(customerQuote.customerTotal || 0),
      missingCodes,
      syncedAt: new Date().toISOString(),
      lastSyncedAt: new Date().toISOString(),
    };

    if (applyToFirebase) {
      const orderPatch = buildFirebaseOrderPatchFromQuote(order, customerQuote, missingCodes, sicarCustomer);
      await updateDatabaseRef(ref(database, `${STORE_ORDERS_PATH}/${orderKey}`), orderPatch);
      await syncLinkedQuoteWatch(orderKey, order, customerQuote, { applyToFirebase: true });
    } else {
      await updateOrderQuoteStatus(orderKey, quoteMetaPatch);
      await syncLinkedQuoteWatch(orderKey, order, customerQuote, { applyToFirebase: false });
    }

    if (options.fromQueue === true) {
      await clearQueueEntry(orderKey);
    }

    return {
      orderKey,
      appOrderNumber: Number(order.id || 0),
      appOrderCode: String(order?.orderNumber || '').trim(),
      createdQuote,
      quote: customerQuote,
      missingCodes,
      sicarCustomer,
      whatsappMessage: buildCustomerQuoteMessage(order, customerQuote),
      customerPhone: String(order.telefono || '').trim(),
      customerName: String(order.cliente || '').trim(),
    };
  };

  const refreshLinkedQuotes = async () => {
    await ensureAuthenticatedFirebaseSession();

    if (linkedQuotesRefreshing) {
      return;
    }

    linkedQuotesRefreshing = true;
    state.refreshingLinkedQuotes = true;
    state.lastLinkedRefreshAt = new Date().toISOString();

    try {
      const snapshot = await get(getBranchScopedQuery(LINKED_QUOTES_PATH));
      const linkedQuotes = snapshot.val() || {};
      const entries = Object.entries(linkedQuotes).sort(
        (left, right) => Number(left[1]?.appOrderNumber || 0) - Number(right[1]?.appOrderNumber || 0)
      );

      state.watchedQuotesCount = entries.length;

      for (const [orderKey, watchEntry] of entries) {
        try {
          if (runningOrderPromises.has(orderKey)) continue;
          const order = await getOrderByKey(orderKey);

          if (order && !isAssignedBranch(order)) {
            continue;
          }

          if (!order || !isQuoteEligibleOrder(order) || isFinalStoreStatus(order.estado)) {
            await updateDatabaseRef(ref(database), {
              [`${LINKED_QUOTES_PATH}/${orderKey}`]: null,
            });
            continue;
          }

          const cotId = Number(watchEntry?.cotId || order?.sicarQuote?.cotId || 0);
          if (cotId <= 0) {
            await updateDatabaseRef(ref(database), {
              [`${LINKED_QUOTES_PATH}/${orderKey}`]: null,
            });
            continue;
          }

          const quoteSnapshot = await getQuoteSnapshot({ cotId });
          let quote = resolveSicarCustomerQuote(quoteSnapshot, order, normalizeComplimentaryOrderItems(order));
          const fingerprint = buildQuoteFingerprint(quote);
          const knownFingerprint = String(watchEntry?.lastObservedFingerprint || '').trim();

          if (!knownFingerprint) {
            await syncLinkedQuoteWatch(orderKey, order, quote, {
              applyToFirebase: order?.totalAproximado === false,
            });
            continue;
          }

          if (knownFingerprint === fingerprint) {
            continue;
          }

          const missingCodes = Array.isArray(order?.sicarQuote?.missingCodes)
            ? order.sicarQuote.missingCodes
            : [];
          let orderPatch = buildFirebaseOrderPatchFromQuote(order, quote, missingCodes);
          if (needsCouponRepricing(quote, order, orderPatch.items)) {
            const reweightedOrder = { ...order, items: orderPatch.items };
            const draft = await buildQuoteDraft(reweightedOrder);
            const rows = await runMysqlQuery(buildCouponRepricingSql(cotId, quoteSnapshot, draft));
            if (Number(rows[rows.length - 1]) !== 1) {
              throw new Error('La cotizacion cambio durante el calculo del cupon. Se reintentara sin sobrescribirla.');
            }
            quote = resolveSicarCustomerQuote(await getQuoteSnapshot({ cotId }), reweightedOrder, normalizeComplimentaryOrderItems(order));
            orderPatch = buildFirebaseOrderPatchFromQuote(order, quote, missingCodes);
          }
          await updateDatabaseRef(ref(database, `${STORE_ORDERS_PATH}/${orderKey}`), orderPatch);
          await syncLinkedQuoteWatch(orderKey, order, quote, { applyToFirebase: true });

          const nowIso = new Date().toISOString();
          state.lastAutoApplyAt = nowIso;
          state.lastSuccessAt = nowIso;
          state.lastProcessedOrderKey = orderKey;
          state.lastQuoteId = Number(quote.cotId || 0);
        } catch (error) {
          state.lastError = String(
            error?.message || error || `No se pudo refrescar la cotizacion SICAR del pedido ${orderKey}.`
          );
        }
      }
    } catch (error) {
      state.lastError = String(error?.message || error || 'No se pudieron refrescar las cotizaciones enlazadas.');
    } finally {
      linkedQuotesRefreshing = false;
      state.refreshingLinkedQuotes = false;
    }
  };

  const scheduleLinkedQuotesRefresh = (delayMs = LINKED_QUOTES_REFRESH_MS) => {
    if (linkedQuotesRefreshTimer) {
      clearTimeout(linkedQuotesRefreshTimer);
    }

    linkedQuotesRefreshTimer = setTimeout(() => {
      refreshLinkedQuotes()
        .catch(() => {})
        .finally(() => {
          scheduleLinkedQuotesRefresh(LINKED_QUOTES_REFRESH_MS);
        });
    }, Math.max(1000, Number(delayMs || LINKED_QUOTES_REFRESH_MS)));
  };

  const syncOrderQuote = async (orderKey, options = {}) => {
    const cleanOrderKey = String(orderKey || '').trim();
    if (!cleanOrderKey) {
      throw new Error('Falta el identificador del pedido.');
    }

    if (runningOrderPromises.has(cleanOrderKey)) {
      return runningOrderPromises.get(cleanOrderKey);
    }

    const promise = Promise.resolve()
      .then(() => syncOrderQuoteInternal(cleanOrderKey, options))
      .finally(() => {
        runningOrderPromises.delete(cleanOrderKey);
      });

    runningOrderPromises.set(cleanOrderKey, promise);
    return promise;
  };

  const processQueue = async () => {
    if (state.processing) {
      processRequested = true;
      return;
    }

    state.processing = true;
    state.lastRunAt = new Date().toISOString();
    state.lastError = '';

    try {
      const snapshot = await get(getBranchScopedQuery(QUOTE_QUEUE_PATH));
      const queueData = snapshot.val() || {};
      const queueEntries = Object.entries(queueData)
        .filter(([, value]) =>
          String(value?.status || '').trim().toLowerCase() === 'pending' && isAssignedBranch(value)
        )
        .sort((left, right) => Number(left[1]?.requestedAt || 0) - Number(right[1]?.requestedAt || 0));

      state.pendingCount = queueEntries.length;

      for (const [orderKey, entry] of queueEntries) {
        try {
          const queuedOrder = await getOrderByKey(orderKey);
          if (!queuedOrder || !isAssignedBranch(queuedOrder)) {
            continue;
          }

          const result = await syncOrderQuote(orderKey, { applyToFirebase: true, fromQueue: true });
          await updateDatabaseRef(ref(database, `${STORE_ORDERS_PATH}/${orderKey}/sicarQuote`), {
            status: result.missingCodes.length > 0 ? 'partial' : 'synced',
            cotId: result.quote.cotId,
            appOrderNumber: Number(result.appOrderNumber || 0),
            appOrderCode: String(result.appOrderCode || '').trim(),
            orderDate: result.quote.orderDate,
            subtotal: result.quote.productSubtotal || result.quote.subtotal,
            discount: result.quote.discount,
            total: result.quote.total,
            grossTotal: result.quote.sicarTotal || result.quote.total,
            customerTotal: result.quote.customerTotal || 0,
            missingCodes: result.missingCodes,
            syncedAt: new Date().toISOString(),
            createdQuote: result.createdQuote,
          });
          await clearQueueEntry(orderKey);
          state.syncedCount += 1;
          state.lastProcessedOrderKey = orderKey;
          state.lastQuoteId = Number(result.quote.cotId || 0);
          state.lastSuccessAt = new Date().toISOString();
        } catch (error) {
          await markQueueAsError(orderKey, entry, error);
          state.lastError = String(error?.message || error || 'Fallo desconocido en cola SICAR.');
        }
      }

      state.pendingCount = 0;
    } catch (error) {
      state.lastError = String(error?.message || error || 'No se pudo procesar la cola SICAR.');
    } finally {
      state.processing = false;
      if (processRequested) {
        processRequested = false;
        setTimeout(() => {
          processQueue().catch(() => {});
        }, 50);
      }
    }
  };

  const clearAutoSyncRetry = () => {
    if (autoSyncRetryTimer) {
      clearTimeout(autoSyncRetryTimer);
      autoSyncRetryTimer = null;
    }
    state.nextRetryAt = '';
  };

  const scheduleAutoSyncRetry = () => {
    if (!autoSyncEnabled || queueListenerStarted || autoSyncRetryTimer) {
      return;
    }

    const delayMs = Math.max(AUTO_SYNC_RETRY_INITIAL_MS, autoSyncRetryDelayMs);
    state.retryAttempt += 1;
    state.nextRetryAt = new Date(Date.now() + delayMs).toISOString();

    autoSyncRetryTimer = setTimeout(() => {
      autoSyncRetryTimer = null;
      state.nextRetryAt = '';
      initAutoSync();
    }, delayMs);

    autoSyncRetryDelayMs = Math.min(delayMs * 2, AUTO_SYNC_RETRY_MAX_MS);
  };

  const resetListenerState = () => {
    queueUnsubscribe = null;
    queueListenerStarted = false;
    state.listening = false;
    if (linkedQuotesRefreshTimer) {
      clearTimeout(linkedQuotesRefreshTimer);
      linkedQuotesRefreshTimer = null;
    }
    linkedQuotesRefreshing = false;
    state.refreshingLinkedQuotes = false;
  };

  const initAutoSync = () => {
    autoSyncEnabled = true;
    if (queueListenerStarted || autoSyncStarting) {
      return;
    }

    clearAutoSyncRetry();
    autoSyncStarting = true;
    ensureAuthenticatedFirebaseSession()
      .then(() => {
        queueListenerStarted = true;
        queueUnsubscribe = onValue(
          getBranchScopedQuery(QUOTE_QUEUE_PATH),
          (snapshot) => {
            const queueData = snapshot.val() || {};
            state.pendingCount = Object.values(queueData).filter(
              (entry) =>
                String(entry?.status || '').trim().toLowerCase() === 'pending' && isAssignedBranch(entry)
            ).length;
            processQueue().catch(() => {});
          },
          (error) => {
            state.lastError = String(error?.message || error || 'No se pudo escuchar la cola SICAR.');
            resetListenerState();
            refreshAuthenticatedFirebaseSession()
              .catch(() => {})
              .finally(() => scheduleAutoSyncRetry());
          }
        );
        state.listening = true;
        state.retryAttempt = 0;
        state.nextRetryAt = '';
        autoSyncRetryDelayMs = AUTO_SYNC_RETRY_INITIAL_MS;
        seedLinkedQuoteWatchesFromOrders().catch((error) => {
          state.lastError = String(error?.message || error || 'No se pudieron preparar las cotizaciones enlazadas.');
        });
        scheduleLinkedQuotesRefresh(1500);
      })
      .catch((error) => {
        state.lastError = String(
          error?.message || error || 'No se pudo autenticar el integrador SICAR contra Firebase.'
        );
        scheduleAutoSyncRetry();
      })
      .finally(() => {
        autoSyncStarting = false;
      });
  };

  const stopAutoSync = () => {
    autoSyncEnabled = false;
    autoSyncStarting = false;
    clearAutoSyncRetry();
    if (typeof queueUnsubscribe === 'function') {
      queueUnsubscribe();
    }
    resetListenerState();
  };

  return {
    state,
    initAutoSync,
    stopAutoSync,
    syncOrderQuote,
  };
}
