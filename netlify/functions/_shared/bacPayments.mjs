// Card payments with BAC Credomatic through Powertranz (SPI + hosted page + 3DS).
//
// Flow: the store creates the order, then asks `start`. The server reserves the
// estimated total plus a margin on weighed products (Auth). The customer types
// the card on Powertranz's hosted page and passes 3D Secure; Powertranz's page
// posts the result to our response URL, where `complete` finishes the Auth.
// When the order has its final weighed total, `capture` charges only that total
// and Powertranz releases the rest. Cancelled before capture: `void`. Cancelled
// after capture: `refund`, admins only.
//
// Rules this module keeps:
// - Amounts come from the order stored in Firebase, never from the browser.
// - Payment state lives in storePayments/bac/{orderKey}; only this server writes
//   it (Admin SDK). Clients can write any field when they create an order, so
//   nothing inside `orders` is trusted as proof of payment.
// - A capture needs a final total saved AFTER the card was authorized. Clients
//   cannot change an order after creating it, so only staff or the SICAR sync
//   can produce that.
// - Never store card numbers, CVV, the SPI token or the Powertranz password.
//   The card is typed on Powertranz's own page; this server only sees the SPI
//   token and the result, and keeps a short list of fields from them.
// - Each customer gets a few card attempts a day across all their orders, so
//   nobody can use the store to try stolen cards one after another.
// - When Powertranz does not answer a financial call, the payment goes to
//   `verifying` and nothing is retried blindly.
//
// Powertranz response formats were taken from its integration guide and public
// integrations; the transaction lookup (`verify`) only records what Powertranz
// returns until its format is confirmed in staging.
import crypto from 'node:crypto';
import {
  BAC_DEFAULT_MARGIN_PERCENT,
  BAC_DEFAULT_MAX_SCHEDULE_DAYS,
  BAC_ONLINE_PAYMENT,
  BAC_ORDER_WINDOW_MINUTES,
  BAC_PAYMENT_HOLD,
  BAC_PAYMENT_HOLD_CLOSED,
  BAC_SWITCH_METHODS,
  bacCaptureReadiness,
  bacManaguaDate,
  bacOrderDeadline,
  computeBacReserve,
  isBacOnlinePayment,
  roundBacMoney,
} from '../../../src/services/bacPaymentCore.js';
import { releaseFirstOrderRewardOfCancelledOrder } from '../first-order-reward.mjs';
import { currentDeploy, isLabDeploy, labOrigin } from './labGuard.mjs';

export { BAC_ONLINE_PAYMENT, isBacOnlinePayment };

export const BAC_PATHS = {
  payments: 'storePayments/bac',
  settings: 'storePaymentSettings/bac',
  locks: 'storePaymentLocks/bac',
  limits: 'storePaymentLimits/bac',
  orders: 'orders',
  userRoles: 'userRoles',
  storeUsers: 'storeUsers',
  sicarQueue: 'sicarQuoteQueue',
};

export const BAC_DEFAULTS = Object.freeze({
  enabled: false,
  marginPercent: BAC_DEFAULT_MARGIN_PERCENT,
  maxScheduleDays: BAC_DEFAULT_MAX_SCHEDULE_DAYS,
  cardWindowMinutes: BAC_ORDER_WINDOW_MINUTES,
  captureWindowHours: 96,
  captureWarningHours: 72,
  maxStartsPerOrder: 5,
  maxStartsPerCustomerPerDay: 8,
  maxCaptureAttempts: 3,
});

// Laboratorio: the step 7 checks use one card per order, more than 8 a day for
// the same test customer. Only the lab (staging) gets these limits.
export const BAC_LAB_LIMITS = Object.freeze({ maxStartsPerOrder: 10, maxStartsPerCustomerPerDay: 80 });
const attemptLimitsFor = (config = {}, settings = BAC_DEFAULTS) => (config.lab === true && config.environment === 'staging'
  ? BAC_LAB_LIMITS
  : { maxStartsPerOrder: settings.maxStartsPerOrder, maxStartsPerCustomerPerDay: settings.maxStartsPerCustomerPerDay });

const POWERTRANZ_BASE = {
  staging: 'https://staging.ptranz.com/api',
  production: 'https://gateway.ptranz.com/api',
};

const DEFAULT_RESPONSE_URL = 'https://tienda.sanmartinsr.com/.netlify/functions/bac-payment-response';
const DEFAULT_RETURN_ORIGIN = 'https://tienda.sanmartinsr.com';

// Payment states. `verifying` means Powertranz did not answer a financial call;
// an admin resolves it after checking the Powertranz portal.
export const BAC_STATUS = Object.freeze({
  STARTING: 'starting',
  START_FAILED: 'start_failed',
  AWAITING_CARD: 'awaiting_card',
  COMPLETING: 'completing',
  AUTHORIZED: 'authorized',
  DECLINED: 'declined',
  EXPIRED: 'expired',
  CAPTURING: 'capturing',
  CAPTURED: 'captured',
  VOIDING: 'voiding',
  VOIDED: 'voided',
  REFUNDING: 'refunding',
  REFUNDED: 'refunded',
  VERIFYING: 'verifying',
  NEEDS_REVIEW: 'needs_review',
});

const RESTARTABLE = new Set([
  BAC_STATUS.START_FAILED, BAC_STATUS.AWAITING_CARD, BAC_STATUS.DECLINED, BAC_STATUS.EXPIRED,
]);

export const fail = (message, statusCode = 400, code = 'BAC_PAYMENT_ERROR') => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};

export const roundMoney = roundBacMoney;

const normalizeText = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

export const isSafeKey = (value) => /^[A-Za-z0-9_-]{1,120}$/.test(String(value || ''));

const stageOf = (estado) => {
  const stage = normalizeText(estado || 'Pendiente');
  return stage === 'listo' ? 'preparado' : stage;
};
const isCancelledOrder = (order) => ['cancel', 'anulad'].some((word) => stageOf(order?.estado).includes(word));

const hashToken = (token) => crypto.createHash('sha256').update(String(token || '')).digest('hex');

// ---------------------------------------------------------------------------
// The bank's page. Powertranz answers /spi/auth with RedirectData: an HTML page
// of its own (the hosted page, or a step that opens it) that must run as is,
// scripts included. The store never runs it on its own origin: it posts it to
// bac-hosted-frame, which shows it inside the payment frame in an isolated
// (sandboxed) origin. The ticket makes that function show only what Powertranz
// answered for that order, for a few minutes; anything else is refused.

export const HOSTED_FRAME_TTL_MS = 10 * 60_000;
export const HOSTED_FRAME_MAX_CHARS = 400_000;

// A key of its own, derived from the Powertranz credentials (no new secret to keep).
const hostedFrameKey = (config) => crypto.createHash('sha256')
  .update(`sanmartin-bac-hosted-frame\u0000${config.powerTranzId}\u0000${config.powerTranzPassword}`).digest();
// Browsers send form fields with CRLF line breaks: the ticket ignores the kind of line break.
export const normalizeHostedFrame = (html) => String(html).replace(/\r\n?/g, '\n');
const hostedFrameMac = (config, orderKey, expires, html) => crypto.createHmac('sha256', hostedFrameKey(config))
  .update(`${orderKey}.${expires}.${crypto.createHash('sha256').update(normalizeHostedFrame(html)).digest('hex')}`).digest('base64url');

export const signHostedFrame = (config, { orderKey, html, now = Date.now() }) => {
  const expires = now + HOSTED_FRAME_TTL_MS;
  return `${expires}.${hostedFrameMac(config, orderKey, expires, html)}`;
};

export const verifyHostedFrame = (config, { orderKey, html, ticket, now = Date.now() }) => {
  const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(String(ticket || ''));
  if (!match || !isSafeKey(orderKey) || typeof html !== 'string' || !html.trim() || html.length > HOSTED_FRAME_MAX_CHARS) return false;
  const expires = Number(match[1]);
  if (!(expires > now) || expires - now > HOSTED_FRAME_TTL_MS) return false;
  const expected = Buffer.from(hostedFrameMac(config, orderKey, expires, html));
  const given = Buffer.from(match[2]);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
};

// ---------------------------------------------------------------------------
// Configuration (Netlify environment). Secrets never leave this module.

// Who may show our BAC pages (the bank-page bridge and the response page) in a
// frame: the store on the web, the lab (same site) and the Android and iPhone apps.
export const STORE_FRAME_ANCESTORS = Object.freeze(["'self'", 'https://tienda.sanmartinsr.com', 'capacitor://localhost', 'https://localhost']);

// The origin of Powertranz's pages. Its hosted page loads our response page
// inside one of its own frames, so that page has to let Powertranz frame it.
export const bacGatewayOrigin = (env = process.env) => {
  const override = String(env.BAC_PTZ_BASE_URL || '').trim();
  try {
    if (override) {
      const url = new URL(override);
      return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname) ? url.origin : '';
    }
    const base = POWERTRANZ_BASE[String(env.BAC_PTZ_ENV || 'staging').trim().toLowerCase()];
    return base ? new URL(base).origin : '';
  } catch {
    return '';
  }
};

// Where Powertranz's hosted page may live: its gateway, plus BAC_FRAME_ANCESTORS
// (comma-separated https origins) if staging shows the page on another domain.
// Our response page lets only these (and the store) frame it.
export const bacHostedPageOrigins = (env = process.env) => [...new Set([
  bacGatewayOrigin(env),
  ...String(env.BAC_FRAME_ANCESTORS || '').split(',').map((value) => value.trim()).filter((value) => /^https:\/\/[a-z0-9.-]+$/i.test(value)),
].filter(Boolean))];

// Where the bank's page sends the customer back: the real store, or in a lab
// (branch deploy) the lab's own address, never the real store.
export const bacReturnOrigin = (env = process.env, deploy = currentDeploy()) =>
  String(env.BAC_RETURN_ORIGIN || labOrigin(deploy) || (isLabDeploy(deploy) ? '' : DEFAULT_RETURN_ORIGIN)).trim().replace(/\/$/, '');

export const getBacConfig = (env = process.env, deploy = currentDeploy()) => {
  const environment = String(env.BAC_PTZ_ENV || 'staging').trim().toLowerCase();
  if (!POWERTRANZ_BASE[environment]) fail('BAC_PTZ_ENV debe ser staging o production.', 503, 'BAC_NOT_CONFIGURED');
  const lab = isLabDeploy(deploy);
  if (lab && environment !== 'staging') fail('En el laboratorio BAC solo usa staging de Powertranz.', 503, 'BAC_NOT_CONFIGURED');
  const labResponseUrl = labOrigin(deploy) ? `${labOrigin(deploy)}/.netlify/functions/bac-payment-response` : '';

  let baseUrl = POWERTRANZ_BASE[environment];
  const override = String(env.BAC_PTZ_BASE_URL || '').trim();
  if (override) {
    // Only for the local simulated Powertranz in tests.
    const url = new URL(override);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
      fail('BAC_PTZ_BASE_URL solo se permite para pruebas locales.', 503, 'BAC_NOT_CONFIGURED');
    }
    baseUrl = override.replace(/\/$/, '');
  }

  const config = {
    environment,
    lab,
    baseUrl,
    powerTranzId: String(env.BAC_PTZ_ID || '').trim(),
    powerTranzPassword: String(env.BAC_PTZ_PASSWORD || '').trim(),
    pageSet: String(env.BAC_HPP_PAGESET || '').trim(),
    pageName: String(env.BAC_HPP_PAGENAME || '').trim(),
    currency: String(env.BAC_CURRENCY || '558').trim(),
    responseUrl: String(env.BAC_RESPONSE_URL || labResponseUrl || (lab ? '' : DEFAULT_RESPONSE_URL)).trim(),
    returnOrigin: bacReturnOrigin(env, deploy),
    timeoutMs: Math.min(9000, Math.max(500, Number(env.BAC_TIMEOUT_MS || 8000))),
  };

  const missing = [
    ['BAC_PTZ_ID', config.powerTranzId],
    ['BAC_PTZ_PASSWORD', config.powerTranzPassword],
    ['BAC_HPP_PAGESET', config.pageSet],
    ['BAC_HPP_PAGENAME', config.pageName],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) fail(`Faltan variables de BAC: ${missing.join(', ')}.`, 503, 'BAC_NOT_CONFIGURED');
  // The merchant portal only takes letters and digits for the page set (some
  // Powertranz examples show it as PTZ/<name>; both forms are accepted).
  if (!/^(PTZ\/)?[A-Za-z0-9]+$/.test(config.pageSet)) fail('BAC_HPP_PAGESET debe ser solo letras y números, como en el portal de Powertranz.', 503, 'BAC_NOT_CONFIGURED');
  if (!/^[A-Za-z0-9_-]+$/.test(config.pageName)) fail('BAC_HPP_PAGENAME debe ser letras, números, guion o guion bajo, sin espacios.', 503, 'BAC_NOT_CONFIGURED');
  if (!/^\d{3}$/.test(config.currency)) fail('BAC_CURRENCY debe ser un codigo numerico ISO 4217.', 503, 'BAC_NOT_CONFIGURED');
  if (!/^https:\/\//.test(config.responseUrl)) fail('BAC_RESPONSE_URL debe usar https.', 503, 'BAC_NOT_CONFIGURED');
  const originOf = (value) => { try { return new URL(value).origin; } catch { return ''; } };
  if (lab && [config.responseUrl, config.returnOrigin].some((value) => !originOf(value) || originOf(value) === DEFAULT_RETURN_ORIGIN)) {
    fail('En el laboratorio BAC responde al laboratorio, no a la tienda real.', 503, 'BAC_NOT_CONFIGURED');
  }
  return config;
};

export const isBacConfigured = (env = process.env) => {
  try {
    getBacConfig(env);
    return true;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Powertranz HTTP. A network error, a timeout or a 5xx is "uncertain": the
// operation may or may not have happened.

export const powertranzRequest = async (config, path, { method = 'POST', body, fetchImpl = globalThis.fetch } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'PowerTranz-PowerTranzId': config.powerTranzId,
        'PowerTranz-PowerTranzPassword': config.powerTranzPassword,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
  } catch {
    const error = new Error('Powertranz no respondio.');
    error.code = 'PTZ_UNREACHABLE';
    error.uncertain = true;
    throw error;
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    const text = await response.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (response.status >= 500) {
    const error = new Error(`Powertranz respondio ${response.status}.`);
    error.code = 'PTZ_SERVER_ERROR';
    error.uncertain = true;
    throw error;
  }
  return { status: response.status, data: data && typeof data === 'object' ? data : {} };
};

const ptzMessage = (data = {}) => {
  const errors = Array.isArray(data.Errors) ? data.Errors : [];
  const first = errors[0] || {};
  return String(data.ResponseMessage || first.Message || first.message || '').slice(0, 200);
};

const ptzSummary = (data = {}) => ({
  approved: data.Approved === true,
  isoResponseCode: String(data.IsoResponseCode || ''),
  responseMessage: ptzMessage(data),
});

// ---------------------------------------------------------------------------
// Amounts.

export const computeReserve = (order = {}, settings = BAC_DEFAULTS) => computeBacReserve(order, settings.marginPercent);

export const managuaDate = (now = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(now));

const daysUntil = (isoDate, now) => {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [year, month, day] = managuaDate(now).split('-').map(Number);
  return Math.round((Date.UTC(+match[1], +match[2] - 1, +match[3]) - Date.UTC(year, month - 1, day)) / 86_400_000);
};

// ---------------------------------------------------------------------------
// Settings, roles and locks.

export const readBacSettings = async (database) => {
  const stored = (await database.ref(BAC_PATHS.settings).get()).val() || {};
  const margin = Number(stored.marginPercent);
  const scheduleDays = Number(stored.maxScheduleDays);
  return {
    ...BAC_DEFAULTS,
    enabled: stored.enabled === true,
    marginPercent: Number.isFinite(margin) && margin >= 0 && margin <= 30 ? margin : BAC_DEFAULTS.marginPercent,
    maxScheduleDays: Number.isFinite(scheduleDays) && scheduleDays >= 0 && scheduleDays <= 3
      ? Math.floor(scheduleDays) : BAC_DEFAULTS.maxScheduleDays,
    allowNon3ds: stored.allowNon3ds === true,
    testers: stored.testers && typeof stored.testers === 'object' ? stored.testers : {},
  };
};

export const isAvailableFor = (settings, uid) => settings.enabled === true || settings.testers?.[uid] === true;

const readRole = async (database, uid) => (await database.ref(`${BAC_PATHS.userRoles}/${uid}`).get()).val() || {};

// Same people who can read the order in Firebase rules, minus clients and drivers.
export const staffCanAccess = (role = {}, order = {}) => {
  const name = role.role;
  if (name === 'admin') return true;
  if (name === 'branch_admin') return Boolean(role.branchId) && order.storeBranchId === role.branchId;
  if (name === 'operator' || name === 'kitchen') return order.storeBranchId === 'granada';
  if (name === 'service') return Boolean(role.branchId) && (order.storeBranchId === role.branchId || order.storeBranchCode === role.branchId);
  return false;
};

const acquireLock = async (database, orderKey, now = Date.now()) => {
  const owner = crypto.randomUUID();
  const lockRef = database.ref(`${BAC_PATHS.locks}/${orderKey}`);
  const result = await lockRef.transaction((current) => {
    if (current?.expiresAt && Number(current.expiresAt) > now) return undefined;
    return { owner, expiresAt: now + 45_000 };
  }, undefined, false);
  if (!result.committed || result.snapshot.val()?.owner !== owner) {
    fail('El pago de este pedido se esta procesando. Intenta de nuevo en unos segundos.', 409, 'PAYMENT_BUSY');
  }
  return async () => {
    const snapshot = await lockRef.get();
    if (snapshot.val()?.owner === owner) await lockRef.remove();
  };
};

const paymentRef = (database, orderKey) => database.ref(`${BAC_PATHS.payments}/${orderKey}`);
const readPayment = async (database, orderKey) => (await paymentRef(database, orderKey).get()).val();
const readOrder = async (database, orderKey) => (await database.ref(`${BAC_PATHS.orders}/${orderKey}`).get()).val();

const logEvent = (database, orderKey, event, by, detail = {}, now = Date.now()) =>
  paymentRef(database, orderKey).child('history').push({ at: now, event, by: String(by || 'system'), ...detail });

// Moves a payment from one of `from` to `to` atomically, so two requests can
// never run the same Powertranz operation. Returns the payment before the move.
const transition = async (database, orderKey, from, to, patch = {}, guard = () => true) => {
  let before = null;
  const result = await paymentRef(database, orderKey).transaction((current) => {
    if (current === null) return null; // first run sees the local cache: ask the server
    if (!from.includes(current.status) || !guard(current)) return undefined;
    before = current;
    return { ...current, ...patch, status: to };
  }, undefined, false);
  return result.committed && before ? before : null;
};

// ---------------------------------------------------------------------------
// The order hold (see src/services/bacPaymentCore.js). While the card is not
// authorized the order has `paymentHold: 'bac'`: the kitchen does not see it
// and it has no SICAR queue entry. Lifting the hold does what creating the
// order does for the other payment methods.

const SWITCH_METHOD_LABELS = { TARJETA: 'POS / TARJETA', 'LINK DE PAGO': 'LINK DE PAGO', EFECTIVO: 'EFECTIVO' };

const managuaTime = (now) =>
  new Intl.DateTimeFormat('es-NI', { timeZone: 'America/Managua', hour: '2-digit', minute: '2-digit' }).format(new Date(now));

const sicarQueueEntry = (orderKey, order, now) => ({
  orderKey,
  fecha: order.fecha,
  id: order.id,
  orderNumber: order.orderNumber,
  orderPrefix: order.orderPrefix || '',
  canal: order.canal,
  status: 'pending',
  requestedAt: now,
  requestedAtIso: new Date(now).toISOString(),
  attempts: 0,
  appOrderNumber: order.id,
  appOrderCode: order.orderNumber,
  storeBranchId: order.storeBranchId || '',
  storeBranchCode: order.storeBranchCode || '',
  storeBranchName: order.storeBranchName || '',
});

const holdReleaseUpdates = (orderKey, order, now, reason) => {
  const base = `${BAC_PATHS.orders}/${orderKey}`;
  return {
    [`${base}/paymentHold`]: null,
    [`${base}/paymentHoldReleasedAt`]: now,
    [`${base}/paymentHoldReleaseReason`]: reason,
    // Same as a new order: the kitchen plays its sound.
    [`${base}/justAdded`]: true,
    [`${base}/timestamp`]: now,
    ...(order.sicarQuote ? {
      [`${base}/sicarQuote/queuedAt`]: new Date(now).toISOString(),
      [`${BAC_PATHS.sicarQueue}/${orderKey}`]: sicarQueueEntry(orderKey, order, now),
    } : {}),
  };
};

// Lifts the hold once the card is authorized. Returns false when there is
// nothing to lift (already lifted, closed, or the order was cancelled: the
// sweep then voids the authorization).
export const releaseBacHold = async ({ database, orderKey, now = Date.now(), reason = 'authorized' }) => {
  const order = await readOrder(database, orderKey);
  if (!order || order.paymentHold !== BAC_PAYMENT_HOLD || isCancelledOrder(order)) return false;
  await database.ref().update(holdReleaseUpdates(orderKey, order, now, reason));
  return true;
};

// The customer pays another way: the order goes to the kitchen with the new
// method and the card attempt, if any, stops being payable.
export const switchBacPaymentMethod = async ({ database, uid, orderKey, method, now = Date.now() }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const nextMethod = String(method || '').trim().toUpperCase();
  if (!BAC_SWITCH_METHODS.includes(nextMethod)) fail('Elige un metodo de pago valido.', 400, 'INVALID_METHOD');

  const release = await acquireLock(database, orderKey, now);
  try {
    const order = await readOrder(database, orderKey);
    if (!order || order.storeUserKey !== uid) fail('No encontramos tu pedido.', 404, 'ORDER_NOT_FOUND');
    if (!isBacOnlinePayment(order.metodoPago) || order.paymentHold !== BAC_PAYMENT_HOLD) {
      fail('Este pedido ya no espera el pago con tarjeta.', 409, 'NOT_WAITING');
    }
    if (isCancelledOrder(order) || stageOf(order.estado) !== 'pendiente') fail('Este pedido ya no se puede cambiar.', 409, 'ORDER_NOT_PAYABLE');

    const payment = await readPayment(database, orderKey);
    if (payment) {
      if ([BAC_STATUS.STARTING, BAC_STATUS.AWAITING_CARD].includes(payment.status)) {
        const moved = await transition(database, orderKey, [payment.status], BAC_STATUS.EXPIRED, { spiTokenHash: null, updatedAt: now });
        if (!moved) fail('Tu tarjeta se esta procesando. Espera un momento.', 409, 'PAYMENT_BUSY');
      } else if (![BAC_STATUS.START_FAILED, BAC_STATUS.DECLINED, BAC_STATUS.EXPIRED].includes(payment.status)) {
        fail(payment.status === BAC_STATUS.AUTHORIZED
          ? 'Tu tarjeta ya fue autorizada para este pedido.'
          : 'Tu tarjeta se esta procesando. Espera un momento.', 409, 'PAYMENT_IN_PROGRESS');
      }
    }

    const base = `${BAC_PATHS.orders}/${orderKey}`;
    const pedido = String(order.pedido || '').replace(
      /Metodo de pago: TARJETA EN LINEA BAC/g,
      `Metodo de pago: ${SWITCH_METHOD_LABELS[nextMethod]}`,
    );
    await database.ref().update({
      ...holdReleaseUpdates(orderKey, order, now, 'method_switched'),
      [`${base}/metodoPago`]: nextMethod,
      [`${base}/metodoPagoAnterior`]: BAC_ONLINE_PAYMENT,
      [`${base}/metodoPagoCambiadoAt`]: now,
      [`${base}/cambioPara`]: '',
      ...(pedido !== String(order.pedido || '') ? { [`${base}/pedido`]: pedido } : {}),
    });
    if (payment) await logEvent(database, orderKey, 'method_switched', uid, { method: nextMethod }, now);
    return { outcome: 'switched', metodoPago: nextMethod };
  } finally {
    await release();
  }
};

const cancelUnpaidUpdates = (orderKey, now) => {
  const base = `${BAC_PATHS.orders}/${orderKey}`;
  return {
    [`${base}/estado`]: 'Cancelado',
    [`${base}/canceladoPor`]: 'Pago con tarjeta',
    [`${base}/canceladoOrigen`]: 'pago_bac',
    [`${base}/canceladoDetalle`]: `La tarjeta no se autorizo en ${BAC_ORDER_WINDOW_MINUTES} minutos`,
    [`${base}/timestampCancelado`]: managuaTime(now),
    [`${base}/timestampCanceladoMs`]: now,
    [`${base}/timestampFinalizado`]: now,
    [`${base}/timestamp`]: now,
    [`${base}/paymentHold`]: BAC_PAYMENT_HOLD_CLOSED,
  };
};

// Settles one held order: lifts the hold when the card was authorized (a
// repair, if `complete` died after authorizing), closes it when the customer
// cancelled, and cancels the order when the card window is over. The Miembro
// Gold points and the welcome coupon come back as for any cancelled order (the
// SICAR bridge does it when it sees "Cancelado"); the first-order gift comes
// back here, as the store does when a customer cancels.
export const settleBacHold = async ({ database, orderKey, order, now = Date.now() }) => {
  if (!order || order.paymentHold !== BAC_PAYMENT_HOLD) return { outcome: 'not_held' };
  const payment = await readPayment(database, orderKey);
  const status = payment?.status || '';

  if (isCancelledOrder(order)) {
    if ([BAC_STATUS.STARTING, BAC_STATUS.AWAITING_CARD].includes(status)) {
      await transition(database, orderKey, [status], BAC_STATUS.EXPIRED, { spiTokenHash: null, updatedAt: now });
    }
    if ([BAC_STATUS.COMPLETING, BAC_STATUS.VERIFYING, BAC_STATUS.NEEDS_REVIEW].includes(status)) return { outcome: 'waiting', reason: status };
    // An authorized card on a cancelled order is voided by the sweep.
    await database.ref(`${BAC_PATHS.orders}/${orderKey}/paymentHold`).set(BAC_PAYMENT_HOLD_CLOSED);
    return { outcome: 'closed' };
  }

  if ([BAC_STATUS.AUTHORIZED, BAC_STATUS.CAPTURED].includes(status)) {
    return { outcome: (await releaseBacHold({ database, orderKey, now, reason: 'authorized' })) ? 'released' : 'not_held' };
  }

  const deadline = bacOrderDeadline(order);
  if (!deadline || now <= deadline) return { outcome: 'waiting', reason: 'WINDOW_OPEN' };
  // A card page opened before the deadline keeps its own 30 minutes.
  if ([BAC_STATUS.STARTING, BAC_STATUS.AWAITING_CARD].includes(status)) {
    if (now - Number(payment.startedAt || 0) <= BAC_DEFAULTS.cardWindowMinutes * 60_000) return { outcome: 'waiting', reason: 'CARD_PAGE_OPEN' };
    const moved = await transition(database, orderKey, [status], BAC_STATUS.EXPIRED, { spiTokenHash: null, updatedAt: now });
    if (!moved) return { outcome: 'waiting', reason: 'PAYMENT_BUSY' };
    await logEvent(database, orderKey, 'expired', 'sweep', {}, now);
  } else if (status && ![BAC_STATUS.START_FAILED, BAC_STATUS.DECLINED, BAC_STATUS.EXPIRED].includes(status)) {
    // completing, verifying, needs_review: a person decides.
    return { outcome: 'waiting', reason: status };
  }

  // Cancel only if the order is still waiting, untouched since we read it.
  let cancelled = false;
  const result = await database.ref(`${BAC_PATHS.orders}/${orderKey}`).transaction((current) => {
    if (current === null) return null;
    if (current.paymentHold !== BAC_PAYMENT_HOLD || isCancelledOrder(current) || stageOf(current.estado) !== 'pendiente') {
      cancelled = false;
      return undefined;
    }
    cancelled = true;
    const patch = cancelUnpaidUpdates(orderKey, now);
    const next = { ...current };
    for (const [path, value] of Object.entries(patch)) next[path.split('/').pop()] = value;
    return next;
  }, undefined, false);
  if (!result.committed || !cancelled) return { outcome: 'waiting', reason: 'ORDER_CHANGED' };
  if (payment) await logEvent(database, orderKey, 'order_cancelled_unpaid', 'sweep', {}, now);

  const giftId = String(order.firstOrderReward?.reservationId || '').trim();
  if (giftId) {
    try {
      await releaseFirstOrderRewardOfCancelledOrder(database, giftId);
    } catch (error) {
      console.warn('bac: no se pudo devolver la regalia del pedido', orderKey, error.message);
    }
  }
  return { outcome: 'cancelled' };
};

// ---------------------------------------------------------------------------
// Views.

export const publicPaymentView = (payment = {}) => ({
  status: payment.status || null,
  reservedAmount: Number(payment.reservedAmount || 0),
  estimatedTotal: Number(payment.estimatedTotal || 0),
  marginAmount: Number(payment.marginAmount || 0),
  capturedAmount: Number(payment.capturedAmount || 0),
  releasedAmount: Number(payment.releasedAmount || 0),
  refundedAmount: Number(payment.refundedAmount || 0),
  cardBrand: payment.cardBrand || '',
  declineReason: payment.declineReason || '',
  authorizedAt: payment.authorizedAt || null,
  capturedAt: payment.capturedAt || null,
});

export const staffPaymentView = (payment = {}) => ({
  ...publicPaymentView(payment),
  transactionId: payment.transactionId || '',
  authorizationCode: payment.authorizationCode || '',
  rrn: payment.rrn || '',
  captureDeadline: payment.captureDeadline || null,
  pendingOperation: payment.pendingOperation || '',
  attention: payment.attention || null,
  lastError: payment.lastError || null,
  tokenProbe: payment.tokenProbe || null,
});

// ---------------------------------------------------------------------------
// Laboratorio: saved cards, first check (docs/bac-powertranz-plan.md, "Después:
// Billetera"). Only in the lab, against staging, and only when the customer
// ticks "Guardar esta tarjeta": the reserve asks Powertranz to tokenize the card
// (Tokenize) and the payment notes whether a token came back. The token itself
// is never stored, logged or sent to the browser: only yes or no, and whether
// the brand, the last 4 digits and the expiry came with it.

export const canProbeCardToken = (config = {}) => config.lab === true && config.environment === 'staging';

const CARD_TOKEN_KEY = /token/i;
const isCardTokenKey = (key) => CARD_TOKEN_KEY.test(key) && !/^spitoken$/i.test(key);
const presentValue = (value) => (typeof value === 'string' ? value.trim().length > 0 : typeof value === 'number');

// What a Powertranz answer brings for a saved card, as booleans. Looks at its
// top level and one level down (Source, RiskManagement, ...).
export const cardTokenFieldsOf = (response = {}) => {
  const seen = { token: false, panToken: false, last4: false, expiry: false, brand: false };
  const visit = (object, depth) => {
    if (!object || typeof object !== 'object' || Array.isArray(object)) return;
    for (const [key, value] of Object.entries(object).slice(0, 80)) {
      if (value && typeof value === 'object' && depth < 1) visit(value, depth + 1);
      if (!presentValue(value)) continue;
      if (isCardTokenKey(key)) {
        seen.token = true;
        if (/^pantoken$/i.test(key)) seen.panToken = true;
      }
      if (/maskedpan|cardsuffix|last4|lastfour/i.test(key)) seen.last4 = true;
      if (/expir/i.test(key)) seen.expiry = true;
      if (/^cardbrand$|^cardtype$/i.test(key)) seen.brand = true;
    }
  };
  visit(response, 0);
  return seen;
};

const tokenProbeResult = (requested, fromPayment = {}, fromPage = {}) => ({
  ...requested,
  returned: fromPayment.token === true || fromPage.token === true,
  inPayment: fromPayment.token === true,
  inPagePost: fromPage.token === true,
  tokenAsPan: fromPayment.panToken === true || fromPage.panToken === true,
  withLast4: fromPayment.last4 === true || fromPage.last4 === true,
  withExpiry: fromPayment.expiry === true || fromPage.expiry === true,
  withBrand: fromPayment.brand === true || fromPage.brand === true,
});

// ---------------------------------------------------------------------------
// Start: reserve on the hosted page.

// 3D Secure checks the billing data Powertranz passes on, and one field in the
// wrong format fails the whole verification (3D3 "3DS2 error"): staging did so
// on 22 Dec. Public Powertranz integrations document these rules:
// - names: plain letters, digits, spaces, apostrophes and dashes; no tildes or ñ;
const plainName = (value, max) => String(value || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

const splitName = (fullName = '') => {
  const parts = plainName(fullName, 120).split(' ').filter(Boolean);
  return { first: plainName(parts.shift(), 30) || 'Cliente', last: plainName(parts.join(' '), 30) || 'San Martin' };
};

// - phone: digits only, with the country code (8 digits is a number from Nicaragua);
export const phoneFor3ds = (value) => {
  const digits = String(value || '').replace(/\D/g, '').replace(/^00/, '');
  if (digits.length === 8) return `505${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
};

// - email: a whole address of at most 50 characters (a cut one is not valid);
const emailFor3ds = (value) => {
  const email = String(value || '').trim();
  return email.length <= 50 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
};

// - address: line, city and country go together or not at all. We have no
//   billing address (a delivery or pickup address is not one), so none is sent.
const buildAuthRequest = ({ config, transactionId, orderKey, amount, order, email, tokenize = false }) => {
  const name = splitName(order.cliente);
  const emailAddress = emailFor3ds(email);
  const phoneNumber = phoneFor3ds(order.telefono);
  return {
    TransactionIdentifier: transactionId,
    TotalAmount: amount,
    CurrencyCode: config.currency,
    ThreeDSecure: true,
    ...(tokenize && canProbeCardToken(config) ? { Tokenize: true } : {}),
    OrderIdentifier: orderKey,
    AddressMatch: false,
    BillingAddress: {
      FirstName: name.first,
      LastName: name.last,
      ...(emailAddress ? { EmailAddress: emailAddress } : {}),
      ...(phoneNumber ? { PhoneNumber: phoneNumber } : {}),
    },
    ExtendedData: {
      ThreeDSecure: { ChallengeWindowSize: 5, ChallengeIndicator: '01' },
      MerchantResponseUrl: config.responseUrl,
      HostedPage: { PageSet: config.pageSet, PageName: config.pageName },
    },
  };
};

export const startBacPayment = async ({ database, config, uid, orderKey, saveCard = false, now = Date.now(), fetchImpl }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const settings = await readBacSettings(database);
  if (!isAvailableFor(settings, uid)) fail('El pago con tarjeta BAC no esta disponible.', 403, 'BAC_DISABLED');

  const order = await readOrder(database, orderKey);
  if (!order || order.storeUserKey !== uid) fail('No encontramos tu pedido.', 404, 'ORDER_NOT_FOUND');
  if (order.canal !== 'tienda_virtual' || !isBacOnlinePayment(order.metodoPago)) {
    fail('Este pedido no se paga con tarjeta BAC.', 409, 'NOT_BAC_ORDER');
  }
  if (stageOf(order.estado) !== 'pendiente' || isCancelledOrder(order)) fail('Este pedido ya no se puede pagar con tarjeta.', 409, 'ORDER_NOT_PAYABLE');
  if (order.paymentHold !== BAC_PAYMENT_HOLD) fail('Este pedido ya no espera el pago con tarjeta.', 409, 'NOT_WAITING');
  if (now > bacOrderDeadline(order)) {
    fail(`El tiempo para pagar este pedido termino (${BAC_ORDER_WINDOW_MINUTES} minutos).`, 409, 'PAYMENT_WINDOW_CLOSED');
  }
  const days = daysUntil(order.scheduledDeliveryDate, now);
  if (days !== null && days > settings.maxScheduleDays) {
    fail(`La tarjeta BAC solo se puede usar para entregas de hoy a ${settings.maxScheduleDays} dias.`, 409, 'SCHEDULE_TOO_FAR');
  }
  const reserve = computeReserve(order, settings);
  if (!(reserve.reservedAmount > 0)) fail('El pedido no tiene un total para pagar.', 409, 'NOTHING_TO_PAY');

  const release = await acquireLock(database, orderKey, now);
  try {
    const existing = await readPayment(database, orderKey);
    if (existing && !RESTARTABLE.has(existing.status)) {
      fail('Este pedido ya tiene un pago con tarjeta en curso.', 409, 'PAYMENT_EXISTS');
    }
    const limits = attemptLimitsFor(config, settings);
    const starts = Number(existing?.starts || 0);
    if (starts >= limits.maxStartsPerOrder) fail('Llegaste al limite de intentos con tarjeta para este pedido.', 429, 'TOO_MANY_ATTEMPTS');
    // Attempts per customer and day, across orders (see header). The count
    // keeps only today's date, so it never grows.
    const day = bacManaguaDate(now);
    const counted = await database.ref(`${BAC_PATHS.limits}/${uid}`).transaction((current) => {
      const used = current?.day === day ? Number(current.starts || 0) : 0;
      if (used >= limits.maxStartsPerCustomerPerDay) return undefined;
      return { day, starts: used + 1 };
    });
    if (!counted.committed) fail('Llegaste al limite de intentos con tarjeta por hoy.', 429, 'TOO_MANY_ATTEMPTS_TODAY');

    const transactionId = crypto.randomUUID();
    const tokenize = saveCard === true && canProbeCardToken(config);
    const email = String((await database.ref(`${BAC_PATHS.storeUsers}/${uid}/email`).get()).val() || '').trim();
    await paymentRef(database, orderKey).update({
      provider: 'bac',
      orderKey,
      storeUserKey: uid,
      storeBranchId: String(order.storeBranchId || ''),
      currency: config.currency,
      environment: config.environment,
      ...reserve,
      transactionId,
      status: BAC_STATUS.STARTING,
      starts: starts + 1,
      createdAt: existing?.createdAt || now,
      startedAt: now,
      updatedAt: now,
      spiTokenHash: null,
      declineReason: null,
      lastError: null,
      tokenProbe: tokenize ? { requested: true, at: now } : null,
    });

    let result;
    try {
      result = await powertranzRequest(config, '/spi/auth', {
        body: buildAuthRequest({ config, transactionId, orderKey, amount: reserve.reservedAmount, order, email, tokenize }),
        fetchImpl,
      });
    } catch (error) {
      // Nothing is reserved until /spi/payment, so a failed start is safe to retry.
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.START_FAILED, updatedAt: now, lastError: { code: error.code || 'PTZ_ERROR', at: now },
      });
      fail('No pudimos abrir el pago con tarjeta. Intenta de nuevo.', 502, 'BAC_START_FAILED');
    }

    const data = result.data;
    if (data.IsoResponseCode !== 'SP4' || !data.RedirectData || !data.SpiToken) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.START_FAILED,
        updatedAt: now,
        lastError: { code: String(data.IsoResponseCode || result.status), message: ptzMessage(data), at: now },
      });
      fail('No pudimos abrir el pago con tarjeta. Intenta de nuevo.', 502, 'BAC_START_FAILED');
    }

    await paymentRef(database, orderKey).update({
      status: BAC_STATUS.AWAITING_CARD,
      spiTokenHash: hashToken(data.SpiToken),
      updatedAt: now,
    });
    await logEvent(database, orderKey, 'started', uid, { amount: reserve.reservedAmount }, now);
    const redirectData = String(data.RedirectData);
    return {
      redirectData,
      // The store hands RedirectData to bac-hosted-frame with this, which shows
      // it only if it is exactly what Powertranz answered here.
      frameTicket: signHostedFrame(config, { orderKey, html: redirectData, now }),
      ...publicPaymentView({ ...reserve, status: BAC_STATUS.AWAITING_CARD }),
    };
  } finally {
    await release();
  }
};

// ---------------------------------------------------------------------------
// Complete: Powertranz's page posts SpiToken + Response to our response URL
// from the customer's browser. That post is untrusted: it only tells us which
// payment to look at. The result that counts comes from /spi/payment.

const readThreeDs = (response = {}) => {
  const tds = response?.RiskManagement?.ThreeDSecure || response?.ThreeDSecure || {};
  return {
    status: String(tds.AuthenticationStatus || '').toUpperCase(),
    eci: String(tds.Eci || tds.ECI || ''),
  };
};

// The rest of what Powertranz posted, to diagnose an error such as 3D3 "3DS2
// error": the names of its fields, its error codes and messages, and the 3D
// Secure fields. Never card data: values are short, the 3D Secure proof (CAVV,
// XID) and anything named like a card or token is left out (not even its name),
// and long numbers are replaced with #.
const SAFE_FIELD = /^[A-Za-z0-9_]{1,40}$/;
const SECRET_FIELD = /cavv|xid|authenticationvalue|token|pan|card|cvv|expir/i;
const shortValue = (value) => (['string', 'number', 'boolean'].includes(typeof value)
  ? String(value).replace(/\d{6,}/g, '#').replace(/[\u0000-\u001f]/g, ' ').slice(0, 120)
  : undefined);
const responseDetailOf = (response = {}) => {
  const errors = (Array.isArray(response.Errors) ? response.Errors : []).slice(0, 5)
    .map((entry) => ({ code: shortValue(entry?.Code ?? entry?.code) || '', message: shortValue(entry?.Message ?? entry?.message) || '' }));
  const tds = response?.RiskManagement?.ThreeDSecure || response?.ThreeDSecure || {};
  const threeDs = {};
  for (const [key, value] of Object.entries(tds && typeof tds === 'object' ? tds : {}).slice(0, 30)) {
    if (!SAFE_FIELD.test(key) || SECRET_FIELD.test(key)) continue;
    const short = shortValue(value);
    if (short !== undefined) threeDs[key] = short;
  }
  return {
    fields: Object.keys(response).filter((key) => SAFE_FIELD.test(key) && !SECRET_FIELD.test(key)).sort().slice(0, 40),
    ...(errors.length ? { errors } : {}),
    ...(Object.keys(threeDs).length ? { threeDs } : {}),
  };
};

export const parseResponsePost = (fields = {}) => {
  let response = fields.Response ?? fields.response ?? '';
  if (typeof response === 'string') {
    try {
      response = response ? JSON.parse(response) : {};
    } catch {
      response = {};
    }
  }
  if (!response || typeof response !== 'object') response = {};
  const spiToken = String(fields.SpiToken || fields.spiToken || response.SpiToken || '').trim();
  return {
    spiToken,
    orderKey: String(response.OrderIdentifier || '').trim(),
    transactionId: String(response.TransactionIdentifier || '').trim(),
    isoResponseCode: String(response.IsoResponseCode || '').toUpperCase(),
    responseMessage: ptzMessage(response),
    threeDs: readThreeDs(response),
    detail: responseDetailOf(response),
    cardToken: cardTokenFieldsOf(response),
  };
};

// What Powertranz said on the post, without card data or tokens: kept on the
// payment and in the function log so a rejected result can be diagnosed.
const bankResponseOf = (post) => ({
  isoResponseCode: post.isoResponseCode.replace(/[^A-Z0-9]/g, '').slice(0, 8),
  message: post.responseMessage,
  authenticationStatus: post.threeDs.status.replace(/[^A-Z]/g, '').slice(0, 2),
  eci: post.threeDs.eci.replace(/[^0-9A-Za-z]/g, '').slice(0, 4),
  detail: post.detail,
});

const decideThreeDs = (post, settings) => {
  if (post.isoResponseCode === '3D1') {
    return settings.allowNon3ds ? { proceed: true } : { proceed: false, reason: 'CARD_NOT_3DS' };
  }
  if (post.isoResponseCode !== '3D0') return { proceed: false, reason: '3DS_ERROR' };
  if (['Y', 'A'].includes(post.threeDs.status)) return { proceed: true };
  if (post.threeDs.status === 'U') return { proceed: false, reason: '3DS_UNAVAILABLE' };
  return { proceed: false, reason: '3DS_FAILED' };
};

export const completeBacPayment = async ({ database, config, fields, now = Date.now(), fetchImpl }) => {
  const post = parseResponsePost(fields);
  if (!isSafeKey(post.orderKey) || !post.transactionId || !post.spiToken) return { outcome: 'unknown' };

  const payment = await readPayment(database, post.orderKey);
  const base = { orderKey: post.orderKey, storeBranchId: payment?.storeBranchId || '' };
  if (!payment || payment.transactionId !== post.transactionId) return { ...base, outcome: 'stale' };
  if (payment.status !== BAC_STATUS.AWAITING_CARD) {
    // A repeated post for this same attempt (double tap, reload): show how it
    // ended, without calling Powertranz again.
    if ([BAC_STATUS.AUTHORIZED, BAC_STATUS.CAPTURED].includes(payment.status)) {
      return { ...base, outcome: 'authorized', reservedAmount: payment.reservedAmount };
    }
    if (payment.status === BAC_STATUS.DECLINED) return { ...base, outcome: 'declined', reason: payment.declineReason };
    if ([BAC_STATUS.COMPLETING, BAC_STATUS.VERIFYING, BAC_STATUS.NEEDS_REVIEW].includes(payment.status)) {
      return { ...base, outcome: 'verifying' };
    }
    return { ...base, outcome: 'stale' };
  }
  if (payment.spiTokenHash !== hashToken(post.spiToken)) return { ...base, outcome: 'stale' };

  const settings = await readBacSettings(database);
  const decision = decideThreeDs(post, settings);
  const bankResponse = bankResponseOf(post);
  const owned = await transition(database, post.orderKey, [BAC_STATUS.AWAITING_CARD], BAC_STATUS.COMPLETING,
    { updatedAt: now, threeDs: post.threeDs, bankResponse }, (current) => current.transactionId === post.transactionId);
  if (!owned) return { ...base, outcome: 'stale' };

  const probeRequested = payment.tokenProbe?.requested === true ? payment.tokenProbe : null;
  if (!decision.proceed) {
    await paymentRef(database, post.orderKey).update({
      status: BAC_STATUS.DECLINED, declineReason: decision.reason, spiTokenHash: null, updatedAt: now,
      ...(probeRequested ? { tokenProbe: tokenProbeResult(probeRequested, {}, post.cardToken) } : {}),
    });
    await logEvent(database, post.orderKey, 'declined', 'powertranz', { reason: decision.reason, ...bankResponse }, now);
    console.info('bac-payment-response: declined', JSON.stringify({ orderKey: post.orderKey, reason: decision.reason, ...bankResponse }));
    return { ...base, outcome: 'declined', reason: decision.reason };
  }

  let result;
  try {
    result = await powertranzRequest(config, '/spi/payment', { body: post.spiToken, fetchImpl });
  } catch (error) {
    await paymentRef(database, post.orderKey).update({
      status: BAC_STATUS.VERIFYING, pendingOperation: 'authorize', spiTokenHash: null, updatedAt: now,
      attention: { code: 'VERIFY_AUTHORIZATION', at: now },
      lastError: { code: error.code || 'PTZ_ERROR', at: now },
    });
    await logEvent(database, post.orderKey, 'authorize_uncertain', 'system', {}, now);
    return { ...base, outcome: 'verifying' };
  }

  const data = result.data;
  const summary = ptzSummary(data);
  const approved = summary.approved && summary.isoResponseCode === '00';
  const sameTransaction = !data.TransactionIdentifier || data.TransactionIdentifier === payment.transactionId;
  const sameAmount = data.TotalAmount === undefined || Math.abs(Number(data.TotalAmount) - Number(payment.reservedAmount)) < 0.005;

  if (approved && (!sameTransaction || !sameAmount)) {
    await paymentRef(database, post.orderKey).update({
      status: BAC_STATUS.NEEDS_REVIEW, spiTokenHash: null, updatedAt: now,
      attention: { code: 'AUTHORIZATION_MISMATCH', at: now },
      lastError: { code: 'MISMATCH', message: `${data.TransactionIdentifier || ''} ${data.TotalAmount ?? ''}`.trim(), at: now },
    });
    await logEvent(database, post.orderKey, 'authorize_mismatch', 'powertranz', {}, now);
    return { ...base, outcome: 'verifying' };
  }

  if (!approved) {
    await paymentRef(database, post.orderKey).update({
      status: BAC_STATUS.DECLINED, declineReason: 'ISSUER_DECLINED', spiTokenHash: null, updatedAt: now,
      lastError: { code: summary.isoResponseCode, message: summary.responseMessage, at: now },
      ...(probeRequested ? { tokenProbe: tokenProbeResult(probeRequested, cardTokenFieldsOf(data), post.cardToken) } : {}),
    });
    await logEvent(database, post.orderKey, 'declined', 'powertranz', { code: summary.isoResponseCode }, now);
    return { ...base, outcome: 'declined', reason: 'ISSUER_DECLINED' };
  }

  const tds = readThreeDs(data);
  await paymentRef(database, post.orderKey).update({
    status: BAC_STATUS.AUTHORIZED,
    authorizedAt: now,
    captureDeadline: now + BAC_DEFAULTS.captureWindowHours * 3_600_000,
    authorizationCode: String(data.AuthorizationCode || ''),
    rrn: String(data.RRN || ''),
    cardBrand: String(data.CardBrand || '').trim(),
    threeDs: tds.status ? tds : post.threeDs,
    spiTokenHash: null,
    declineReason: null,
    attention: null,
    updatedAt: now,
    ...(probeRequested ? { tokenProbe: tokenProbeResult(probeRequested, cardTokenFieldsOf(data), post.cardToken) } : {}),
  });
  await logEvent(database, post.orderKey, 'authorized', 'powertranz', { amount: payment.reservedAmount }, now);
  try {
    await releaseBacHold({ database, orderKey: post.orderKey, now });
  } catch (error) {
    // The sweep lifts it on its next run.
    console.warn('bac: no se pudo liberar el pedido', post.orderKey, error.message);
  }
  return { ...base, outcome: 'authorized', reservedAmount: payment.reservedAmount };
};

// ---------------------------------------------------------------------------
// Capture: charge the final weighed total.

// Shared with Comanda (src/services/bacPaymentCore.js).
export const captureReadiness = bacCaptureReadiness;

export const captureBacPayment = async ({ database, config, orderKey, by = 'system', now = Date.now(), fetchImpl }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const release = await acquireLock(database, orderKey, now);
  try {
    const [payment, order] = await Promise.all([readPayment(database, orderKey), readOrder(database, orderKey)]);
    if (payment?.status === BAC_STATUS.CAPTURED) return { outcome: 'captured', payment: staffPaymentView(payment) };
    const readiness = captureReadiness(payment, order, now);
    if (!readiness.ready) {
      if (['OVER_LIMIT', 'AUTHORIZATION_EXPIRED'].includes(readiness.reason) && payment?.attention?.code !== readiness.reason) {
        await paymentRef(database, orderKey).update({
          attention: { code: readiness.reason, at: now, ...(readiness.total ? { total: readiness.total } : {}) },
          updatedAt: now,
        });
      }
      return { outcome: 'not_ready', reason: readiness.reason };
    }
    const amount = readiness.total;
    const owned = await transition(database, orderKey, [BAC_STATUS.AUTHORIZED], BAC_STATUS.CAPTURING,
      { updatedAt: now, captureRequestedAmount: amount });
    if (!owned) return { outcome: 'not_ready', reason: 'NOT_AUTHORIZED' };

    let result;
    try {
      result = await powertranzRequest(config, '/capture', {
        body: { TransactionIdentifier: payment.transactionId, TotalAmount: amount },
        fetchImpl,
      });
    } catch (error) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.VERIFYING, pendingOperation: 'capture', updatedAt: now,
        attention: { code: 'VERIFY_CAPTURE', at: now, total: amount },
        lastError: { code: error.code || 'PTZ_ERROR', at: now },
      });
      await logEvent(database, orderKey, 'capture_uncertain', by, { amount }, now);
      return { outcome: 'verifying' };
    }

    const summary = ptzSummary(result.data);
    if (!summary.approved) {
      const attempts = Number(payment.captureAttempts || 0) + 1;
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.AUTHORIZED,
        captureAttempts: attempts,
        updatedAt: now,
        lastError: { code: summary.isoResponseCode || String(result.status), message: summary.responseMessage, at: now },
        ...(attempts >= BAC_DEFAULTS.maxCaptureAttempts ? { attention: { code: 'CAPTURE_FAILED', at: now, total: amount } } : {}),
      });
      await logEvent(database, orderKey, 'capture_declined', by, { amount, code: summary.isoResponseCode }, now);
      return { outcome: 'declined', reason: 'CAPTURE_DECLINED' };
    }

    await paymentRef(database, orderKey).update({
      status: BAC_STATUS.CAPTURED,
      capturedAmount: amount,
      releasedAmount: roundMoney(Number(payment.reservedAmount) - amount),
      capturedAt: now,
      capturedBy: String(by),
      attention: null,
      updatedAt: now,
    });
    await logEvent(database, orderKey, 'captured', by, { amount }, now);
    return { outcome: 'captured', capturedAmount: amount };
  } finally {
    await release();
  }
};

// ---------------------------------------------------------------------------
// Void: release everything (order cancelled before the capture).

export const voidBacPayment = async ({ database, config, orderKey, by = 'system', reason = '', now = Date.now(), fetchImpl, requireCancelled = true }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const release = await acquireLock(database, orderKey, now);
  try {
    const [payment, order] = await Promise.all([readPayment(database, orderKey), readOrder(database, orderKey)]);
    if (payment?.status === BAC_STATUS.VOIDED) return { outcome: 'voided' };
    if (!payment || payment.status !== BAC_STATUS.AUTHORIZED) return { outcome: 'not_ready', reason: 'NOT_AUTHORIZED' };
    if (requireCancelled && !isCancelledOrder(order)) return { outcome: 'not_ready', reason: 'ORDER_NOT_CANCELLED' };

    const owned = await transition(database, orderKey, [BAC_STATUS.AUTHORIZED], BAC_STATUS.VOIDING, { updatedAt: now });
    if (!owned) return { outcome: 'not_ready', reason: 'NOT_AUTHORIZED' };
    let result;
    try {
      result = await powertranzRequest(config, '/void', { body: { TransactionIdentifier: payment.transactionId }, fetchImpl });
    } catch (error) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.VERIFYING, pendingOperation: 'void', updatedAt: now,
        attention: { code: 'VERIFY_VOID', at: now },
        lastError: { code: error.code || 'PTZ_ERROR', at: now },
      });
      await logEvent(database, orderKey, 'void_uncertain', by, {}, now);
      return { outcome: 'verifying' };
    }
    const summary = ptzSummary(result.data);
    if (!summary.approved) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.AUTHORIZED, updatedAt: now,
        attention: { code: 'VOID_FAILED', at: now },
        lastError: { code: summary.isoResponseCode || String(result.status), message: summary.responseMessage, at: now },
      });
      await logEvent(database, orderKey, 'void_declined', by, { code: summary.isoResponseCode }, now);
      return { outcome: 'declined', reason: 'VOID_DECLINED' };
    }
    await paymentRef(database, orderKey).update({
      status: BAC_STATUS.VOIDED,
      releasedAmount: Number(payment.reservedAmount || 0),
      voidedAt: now,
      voidedBy: String(by),
      voidReason: String(reason || '').slice(0, 200),
      attention: null,
      updatedAt: now,
    });
    await logEvent(database, orderKey, 'voided', by, reason ? { reason: String(reason).slice(0, 200) } : {}, now);
    return { outcome: 'voided' };
  } finally {
    await release();
  }
};

// ---------------------------------------------------------------------------
// Refund: give back all or part of a captured payment. Admins only.

export const refundBacPayment = async ({ database, config, orderKey, by, reason, amount, now = Date.now(), fetchImpl }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) fail('Escribe el motivo del reembolso.', 400, 'REASON_REQUIRED');
  const release = await acquireLock(database, orderKey, now);
  try {
    const payment = await readPayment(database, orderKey);
    if (!payment || payment.status !== BAC_STATUS.CAPTURED) fail('Solo se puede reembolsar un pago cobrado.', 409, 'NOT_CAPTURED');
    const available = roundMoney(Number(payment.capturedAmount || 0) - Number(payment.refundedAmount || 0));
    const refund = amount === undefined || amount === null || amount === '' ? available : roundMoney(amount);
    if (!(refund > 0) || refund > available + 0.004) fail(`El reembolso debe ser de C$0.01 a C$${available.toFixed(2)}.`, 400, 'INVALID_AMOUNT');

    const owned = await transition(database, orderKey, [BAC_STATUS.CAPTURED], BAC_STATUS.REFUNDING, { updatedAt: now, refundRequestedAmount: refund });
    if (!owned) fail('El pago de este pedido se esta procesando.', 409, 'PAYMENT_BUSY');
    let result;
    try {
      result = await powertranzRequest(config, '/refund', {
        body: { Refund: true, TransactionIdentifier: payment.transactionId, TotalAmount: refund, CurrencyCode: payment.currency || config.currency },
        fetchImpl,
      });
    } catch (error) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.VERIFYING, pendingOperation: 'refund', updatedAt: now,
        attention: { code: 'VERIFY_REFUND', at: now, total: refund },
        lastError: { code: error.code || 'PTZ_ERROR', at: now },
      });
      await logEvent(database, orderKey, 'refund_uncertain', by, { amount: refund, reason: cleanReason.slice(0, 200) }, now);
      return { outcome: 'verifying' };
    }
    const summary = ptzSummary(result.data);
    if (!summary.approved) {
      await paymentRef(database, orderKey).update({
        status: BAC_STATUS.CAPTURED, updatedAt: now,
        lastError: { code: summary.isoResponseCode || String(result.status), message: summary.responseMessage, at: now },
      });
      await logEvent(database, orderKey, 'refund_declined', by, { amount: refund, code: summary.isoResponseCode }, now);
      return { outcome: 'declined', reason: 'REFUND_DECLINED' };
    }
    const refundedAmount = roundMoney(Number(payment.refundedAmount || 0) + refund);
    const full = refundedAmount >= Number(payment.capturedAmount || 0) - 0.004;
    await paymentRef(database, orderKey).update({
      status: full ? BAC_STATUS.REFUNDED : BAC_STATUS.CAPTURED,
      refundedAmount,
      refundedAt: now,
      updatedAt: now,
    });
    await logEvent(database, orderKey, 'refunded', by, { amount: refund, reason: cleanReason.slice(0, 200) }, now);
    return { outcome: full ? 'refunded' : 'partially_refunded', refundedAmount };
  } finally {
    await release();
  }
};

// ---------------------------------------------------------------------------
// Verify and resolve: after a lost answer, look the transaction up and let an
// admin settle the state once checked in the Powertranz portal.

export const verifyBacPayment = async ({ database, config, orderKey, by, now = Date.now(), fetchImpl }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const payment = await readPayment(database, orderKey);
  if (!payment?.transactionId) fail('Este pedido no tiene pago con tarjeta.', 404, 'PAYMENT_NOT_FOUND');
  const result = await powertranzRequest(config, `/Transactions/${encodeURIComponent(payment.transactionId)}`, { method: 'GET', fetchImpl });
  const data = Array.isArray(result.data) ? result.data[result.data.length - 1] || {} : result.data;
  const lookup = {
    at: now,
    by: String(by || 'system'),
    httpStatus: result.status,
    transactionId: String(data.TransactionIdentifier || ''),
    approved: data.Approved === true,
    isoResponseCode: String(data.IsoResponseCode || ''),
    responseMessage: ptzMessage(data),
    totalAmount: data.TotalAmount ?? null,
    transactionType: data.TransactionType ?? null,
  };
  await paymentRef(database, orderKey).update({ lastLookup: lookup, updatedAt: now });
  return { lookup };
};

const RESOLVABLE = {
  authorize: [BAC_STATUS.AUTHORIZED, BAC_STATUS.DECLINED],
  capture: [BAC_STATUS.CAPTURED, BAC_STATUS.AUTHORIZED],
  void: [BAC_STATUS.VOIDED, BAC_STATUS.AUTHORIZED],
  refund: [BAC_STATUS.REFUNDED, BAC_STATUS.CAPTURED],
};

export const resolveBacPayment = async ({ database, orderKey, by, status, note, now = Date.now() }) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const cleanNote = String(note || '').trim();
  if (cleanNote.length < 5) fail('Escribe lo que viste en el portal de Powertranz.', 400, 'REASON_REQUIRED');
  const payment = await readPayment(database, orderKey);
  if (!payment || ![BAC_STATUS.VERIFYING, BAC_STATUS.NEEDS_REVIEW].includes(payment.status)) {
    fail('Este pago no esta pendiente de verificacion.', 409, 'NOT_VERIFYING');
  }
  const operation = payment.status === BAC_STATUS.NEEDS_REVIEW ? 'authorize' : payment.pendingOperation;
  if (!(RESOLVABLE[operation] || []).includes(status)) fail('Estado no valido para este pago.', 400, 'INVALID_STATUS');

  const patch = { status, pendingOperation: null, attention: null, updatedAt: now };
  if (status === BAC_STATUS.AUTHORIZED && operation === 'authorize') {
    patch.authorizedAt = now;
    patch.captureDeadline = now + BAC_DEFAULTS.captureWindowHours * 3_600_000;
  }
  if (status === BAC_STATUS.DECLINED) patch.declineReason = 'NOT_AUTHORIZED';
  if (status === BAC_STATUS.CAPTURED && operation === 'capture') {
    const amount = Number(payment.captureRequestedAmount || 0);
    Object.assign(patch, { capturedAmount: amount, releasedAmount: roundMoney(Number(payment.reservedAmount) - amount), capturedAt: now });
  }
  if (status === BAC_STATUS.VOIDED) Object.assign(patch, { releasedAmount: Number(payment.reservedAmount || 0), voidedAt: now });
  if (status === BAC_STATUS.REFUNDED) {
    const refundedAmount = roundMoney(Number(payment.refundedAmount || 0) + Number(payment.refundRequestedAmount || 0));
    Object.assign(patch, {
      refundedAmount,
      refundedAt: now,
      status: refundedAmount >= Number(payment.capturedAmount || 0) - 0.004 ? BAC_STATUS.REFUNDED : BAC_STATUS.CAPTURED,
    });
  }
  const owned = await transition(database, orderKey, [payment.status], patch.status, patch);
  if (!owned) fail('El pago cambio mientras lo revisabas. Vuelve a abrirlo.', 409, 'PAYMENT_BUSY');
  await logEvent(database, orderKey, 'resolved', by, { operation, status: patch.status, note: cleanNote.slice(0, 300) }, now);
  if (operation === 'authorize' && patch.status === BAC_STATUS.AUTHORIZED) await releaseBacHold({ database, orderKey, now });
  return { outcome: 'resolved', status: patch.status };
};

// ---------------------------------------------------------------------------
// Sweep (every 15 minutes): settle held orders (lift, close or cancel after the
// card window), capture what is ready, void what was cancelled, expire
// abandoned card pages and flag what needs a person.

export const sweepBacPayments = async ({ database, config, now = Date.now(), fetchImpl, limit = 50 }) => {
  const summary = { captured: 0, voided: 0, expired: 0, flagged: 0, waiting: 0, errors: 0, released: 0, cancelled: 0, closed: 0 };
  const byStatus = async (status) =>
    Object.entries((await database.ref(BAC_PATHS.payments).orderByChild('status').equalTo(status).limitToFirst(limit).get()).val() || {});

  // Orders waiting for the card (indexed: only these few are read).
  const held = (await database.ref(BAC_PATHS.orders).orderByChild('paymentHold').equalTo(BAC_PAYMENT_HOLD).limitToFirst(limit).get()).val() || {};
  for (const [orderKey, order] of Object.entries(held)) {
    try {
      const result = await settleBacHold({ database, orderKey, order, now });
      if (result.outcome in summary) summary[result.outcome]++;
    } catch {
      summary.errors++;
    }
  }

  for (const [orderKey, payment] of await byStatus(BAC_STATUS.AUTHORIZED)) {
    try {
      const order = await readOrder(database, orderKey);
      if (!order || isCancelledOrder(order)) {
        const result = await voidBacPayment({ database, config, orderKey, by: 'sweep', reason: 'Pedido cancelado', now, fetchImpl, requireCancelled: Boolean(order) });
        if (result.outcome === 'voided') summary.voided++;
        continue;
      }
      const readiness = captureReadiness(payment, order, now);
      // After 3 declined charges (CAPTURE_FAILED) a person decides; staff can
      // still charge from Comanda once they checked the portal.
      if (readiness.ready && Number(payment.captureAttempts || 0) >= BAC_DEFAULTS.maxCaptureAttempts) {
        summary.waiting++;
        continue;
      }
      if (readiness.ready || ['OVER_LIMIT', 'AUTHORIZATION_EXPIRED'].includes(readiness.reason)) {
        const result = await captureBacPayment({ database, config, orderKey, by: 'sweep', now, fetchImpl });
        if (result.outcome === 'captured') summary.captured++;
        else summary.flagged++;
        continue;
      }
      const age = now - Number(payment.authorizedAt || now);
      if (age > BAC_DEFAULTS.captureWarningHours * 3_600_000 && payment.attention?.code !== 'CAPTURE_DUE_SOON') {
        await paymentRef(database, orderKey).update({ attention: { code: 'CAPTURE_DUE_SOON', at: now }, updatedAt: now });
        summary.flagged++;
      } else {
        summary.waiting++;
      }
    } catch {
      summary.errors++;
    }
  }

  const cardWindow = BAC_DEFAULTS.cardWindowMinutes * 60_000;
  for (const status of [BAC_STATUS.STARTING, BAC_STATUS.AWAITING_CARD, BAC_STATUS.START_FAILED]) {
    for (const [orderKey, payment] of await byStatus(status)) {
      if (now - Number(payment.startedAt || payment.createdAt || now) <= cardWindow) continue;
      const moved = await transition(database, orderKey, [status], BAC_STATUS.EXPIRED, { spiTokenHash: null, updatedAt: now });
      if (moved) {
        await logEvent(database, orderKey, 'expired', 'sweep', {}, now);
        summary.expired++;
      }
    }
  }

  // A function that died between "taking" an operation and saving its result
  // leaves the payment in a working state. After 5 minutes it needs checking.
  const working = {
    [BAC_STATUS.COMPLETING]: 'authorize',
    [BAC_STATUS.CAPTURING]: 'capture',
    [BAC_STATUS.VOIDING]: 'void',
    [BAC_STATUS.REFUNDING]: 'refund',
  };
  for (const [status, operation] of Object.entries(working)) {
    for (const [orderKey, payment] of await byStatus(status)) {
      if (now - Number(payment.updatedAt || 0) <= 5 * 60_000) continue;
      const moved = await transition(database, orderKey, [status], BAC_STATUS.VERIFYING, {
        pendingOperation: operation, spiTokenHash: null, updatedAt: now,
        attention: { code: 'VERIFY_PAYMENT', at: now },
      });
      if (moved) await logEvent(database, orderKey, 'stuck', 'sweep', { operation }, now);
    }
  }

  for (const [orderKey, payment] of await byStatus(BAC_STATUS.VERIFYING)) {
    if (!payment.attention) {
      await paymentRef(database, orderKey).update({ attention: { code: 'VERIFY_PAYMENT', at: now }, updatedAt: now });
    }
    summary.flagged++;
  }
  return summary;
};

// ---------------------------------------------------------------------------
// Request helpers for the Netlify handlers.

export const authorizeStaff = async (database, uid, orderKey) => {
  const [role, order] = await Promise.all([readRole(database, uid), readOrder(database, orderKey)]);
  if (!order) fail('No encontramos el pedido.', 404, 'ORDER_NOT_FOUND');
  if (!staffCanAccess(role, order)) fail('No tienes permiso para este pedido.', 403, 'STAFF_REQUIRED');
  return { role, order };
};

export const requireAdmin = async (database, uid) => {
  const role = await readRole(database, uid);
  if (role.role !== 'admin') fail('Solo un administrador puede hacer esto.', 403, 'ADMIN_REQUIRED');
  return role;
};

// For `status`: the payment as the requester may see it, and the hold. A held
// order is settled first, so a customer who comes back after the card window
// sees it cancelled without waiting for the sweep.
export const readPaymentFor = async (database, uid, orderKey, now = Date.now()) => {
  if (!isSafeKey(orderKey)) fail('Pedido no valido.', 400, 'INVALID_ORDER');
  const [role, order, payment] = await Promise.all([readRole(database, uid), readOrder(database, orderKey), readPayment(database, orderKey)]);
  if (!order) fail('No encontramos el pedido.', 404, 'ORDER_NOT_FOUND');
  const staff = staffCanAccess(role, order);
  if (!staff && order.storeUserKey !== uid) fail('No encontramos el pedido.', 404, 'ORDER_NOT_FOUND');

  let current = order;
  let currentPayment = payment;
  if (order.paymentHold === BAC_PAYMENT_HOLD) {
    const settled = await settleBacHold({ database, orderKey, order, now });
    if (!['waiting', 'not_held'].includes(settled.outcome)) {
      [current, currentPayment] = await Promise.all([readOrder(database, orderKey), readPayment(database, orderKey)]);
    }
  }
  const view = staff ? staffPaymentView : publicPaymentView;
  return {
    payment: currentPayment ? view(currentPayment) : null,
    hold: current?.paymentHold || null,
    deadline: current?.paymentHold === BAC_PAYMENT_HOLD ? bacOrderDeadline(current) : null,
    estado: current?.estado || null,
    cancelledBy: current?.canceladoOrigen || null,
  };
};
