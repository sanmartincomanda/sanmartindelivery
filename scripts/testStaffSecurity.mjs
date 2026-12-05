// staff-security function against the RTDB emulator only:
//   firebase emulators:exec --only database --project demo-staff-security \
//     --config firebase.box-sales-test.json "npm run test:staff-security"
// Token verification and custom-claim calls are stubbed; no production access.
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import {
  evaluatePinAttempt,
  getPinConfigurationStatus,
  handler,
  MAX_PIN_FAILURES,
  mergeStaffClaims,
  PIN_LOCK_MS,
  resolveStaffClaims,
} from '../netlify/functions/staff-security.mjs';

process.env.FIREBASE_DATABASE_EMULATOR_HOST = '127.0.0.1:19000';
process.env.FIREBASE_DATABASE_URL = 'https://demo-staff-security.firebaseio.com';
delete process.env.ORDER_CANCEL_PIN;
delete process.env.COUPONS_PIN;

const app = initializeApp({ projectId: 'demo-staff-security', databaseURL: process.env.FIREBASE_DATABASE_URL });
const db = getDatabase(app);
const auth = getAuth(app);
const claims = { admin: {}, op: { legacy: true }, client: { staffRole: 'admin', other: 1 } };
auth.verifyIdToken = async (token) => {
  if (!claims[token]) throw Object.assign(new Error('Invalid test token'), { code: 'auth/invalid-id-token' });
  return { uid: token };
};
auth.getUser = async (uid) => ({ uid, customClaims: claims[uid] });
auth.setCustomUserClaims = async (uid, value) => {
  claims[uid] = value;
};

await db.ref().set({
  userRoles: {
    admin: { role: 'admin' },
    op: { role: 'operator', branchId: 'granada' },
    client: { role: 'client' },
  },
});

let checks = 0;
const call = async (token, body, status, method = 'POST') => {
  const response = await handler({
    httpMethod: method,
    headers: { origin: 'https://admintv.sanmartinsr.com', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  assert.equal(response.statusCode, status, response.body);
  checks += 1;
  return response.body ? JSON.parse(response.body) : {};
};

try {
  await call('', {}, 204, 'OPTIONS');

  // Configuration status: booleans only, no sign-in, never the values.
  assert.deepEqual(await call('', {}, 200, 'GET'), { orderCancelPin: false, couponsPin: false });
  await call('', {}, 405, 'PUT');
  await call('', { action: 'verify-pin', purpose: 'coupons', pin: '1' }, 401);
  await call('admin', { action: 'other' }, 400);
  await call('admin', { action: 'verify-pin', purpose: 'unknown', pin: '1' }, 400);
  await call('client', { action: 'verify-pin', purpose: 'order-cancel', pin: '1' }, 403);
  await call('op', { action: 'verify-pin', purpose: 'coupons', pin: '1' }, 403);

  // Missing configuration fails closed.
  const missing = await call('op', { action: 'verify-pin', purpose: 'order-cancel', pin: '1' }, 503);
  assert.equal(missing.code, 'PIN_NOT_CONFIGURED');

  process.env.ORDER_CANCEL_PIN = '4821';
  process.env.COUPONS_PIN = '93017265';
  const status = await call('', {}, 200, 'GET');
  assert.deepEqual(status, { orderCancelPin: true, couponsPin: true });
  assert.ok(!JSON.stringify(status).includes('4821') && !JSON.stringify(status).includes('93017265'));

  // Wrong PINs lock the account for this purpose after the limit.
  for (let attempt = 1; attempt < MAX_PIN_FAILURES; attempt += 1) {
    const wrong = await call('op', { action: 'verify-pin', purpose: 'order-cancel', pin: '0000' }, 403);
    assert.equal(wrong.code, 'WRONG_PIN');
  }
  const locked = await call('op', { action: 'verify-pin', purpose: 'order-cancel', pin: '0000' }, 429);
  assert.equal(locked.code, 'PIN_LOCKED');
  await call('op', { action: 'verify-pin', purpose: 'order-cancel', pin: '4821' }, 429);
  assert.ok((await db.ref('staffPinAttempts/op/order-cancel/lockedUntil').get()).val() > Date.now());

  // A clean account passes and leaves no attempt record.
  const ok = await call('admin', { action: 'verify-pin', purpose: 'coupons', pin: ' 93017265 ' }, 200);
  assert.equal(ok.ok, true);
  await call('admin', { action: 'verify-pin', purpose: 'order-cancel', pin: '1234' }, 403);
  await call('admin', { action: 'verify-pin', purpose: 'order-cancel', pin: '4821' }, 200);
  assert.equal((await db.ref('staffPinAttempts/admin/order-cancel').get()).exists(), false);

  // Claims follow userRoles and keep unrelated claims.
  const synced = await call('admin', { action: 'sync-claims' }, 200);
  assert.deepEqual(synced, { staffRole: 'admin', updated: true });
  assert.deepEqual(claims.admin, { staffRole: 'admin' });
  assert.deepEqual(await call('admin', { action: 'sync-claims' }, 200), { staffRole: 'admin', updated: false });
  await call('op', { action: 'sync-claims' }, 200);
  assert.deepEqual(claims.op, { legacy: true, staffRole: 'operator', staffBranch: 'granada' });
  const demoted = await call('client', { action: 'sync-claims' }, 200);
  assert.deepEqual(demoted, { staffRole: null, updated: true });
  assert.deepEqual(claims.client, { other: 1 });

  // Pure helpers.
  assert.deepEqual(resolveStaffClaims({ role: 'driver' }), { staffRole: null, staffBranch: null });
  assert.deepEqual(mergeStaffClaims({ staffRole: 'admin', a: 1 }, { staffRole: null }), { a: 1 });
  const now = 1_000_000;
  assert.equal(evaluatePinAttempt({ pin: '1', expectedPin: '1', attempts: { lockedUntil: now + 1 }, now }).status, 'locked');
  const afterLock = evaluatePinAttempt({ pin: '2', expectedPin: '1', attempts: { failures: 0, lockedUntil: now - 1 }, now });
  assert.deepEqual(afterLock, { status: 'wrong', next: { failures: 1, lastFailureAt: now } });
  assert.equal(evaluatePinAttempt({ pin: '1', expectedPin: '', now }).status, 'wrong');
  assert.equal(PIN_LOCK_MS, 15 * 60 * 1000);
  assert.deepEqual(getPinConfigurationStatus({ ORDER_CANCEL_PIN: ' ', COUPONS_PIN: '1' }), { orderCancelPin: false, couponsPin: true });
  checks += 7;

  console.log(`OK staff-security: ${checks} checks (emulator only)`);
} finally {
  await deleteApp(app);
}
