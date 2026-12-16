// Miembro Gold with SICAR invoices: pure rules shared by the gold-invoice
// function, the future SICAR connector and the admin screens.
// No Firebase or Node imports: every function here is deterministic.
// Owner decisions: docs/gold-sicar-qr-plan.md, section 13b.

import { calculateEarnedRewardPoints, normalizeStoreRewardSettings } from './storeRewardFormula.js';

export const GOLD_PATHS = {
  settings: 'goldInvoiceSettings',
  invoices: 'goldInvoices',
  tokens: 'goldInvoiceTokens',
  registry: 'goldEarnRegistry',
  connectorState: 'goldConnectorState',
  displays: 'goldDisplays',
  limits: 'goldInvoiceLimits',
  expiryJob: 'goldExpiryJob',
  accounts: 'storeRewardAccounts',
  transactions: 'storeRewardTransactions',
  storeUsers: 'storeUsers',
  userRoles: 'userRoles',
};

// Formula v2: subtotal after discounts, without IVA, services or delivery,
// the same base for in-store invoices and online orders (decision 1).
export const GOLD_FORMULA_VERSION = 2;

export const GOLD_INVOICE_STATUS = {
  SHADOW: 'shadow', // detected in shadow mode: no token, never claimable
  CLAIMABLE: 'claimable',
  CLAIMED: 'claimed',
  VOIDED: 'voided',
  RETURNED: 'returned', // fully returned before the claim
  LINKED_ONLINE: 'linked_online', // the online order already earned the points
  REVIEW: 'review',
};

// Computed only: a claimable invoice past its validity.
export const GOLD_INVOICE_EXPIRED = 'expired';

export const MANAGUA_OFFSET_MS = -6 * 60 * 60 * 1000; // Nicaragua: UTC-6, no daylight saving
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_GOLD_INVOICE_SETTINGS = {
  enabled: false,
  formulaVersion: GOLD_FORMULA_VERSION,
  activationAt: 0,
  qrValidityHours: 24,
  maxClaimsPerAccountPerDay: 10,
  maxFailedAttemptsPerInvoice: 5,
  previewLimitPerHour: 30,
  maxConnectorStalenessMinutes: 10,
  scope: {},
  expiry: {
    enabled: false,
    inactivityMonths: 3,
    monthlyPoints: 100,
    warningDays: 7,
  },
};

const toBool = (value) => value === true || value === 'true' || value === 1 || value === '1';
const toNonNegative = (value, fallback) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : fallback;
};
const toPositiveInt = (value, fallback) => {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric >= 1 ? numeric : fallback;
};
const cleanId = (value) => String(value ?? '').trim().toLowerCase();

export const roundMoney = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round(numeric * 100) / 100 : 0;
};

// scope: { granada: { '3': true } } enables Granada, till 3. Off unless listed.
const normalizeScope = (value = {}) => {
  const scope = {};
  Object.entries(value && typeof value === 'object' ? value : {}).forEach(([branchId, tills]) => {
    const branch = cleanId(branchId);
    if (!branch || !tills || typeof tills !== 'object') return;
    Object.entries(tills).forEach(([tillId, enabled]) => {
      if (toBool(enabled)) {
        scope[branch] ||= {};
        scope[branch][cleanId(tillId)] = true;
      }
    });
  });
  return scope;
};

export const normalizeGoldInvoiceSettings = (value = {}) => {
  const source = value && typeof value === 'object' ? value : {};
  const defaults = DEFAULT_GOLD_INVOICE_SETTINGS;
  const expiry = source.expiry && typeof source.expiry === 'object' ? source.expiry : {};
  return {
    // Off unless explicitly true: a missing or malformed node keeps the program closed.
    enabled: source.enabled === true,
    formulaVersion: GOLD_FORMULA_VERSION,
    activationAt: toNonNegative(source.activationAt, defaults.activationAt),
    qrValidityHours: toPositiveInt(source.qrValidityHours, defaults.qrValidityHours),
    maxClaimsPerAccountPerDay: toPositiveInt(source.maxClaimsPerAccountPerDay, defaults.maxClaimsPerAccountPerDay),
    maxFailedAttemptsPerInvoice: toPositiveInt(source.maxFailedAttemptsPerInvoice, defaults.maxFailedAttemptsPerInvoice),
    previewLimitPerHour: toPositiveInt(source.previewLimitPerHour, defaults.previewLimitPerHour),
    maxConnectorStalenessMinutes: toPositiveInt(
      source.maxConnectorStalenessMinutes,
      defaults.maxConnectorStalenessMinutes
    ),
    scope: normalizeScope(source.scope),
    expiry: {
      enabled: expiry.enabled === true,
      inactivityMonths: toPositiveInt(expiry.inactivityMonths, defaults.expiry.inactivityMonths),
      monthlyPoints: toPositiveInt(expiry.monthlyPoints, defaults.expiry.monthlyPoints),
      warningDays: toPositiveInt(expiry.warningDays, defaults.expiry.warningDays),
    },
  };
};

export const isInvoiceInScope = (settings, invoice = {}) =>
  Boolean(settings?.scope?.[cleanId(invoice.branchId)]?.[cleanId(invoice.tillId)]);

// ---------------------------------------------------------------------------
// Formula v2
// ---------------------------------------------------------------------------

// Net amount of a line priced with IVA included, e.g. netFromTaxIncluded(115, 0.15) === 100.
export const netFromTaxIncluded = (amount, taxRate = 0) => {
  const rate = Math.max(0, Number(taxRate) || 0);
  return roundMoney((Number(amount) || 0) / (1 + rate));
};

// Lines come normalized by the connector: netAmount is the line total after
// its own discounts and without IVA; service and delivery lines never earn.
// An invoice-level discount (without IVA) is spread over all lines by amount,
// so service and delivery lines absorb their share and only the eligible share
// reduces the base.
export const computeEligibleAmountV2 = (lines = [], { headerDiscount = 0 } = {}) => {
  let eligible = 0;
  let services = 0;
  let delivery = 0;
  let ignoredLines = 0;
  (Array.isArray(lines) ? lines : []).forEach((line) => {
    const amount = Number(line?.netAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      ignoredLines += 1;
      return;
    }
    if (toBool(line?.delivery)) delivery += amount;
    else if (toBool(line?.service)) services += amount;
    else eligible += amount;
  });
  eligible = roundMoney(eligible);
  services = roundMoney(services);
  delivery = roundMoney(delivery);
  const total = roundMoney(eligible + services + delivery);
  const discount = Math.min(Math.max(0, roundMoney(headerDiscount)), total);
  const discountShare = total > 0 ? roundMoney((discount * eligible) / total) : 0;
  const eligibleAmount = Math.max(0, roundMoney(eligible - discountShare));
  return {
    eligibleAmount,
    basis: {
      productsNet: eligible,
      servicesNet: services,
      deliveryNet: delivery,
      headerDiscount: discount,
      headerDiscountShare: discountShare,
      ignoredLines,
    },
  };
};

// Same floor formula and settings as online orders (storeRewardFormula.js).
export const calculateGoldInvoicePoints = (eligibleAmount, rewardSettings = {}) => {
  const settings = normalizeStoreRewardSettings(rewardSettings);
  return {
    points: calculateEarnedRewardPoints(eligibleAmount, settings),
    formulaVersion: GOLD_FORMULA_VERSION,
    amountPerPoint: settings.amountPerPoint,
    pointsPerAmount: settings.pointsPerAmount,
  };
};

// Points for an amount with the parameters frozen on the invoice, so a later
// change of the equivalence never recalculates a registered invoice.
export const pointsWithInvoiceParameters = (amount, invoice = {}) =>
  calculateEarnedRewardPoints(amount, {
    amountPerPoint: invoice.amountPerPoint,
    pointsPerAmount: invoice.pointsPerAmount,
  });

// ---------------------------------------------------------------------------
// Keys, tokens and statuses
// ---------------------------------------------------------------------------

const SAFE_KEY = /^[a-z0-9][a-z0-9_-]{0,119}$/;
export const isSafeInvoiceId = (value) => SAFE_KEY.test(String(value || ''));

export const buildGoldInvoiceId = ({ branchId, instanceId = '1', venId }) => {
  const id = `${cleanId(branchId)}_${cleanId(instanceId)}_${String(venId ?? '').trim()}`.toLowerCase();
  if (!isSafeInvoiceId(id) || !String(venId ?? '').trim()) {
    throw new Error('Factura invalida.');
  }
  return id;
};

export const goldEarnKey = (invoiceId) => `inv_${invoiceId}`;
export const goldReversalKey = (invoiceId) => `reversed_inv_${invoiceId}`;
export const goldReturnKey = (invoiceId, docId) => `adj_inv_${invoiceId}_${String(docId).trim()}`;
export const isSafeReturnDocId = (value) => /^[A-Za-z0-9_-]{1,60}$/.test(String(value || ''));

// 16 random bytes in base64url: exactly 22 characters, no padding.
export const isWellFormedGoldToken = (token) => /^[A-Za-z0-9_-]{22}$/.test(String(token || ''));

export const qrExpiresAt = (invoice = {}, settings = DEFAULT_GOLD_INVOICE_SETTINGS) => {
  const generatedAt = Number(invoice.generatedAt || 0);
  return generatedAt > 0 ? generatedAt + Number(settings.qrValidityHours || 24) * HOUR_MS : 0;
};

// Expiry uses the server clock and the time the connector registered the QR,
// never the SICAR PC clock.
export const effectiveInvoiceStatus = (invoice = {}, now = Date.now(), settings = DEFAULT_GOLD_INVOICE_SETTINGS) => {
  const status = String(invoice.status || '');
  if (status === GOLD_INVOICE_STATUS.CLAIMABLE) {
    const expiresAt = qrExpiresAt(invoice, settings);
    if (!expiresAt || now >= expiresAt) return GOLD_INVOICE_EXPIRED;
  }
  return status;
};

export const GOLD_STATUS_MESSAGES = {
  [GOLD_INVOICE_STATUS.CLAIMABLE]: 'Esta factura suma puntos.',
  [GOLD_INVOICE_STATUS.CLAIMED]: 'Esta factura ya sumó sus puntos.',
  [GOLD_INVOICE_STATUS.VOIDED]: 'Esta factura fue anulada.',
  [GOLD_INVOICE_STATUS.RETURNED]: 'Esta factura se devolvió y ya no suma puntos.',
  [GOLD_INVOICE_STATUS.LINKED_ONLINE]: 'Este pedido ya sumó sus puntos.',
  [GOLD_INVOICE_STATUS.REVIEW]: 'Estamos revisando esta factura. Consultá en caja.',
  [GOLD_INVOICE_EXPIRED]: 'Este QR venció (vale 24 horas).',
};

export const normalizeCustomerCode = (value) => String(value ?? '').trim().toUpperCase();

// A named SICAR customer can only be claimed by the store account with that
// code. Público en general invoices are bearer: the first signed-in claim wins.
export const invoiceCustomerCheck = (invoice = {}, storeUser = {}) => {
  const customer = invoice.sicarCustomer || {};
  if (customer.isGeneric === true || !normalizeCustomerCode(customer.code)) {
    return { allowed: true, bearer: true };
  }
  return {
    allowed: normalizeCustomerCode(customer.code) === normalizeCustomerCode(storeUser?.codigo),
    bearer: false,
  };
};

// Managua calendar day, used for the per-account daily claim limit.
export const managuaDayKey = (timestamp = Date.now()) =>
  new Date(Number(timestamp) + MANAGUA_OFFSET_MS).toISOString().slice(0, 10);

export const hourBucket = (timestamp = Date.now()) => String(Math.floor(Number(timestamp) / HOUR_MS));

// ---------------------------------------------------------------------------
// Annulments and partial returns (decisions 6 and 7)
// ---------------------------------------------------------------------------

// Eligible amount and points left after the returns registered on an invoice.
export const computeReturnTarget = (invoice = {}) => {
  const original = roundMoney(invoice.eligibleAmount);
  const returned = roundMoney(
    Object.values(invoice.returns || {}).reduce((sum, entry) => sum + Math.max(0, Number(entry?.eligibleAmount) || 0), 0)
  );
  const remainingEligible = Math.max(0, roundMoney(original - returned));
  return {
    returnedEligible: returned,
    remainingEligible,
    targetPoints: pointsWithInvoiceParameters(remainingEligible, invoice),
  };
};

// Points still held for an invoice after earlier deductions.
export const heldInvoicePoints = (record = {}) =>
  Math.max(0, Math.trunc(Number(record.points) || 0) - Math.trunc(Number(record.deducted) || 0));

// Deduct only the difference between what the customer holds for the invoice
// and what the remaining amount earns: never more than was given.
export const computeReturnDeduction = (record = {}, targetPoints = 0) =>
  Math.max(0, heldInvoicePoints(record) - Math.max(0, Math.trunc(Number(targetPoints) || 0)));

// An annulment takes back everything still held for the invoice.
export const computeAnnulmentDeduction = (record = {}) => heldInvoicePoints(record);

// Applies a deduction to an account record. The balance may go negative; holds
// (points reserved for a reward) are never touched.
export const applyInvoiceDeduction = (account = {}, { earnKey, adjustmentKey, points, now }) => {
  const record = account?.earnedOrderPoints?.[earnKey];
  if (!record) return { changed: false, reason: 'not_credited', account };
  if (record.adjustments?.[adjustmentKey]) return { changed: false, reason: 'already_applied', account };
  const deduction = Math.max(0, Math.trunc(Number(points) || 0));
  const balanceBefore = Math.trunc(Number(account.pointsBalance) || 0);
  const balanceAfter = balanceBefore - deduction;
  return {
    changed: true,
    deduction,
    balanceBefore,
    balanceAfter,
    account: {
      ...account,
      pointsBalance: balanceAfter,
      lifetimePointsEarned: Math.max(0, Math.trunc(Number(account.lifetimePointsEarned) || 0) - deduction),
      earnedOrderPoints: {
        ...account.earnedOrderPoints,
        [earnKey]: {
          ...record,
          deducted: Math.trunc(Number(record.deducted) || 0) + deduction,
          adjustments: {
            ...(record.adjustments || {}),
            [adjustmentKey]: { points: deduction, at: now, balanceBefore, balanceAfter },
          },
        },
      },
      updatedAt: now,
    },
  };
};

// ---------------------------------------------------------------------------
// Expiry (decision 9)
// ---------------------------------------------------------------------------

// Calendar months in Managua time; the day is clamped (31 Jan + 1 month = 28 Feb).
export const addMonthsManagua = (timestamp, months) => {
  const local = new Date(Number(timestamp) + MANAGUA_OFFSET_MS);
  const monthIndex = local.getUTCMonth() + Math.trunc(months);
  const year = local.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const shifted = Date.UTC(
    year,
    month,
    Math.min(local.getUTCDate(), lastDay),
    local.getUTCHours(),
    local.getUTCMinutes(),
    local.getUTCSeconds(),
    local.getUTCMilliseconds()
  );
  return shifted - MANAGUA_OFFSET_MS;
};

// Last time the customer earned points, online or in store, or got a manual
// positive adjustment (goldLastManualEarnAt). An invoice whose points were
// fully taken back (annulment or full return) does not count, and a cancelled
// online order no longer has its record.
export const resolveLastEarnAt = (account = {}) =>
  Math.max(
    Object.values(account?.earnedOrderPoints || {}).reduce(
      (latest, record) => (heldInvoicePoints(record) > 0 ? Math.max(latest, Number(record?.awardedAt) || 0) : latest),
      0
    ),
    Math.max(0, Number(account?.goldLastManualEarnAt) || 0)
  );

// Inactivity counts from the last earn, never from before activation. After
// `inactivityMonths`, each month takes `monthlyPoints`, stopping at 0. A
// period that comes due with nothing to take is still consumed. `state` is
// what an earlier run recorded: { anchorAt, appliedPeriods }. Periods that came
// due before `notBefore` (while expiry was switched off) are consumed without
// taking anything, so switching it on never takes several months at once.
export const computeExpirySchedule = ({
  now = Date.now(),
  account = {},
  activationAt = 0,
  settings = DEFAULT_GOLD_INVOICE_SETTINGS.expiry,
  state = {},
  notBefore = 0,
} = {}) => {
  const inactivityMonths = toPositiveInt(settings?.inactivityMonths, 3);
  const monthlyPoints = toPositiveInt(settings?.monthlyPoints, 100);
  const warningDays = toPositiveInt(settings?.warningDays, 7);
  const anchorAt = Math.max(resolveLastEarnAt(account), Math.max(0, Number(activationAt) || 0));
  const alreadyApplied = Number(state?.anchorAt) === anchorAt ? Math.max(0, Math.trunc(Number(state?.appliedPeriods) || 0)) : 0;
  const balance = Math.trunc(Number(account?.pointsBalance) || 0);

  const dueAt = (period) => addMonthsManagua(anchorAt, inactivityMonths + period - 1);
  const deductions = [];
  let remaining = Math.max(0, balance);
  let period = alreadyApplied + 1;
  if (anchorAt > 0) {
    while (dueAt(period) <= now && period <= alreadyApplied + 120) {
      const points = dueAt(period) < (Number(notBefore) || 0) ? 0 : Math.min(monthlyPoints, remaining);
      remaining -= points;
      deductions.push({ period, dueAt: dueAt(period), points, key: `exp_${anchorAt}_${period}` });
      period += 1;
    }
  }
  const nextDueAt = anchorAt > 0 ? dueAt(period) : 0;
  const warningAt = nextDueAt ? nextDueAt - warningDays * DAY_MS : 0;
  const balanceAfter = balance - deductions.reduce((sum, entry) => sum + entry.points, 0);
  return {
    anchorAt,
    deductions,
    pointsToExpire: balance - balanceAfter,
    balanceAfter,
    nextState: { anchorAt, appliedPeriods: period - 1 },
    nextDueAt,
    warningAt,
    shouldWarn: balanceAfter > 0 && warningAt > 0 && now >= warningAt && now < nextDueAt,
    warnPoints: Math.min(monthlyPoints, Math.max(0, balanceAfter)),
  };
};

export const GOLD_EXPIRY_TRANSACTION_TYPE = 'expired';

const hasHolds = (account = {}) =>
  Boolean(account?.holds && typeof account.holds === 'object' && Object.keys(account.holds).length > 0);

// One run of the expiry job on one account record. Pure: returns the record to
// write. Deductions due now are taken from the available balance (never from
// holds, never below 0) and kept in goldExpiryState.unrecorded until their
// "Vencimiento" movements exist, so a run cut in the middle is completed by
// the next one. goldExpiryCheckAt says when the job must look at the account
// again: the warning, then each due date while there are points to take. An
// account with nothing to take and no holds leaves the index; earning points,
// a manual addition or a released reservation puts it back.
export const planGoldExpiry = ({
  account = {},
  now = Date.now(),
  activationAt = 0,
  settings = DEFAULT_GOLD_INVOICE_SETTINGS.expiry,
  notBefore = 0,
} = {}) => {
  const previous = account?.goldExpiryState && typeof account.goldExpiryState === 'object' ? account.goldExpiryState : {};
  const schedule = computeExpirySchedule({ now, account, activationAt, settings, state: previous, notBefore });
  const unrecorded = { ...(previous.unrecorded && typeof previous.unrecorded === 'object' ? previous.unrecorded : {}) };
  let running = Math.trunc(Number(account?.pointsBalance) || 0);
  const applied = [];
  schedule.deductions.forEach((entry) => {
    if (!(entry.points > 0)) return;
    const balanceBefore = running;
    running -= entry.points;
    unrecorded[entry.key] = {
      points: entry.points,
      period: entry.period,
      dueAt: entry.dueAt,
      anchorAt: schedule.anchorAt,
      balanceBefore,
      balanceAfter: running,
      appliedAt: now,
    };
    applied.push(entry.key);
  });
  let nextCheckAt = 0;
  if (schedule.anchorAt > 0) {
    if (schedule.balanceAfter > 0) nextCheckAt = now < schedule.warningAt ? schedule.warningAt : schedule.nextDueAt;
    else if (hasHolds(account)) nextCheckAt = schedule.nextDueAt;
  }
  const pending = Object.keys(unrecorded).length > 0;
  return {
    schedule,
    applied,
    unrecorded,
    nextCheckAt,
    notice: schedule.shouldWarn ? { at: schedule.nextDueAt, points: schedule.warnPoints } : null,
    account: {
      ...account,
      pointsBalance: schedule.balanceAfter,
      goldExpiryState: {
        anchorAt: schedule.nextState.anchorAt,
        appliedPeriods: schedule.nextState.appliedPeriods,
        ...(pending ? { unrecorded } : {}),
      },
      goldExpiryNotice: schedule.shouldWarn ? { at: schedule.nextDueAt, points: schedule.warnPoints } : null,
      // While movements are missing the account stays due, so the next run writes them.
      goldExpiryCheckAt: pending ? now : nextCheckAt || null,
      ...(applied.length > 0 ? { updatedAt: now } : {}),
    },
  };
};
