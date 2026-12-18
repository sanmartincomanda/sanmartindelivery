import {
  get,
  limitToLast,
  onValue,
  orderByChild,
  query,
  ref,
  runTransaction,
  set,
  update,
} from 'firebase/database';
import { database } from '../firebase.js';
import {
  calculateEarnedRewardPoints,
  DEFAULT_STORE_REWARD_SETTINGS,
  normalizeStoreRewardSettings,
} from './storeRewardFormula.js';

export { calculateEarnedRewardPoints, DEFAULT_STORE_REWARD_SETTINGS, normalizeStoreRewardSettings };

export const STORE_REWARD_SETTINGS_PATH = 'storeRewardSettings';
export const STORE_REWARDS_PATH = 'storeRewards';
export const STORE_REWARD_ACCOUNTS_PATH = 'storeRewardAccounts';
export const STORE_REWARD_TRANSACTIONS_PATH = 'storeRewardTransactions';
export const STORE_ORDER_REWARD_REDEMPTIONS_PATH = 'storeOrderRewardRedemptions';
export const STORE_REWARD_SENT_STATUS_EFFECTIVE_DATE = '2026-09-16';

export const isStoreRewardCreditReadyOrder = (order = {}) => {
  const status = String(order?.estado || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

  if (status.includes('entregado')) {
    return true;
  }

  return (
    status.includes('enviado') &&
    String(order?.fecha || '').trim() >= STORE_REWARD_SENT_STATUS_EFFECTIVE_DATE
  );
};

export const STORE_REWARD_TYPES = {
  SINGLE_PRODUCT: 'single_product',
  CHOICE: 'choice',
  COMBO: 'combo',
};

export const STORE_REWARD_TRANSACTION_TYPES = {
  EARNED: 'earned',
  REDEEMED: 'redeemed',
  REVERSED: 'reversed',
  ADJUSTED: 'adjusted',
};

const DEFAULT_REWARD_ACCOUNT = {
  customerId: '',
  pointsBalance: 0,
  lifetimePointsEarned: 0,
  lifetimePointsRedeemed: 0,
  holds: {},
  pendingReservationId: '',
  earnedOrderPoints: {},
  settledReservationIds: {},
  releasedReservationIds: {},
  updatedAt: 0,
  createdAt: 0,
};

const REWARD_SEED_PRODUCT_CODES = {
  tortaCasera: '7434001100064',
  tortaChimichurri: '7434001100927',
  tortaJalapeno: '7434001100934',
  newYork: '00047',
  tBone: '00052',
  ribEye: '00049',
};

const roundMoney = (value) => Number(Number(value || 0).toFixed(2));
const roundPoints = (value) => Math.max(0, Math.trunc(Number(value || 0)));
// Balances can be negative after an annulment or a return (Miembro Gold, decision 6).
const roundSignedPoints = (value) => Math.trunc(Number(value || 0)) || 0;
const roundPercent = (value) => Number(Number(value || 0).toFixed(2));

const sanitizeRewardId = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const sanitizeTransactionKey = (value = '') =>
  String(value || '')
    .trim()
    .replace(/[.#$/[\]]/g, '_');

const sanitizeChoiceGroup = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const normalizeBool = (value, fallback = true) => {
  if (value === undefined || value === null) {
    return Boolean(fallback);
  }

  return value === true || value === 'true' || value === 1 || value === '1';
};

const normalizeRewardTimestamp = (value, fallback = 0) => {
  const numeric = Number(value ?? fallback ?? 0);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};

export const getStoreRewardKey = (rewardId) => sanitizeRewardId(rewardId).replace(/[.#$/[\]]/g, '_');

export const getStoreRewardTransactionKey = (value) => sanitizeTransactionKey(value);

export const calculateStoreRewardRequiredSpend = (pointsRequired, settings = DEFAULT_STORE_REWARD_SETTINGS) => {
  const normalizedSettings = normalizeStoreRewardSettings(settings);
  const safePoints = Math.max(0, roundPoints(pointsRequired));
  if (safePoints <= 0) {
    return 0;
  }

  const spend = (safePoints * normalizedSettings.amountPerPoint) / Math.max(1, normalizedSettings.pointsPerAmount);
  return roundMoney(spend);
};

export const calculateStoreRewardWeightPercent = (reward = {}, settings = DEFAULT_STORE_REWARD_SETTINGS) => {
  const requiredSpend = calculateStoreRewardRequiredSpend(reward?.pointsRequired, settings);
  if (requiredSpend <= 0) {
    return 0;
  }

  return roundPercent((roundMoney(reward?.internalCost || 0) / requiredSpend) * 100);
};

export const normalizeStoreRewardItem = (item = {}, rewardId = '', index = 0) => {
  const source = item || {};
  const productCode = String(source.productCode ?? source.code ?? '').trim();
  const choiceGroup = sanitizeChoiceGroup(source.choiceGroup || '');
  const id =
    sanitizeRewardId(source.id || '') ||
    sanitizeRewardId(`${rewardId}_${choiceGroup || productCode || `item_${index + 1}`}`);

  return {
    id,
    productCode,
    quantity: Math.max(1, Number(source.quantity || 1)),
    internalCost: roundMoney(source.internalCost || 0),
    isChoiceOption: normalizeBool(source.isChoiceOption, false),
    choiceGroup,
    choiceLabel: String(source.choiceLabel || '').trim(),
    sortOrder: Number(source.sortOrder ?? (index + 1) * 10) || (index + 1) * 10,
  };
};

export const normalizeStoreReward = (reward = {}, fallback = {}) => {
  const source = reward || {};
  const backup = fallback || {};
  const name = String(source.name ?? backup.name ?? '').trim();
  const id = sanitizeRewardId(source.id ?? backup.id ?? name);
  const rewardType = String(
    source.rewardType ?? backup.rewardType ?? STORE_REWARD_TYPES.SINGLE_PRODUCT
  ).trim();

  const normalizedItems = (Array.isArray(source.items) ? source.items : backup.items || [])
    .map((item, index) => normalizeStoreRewardItem(item, id, index))
    .filter((item) => item.id && item.productCode);

  return {
    id,
    name: name || id,
    description: String(source.description ?? backup.description ?? '').trim(),
    pointsRequired: Math.max(0, roundPoints(source.pointsRequired ?? backup.pointsRequired ?? 0)),
    internalCost: roundMoney(source.internalCost ?? backup.internalCost ?? 0),
    minPurchaseAmount: roundMoney(source.minPurchaseAmount ?? backup.minPurchaseAmount ?? 0),
    active: normalizeBool(source.active, backup.active ?? true),
    available: normalizeBool(source.available, backup.available ?? true),
    displayOrder: Number(source.displayOrder ?? backup.displayOrder ?? 999) || 999,
    rewardType:
      Object.values(STORE_REWARD_TYPES).includes(rewardType) ? rewardType : STORE_REWARD_TYPES.SINGLE_PRODUCT,
    image: String(source.image ?? backup.image ?? '').trim(),
    imageProductCode: String(source.imageProductCode ?? backup.imageProductCode ?? '').trim(),
    deleted: normalizeBool(source.deleted, backup.deleted ?? false),
    maxPerOrder: Math.max(1, roundPoints(source.maxPerOrder ?? backup.maxPerOrder ?? 1)),
    notCashRedeemable: normalizeBool(source.notCashRedeemable, backup.notCashRedeemable ?? true),
    items: normalizedItems,
    createdAt: normalizeRewardTimestamp(source.createdAt, backup.createdAt),
    updatedAt: normalizeRewardTimestamp(source.updatedAt, backup.updatedAt),
  };
};

const positiveTimestampOrNull = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const normalizeGoldExpiryState = (value) => {
  if (!value || typeof value !== 'object') return null;
  const unrecorded = value.unrecorded && typeof value.unrecorded === 'object' ? value.unrecorded : null;
  return {
    anchorAt: Math.max(0, Number(value.anchorAt) || 0),
    appliedPeriods: Math.max(0, Math.trunc(Number(value.appliedPeriods) || 0)),
    ...(unrecorded && Object.keys(unrecorded).length > 0 ? { unrecorded } : {}),
  };
};

export const normalizeStoreRewardAccount = (account = {}, customerId = '') => {
  const source = account || {};

  return {
    customerId: String(source.customerId || customerId || '').trim(),
    pointsBalance: roundSignedPoints(source.pointsBalance),
    lifetimePointsEarned: Math.max(0, roundPoints(source.lifetimePointsEarned || 0)),
    lifetimePointsRedeemed: Math.max(0, roundPoints(source.lifetimePointsRedeemed || 0)),
    holds: source.holds && typeof source.holds === 'object' ? source.holds : {},
    pendingReservationId: String(source.pendingReservationId || '').trim(),
    earnedOrderPoints:
      source.earnedOrderPoints && typeof source.earnedOrderPoints === 'object'
        ? source.earnedOrderPoints
        : {},
    settledReservationIds:
      source.settledReservationIds && typeof source.settledReservationIds === 'object'
        ? source.settledReservationIds
        : {},
    releasedReservationIds:
      source.releasedReservationIds && typeof source.releasedReservationIds === 'object'
        ? source.releasedReservationIds
        : {},
    updatedAt: normalizeRewardTimestamp(source.updatedAt),
    createdAt: normalizeRewardTimestamp(source.createdAt),
    // Miembro Gold expiry warning, written by the server a week before points
    // expire: { at, points }. Shown only while the invoice program is on.
    goldExpiryNotice:
      source.goldExpiryNotice &&
      Number(source.goldExpiryNotice.at) > 0 &&
      Math.trunc(Number(source.goldExpiryNotice.points)) > 0
        ? { at: Number(source.goldExpiryNotice.at), points: Math.trunc(Number(source.goldExpiryNotice.points)) }
        : null,
    // Miembro Gold expiry, kept here so every transaction below writes them back
    // (docs/gold-sicar-qr-plan.md, section 15): when the daily job must look at
    // the account (indexed), what it already applied, and the last manual
    // addition, which counts as earning for the 3 months without earning.
    goldExpiryCheckAt: positiveTimestampOrNull(source.goldExpiryCheckAt),
    goldExpiryState: normalizeGoldExpiryState(source.goldExpiryState),
    goldLastManualEarnAt: positiveTimestampOrNull(source.goldLastManualEarnAt),
  };
};

export const getStoreRewardChoiceGroups = (reward = {}) => {
  const groups = new Map();

  (Array.isArray(reward.items) ? reward.items : []).forEach((item) => {
    if (!item?.isChoiceOption || !item?.choiceGroup) {
      return;
    }

    if (!groups.has(item.choiceGroup)) {
      groups.set(item.choiceGroup, []);
    }

    groups.get(item.choiceGroup).push(item);
  });

  return Array.from(groups.entries()).map(([choiceGroup, items]) => ({
    choiceGroup,
    items: [...items].sort((left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0)),
  }));
};

export const getStoreRewardFixedItems = (reward = {}) =>
  (Array.isArray(reward.items) ? reward.items : [])
    .filter((item) => !item?.isChoiceOption)
    .sort((left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0));

export const getStoreRewardChoiceItem = (reward = {}, choiceGroup = '', selectedProductCode = '') => {
  const normalizedGroup = sanitizeChoiceGroup(choiceGroup);
  const normalizedCode = String(selectedProductCode || '').trim();

  return (Array.isArray(reward.items) ? reward.items : []).find(
    (item) =>
      item?.isChoiceOption &&
      item?.choiceGroup === normalizedGroup &&
      String(item.productCode || '').trim() === normalizedCode
  ) || null;
};

export const resolveStoreRewardImage = (reward = {}, catalogByCode = {}) => {
  const directImage = String(reward.image || '').trim();
  if (directImage) {
    return directImage;
  }

  const imageProductCode = String(reward.imageProductCode || '').trim();
  const fallbackCode =
    imageProductCode ||
    String(getStoreRewardFixedItems(reward)[0]?.productCode || '').trim() ||
    String(getStoreRewardChoiceGroups(reward)[0]?.items?.[0]?.productCode || '').trim();

  return catalogByCode[fallbackCode]?.image || '';
};

export const hydrateStoreReward = (reward = {}, catalog = []) => {
  const normalizedReward = normalizeStoreReward(reward);
  const catalogByCode = Object.fromEntries(
    (Array.isArray(catalog) ? catalog : []).map((product) => [String(product.code || '').trim(), product])
  );

  const hydratedItems = normalizedReward.items.map((item) => {
    const linkedProduct = catalogByCode[item.productCode] || null;
    return {
      ...item,
      productName: linkedProduct?.name || item.choiceLabel || item.productCode,
      productImage: linkedProduct?.image || '',
      productUnit: linkedProduct?.unit || '',
    };
  });

  return {
    ...normalizedReward,
    items: hydratedItems,
    requiredSpend: calculateStoreRewardRequiredSpend(normalizedReward.pointsRequired),
    rewardWeightPercent: calculateStoreRewardWeightPercent(normalizedReward),
    image: resolveStoreRewardImage(normalizedReward, catalogByCode),
  };
};

export const mergeStoreRewards = (remoteRewards = {}, catalog = []) =>
  Object.values(remoteRewards || {})
    .filter(Boolean)
    .map((reward) => hydrateStoreReward(reward, catalog))
    .filter((reward) => reward.id && reward.deleted !== true)
    .sort(
      (left, right) =>
        Number(left.displayOrder || 0) - Number(right.displayOrder || 0) ||
        Number(left.pointsRequired || 0) - Number(right.pointsRequired || 0) ||
        String(left.name || '').localeCompare(String(right.name || ''), 'es-NI', {
          sensitivity: 'base',
          numeric: true,
        })
    );

export const buildStoreRewardRedemptionSnapshot = (reward = {}, selection = {}, catalog = []) => {
  const hydratedReward = hydrateStoreReward(reward, catalog);
  const selectedItems = [...getStoreRewardFixedItems(hydratedReward)];
  const selectedChoices = {};

  getStoreRewardChoiceGroups(hydratedReward).forEach((group) => {
    const preferredCode = String(selection?.choices?.[group.choiceGroup] || group.items?.[0]?.productCode || '').trim();
    const selectedChoice = group.items.find(
      (item) => String(item.productCode || '').trim() === preferredCode
    ) || group.items[0];

    if (selectedChoice) {
      selectedItems.push(selectedChoice);
      selectedChoices[group.choiceGroup] = String(selectedChoice.productCode || '').trim();
    }
  });

  return {
    reservationId: String(selection?.reservationId || '').trim(),
    rewardId: hydratedReward.id,
    rewardName: hydratedReward.name,
    rewardDescription: hydratedReward.description,
    rewardType: hydratedReward.rewardType,
    pointsRedeemed: hydratedReward.pointsRequired,
    minPurchaseAmount: hydratedReward.minPurchaseAmount,
    image: hydratedReward.image || '',
    imageProductCode: hydratedReward.imageProductCode || '',
    choiceSelections: selectedChoices,
    items: selectedItems.map((item) => ({
      id: item.id,
      productCode: String(item.productCode || '').trim(),
      productName: item.productName || item.choiceLabel || item.productCode,
      productImage: item.productImage || '',
      quantity: Math.max(1, Number(item.quantity || 1)),
      internalCost: roundMoney(item.internalCost || 0),
      choiceGroup: item.choiceGroup || '',
      isChoiceOption: Boolean(item.isChoiceOption),
    })),
    requestedAt: Date.now(),
    status: 'reserved',
  };
};

export const normalizeStoreRewardRedemption = (rewardRedemption = {}) => {
  if (!rewardRedemption || typeof rewardRedemption !== 'object') {
    return null;
  }

  const cleanRewardId = String(rewardRedemption.rewardId || '').trim();
  const cleanRewardName = String(rewardRedemption.rewardName || '').trim();
  const cleanReservationId = String(rewardRedemption.reservationId || '').trim();
  const normalizedItems = (Array.isArray(rewardRedemption.items) ? rewardRedemption.items : [])
    .map((item) => ({
      id: String(item?.id || '').trim(),
      productCode: String(item?.productCode || '').trim(),
      productName: String(item?.productName || item?.choiceLabel || '').trim(),
      productImage: String(item?.productImage || '').trim(),
      quantity: Math.max(1, Number(item?.quantity || 1)),
      internalCost: roundMoney(item?.internalCost || 0),
      choiceGroup: String(item?.choiceGroup || '').trim(),
      isChoiceOption: Boolean(item?.isChoiceOption),
    }))
    .filter((item) => item.productCode && item.productName);

  if (!cleanRewardId || !cleanRewardName || normalizedItems.length === 0) {
    return null;
  }

  const choiceSelections =
    rewardRedemption.choiceSelections && typeof rewardRedemption.choiceSelections === 'object'
      ? Object.fromEntries(
          Object.entries(rewardRedemption.choiceSelections)
            .map(([group, productCode]) => [sanitizeChoiceGroup(group), String(productCode || '').trim()])
            .filter(([group, productCode]) => group && productCode)
        )
      : {};

  return {
    reservationId: cleanReservationId,
    rewardId: cleanRewardId,
    rewardName: cleanRewardName,
    rewardDescription: String(rewardRedemption.rewardDescription || '').trim(),
    rewardType: String(rewardRedemption.rewardType || STORE_REWARD_TYPES.SINGLE_PRODUCT).trim(),
    pointsRedeemed: Math.max(0, roundPoints(rewardRedemption.pointsRedeemed || 0)),
    minPurchaseAmount: roundMoney(rewardRedemption.minPurchaseAmount || 0),
    image: String(rewardRedemption.image || '').trim(),
    imageProductCode: String(rewardRedemption.imageProductCode || '').trim(),
    choiceSelections,
    items: normalizedItems,
    requestedAt: normalizeRewardTimestamp(rewardRedemption.requestedAt, Date.now()),
    status: String(rewardRedemption.status || 'reserved').trim() || 'reserved',
  };
};

export const getStoreRewardRedemptionLabel = (rewardRedemption = {}) =>
  String(rewardRedemption?.rewardName || '').trim() || 'Premio Miembro Gold';

export const STORE_REWARD_REDEMPTION_CART_LABEL = 'CANJE DE Membresia Gold';

export const buildStoreRewardRedemptionTextLines = (rewardRedemption = {}) => {
  const normalizedRewardRedemption = normalizeStoreRewardRedemption(rewardRedemption);
  if (!normalizedRewardRedemption) {
    return [];
  }

  const selectedItems = normalizedRewardRedemption.items;
  if (selectedItems.length === 0) {
    return [];
  }

  const lines = [
    'Canje Miembro Gold:',
    `- ${STORE_REWARD_REDEMPTION_CART_LABEL} | C$0.00`,
    `  Premio: ${getStoreRewardRedemptionLabel(normalizedRewardRedemption)}`,
  ];

  selectedItems.forEach((item) => {
    const quantity = Math.max(1, Number(item.quantity || 1));
    const itemName =
      String(item.productName || item.choiceLabel || item.productCode || 'Producto premio').trim() ||
      'Producto premio';
    lines.push(`  Incluye: ${quantity} x ${itemName}`);
  });

  if (Number(normalizedRewardRedemption.pointsRedeemed || 0) > 0) {
    lines.push(`  Canjeado con ${roundPoints(normalizedRewardRedemption.pointsRedeemed)} puntos.`);
  }

  return lines;
};

export const resolveStoreRewardOrderFinalAmount = (order = {}) => {
  const sicarSubtotal = roundMoney(order?.sicarQuote?.subtotal || 0);
  if (order?.totalAproximado === false && sicarSubtotal > 0) {
    return sicarSubtotal;
  }

  const sicarTotal = roundMoney(order?.sicarQuote?.total || 0);
  if (order?.totalAproximado === false && sicarTotal > 0) {
    const deliveryFee = roundMoney(order?.deliveryFee || 0);
    return roundMoney(Math.max(0, sicarTotal - deliveryFee));
  }

  const subtotal = roundMoney(order?.subtotalEstimado || 0);
  if (subtotal > 0) {
    return subtotal;
  }

  return roundMoney(Math.max(0, roundMoney(order?.total || 0) - roundMoney(order?.deliveryFee || 0)));
};

export const getRewardDisplayStatus = (reward = {}, pointsBalance = 0, cartAmount = 0, settings = DEFAULT_STORE_REWARD_SETTINGS) => {
  const normalizedSettings = normalizeStoreRewardSettings(settings);
  const normalizedReward = normalizeStoreReward(reward);
  const safePoints = Math.max(0, roundPoints(pointsBalance));
  const missingPoints = Math.max(0, normalizedReward.pointsRequired - safePoints);
  const minPurchaseAmount = roundMoney(normalizedReward.minPurchaseAmount || 0);
  const cartEligible = minPurchaseAmount <= 0 || roundMoney(cartAmount) >= minPurchaseAmount;
  const activeProgram = normalizedSettings.enabled === true;

  if (!activeProgram) {
    return {
      status: 'disabled',
      missingPoints,
      cartEligible,
    };
  }

  if (normalizedReward.active === false || normalizedReward.deleted === true) {
    return {
      status: 'inactive',
      missingPoints,
      cartEligible,
    };
  }

  if (normalizedReward.available === false) {
    return {
      status: 'unavailable',
      missingPoints,
      cartEligible,
    };
  }

  if (!cartEligible) {
    return {
      status: 'min_purchase',
      missingPoints,
      cartEligible: false,
    };
  }

  if (missingPoints <= 0) {
    return {
      status: 'available',
      missingPoints: 0,
      cartEligible: true,
    };
  }

  return {
    status: 'locked',
    missingPoints,
    cartEligible: true,
  };
};

export const createRewardReservationId = () =>
  `rr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const createAccountTransactionRecord = ({
  customerId,
  orderKey = '',
  rewardId = '',
  rewardName = '',
  type = STORE_REWARD_TRANSACTION_TYPES.ADJUSTED,
  points = 0,
  signedPoints = 0,
  balanceBefore = 0,
  balanceAfter = 0,
  note = '',
  status = 'applied',
  rewardSnapshot = null,
  extra = {},
}) => ({
  customerId: String(customerId || '').trim(),
  orderKey: String(orderKey || '').trim(),
  rewardId: String(rewardId || '').trim(),
  rewardName: String(rewardName || '').trim(),
  type,
  status,
  points: roundPoints(points),
  signedPoints: Number(signedPoints || 0),
  balanceBefore: roundSignedPoints(balanceBefore),
  balanceAfter: roundSignedPoints(balanceAfter),
  note: String(note || '').trim(),
  rewardSnapshot: rewardSnapshot || null,
  createdAt: Date.now(),
  ...extra,
});

export const ensureStoreRewardAccount = async (userKey, options = {}) => {
  const cleanUserKey = String(userKey || '').trim();
  if (!cleanUserKey) {
    throw new Error('Cliente invalido para recompensas.');
  }

  const databaseInstance = options.databaseInstance || database;
  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  const snapshot = await get(accountRef);
  const existing = snapshot.val();

  if (existing) {
    return normalizeStoreRewardAccount(existing, cleanUserKey);
  }

  const now = Date.now();
  const nextAccount = {
    ...DEFAULT_REWARD_ACCOUNT,
    customerId: cleanUserKey,
    createdAt: now,
    updatedAt: now,
  };

  await set(accountRef, nextAccount);
  return nextAccount;
};

export async function reserveStoreRewardPoints({
  userKey,
  reward,
  selection = {},
  catalog = [],
  cartAmount = 0,
  settings = DEFAULT_STORE_REWARD_SETTINGS,
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  if (!cleanUserKey) {
    throw new Error('Debes iniciar sesion para canjear un premio.');
  }

  const normalizedSettings = normalizeStoreRewardSettings(settings);
  const hydratedReward = hydrateStoreReward(reward, catalog);
  const status = getRewardDisplayStatus(hydratedReward, Number(selection.pointsBalance || 0), cartAmount, normalizedSettings);

  if (normalizedSettings.enabled !== true) {
    throw new Error('Miembro Gold San Martin Granada no esta disponible en este momento.');
  }

  if (!hydratedReward.id || hydratedReward.active === false || hydratedReward.available === false) {
    throw new Error('Este premio no esta disponible ahora mismo.');
  }

  if (status.status === 'min_purchase') {
    throw new Error(`Este premio requiere una compra minima de C$ ${Number(hydratedReward.minPurchaseAmount || 0).toFixed(2)}.`);
  }

  const reservationId = createRewardReservationId();
  const currentAccount = normalizeStoreRewardAccount(
    await ensureStoreRewardAccount(cleanUserKey, { databaseInstance }),
    cleanUserKey
  );
  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  const balanceBefore = currentAccount.pointsBalance;

  if (balanceBefore < hydratedReward.pointsRequired) {
    const error = new Error(
      `Te faltan ${hydratedReward.pointsRequired - balanceBefore} puntos para reclamar este premio.`
    );
    error.code = 'INSUFFICIENT_POINTS';
    throw error;
  }

  if (roundMoney(cartAmount) < roundMoney(hydratedReward.minPurchaseAmount || 0)) {
    const error = new Error(
      `Este premio requiere una compra minima de C$ ${Number(hydratedReward.minPurchaseAmount || 0).toFixed(2)}.`
    );
    error.code = 'MIN_PURCHASE_REQUIRED';
    throw error;
  }

  if (currentAccount.pendingReservationId) {
    const error = new Error(
      'Ya hay un premio reservado para un pedido. Espera unos segundos y vuelve a intentarlo.'
    );
    error.code = 'REWARD_RESERVATION_PENDING';
    throw error;
  }

  const balanceAfter = Math.max(0, balanceBefore - hydratedReward.pointsRequired);
  const requestedAt = Date.now();
  const rewardSnapshot = buildStoreRewardRedemptionSnapshot(hydratedReward, { ...selection, reservationId }, catalog);
  const transactionKey = getStoreRewardTransactionKey(reservationId);
  const transactionRef = ref(
    databaseInstance,
    `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${transactionKey}`
  );

  await set(
    transactionRef,
    createAccountTransactionRecord({
      customerId: cleanUserKey,
      rewardId: hydratedReward.id,
      rewardName: hydratedReward.name,
      type: STORE_REWARD_TRANSACTION_TYPES.REDEEMED,
      status: 'requested',
      points: hydratedReward.pointsRequired,
      signedPoints: -hydratedReward.pointsRequired,
      balanceBefore,
      balanceAfter,
      note: 'Premio reservado para el siguiente pedido.',
      rewardSnapshot,
    })
  );

  await update(accountRef, {
    pendingReservationId: reservationId,
    pointsBalance: balanceAfter,
    [`holds/${reservationId}`]: {
      rewardId: hydratedReward.id,
      rewardName: hydratedReward.name,
      points: hydratedReward.pointsRequired,
      minPurchaseAmount: roundMoney(hydratedReward.minPurchaseAmount || 0),
      requestedAt,
    },
    updatedAt: requestedAt,
  });

  await set(
    ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${transactionKey}/status`),
    'reserved'
  );

  return {
    reservationId,
    transactionKey,
    rewardSnapshot,
    balanceBefore,
    balanceAfter,
  };
}

export async function releaseStoreRewardReservation({
  userKey,
  reservationId,
  orderKey = '',
  note = 'Premio liberado.',
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanReservationId = String(reservationId || '').trim();

  if (!cleanUserKey || !cleanReservationId) {
    return {
      restored: false,
      reason: 'missing_input',
    };
  }

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  const cleanOrderKey = String(orderKey || '').trim();
  let receipt = null;
  let reason = 'hold_missing';

  const transactionResult = await runTransaction(accountRef, (currentValue) => {
    // Firebase can retry this callback after a concurrent delivery/cancellation.
    receipt = null;
    reason = 'hold_missing';
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);
    if (account.settledReservationIds?.[cleanReservationId]) {
      reason = 'already_settled';
      return currentValue;
    }
    const previousRelease = account.releasedReservationIds?.[cleanReservationId];
    if (previousRelease) {
      if (String(previousRelease.orderKey || '') !== cleanOrderKey) {
        reason = 'order_mismatch';
        return currentValue;
      }
      receipt = previousRelease;
      reason = 'already_released';
      return currentValue;
    }
    const hold = account.holds?.[cleanReservationId] || null;

    if (!hold) {
      return currentValue;
    }
    if (hold.orderKey && String(hold.orderKey) !== cleanOrderKey) {
      reason = 'order_mismatch';
      return currentValue;
    }

    const nextHolds = { ...(account.holds || {}) };
    delete nextHolds[cleanReservationId];
    const balanceBefore = account.pointsBalance;
    receipt = {
      points: roundPoints(hold.points || 0),
      rewardId: String(hold.rewardId || ''),
      rewardName: String(hold.rewardName || ''),
      orderKey: cleanOrderKey,
      balanceBefore,
      balanceAfter: balanceBefore + roundPoints(hold.points || 0),
      releasedAt: Date.now(),
      note: String(note || '').trim(),
    };
    reason = 'released';

    return {
      ...currentValue,
      ...account,
      pointsBalance: receipt.balanceAfter,
      // Points came back without earning: the expiry job checks the account again.
      goldExpiryCheckAt: receipt.releasedAt,
      holds: nextHolds,
      releasedReservationIds: { ...account.releasedReservationIds, [cleanReservationId]: receipt },
      pendingReservationId:
        String(account.pendingReservationId || '').trim() === cleanReservationId
          ? ''
          : String(account.pendingReservationId || '').trim(),
      updatedAt: Date.now(),
    };
  });

  if (!transactionResult.committed) {
    return {
      restored: false,
      reason: 'not_committed',
    };
  }

  if (!receipt) {
    return {
      restored: false,
      reason,
    };
  }

  const transactionKey = getStoreRewardTransactionKey(`reverse_${cleanReservationId}`);
  const ledgerPath = `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}`;
  const originalTransactionPath = `${ledgerPath}/${getStoreRewardTransactionKey(cleanReservationId)}`;
  // The receipt makes a retry repair the ledger without crediting points twice.
  await update(ref(databaseInstance), {
    [`${originalTransactionPath}/status`]: 'reversed',
    ...(receipt.orderKey ? { [`${originalTransactionPath}/orderKey`]: receipt.orderKey } : {}),
    [`${originalTransactionPath}/reversedAt`]: receipt.releasedAt,
    [`${ledgerPath}/${transactionKey}`]: {
      ...createAccountTransactionRecord({
        customerId: cleanUserKey,
        orderKey: receipt.orderKey,
        rewardId: receipt.rewardId,
        rewardName: receipt.rewardName,
        type: STORE_REWARD_TRANSACTION_TYPES.REVERSED,
        status: 'applied',
        points: receipt.points,
        signedPoints: receipt.points,
        balanceBefore: receipt.balanceBefore,
        balanceAfter: receipt.balanceAfter,
        note: receipt.note,
      }),
      createdAt: receipt.releasedAt,
    },
  });

  return {
    restored: reason === 'released',
    reason,
    refundedPoints: receipt.points,
    balanceAfter: receipt.balanceAfter,
  };
}

export async function settleStoreRewardReservation({
  userKey,
  reservationId,
  orderKey = '',
  note = 'Premio aplicado en pedido completado.',
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanReservationId = String(reservationId || '').trim();

  if (!cleanUserKey || !cleanReservationId) {
    return {
      settled: false,
      reason: 'missing_input',
    };
  }

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  const cleanOrderKey = String(orderKey || '').trim();
  let receipt = null;
  let reason = 'hold_missing';

  const transactionResult = await runTransaction(accountRef, (currentValue) => {
    receipt = null;
    reason = 'hold_missing';
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);
    const previousSettlement = account.settledReservationIds?.[cleanReservationId];
    if (previousSettlement) {
      if (String(previousSettlement.orderKey || '') !== cleanOrderKey) {
        reason = 'order_mismatch';
        return currentValue;
      }
      receipt = previousSettlement;
      reason = 'already_settled';
      return currentValue;
    }

    const hold = account.holds?.[cleanReservationId] || null;
    if (!hold || account.releasedReservationIds?.[cleanReservationId]) {
      return currentValue;
    }
    if (hold.orderKey && String(hold.orderKey) !== cleanOrderKey) {
      reason = 'order_mismatch';
      return currentValue;
    }

    receipt = { points: roundPoints(hold.points || 0), orderKey: cleanOrderKey, settledAt: Date.now() };
    reason = 'settled';
    const nextHolds = { ...(account.holds || {}) };
    delete nextHolds[cleanReservationId];

    return {
      ...currentValue,
      ...account,
      holds: nextHolds,
      pendingReservationId:
        String(account.pendingReservationId || '').trim() === cleanReservationId
          ? ''
          : String(account.pendingReservationId || '').trim(),
      lifetimePointsRedeemed: Math.max(
        0,
        roundPoints(account.lifetimePointsRedeemed || 0) + roundPoints(hold.points || 0)
      ),
      settledReservationIds: {
        ...(account.settledReservationIds || {}),
        [cleanReservationId]: receipt,
      },
      updatedAt: Date.now(),
    };
  });

  if (!transactionResult.committed || !receipt) {
    return {
      settled: false,
      reason: transactionResult.committed ? reason : 'not_committed',
    };
  }

  await update(ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${getStoreRewardTransactionKey(cleanReservationId)}`), {
    status: 'settled',
    orderKey: receipt.orderKey,
    settledAt: receipt.settledAt,
    note: String(note || '').trim(),
  });

  return {
    settled: reason === 'settled',
    reason,
    redeemedPoints: receipt.points,
  };
}

// Pending redemptions ("canje pendiente") as Delivery Manager shows them. A
// hold linked to an order is resolved by the integrator when that order is
// delivered or cancelled. A hold without an order (the store reserved the
// points but the order was never created) is resolved only by an
// administrator, and only after a few minutes, in case the order is still
// being created.
export const STORE_REWARD_ORPHAN_HOLD_MIN_AGE_MS = 15 * 60 * 1000;

export const listPendingRewardHolds = (
  accountValue = {},
  { now = Date.now(), minAgeMs = STORE_REWARD_ORPHAN_HOLD_MIN_AGE_MS } = {}
) => {
  const account = normalizeStoreRewardAccount(accountValue);
  const rows = Object.entries(account.holds || {}).map(([reservationId, hold]) => {
    const requestedAt = normalizeRewardTimestamp(hold?.requestedAt);
    const orderKey = String(hold?.orderKey || '').trim();
    let state = 'resolvable';
    if (orderKey) state = 'linked_order';
    else if (requestedAt > 0 && now - requestedAt < minAgeMs) state = 'too_recent';
    return {
      reservationId,
      rewardName: String(hold?.rewardName || '').trim() || 'Premio',
      points: roundPoints(hold?.points || 0),
      requestedAt,
      orderKey,
      state,
    };
  });
  const pendingId = account.pendingReservationId;
  if (pendingId && !account.holds?.[pendingId]) {
    rows.push({ reservationId: pendingId, rewardName: '', points: 0, requestedAt: 0, orderKey: '', state: 'blocked_without_hold' });
  }
  return rows.sort((left, right) => left.requestedAt - right.requestedAt);
};

// A pendingReservationId without its hold blocks new redemptions and holds no
// points: clearing it changes no balance.
export async function clearStoreRewardPendingReservation({
  userKey,
  reservationId,
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanReservationId = String(reservationId || '').trim();
  if (!cleanUserKey || !cleanReservationId) return { cleared: false, reason: 'missing_input' };

  let reason = 'not_pending';
  const result = await runTransaction(ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`), (currentValue) => {
    reason = 'not_pending';
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);
    if (account.pendingReservationId !== cleanReservationId) return currentValue;
    if (account.holds?.[cleanReservationId]) {
      reason = 'hold_exists';
      return currentValue;
    }
    reason = 'cleared';
    return { ...currentValue, pendingReservationId: '', updatedAt: Date.now() };
  });
  if (!result.committed) return { cleared: false, reason: 'not_committed' };
  return { cleared: reason === 'cleared', reason };
}

// `now` is the integrator's server-corrected time. `details` is stored on the
// earned record and the movement: formulaVersion 2 and eligibleAmount for an
// order placed from the Miembro Gold activation (its cancellation may then
// leave a negative balance, see reverseStoreRewardEarnedPoints).
export async function applyStoreRewardEarnedPoints({
  userKey,
  orderKey,
  points,
  note = 'Puntos acreditados por pedido completado.',
  databaseInstance = database,
  now: nowInput,
  details = {},
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanOrderKey = String(orderKey || '').trim();
  const safePoints = roundPoints(points);

  if (!cleanUserKey || !cleanOrderKey || safePoints <= 0) {
    return {
      applied: false,
      reason: 'missing_input',
    };
  }

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  const now = Number(nowInput) > 0 ? Number(nowInput) : Date.now();
  const earnedDetails = {
    ...(Number(details.formulaVersion) > 0 ? { formulaVersion: Number(details.formulaVersion) } : {}),
    ...(Number.isFinite(Number(details.eligibleAmount)) && details.eligibleAmount !== undefined
      ? { eligibleAmount: roundMoney(details.eligibleAmount) }
      : {}),
  };
  let alreadyApplied = false;
  let existingPoints = 0;
  let balanceBefore = 0;
  let balanceAfter = 0;

  const transactionResult = await runTransaction(accountRef, (currentValue) => {
    alreadyApplied = false;
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);

    const existingRecord = account.earnedOrderPoints?.[cleanOrderKey];
    if (existingRecord) {
      alreadyApplied = true;
      existingPoints = roundPoints(existingRecord.points || 0);
      balanceBefore = account.pointsBalance;
      balanceAfter = account.pointsBalance;
      return account;
    }

    balanceBefore = account.pointsBalance;
    balanceAfter = balanceBefore + safePoints;

    return {
      ...account,
      pointsBalance: balanceAfter,
      lifetimePointsEarned: Math.max(0, roundPoints(account.lifetimePointsEarned || 0) + safePoints),
      earnedOrderPoints: {
        ...(account.earnedOrderPoints || {}),
        [cleanOrderKey]: {
          points: safePoints,
          awardedAt: now,
          ...earnedDetails,
        },
      },
      // Earning restarts the 3 months without earning: the expiry job looks
      // at the account again and the old warning no longer applies.
      goldExpiryCheckAt: now,
      goldExpiryNotice: null,
      updatedAt: now,
      createdAt: account.createdAt || now,
    };
  });

  if (!transactionResult.committed || alreadyApplied) {
    return {
      applied: false,
      reason: alreadyApplied ? 'already_applied' : 'not_committed',
      points: existingPoints,
      transactionKey: alreadyApplied ? getStoreRewardTransactionKey(`earned_${cleanOrderKey}`) : '',
      balanceAfter,
    };
  }

  const transactionKey = getStoreRewardTransactionKey(`earned_${cleanOrderKey}`);
  await set(
    ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${transactionKey}`),
    createAccountTransactionRecord({
      customerId: cleanUserKey,
      orderKey: cleanOrderKey,
      type: STORE_REWARD_TRANSACTION_TYPES.EARNED,
      status: 'applied',
      points: safePoints,
      signedPoints: safePoints,
      balanceBefore,
      balanceAfter,
      note,
      extra: { ...earnedDetails, createdAt: now },
    })
  );

  return {
    applied: true,
    transactionKey,
    points: safePoints,
    balanceAfter,
  };
}

export async function reverseStoreRewardEarnedPoints({
  userKey,
  orderKey,
  note = 'Puntos revertidos por pedido cancelado.',
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanOrderKey = String(orderKey || '').trim();

  if (!cleanUserKey || !cleanOrderKey) {
    return {
      reversed: false,
      reason: 'missing_input',
    };
  }

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  let reversedPoints = 0;
  let balanceBefore = 0;
  let balanceAfter = 0;
  let allowsNegative = false;

  const transactionResult = await runTransaction(accountRef, (currentValue) => {
    reversedPoints = 0;
    balanceBefore = 0;
    balanceAfter = 0;
    allowsNegative = false;
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);
    const earnedRecord = account.earnedOrderPoints?.[cleanOrderKey];

    if (!earnedRecord) {
      return currentValue;
    }

    reversedPoints = roundPoints(earnedRecord.points || 0);
    balanceBefore = account.pointsBalance;
    allowsNegative = Number(earnedRecord.formulaVersion) >= 2;
    // An order placed from the Miembro Gold activation (credited with formula 2)
    // takes back everything, even if the points were already spent (decision 6).
    // Older orders: same as before for a positive balance; never raises one
    // that is already negative.
    balanceAfter = allowsNegative
      ? balanceBefore - reversedPoints
      : Math.min(balanceBefore, Math.max(0, balanceBefore - reversedPoints));
    const nextEarnedOrders = { ...(account.earnedOrderPoints || {}) };
    delete nextEarnedOrders[cleanOrderKey];

    return {
      ...account,
      pointsBalance: balanceAfter,
      lifetimePointsEarned: Math.max(0, roundPoints(account.lifetimePointsEarned || 0) - reversedPoints),
      earnedOrderPoints: nextEarnedOrders,
      updatedAt: Date.now(),
    };
  });

  if (!transactionResult.committed || reversedPoints <= 0) {
    return {
      reversed: false,
      reason: reversedPoints > 0 ? 'not_committed' : 'not_found',
    };
  }

  const transactionKey = getStoreRewardTransactionKey(`reversed_${cleanOrderKey}`);
  await set(
    ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${transactionKey}`),
    createAccountTransactionRecord({
      customerId: cleanUserKey,
      orderKey: cleanOrderKey,
      type: STORE_REWARD_TRANSACTION_TYPES.REVERSED,
      status: 'applied',
      points: reversedPoints,
      signedPoints: -reversedPoints,
      balanceBefore,
      balanceAfter,
      note,
    })
  );

  return {
    reversed: true,
    transactionKey,
    points: reversedPoints,
    balanceAfter,
    allowsNegative,
  };
}

export async function linkRewardReservationToOrder({
  userKey,
  reservationId,
  orderKey,
  orderNumber = 0,
  orderDate = '',
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const cleanReservationId = String(reservationId || '').trim();
  const cleanOrderKey = String(orderKey || '').trim();

  if (!cleanUserKey || !cleanReservationId || !cleanOrderKey) {
    return { linked: false, reason: 'missing_input' };
  }

  const ledgerRef = ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${getStoreRewardTransactionKey(cleanReservationId)}`);
  const existingTransaction = (await get(ledgerRef)).val();
  if (existingTransaction?.orderKey && existingTransaction.orderKey !== cleanOrderKey) {
    return { linked: false, reason: 'order_mismatch' };
  }
  if (!existingTransaction) return { linked: false, reason: 'transaction_missing' };

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  let linked = false;
  let reason = 'hold_missing';
  const result = await runTransaction(
    accountRef,
    (account) => {
      linked = false;
      reason = 'hold_missing';
      const hold = account?.holds?.[cleanReservationId];
      if (
        !hold || account?.settledReservationIds?.[cleanReservationId] ||
        account?.releasedReservationIds?.[cleanReservationId]
      ) return account;
      if (hold.orderKey && hold.orderKey !== cleanOrderKey) {
        reason = 'order_mismatch';
        return account;
      }
      linked = true;
      reason = hold.orderKey ? 'already_linked' : 'linked';
      if (hold.orderKey) return account;
      return {
        ...account,
        holds: {
          ...account.holds,
          [cleanReservationId]: {
            ...hold, orderKey: cleanOrderKey, orderDate: String(orderDate || ''),
            linkedAt: hold.linkedAt || Date.now(),
          },
        },
        updatedAt: Date.now(),
      };
    }
  );
  if (!result.committed || !linked) return { linked: false, reason };

  let ledgerMatches = false;
  const ledgerResult = await runTransaction(
    ledgerRef,
    (transaction) => {
      ledgerMatches = false;
      if (!transaction) return transaction;
      if (transaction.orderKey && transaction.orderKey !== cleanOrderKey) return transaction;
      ledgerMatches = true;
      if (['settled', 'reversed'].includes(transaction.status)) return transaction;
      if (transaction.orderKey === cleanOrderKey && transaction.status === 'linked') return transaction;
      return {
        ...transaction, orderKey: cleanOrderKey, orderNumber: Number(orderNumber || 0),
        orderDate: String(orderDate || ''), status: 'linked', linkedAt: transaction.linkedAt || Date.now(),
      };
    }
  );
  if (!ledgerResult.committed || !ledgerMatches) return { linked: false, reason: 'order_mismatch' };
  // Do not unlock the next checkout until both records agree about this order.
  await runTransaction(accountRef, (account) => {
    if (account?.pendingReservationId !== cleanReservationId || account?.holds?.[cleanReservationId]?.orderKey !== cleanOrderKey) return account;
    return { ...account, pendingReservationId: '', updatedAt: Date.now() };
  });
  return { linked: true, reason };
}

export const buildCustomerRewardSummary = (rewards = [], pointsBalance = 0, cartAmount = 0, settings = DEFAULT_STORE_REWARD_SETTINGS) => {
  const sortedRewards = [...(Array.isArray(rewards) ? rewards : [])].sort(
    (left, right) => Number(left.pointsRequired || 0) - Number(right.pointsRequired || 0)
  );

  const availableRewards = sortedRewards.filter(
    (reward) => getRewardDisplayStatus(reward, pointsBalance, cartAmount, settings).status === 'available'
  );
  const upcomingRewards = sortedRewards.filter(
    (reward) => getRewardDisplayStatus(reward, pointsBalance, cartAmount, settings).status !== 'available'
  );
  const closestReward = upcomingRewards[0] || availableRewards[availableRewards.length - 1] || null;

  return {
    availableRewards,
    upcomingRewards,
    closestReward,
    bestReward: availableRewards[availableRewards.length - 1] || null,
  };
};

export const subscribeStoreRewardSettings = (onData, onError, databaseInstance = database) =>
  onValue(
    ref(databaseInstance, STORE_REWARD_SETTINGS_PATH),
    (snapshot) => {
      onData(normalizeStoreRewardSettings(snapshot.val(), DEFAULT_STORE_REWARD_SETTINGS));
    },
    onError
  );

export const subscribeStoreRewards = (onData, onError, databaseInstance = database) =>
  onValue(
    ref(databaseInstance, STORE_REWARDS_PATH),
    (snapshot) => {
      onData(snapshot.val() || {});
    },
    onError
  );

export const subscribeStoreRewardAccount = (userKey, onData, onError, databaseInstance = database) => {
  const cleanUserKey = String(userKey || '').trim();
  if (!cleanUserKey) {
    onData(normalizeStoreRewardAccount({}, ''));
    return () => {};
  }

  return onValue(
    ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`),
    (snapshot) => {
      onData(normalizeStoreRewardAccount(snapshot.val(), cleanUserKey));
    },
    onError
  );
};

export const subscribeStoreRewardAccounts = (onData, onError, databaseInstance = database) =>
  onValue(
    ref(databaseInstance, STORE_REWARD_ACCOUNTS_PATH),
    (snapshot) => {
      const accounts = Object.entries(snapshot.val() || {}).reduce((accumulator, [customerId, account]) => {
        const cleanCustomerId = String(customerId || '').trim();
        if (!cleanCustomerId) {
          return accumulator;
        }

        accumulator[cleanCustomerId] = normalizeStoreRewardAccount(account, cleanCustomerId);
        return accumulator;
      }, {});

      onData(accounts);
    },
    onError
  );

export const subscribeStoreRewardTransactions = (
  userKey,
  onData,
  onError,
  limit = 30,
  databaseInstance = database
) => {
  const cleanUserKey = String(userKey || '').trim();
  const safeLimit = Math.max(1, roundPoints(limit || 30));

  if (!cleanUserKey) {
    onData([]);
    return () => {};
  }

  return onValue(
    query(
      ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}`),
      orderByChild('createdAt'),
      limitToLast(safeLimit)
    ),
    (snapshot) => {
      const transactions = Object.entries(snapshot.val() || {})
        .map(([id, value]) => ({
          id,
          ...(value || {}),
        }))
        .sort((left, right) => Number(right.createdAt || 0) - Number(left.createdAt || 0));

      onData(transactions);
    },
    onError
  );
};

export async function adjustStoreRewardPoints({
  userKey,
  pointsDelta,
  note = '',
  adminLabel = 'Ajuste manual desde administrador.',
  databaseInstance = database,
}) {
  const cleanUserKey = String(userKey || '').trim();
  const delta = Math.trunc(Number(pointsDelta || 0));

  if (!cleanUserKey) {
    throw new Error('Cliente invalido para ajustar puntos.');
  }

  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('Indica un ajuste de puntos valido.');
  }

  await ensureStoreRewardAccount(cleanUserKey, { databaseInstance });

  const accountRef = ref(databaseInstance, `${STORE_REWARD_ACCOUNTS_PATH}/${cleanUserKey}`);
  let balanceBefore = 0;
  let balanceAfter = 0;
  let failureCode = '';

  const transactionResult = await runTransaction(accountRef, (currentValue) => {
    const account = normalizeStoreRewardAccount(currentValue, cleanUserKey);
    balanceBefore = account.pointsBalance;
    balanceAfter = balanceBefore + delta;

    // A deduction still cannot leave the balance negative; an addition may reduce a negative balance.
    if (balanceAfter < 0 && delta < 0) {
      failureCode = 'INSUFFICIENT_BALANCE';
      return;
    }

    const now = Date.now();
    return {
      ...account,
      customerId: cleanUserKey,
      pointsBalance: balanceAfter,
      // A manual addition counts as earning for the Miembro Gold expiry.
      ...(delta > 0 ? { goldLastManualEarnAt: now, goldExpiryCheckAt: now, goldExpiryNotice: null } : {}),
      updatedAt: now,
      createdAt: account.createdAt || now,
    };
  });

  if (!transactionResult.committed) {
    const error = new Error(
      failureCode === 'INSUFFICIENT_BALANCE'
        ? 'No puedes dejar el saldo de puntos en negativo.'
        : 'No se pudo guardar el ajuste de puntos.'
    );
    error.code = failureCode || 'REWARD_ADJUST_FAILED';
    throw error;
  }

  const transactionKey = getStoreRewardTransactionKey(`adjust_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
  const detailNote = [String(adminLabel || '').trim(), String(note || '').trim()].filter(Boolean).join(' | ');

  await set(
    ref(databaseInstance, `${STORE_REWARD_TRANSACTIONS_PATH}/${cleanUserKey}/${transactionKey}`),
    createAccountTransactionRecord({
      customerId: cleanUserKey,
      type: STORE_REWARD_TRANSACTION_TYPES.ADJUSTED,
      status: 'applied',
      points: Math.abs(delta),
      signedPoints: delta,
      balanceBefore,
      balanceAfter,
      note: detailNote,
    })
  );

  return {
    adjusted: true,
    transactionKey,
    pointsDelta: delta,
    balanceBefore,
    balanceAfter,
  };
}

export async function saveStoreRewardSettings(settings, options = {}) {
  const databaseInstance = options.databaseInstance || database;
  const normalized = normalizeStoreRewardSettings(settings, DEFAULT_STORE_REWARD_SETTINGS);
  const payload = {
    ...normalized,
    updatedAt: Date.now(),
  };

  await set(ref(databaseInstance, STORE_REWARD_SETTINGS_PATH), payload);
  return payload;
}

export async function saveStoreReward(reward, options = {}) {
  const databaseInstance = options.databaseInstance || database;
  const normalized = normalizeStoreReward(reward);
  if (!normalized.id || !normalized.name || normalized.pointsRequired <= 0) {
    throw new Error('Premio incompleto.');
  }

  const now = Date.now();
  const payload = {
    ...normalized,
    createdAt: normalized.createdAt || now,
    updatedAt: now,
    deleted: false,
  };

  await set(ref(databaseInstance, `${STORE_REWARDS_PATH}/${getStoreRewardKey(payload.id)}`), payload);
  return payload;
}

export async function updateStoreReward(rewardId, patch = {}, options = {}) {
  const databaseInstance = options.databaseInstance || database;
  const rewardKey = getStoreRewardKey(rewardId);
  if (!rewardKey) {
    throw new Error('Premio invalido.');
  }

  await update(ref(databaseInstance, `${STORE_REWARDS_PATH}/${rewardKey}`), {
    ...patch,
    updatedAt: Date.now(),
  });
}

export async function deleteStoreReward(rewardId, options = {}) {
  const databaseInstance = options.databaseInstance || database;
  const rewardKey = getStoreRewardKey(rewardId);
  if (!rewardKey) {
    throw new Error('Premio invalido.');
  }

  await set(ref(databaseInstance, `${STORE_REWARDS_PATH}/${rewardKey}`), {
    id: sanitizeRewardId(rewardId),
    deleted: true,
    active: false,
    available: false,
    updatedAt: Date.now(),
  });
}

export const buildDefaultStoreRewardsSeed = () => [
  {
    id: 'nivel_1_torta_casera',
    name: 'Paquete Torta Casera, 2 unidades',
    description: 'Premio de entrada para empezar a disfrutar Miembro Gold San Martin Granada.',
    pointsRequired: 400,
    internalCost: 39,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 10,
    rewardType: STORE_REWARD_TYPES.SINGLE_PRODUCT,
    imageProductCode: REWARD_SEED_PRODUCT_CODES.tortaCasera,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaCasera,
        quantity: 1,
        internalCost: 39,
      },
    ],
  },
  {
    id: 'nivel_2_torta_sabor',
    name: 'Torta Sabor Jalapeno o Torta Sabor Chimichurri',
    description: 'Elige tu sabor favorito al reclamar este premio.',
    pointsRequired: 750,
    internalCost: 120,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 20,
    rewardType: STORE_REWARD_TYPES.CHOICE,
    imageProductCode: REWARD_SEED_PRODUCT_CODES.tortaJalapeno,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaJalapeno,
        quantity: 1,
        internalCost: 120,
        isChoiceOption: true,
        choiceGroup: 'torta_sabor',
        choiceLabel: 'Torta Sabor Jalapeno',
        sortOrder: 10,
      },
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaChimichurri,
        quantity: 1,
        internalCost: 120,
        isChoiceOption: true,
        choiceGroup: 'torta_sabor',
        choiceLabel: 'Torta Sabor Chimichurri',
        sortOrder: 20,
      },
    ],
  },
  {
    id: 'nivel_3_new_york',
    name: '1 New York Steak 12 oz gratis',
    description: 'Corte premium ideal para seguir subiendo de nivel.',
    pointsRequired: 1000,
    internalCost: 150,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 30,
    rewardType: STORE_REWARD_TYPES.SINGLE_PRODUCT,
    imageProductCode: REWARD_SEED_PRODUCT_CODES.newYork,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.newYork,
        quantity: 1,
        internalCost: 150,
      },
    ],
  },
  {
    id: 'nivel_4_t_bone',
    name: '1 T-Bone 18 oz gratis',
    description: 'Mas puntos, mas parrilla.',
    pointsRequired: 1500,
    internalCost: 195,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 40,
    rewardType: STORE_REWARD_TYPES.SINGLE_PRODUCT,
    imageProductCode: REWARD_SEED_PRODUCT_CODES.tBone,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tBone,
        quantity: 1,
        internalCost: 195,
      },
    ],
  },
  {
    id: 'nivel_5_rib_eye',
    name: '1 Rib Eye Steak 12 oz gratis',
    description: 'Uno de los premios mas deseados de Miembro Gold San Martin Granada.',
    pointsRequired: 1750,
    internalCost: 180,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 50,
    rewardType: STORE_REWARD_TYPES.SINGLE_PRODUCT,
    imageProductCode: REWARD_SEED_PRODUCT_CODES.ribEye,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.ribEye,
        quantity: 1,
        internalCost: 180,
      },
    ],
  },
  {
    id: 'nivel_6_combo_premium',
    name: 'Combo Premium San Martin',
    description: 'Canjea el combo grande de Miembro Gold San Martin Granada.',
    pointsRequired: 2500,
    internalCost: 489,
    minPurchaseAmount: 0,
    active: true,
    available: true,
    displayOrder: 60,
    rewardType: STORE_REWARD_TYPES.COMBO,
    image: '/tienda/rewards/combo-premium-san-martin.png',
    imageProductCode: REWARD_SEED_PRODUCT_CODES.ribEye,
    items: [
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaCasera,
        quantity: 1,
        internalCost: 39,
        sortOrder: 10,
      },
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaJalapeno,
        quantity: 1,
        internalCost: 120,
        isChoiceOption: true,
        choiceGroup: 'combo_torta_sabor',
        choiceLabel: 'Torta Sabor Jalapeno',
        sortOrder: 20,
      },
      {
        productCode: REWARD_SEED_PRODUCT_CODES.tortaChimichurri,
        quantity: 1,
        internalCost: 120,
        isChoiceOption: true,
        choiceGroup: 'combo_torta_sabor',
        choiceLabel: 'Torta Sabor Chimichurri',
        sortOrder: 30,
      },
      {
        productCode: REWARD_SEED_PRODUCT_CODES.newYork,
        quantity: 1,
        internalCost: 150,
        sortOrder: 40,
      },
      {
        productCode: REWARD_SEED_PRODUCT_CODES.ribEye,
        quantity: 1,
        internalCost: 180,
        sortOrder: 50,
      },
    ],
  },
];

export async function seedDefaultStoreRewardsProgramIfEmpty(options = {}) {
  const databaseInstance = options.databaseInstance || database;
  const [settingsSnapshot, rewardsSnapshot] = await Promise.all([
    get(ref(databaseInstance, STORE_REWARD_SETTINGS_PATH)),
    get(ref(databaseInstance, STORE_REWARDS_PATH)),
  ]);

  let seededSettings = false;
  let seededRewards = false;

  if (!settingsSnapshot.exists()) {
    await saveStoreRewardSettings(DEFAULT_STORE_REWARD_SETTINGS, { databaseInstance });
    seededSettings = true;
  }

  if (!rewardsSnapshot.exists()) {
    const now = Date.now();
    const updates = {};
    buildDefaultStoreRewardsSeed().forEach((reward) => {
      const normalized = normalizeStoreReward(reward);
      updates[getStoreRewardKey(normalized.id)] = {
        ...normalized,
        createdAt: now,
        updatedAt: now,
      };
    });

    await set(ref(databaseInstance, STORE_REWARDS_PATH), updates);
    seededRewards = true;
  }

  return {
    seededSettings,
    seededRewards,
  };
}
