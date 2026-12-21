/*
 * Delivery Manager › Operación › Pagos con tarjeta: what the screen shows and
 * what it writes, without Firebase (tested in scripts/testBacAdmin.mjs).
 * storePaymentSettings/bac holds: enabled, marginPercent, maxScheduleDays,
 * allowNon3ds, testers {uid: true}, updatedAt, updatedBy. The rule validates
 * each field and only an administrator can write it; the server reads it on
 * every payment (readBacSettings in netlify/functions/_shared/bacPayments.mjs).
 */
import { BAC_DEFAULT_MARGIN_PERCENT, BAC_DEFAULT_MAX_SCHEDULE_DAYS } from '../../../services/bacPaymentCore.js';
import { BAC_ATTENTION_TEXT, formatBacMoney } from '../../../services/bacStaffPayment.js';

export const BAC_SETTINGS_PATH = 'storePaymentSettings/bac';
export const BAC_MARGIN_LIMITS = Object.freeze({ min: 0, max: 30 });
export const BAC_SCHEDULE_LIMITS = Object.freeze({ min: 0, max: 3 });
// Payments listed for review, per status read (bounded queries).
export const BAC_REVIEW_LIMIT = 20;
export const BAC_ACTIVE_LIMIT = 60;

const numberOr = (value, fallback, { min, max }) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
};

export const normalizeBacAdminSettings = (raw) => {
  const stored = raw && typeof raw === 'object' ? raw : {};
  const testers = stored.testers && typeof stored.testers === 'object'
    ? Object.keys(stored.testers).filter((uid) => stored.testers[uid] === true).sort()
    : [];
  return {
    stored: Boolean(raw),
    enabled: stored.enabled === true,
    marginPercent: numberOr(stored.marginPercent, BAC_DEFAULT_MARGIN_PERCENT, BAC_MARGIN_LIMITS),
    maxScheduleDays: Math.floor(numberOr(stored.maxScheduleDays, BAC_DEFAULT_MAX_SCHEDULE_DAYS, BAC_SCHEDULE_LIMITS)),
    allowNon3ds: stored.allowNon3ds === true,
    testers,
    updatedAt: Number(stored.updatedAt) > 0 ? Number(stored.updatedAt) : 0,
  };
};

export const bacSettingsToForm = (raw) => {
  const settings = normalizeBacAdminSettings(raw);
  return { marginPercent: String(settings.marginPercent), maxScheduleDays: String(settings.maxScheduleDays) };
};

export const bacFormsEqual = (a = {}, b = {}) =>
  String(a.marginPercent).trim() === String(b.marginPercent).trim()
  && String(a.maxScheduleDays).trim() === String(b.maxScheduleDays).trim();

export const BAC_FORM_FIELDS = Object.freeze([
  {
    key: 'marginPercent',
    label: 'Margen de la reserva',
    unit: '%',
    limits: BAC_MARGIN_LIMITS,
    decimals: 1,
    hint: 'Se reserva este porcentaje de más solo en los productos que se pesan. Se cobra lo pesado y el resto se libera.',
  },
  {
    key: 'maxScheduleDays',
    label: 'Pedidos programados',
    unit: 'días',
    limits: BAC_SCHEDULE_LIMITS,
    decimals: 0,
    hint: 'Hasta cuántos días adelante se puede pagar con tarjeta. La reserva del banco dura 4 días.',
  },
]);

export const validateBacForm = (form = {}) => {
  const errors = {};
  const values = {};
  BAC_FORM_FIELDS.forEach((field) => {
    const text = String(form[field.key] ?? '').trim().replace(',', '.');
    const pattern = field.decimals ? /^\d+(\.\d)?$/ : /^\d+$/;
    const number = Number(text);
    if (!text || !pattern.test(text) || number < field.limits.min || number > field.limits.max) {
      errors[field.key] = field.decimals
        ? `Escribí un número entre ${field.limits.min} y ${field.limits.max}, con un decimal como máximo.`
        : `Escribí un número entero entre ${field.limits.min} y ${field.limits.max}.`;
      return;
    }
    values[field.key] = number;
  });
  return { valid: Object.keys(errors).length === 0, errors, values };
};

// The whole node the rule expects. Every write keeps what it does not change.
export const buildBacSettingsWrite = (raw, changes = {}, { uid, now }) => {
  const current = normalizeBacAdminSettings(raw);
  const testers = Object.fromEntries(current.testers.map((key) => [key, true]));
  Object.entries(changes.testers || {}).forEach(([key, on]) => {
    if (on) testers[key] = true;
    else delete testers[key];
  });
  const next = {
    enabled: changes.enabled ?? current.enabled,
    marginPercent: changes.marginPercent ?? current.marginPercent,
    maxScheduleDays: changes.maxScheduleDays ?? current.maxScheduleDays,
    allowNon3ds: current.allowNon3ds,
    testers: Object.keys(testers).length ? testers : null,
    updatedAt: now,
    updatedBy: uid,
  };
  return next;
};

export const bacEnableConsequences = (settings) => [
  'Todos los clientes con cuenta ven “Tarjeta en línea BAC” al pagar en la tienda.',
  `Se reserva el total más ${settings.marginPercent}% en los productos que se pesan; se cobra lo pesado al quedar preparado.`,
  `Pedidos programados: de hoy a ${settings.maxScheduleDays} ${settings.maxScheduleDays === 1 ? 'día' : 'días'}.`,
  'Las demás formas de pago siguen igual.',
];

export const bacDisableConsequences = (settings) => [
  settings.testers.length
    ? `Solo ${settings.testers.length === 1 ? 'la cuenta de prueba' : `las ${settings.testers.length} cuentas de prueba`} ven la tarjeta BAC.`
    : 'Nadie ve la tarjeta BAC en la tienda.',
  'Los pedidos ya pagados con tarjeta se cobran, liberan y reembolsan igual que antes.',
];

// Testers: what the admin types to find a customer.
export const parseCustomerSearch = (value) => {
  const text = String(value || '').trim();
  if (!text) return { error: 'Escribí el correo, el teléfono o el código del cliente.' };
  if (text.includes('@')) return { field: 'email', value: text.toLowerCase() };
  const compact = text.replace(/[\s().-]/g, '');
  if (/^\+?\d{8,15}$/.test(compact)) {
    // Phones are saved as typed (digits and +): try with and without 505.
    const local = compact.replace(/^\+?505(?=\d{8}$)/, '');
    return { field: 'telefono', value: compact, variants: [...new Set([compact, local, `505${local}`, `+505${local}`])] };
  }
  return { field: 'codigo', value: text.toUpperCase() };
};

export const customerFromRecord = (key, value = {}) => ({
  uid: String(value?.authUid || key || '').trim(),
  name: String(value?.nombre || value?.name || '').trim(),
  email: String(value?.email || '').trim(),
  phone: String(value?.telefono || '').trim(),
  code: String(value?.codigo || '').trim().toUpperCase(),
});

export const customerLabel = (customer = {}) =>
  customer.name || customer.email || customer.phone || (customer.code ? `Cliente ${customer.code}` : 'Cuenta sin nombre');

// Payments that need a person: stuck, flagged by the sweep, or near the
// end of the bank's 4 days.
const STATUS_TEXT = Object.freeze({
  verifying: 'Powertranz no confirmó una operación',
  needs_review: 'Autorización sin confirmar',
  authorized: 'Reservado',
  captured: 'Cobrado',
});

export const bacReviewRows = (lists = [], now = Date.now()) => {
  const seen = new Map();
  lists.forEach((list) => {
    Object.entries(list || {}).forEach(([key, payment]) => {
      if (!payment || typeof payment !== 'object') return;
      const status = String(payment.status || '');
      const stuck = status === 'verifying' || status === 'needs_review';
      const flagged = Boolean(payment.attention?.code);
      if (!stuck && !flagged) return;
      seen.set(key, {
        key,
        status,
        statusText: STATUS_TEXT[status] || status,
        problem: BAC_ATTENTION_TEXT[payment.attention?.code] || (stuck ? 'Consultá el estado en Powertranz desde el pedido en Comanda.' : ''),
        amount: formatBacMoney(payment.capturedAmount || payment.reservedAmount || 0),
        branch: String(payment.storeBranchId || ''),
        since: Number(payment.attention?.at || payment.updatedAt || 0),
        overdue: status === 'authorized' && Number(payment.captureDeadline || 0) > 0 && now > Number(payment.captureDeadline),
      });
    });
  });
  return [...seen.values()].sort((a, b) => a.since - b.since);
};
