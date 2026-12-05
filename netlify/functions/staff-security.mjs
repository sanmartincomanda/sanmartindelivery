import crypto from 'node:crypto';
import { getFirebaseAdmin, jsonResponse, verifyFirebaseRequest } from './_shared/poket.mjs';

// Server-side checks for internal staff:
// - sync-claims: copies the role from userRoles/{uid} into the staffRole claim
//   that Storage rules trust (an email address can be registered by anyone).
// - verify-pin: compares supervisor PINs that live only in Netlify
//   environment variables, with a lockout after repeated failures.
// - GET: says only whether each PIN is configured (never its value), so a
//   release can be checked without signing in.

const ALLOWED_ORIGINS = new Set([
  'https://admintv.sanmartinsr.com',
  'https://cocina.sanmartinsr.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
]);

const STAFF_ROLES = new Set(['admin', 'branch_admin', 'operator', 'kitchen']);

export const PIN_PURPOSES = {
  'order-cancel': { env: 'ORDER_CANCEL_PIN', roles: ['admin', 'branch_admin', 'operator'] },
  coupons: { env: 'COUPONS_PIN', roles: ['admin'] },
};

export const MAX_PIN_FAILURES = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;

const fail = (message, statusCode, code) => {
  throw Object.assign(new Error(message), { statusCode, code });
};

const cors = (event = {}) => {
  const origin = String(event.headers?.origin || event.headers?.Origin || '').trim();
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://admintv.sanmartinsr.com',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
};

export const resolveStaffClaims = (roleRecord = {}) => {
  const role = String(roleRecord?.role || '').trim();
  if (!STAFF_ROLES.has(role)) {
    return { staffRole: null, staffBranch: null };
  }
  return { staffRole: role, staffBranch: String(roleRecord?.branchId || '').trim() || null };
};

export const mergeStaffClaims = (currentClaims = {}, next = {}) => {
  const merged = { ...(currentClaims || {}) };
  delete merged.staffRole;
  delete merged.staffBranch;
  if (next.staffRole) {
    merged.staffRole = next.staffRole;
    if (next.staffBranch) merged.staffBranch = next.staffBranch;
  }
  return merged;
};

export const getPinConfigurationStatus = (env = process.env) => ({
  orderCancelPin: Boolean(String(env[PIN_PURPOSES['order-cancel'].env] || '').trim()),
  couponsPin: Boolean(String(env[PIN_PURPOSES.coupons.env] || '').trim()),
});

const digest = (value) => crypto.createHash('sha256').update(String(value ?? '')).digest();

export const pinMatches = (candidate, expected) =>
  Boolean(String(expected || '')) && crypto.timingSafeEqual(digest(String(candidate ?? '').trim()), digest(String(expected).trim()));

export const evaluatePinAttempt = ({ pin, expectedPin, attempts = {}, now = Date.now() }) => {
  const lockedUntil = Number(attempts?.lockedUntil || 0);
  if (lockedUntil > now) {
    return { status: 'locked', lockedUntil };
  }
  if (pinMatches(pin, expectedPin)) {
    return { status: 'ok', next: null };
  }
  const failures = (lockedUntil ? 0 : Number(attempts?.failures || 0)) + 1;
  if (failures >= MAX_PIN_FAILURES) {
    return { status: 'locked', lockedUntil: now + PIN_LOCK_MS, next: { failures: 0, lockedUntil: now + PIN_LOCK_MS } };
  }
  return { status: 'wrong', next: { failures, lastFailureAt: now } };
};

const syncClaims = async ({ auth, uid, roleRecord }) => {
  const next = resolveStaffClaims(roleRecord);
  const user = await auth.getUser(uid);
  const current = user.customClaims || {};
  const changed =
    (current.staffRole || null) !== next.staffRole || (current.staffBranch || null) !== next.staffBranch;
  if (changed) {
    await auth.setCustomUserClaims(uid, mergeStaffClaims(current, next));
  }
  return { staffRole: next.staffRole, updated: changed };
};

const verifyPin = async ({ database, uid, roleRecord, body, now = Date.now() }) => {
  const purpose = String(body?.purpose || '');
  const config = PIN_PURPOSES[purpose];
  if (!config) fail('Solicitud invalida.', 400, 'INVALID_PURPOSE');
  if (!config.roles.includes(String(roleRecord?.role || ''))) fail('No autorizado.', 403, 'FORBIDDEN');
  const expectedPin = String(process.env[config.env] || '').trim();
  if (!expectedPin) {
    fail('El PIN no esta configurado en el servidor. Avisá al administrador.', 503, 'PIN_NOT_CONFIGURED');
  }
  const pin = String(body?.pin ?? '');
  if (!pin || pin.length > 32) fail('PIN incorrecto.', 403, 'WRONG_PIN');

  const attemptsRef = database.ref(`staffPinAttempts/${uid}/${purpose}`);
  const attempts = (await attemptsRef.get()).val() || {};
  const result = evaluatePinAttempt({ pin, expectedPin, attempts, now });
  if (result.status === 'ok') {
    if (attempts && Object.keys(attempts).length) await attemptsRef.remove();
    return { ok: true };
  }
  if (result.next) await attemptsRef.set(result.next);
  if (result.status === 'locked') {
    const minutes = Math.max(1, Math.ceil((result.lockedUntil - now) / 60000));
    fail(`Demasiados intentos. Probá de nuevo en ${minutes} min.`, 429, 'PIN_LOCKED');
  }
  return fail('PIN incorrecto.', 403, 'WRONG_PIN');
};

export const handler = async (event) => {
  const headers = cors(event);
  if (event.httpMethod === 'OPTIONS') return jsonResponse(204, {}, headers);
  if (event.httpMethod === 'GET') return jsonResponse(200, getPinConfigurationStatus(), headers);
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Metodo no permitido.' }, headers);

  try {
    if (String(event.body || '').length > 2000) fail('Solicitud demasiado grande.', 413, 'TOO_LARGE');
    const decoded = await verifyFirebaseRequest(event);
    let body;
    try {
      body = JSON.parse(event.body || '{}');
    } catch {
      fail('Solicitud invalida.', 400, 'INVALID_BODY');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Solicitud invalida.', 400, 'INVALID_BODY');

    const { auth, database } = getFirebaseAdmin();
    const roleRecord = (await database.ref(`userRoles/${decoded.uid}`).get()).val() || {};

    if (body.action === 'sync-claims') {
      return jsonResponse(200, await syncClaims({ auth, uid: decoded.uid, roleRecord }), headers);
    }
    if (body.action === 'verify-pin') {
      return jsonResponse(200, await verifyPin({ database, uid: decoded.uid, roleRecord, body }), headers);
    }
    return fail('Accion invalida.', 400, 'INVALID_ACTION');
  } catch (error) {
    const status = error.statusCode || (String(error.code || '').startsWith('auth/') ? 401 : 500);
    if (status >= 500 && status !== 503) console.error('staff-security error:', error);
    return jsonResponse(
      status,
      { error: status === 500 ? 'No se pudo validar la solicitud.' : error.message, code: error.code || 'ERROR' },
      headers
    );
  }
};
