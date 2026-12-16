/*
 * Delivery Manager · Fidelización · Puntos por factura: pure helpers (no React,
 * no Firebase), tested in node by scripts/testGoldAdmin.mjs.
 *
 * - The settings form follows the admin rule of goldInvoiceSettings in
 *   firebase.database.rules.json field by field (decision 18).
 * - Rows and details never carry the QR token nor its hash.
 * - Plan: docs/gold-sicar-qr-plan.md (sections 3, 6, 8, 11 and 13b).
 */
import {
  DEFAULT_GOLD_INVOICE_SETTINGS,
  effectiveInvoiceStatus,
  GOLD_FORMULA_VERSION,
  GOLD_INVOICE_EXPIRED,
  GOLD_INVOICE_STATUS,
  normalizeGoldInvoiceSettings,
  qrExpiresAt,
  roundMoney,
} from '../../../services/goldInvoiceCore.js';

export const GOLD_ADMIN_TIME_ZONE = 'America/Managua';
const DAY_MS = 24 * 60 * 60 * 1000;

// Bounded reads: one Managua day of invoices, and the review queue.
export const INVOICE_DAY_LIMIT = 300;
export const REVIEW_QUEUE_LIMIT = 50;

export const BRANCH_LABELS = Object.freeze({ granada: 'Granada', masaya: 'Masaya', nindiri: 'Nindirí' });
export const BRANCH_OPTIONS = Object.freeze(Object.entries(BRANCH_LABELS).map(([value, label]) => ({ value, label })));
export const branchLabel = (branchId = '') => BRANCH_LABELS[branchId] || String(branchId || 'Sin sucursal');
export const tillLabel = (tillId = '') => (/^\d+$/.test(String(tillId)) ? `Caja ${tillId}` : String(tillId || 'Sin caja'));
export const placeLabel = (branchId, tillId) => `${branchLabel(branchId)} · ${tillLabel(tillId)}`;

const toNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};
const cleanText = (value, max = 60) => String(value ?? '').trim().slice(0, max);

// ---------------------------------------------------------------------------
// Dates (Managua, UTC-6 without daylight saving)
// ---------------------------------------------------------------------------
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: GOLD_ADMIN_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('es-NI', {
  timeZone: GOLD_ADMIN_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const dayKey = (ms) => (ms > 0 ? dayFormatter.format(new Date(ms)) : '');
export const formatTime = (ms) => (ms > 0 ? timeFormatter.format(new Date(ms)) : '');
const shortDate = (key) => key.split('-').reverse().slice(0, 2).join('/');

// "10:47" today, "ayer 10:47", otherwise "14/12 10:47".
export const formatWhen = (ms, now = Date.now()) => {
  if (!(ms > 0)) return '—';
  const key = dayKey(ms);
  if (key === dayKey(now)) return formatTime(ms);
  if (key === dayKey(now - DAY_MS)) return `ayer ${formatTime(ms)}`;
  return `${shortDate(key)} ${formatTime(ms)}`;
};

// "10:47 (hace 3 min)", for the connector table.
export const formatAgo = (ms, now = Date.now()) => {
  if (!(ms > 0)) return 'Nunca';
  const minutes = Math.max(0, Math.floor((now - ms) / 60000));
  if (minutes < 1) return `${formatWhen(ms, now)} (recién)`;
  if (minutes < 60) return `${formatWhen(ms, now)} (hace ${minutes} min)`;
  const hours = Math.floor(minutes / 60);
  return `${formatWhen(ms, now)} (hace ${hours} h)`;
};

export const managuaMidnight = (key) => Date.parse(`${key}T00:00:00-06:00`);

// One Managua day, inclusive bounds for orderByChild('detectedAt').
export const invoiceDayRange = (day = 'today', now = Date.now()) => {
  const start = managuaMidnight(dayKey(now));
  const from = day === 'yesterday' ? start - DAY_MS : start;
  return { day: day === 'yesterday' ? 'yesterday' : 'today', from, to: from + DAY_MS - 1, key: dayKey(from) };
};

// ---------------------------------------------------------------------------
// Settings form (goldInvoiceSettings)
// ---------------------------------------------------------------------------
export const SETTINGS_NUMBER_FIELDS = Object.freeze([
  {
    key: 'qrValidityHours',
    label: 'Vigencia del QR',
    unit: 'horas',
    min: 1,
    max: 72,
    hint: 'Desde que se genera. Aprobado: 24 horas.',
  },
  {
    key: 'maxClaimsPerAccountPerDay',
    label: 'Facturas por cuenta al día',
    unit: 'facturas',
    min: 1,
    max: 100,
    hint: 'Una cuenta no suma más facturas que estas en un día.',
  },
  {
    key: 'maxFailedAttemptsPerInvoice',
    label: 'Intentos fallidos por factura',
    unit: 'intentos',
    min: 1,
    max: 20,
    hint: 'Al llegar, la factura pasa a revisión.',
  },
  {
    key: 'previewLimitPerHour',
    label: 'Consultas por hora desde una conexión',
    unit: 'consultas',
    min: 1,
    max: 1000,
    hint: 'Límite de vistas previas del QR desde una misma conexión.',
  },
  {
    key: 'maxConnectorStalenessMinutes',
    label: 'Minutos sin revisión del conector',
    unit: 'minutos',
    min: 1,
    max: 120,
    hint: 'Si el conector no revisó anulaciones en este tiempo, la tienda no acepta reclamos de esa sucursal.',
  },
]);

const BRANCH_ID = /^[a-z0-9_-]{1,32}$/;
const TILL_ID = /^[a-z0-9_-]{1,16}$/;
const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const scopeEntries = (scope = {}) =>
  Object.entries(scope || {})
    .flatMap(([branchId, tills]) =>
      Object.entries(tills || {})
        .filter(([, enabled]) => enabled === true)
        .map(([tillId]) => ({ branchId, tillId }))
    )
    .sort((a, b) => a.branchId.localeCompare(b.branchId) || a.tillId.localeCompare(b.tillId, 'es', { numeric: true }));

export const scopeKey = ({ branchId, tillId }) => `${branchId}/${tillId}`;

export const scopeSummary = (scope = {}) => {
  const entries = scopeEntries(scope);
  return entries.length ? entries.map(({ branchId, tillId }) => placeLabel(branchId, tillId)).join(', ') : '';
};

export const settingsToForm = (raw) => {
  const settings = normalizeGoldInvoiceSettings(raw || {});
  const form = {
    activationDate: settings.activationAt > 0 ? dayKey(settings.activationAt) : '',
    scope: scopeEntries(settings.scope),
  };
  SETTINGS_NUMBER_FIELDS.forEach(({ key }) => {
    form[key] = String(settings[key]);
  });
  return form;
};

export const formsEqual = (left, right) =>
  JSON.stringify({ ...left, scope: (left?.scope || []).map(scopeKey).sort() }) ===
  JSON.stringify({ ...right, scope: (right?.scope || []).map(scopeKey).sort() });

// A till typed in the "Agregar caja" row.
export const validateTillEntry = ({ branchId = '', tillId = '' } = {}, existing = []) => {
  const branch = String(branchId || '').trim().toLowerCase();
  const till = String(tillId || '').trim().toLowerCase();
  if (!BRANCH_ID.test(branch)) return { error: 'Elegí la sucursal.' };
  if (!TILL_ID.test(till)) return { error: 'Escribí la caja: un número o un nombre corto (letras, números, - o _).' };
  if (existing.some((entry) => entry.branchId === branch && entry.tillId === till)) {
    return { error: `${placeLabel(branch, till)} ya está en la lista.` };
  }
  return { entry: { branchId: branch, tillId: till } };
};

// Errors per field, in the words the form shows. `values` holds numbers.
export const validateSettingsForm = (form = {}) => {
  const errors = {};
  const values = {};
  SETTINGS_NUMBER_FIELDS.forEach(({ key, min, max }) => {
    const text = String(form[key] ?? '').trim();
    const number = Number(text);
    if (!/^\d+$/.test(text) || number < min || number > max) {
      errors[key] = `Escribí un número entero entre ${min} y ${max}.`;
    } else {
      values[key] = number;
    }
  });
  const date = String(form.activationDate || '').trim();
  if (!date) {
    values.activationAt = 0;
  } else {
    const match = date.match(DATE_KEY);
    const at = match ? managuaMidnight(date) : NaN;
    if (!match || !Number.isFinite(at) || Number(match[1]) < 2026 || Number(match[1]) > 2100 || dayKey(at) !== date) {
      errors.activationDate = 'Elegí una fecha válida.';
    } else {
      values.activationAt = at;
    }
  }
  const scope = [];
  (form.scope || []).forEach((entry) => {
    const branch = String(entry?.branchId || '');
    const till = String(entry?.tillId || '');
    if (!BRANCH_ID.test(branch) || !TILL_ID.test(till)) {
      errors.scope = 'Hay una caja con un nombre inválido.';
      return;
    }
    if (!scope.some((item) => item.branchId === branch && item.tillId === till)) scope.push({ branchId: branch, tillId: till });
  });
  values.scope = scope;
  return { errors, values, valid: Object.keys(errors).length === 0 };
};

/*
 * What "Guardar cambios" writes with update() on goldInvoiceSettings. It never
 * touches `enabled` (only the program switch does). Every key is one the rule
 * accepts; scope and expiry replace their whole subtree. The expiry switch
 * (its own, decision 9) is kept as stored: this form never turns it on or off.
 * `updatedAt` is passed in (serverTimestamp() in the app).
 */
export const buildSettingsUpdate = (values, storedRaw, { uid, updatedAt }) => {
  const stored = normalizeGoldInvoiceSettings(storedRaw || {});
  const scope = {};
  values.scope.forEach(({ branchId, tillId }) => {
    scope[branchId] ||= {};
    scope[branchId][tillId] = true;
  });
  // The day shown is the stored day: keep the exact stored moment.
  const activationAt =
    stored.activationAt > 0 && dayKey(stored.activationAt) === dayKey(values.activationAt) ? stored.activationAt : values.activationAt;
  const update = {
    formulaVersion: GOLD_FORMULA_VERSION,
    activationAt,
    scope: Object.keys(scope).length ? scope : null,
    expiry: {
      enabled: stored.expiry.enabled === true,
      inactivityMonths: stored.expiry.inactivityMonths,
      monthlyPoints: stored.expiry.monthlyPoints,
      warningDays: stored.expiry.warningDays,
    },
    updatedAt,
    updatedBy: uid,
  };
  SETTINGS_NUMBER_FIELDS.forEach(({ key }) => {
    update[key] = values[key];
  });
  return update;
};

export const buildProgramSwitch = (enabled, { uid, updatedAt }) => ({ enabled: enabled === true, updatedAt, updatedBy: uid });

// Why the program cannot be turned on yet (stored settings, not the form).
export const enableBlockers = (storedRaw) => {
  const settings = normalizeGoldInvoiceSettings(storedRaw || {});
  const blockers = [];
  if (!(settings.activationAt > 0)) blockers.push('Elegí y guardá la fecha de inicio.');
  if (!scopeEntries(settings.scope).length) blockers.push('Agregá y guardá al menos una caja.');
  return blockers;
};

// What turning the program on changes for customers (confirmation sheet).
export const enableConsequences = (storedRaw) => {
  const settings = normalizeGoldInvoiceSettings(storedRaw || {});
  const places = scopeSummary(settings.scope) || 'ninguna caja';
  return [
    `La pantalla de caja de ${places} muestra el QR de cada factura nueva. Las demás cajas siguen sin QR.`,
    'En la tienda, Miembro Gold muestra "Escanear factura", el código de cliente y los puntos pendientes de cada cliente con sesión iniciada.',
    `Un cliente con cuenta de la tienda suma los puntos de una factura escaneando su QR, una sola vez, durante ${settings.qrValidityHours} horas.`,
    `Los puntos se calculan con la fórmula 2 (subtotal después de descuentos, sin IVA, servicios ni envío) desde el ${shortDateLong(settings.activationAt)}. No se recalcula nada anterior.`,
  ];
};

export const disableConsequences = () => [
  'La pantalla de caja vuelve a la espera y deja de mostrar QR.',
  'La tienda oculta "Escanear factura" y rechaza los reclamos ("Programa no disponible").',
  'Los puntos ya acreditados se conservan, y el conector guarda su última venta leída.',
];

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function shortDateLong(ms) {
  if (!(ms > 0)) return 'día de inicio';
  const [year, month, day] = dayKey(ms).split('-').map(Number);
  return `${day} de ${MONTHS[month - 1]} de ${year}`;
}

// ---------------------------------------------------------------------------
// Connector state (goldConnectorState/{branchId}, written by the connector)
// ---------------------------------------------------------------------------
/*
 * Fields read (contract in the plan, section 3): mode ('shadow' | 'live'),
 * lastStatusCheckAt (the function refuses claims when it is older than
 * maxConnectorStalenessMinutes), lastHeartbeatAt, cursor (last ven_id read; a
 * number or { venId }), startVenId, and lastError (text) with lastErrorAt,
 * the shape the connector writes and the rules validate.
 */
export const normalizeConnectorState = (branchId, raw = {}, { now = Date.now(), staleMinutes = 10 } = {}) => {
  const source = raw && typeof raw === 'object' ? raw : {};
  const lastStatusCheckAt = toNumber(source.lastStatusCheckAt);
  const lastHeartbeatAt = toNumber(source.lastHeartbeatAt ?? source.heartbeatAt);
  const cursorSource = source.cursor && typeof source.cursor === 'object' ? source.cursor.venId : source.cursor ?? source.cursorVenId;
  const cursor = cleanText(cursorSource, 20);
  const mode = source.mode === 'live' ? 'live' : source.mode === 'shadow' ? 'shadow' : '';
  const staleMs = Math.max(1, toNumber(staleMinutes) || 10) * 60 * 1000;
  let health = 'never';
  if (lastStatusCheckAt > 0) health = now - lastStatusCheckAt > staleMs ? 'stale' : 'ok';
  const errorObject = source.lastError && typeof source.lastError === 'object' ? source.lastError : null;
  const errorMessage = errorObject ? errorObject.message : source.lastError;
  const errorAt = errorObject ? errorObject.at : source.lastErrorAt;
  return {
    branchId,
    label: branchLabel(branchId),
    mode,
    modeLabel: mode === 'live' ? 'En vivo' : mode === 'shadow' ? 'Sombra' : 'Sin dato',
    lastStatusCheckAt,
    lastHeartbeatAt,
    cursor,
    startVenId: cleanText(source.startVenId, 20),
    health,
    lastError: cleanText(errorMessage, 160) ? { message: cleanText(errorMessage, 160), at: toNumber(errorAt) } : null,
  };
};

export const connectorRows = (raw = {}, options = {}) =>
  Object.entries(raw && typeof raw === 'object' ? raw : {})
    .filter(([branchId]) => BRANCH_ID.test(branchId))
    .map(([branchId, value]) => normalizeConnectorState(branchId, value, options))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));

// ---------------------------------------------------------------------------
// Invoices (goldInvoices/{invoiceId})
// ---------------------------------------------------------------------------
export const INVOICE_STATUS_META = Object.freeze({
  [GOLD_INVOICE_STATUS.CLAIMABLE]: { tone: 'on', label: 'Disponible' },
  [GOLD_INVOICE_EXPIRED]: { tone: 'off', label: 'Vencida' },
  [GOLD_INVOICE_STATUS.CLAIMED]: { tone: 'done', label: 'Reclamada' },
  [GOLD_INVOICE_STATUS.REVIEW]: { tone: 'warn', label: 'En revisión' },
  [GOLD_INVOICE_STATUS.LINKED_ONLINE]: { tone: 'sent', label: 'Ya sumó online' },
  [GOLD_INVOICE_STATUS.VOIDED]: { tone: 'cancel', label: 'Anulada' },
  [GOLD_INVOICE_STATUS.RETURNED]: { tone: 'cancel', label: 'Devuelta' },
  [GOLD_INVOICE_STATUS.SHADOW]: { tone: 'off', label: 'Modo sombra' },
});

export const statusMeta = (status) => INVOICE_STATUS_META[status] || { tone: 'warn', label: 'Estado desconocido' };

export const STATUS_FILTER_OPTIONS = Object.freeze([
  { value: 'all', label: 'Todos los estados' },
  ...Object.entries(INVOICE_STATUS_META).map(([value, meta]) => ({ value, label: meta.label })),
]);

export const REVIEW_REASONS = Object.freeze({
  too_many_attempts: 'Varios intentos fallidos: otra cuenta intentó reclamarla',
  possible_online_order: 'Puede ser de un pedido en línea del mismo cliente',
});
export const reviewReasonLabel = (reason) =>
  REVIEW_REASONS[reason] || (reason ? `Revisión pedida (${cleanText(reason, 40)})` : 'Revisión pedida');

const HISTORY_LABELS = {
  claimable: 'Disponible',
  claimed: 'Reclamada',
  review: 'Pasó a revisión',
  voided: 'Anulada en SICAR',
  returned: 'Devuelta por completo',
  linked_online: 'Marcada como pedido en línea',
  shadow: 'Detectada en modo sombra',
  recovered: 'QR recuperado',
  released: 'Revisión resuelta: puede reclamarse',
};

export const customerLabel = (invoice = {}) => {
  const customer = invoice.sicarCustomer || {};
  const code = cleanText(customer.code, 24).toUpperCase();
  return customer.isGeneric === true || !code ? 'Público en general' : code;
};

// One row of the list. Never the token or its hash.
export const toInvoiceRow = (id, raw = {}, { now = Date.now(), settings = DEFAULT_GOLD_INVOICE_SETTINGS } = {}) => {
  const invoice = raw && typeof raw === 'object' ? raw : {};
  const status = effectiveInvoiceStatus(invoice, now, settings) || 'review';
  return {
    id: String(id),
    reference: cleanText(invoice.reference || invoice.venId || id, 32),
    branchId: cleanText(invoice.branchId, 32),
    tillId: cleanText(invoice.tillId, 16),
    place: placeLabel(cleanText(invoice.branchId, 32), cleanText(invoice.tillId, 16)),
    detectedAt: toNumber(invoice.detectedAt),
    eligibleAmount: roundMoney(invoice.eligibleAmount),
    points: Math.max(0, Math.trunc(toNumber(invoice.points))),
    status,
    rawStatus: cleanText(invoice.status, 24),
    reviewReason: cleanText(invoice.reviewReason, 40),
    customer: customerLabel(invoice),
    claimedAt: toNumber(invoice.claim?.claimedAt),
  };
};

export const invoiceRows = (raw = {}, options = {}) =>
  Object.entries(raw && typeof raw === 'object' ? raw : {})
    .map(([id, value]) => toInvoiceRow(id, value, options))
    .sort((a, b) => b.detectedAt - a.detectedAt || b.reference.localeCompare(a.reference));

export const filterInvoiceRows = (rows = [], { status = 'all', query = '' } = {}) => {
  const text = String(query || '').trim().toLowerCase();
  return rows.filter((row) => {
    if (status !== 'all' && row.status !== status) return false;
    return !text || `${row.reference} ${row.id} ${row.customer}`.toLowerCase().includes(text);
  });
};

export const countByStatus = (rows = []) =>
  rows.reduce((counts, row) => ({ ...counts, [row.status]: (counts[row.status] || 0) + 1 }), {});

export const canRecover = (row) => row?.status === GOLD_INVOICE_EXPIRED && row?.rawStatus === GOLD_INVOICE_STATUS.CLAIMABLE;
export const canResolve = (row) => row?.rawStatus === GOLD_INVOICE_STATUS.REVIEW;

const BASIS_LABELS = [
  ['productsNet', 'Productos sin IVA'],
  ['servicesNet', 'Servicios (no suman)'],
  ['deliveryNet', 'Envío (no suma)'],
  ['headerDiscount', 'Descuento de la factura'],
  ['headerDiscountShare', 'Parte del descuento en productos'],
];

// Everything the detail sheet shows. Never the token or its hash.
export const invoiceDetail = (id, raw = {}, { now = Date.now(), settings = DEFAULT_GOLD_INVOICE_SETTINGS } = {}) => {
  const invoice = raw && typeof raw === 'object' ? raw : {};
  const row = toInvoiceRow(id, invoice, { now, settings });
  const basis = invoice.amountBasis && typeof invoice.amountBasis === 'object' ? invoice.amountBasis : {};
  const basisLines = BASIS_LABELS.filter(([key]) => toNumber(basis[key]) > 0).map(([key, label]) => ({
    key,
    label,
    amount: roundMoney(basis[key]),
  }));
  const ignoredLines = Math.trunc(toNumber(basis.ignoredLines));

  const events = [];
  const push = (at, title, info = '') => {
    if (toNumber(at) > 0) events.push({ at: toNumber(at), title, info: cleanText(info, 200) });
  };
  push(invoice.detectedAt, 'Detectada en SICAR', `Venta ${cleanText(invoice.venId || invoice.reference, 20)}, ${row.place}`);
  if (toNumber(invoice.generatedAt) && toNumber(invoice.generatedAt) !== toNumber(invoice.detectedAt) && !invoice.recoveredAt) {
    push(invoice.generatedAt, 'QR generado');
  }
  push(invoice.openedAt, 'QR abierto', 'Vista previa, sin efecto');
  Object.entries(invoice.statusHistory || {}).forEach(([key, entry]) => {
    const status = cleanText(entry?.status || key.split('_').slice(1).join('_'), 24);
    const reasonKey = cleanText(entry?.reason, 40);
    const title = HISTORY_LABELS[reasonKey] || HISTORY_LABELS[status] || `Estado: ${status}`;
    const parts = [];
    if (status === 'review' && reasonKey) parts.push(reviewReasonLabel(reasonKey));
    if (entry?.by) parts.push('por un administrador');
    if (entry?.note) parts.push(`"${cleanText(entry.note, 160)}"`);
    if (entry?.source && entry.source !== 'connector') parts.push(`origen: ${cleanText(entry.source, 24)}`);
    push(entry?.at || Number(key.split('_')[0]), title, parts.join(' · '));
  });
  Object.entries(invoice.returns || {}).forEach(([docId, entry]) => {
    push(entry?.registeredAt, 'Devolución registrada', `Documento ${cleanText(docId, 40)}, C$${roundMoney(entry?.eligibleAmount).toFixed(2)} elegibles`);
  });
  events.sort((a, b) => a.at - b.at);

  const claim = invoice.claim && typeof invoice.claim === 'object' ? invoice.claim : null;
  return {
    ...row,
    venId: cleanText(invoice.venId, 20),
    instanceId: cleanText(invoice.instanceId, 8),
    sicarDate: cleanText(invoice.sicarDate, 32),
    generatedAt: toNumber(invoice.generatedAt),
    expiresAt: qrExpiresAt(invoice, settings),
    openedAt: toNumber(invoice.openedAt),
    failedAttempts: Math.trunc(toNumber(invoice.failedAttempts)),
    formulaVersion: Math.trunc(toNumber(invoice.formulaVersion)),
    amountPerPoint: toNumber(invoice.amountPerPoint),
    pointsPerAmount: toNumber(invoice.pointsPerAmount),
    basisLines,
    ignoredLines,
    remainingEligibleAmount: invoice.remainingEligibleAmount == null ? null : roundMoney(invoice.remainingEligibleAmount),
    claim: claim
      ? {
          uid: cleanText(claim.uid, 128),
          claimedAt: toNumber(claim.claimedAt),
          points: Math.trunc(toNumber(claim.points)),
          sicarCustomerUpdate: cleanText(claim.sicarCustomerUpdate, 24),
        }
      : null,
    events,
    canRecover: canRecover(row),
    canResolve: canResolve(row),
  };
};

export const SICAR_UPDATE_LABELS = Object.freeze({
  not_needed: 'No hace falta (factura a nombre del cliente)',
  pending: 'Pendiente de aprobar el cambio en SICAR',
  updated: 'Actualizado en SICAR',
  blocked: 'No permitido',
});

export const formulaLabel = (detail) =>
  detail.formulaVersion
    ? `Fórmula ${detail.formulaVersion}${detail.amountPerPoint ? `: ${detail.pointsPerAmount || 1} punto por cada C$${detail.amountPerPoint}` : ''}`
    : 'Sin fórmula registrada';

// ---------------------------------------------------------------------------
// Admin actions (gold-invoice function, admin only)
// ---------------------------------------------------------------------------
export const RESOLUTIONS = Object.freeze([
  {
    value: 'release',
    label: 'Puede reclamarse',
    hint: 'La pantalla de caja muestra un QR nuevo, con la vigencia completa. El QR anterior deja de servir.',
  },
  {
    value: 'linked_online',
    label: 'Es de un pedido en línea',
    hint: 'No suma por QR: el pedido en línea suma sus puntos. La pantalla de caja muestra "Ya sumó online".',
  },
]);

export const validateReason = (text = '') => {
  const reason = String(text || '').trim();
  if (reason.length < 5) return { error: 'Escribí el motivo (al menos 5 letras).' };
  if (reason.length > 200) return { error: 'El motivo puede tener hasta 200 caracteres.' };
  return { reason };
};
