import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getDatabase as getAdminDatabase } from 'firebase-admin/database';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectDatabaseEmulator, getDatabase, get, ref, update } from 'firebase/database';
import {
  getStoreRewardTransactionKey,
  releaseStoreRewardReservation,
  reserveStoreRewardPoints,
} from '../src/services/storeRewards.js';
import { getFailedOrderRewardMessage, releaseRewardAfterFailedOrder } from '../src/services/storeRewardRelease.js';

// The store's failed-order release (netlify/functions/store-reward-release.mjs)
// against the emulator: customers reserve through the real rules, the real
// handler returns the points. Authentication is stubbed ONLY here.
const namespace = 'demo-store-reward-release';
process.env.FIREBASE_DATABASE_EMULATOR_HOST = '127.0.0.1:19000';
process.env.FIREBASE_DATABASE_URL = `https://${namespace}.firebaseio.com`;
const { handler, STORE_REWARD_RELEASE_WINDOW_MS } = await import('../netlify/functions/store-reward-release.mjs');

const rulesFile = process.env.STORE_REWARD_RULES_FILE || 'firebase.database.rules.json';
const rest = async (method, path, body) => {
  const response = await fetch(`http://127.0.0.1:19000/${path}.json?ns=${namespace}`, {
    method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
};
await rest('PUT', '.settings/rules', JSON.parse(await readFile(rulesFile, 'utf8')));

const reward = {
  id: 'nivel_4_t_bone', name: '1 T-Bone 18 oz gratis', pointsRequired: 1500, minPurchaseAmount: 0,
  active: true, available: true, rewardType: 'single_product', items: [{ productCode: '00052', quantity: 1 }],
};
const customers = ['cust-a', 'cust-b', 'cust-parity', 'cust-order', 'cust-linked', 'cust-old', 'cust-twice', 'cust-gone', 'cust-chain', 'cust-chain-order', 'cust-neg', 'cust-neg-twin'];
const races = Array.from({ length: 4 }, (_, index) => `cust-race-${index}`);
const account = (uid) => ({
  customerId: uid, pointsBalance: 1580, lifetimePointsEarned: 1580, lifetimePointsRedeemed: 0,
  createdAt: 1, updatedAt: 1, goldNote: 'kept',
});
await rest('PUT', '', {
  userRoles: Object.fromEntries([...customers, ...races].map((uid) => [uid, { role: 'client' }]).concat([['integrator', { role: 'admin' }]])),
  storeRewardSettings: { enabled: true, amountPerPoint: 15, pointsPerAmount: 1 },
  storeRewards: { [reward.id]: reward },
  storeRewardAccounts: Object.fromEntries([...customers, ...races].map((uid) => [uid, account(uid)])),
});

const adminApp = initializeAdminApp({ projectId: namespace, databaseURL: process.env.FIREBASE_DATABASE_URL });
const adminDb = getAdminDatabase(adminApp);
getAdminAuth(adminApp).verifyIdToken = async (token) => {
  if (![...customers, ...races].includes(token)) throw Object.assign(new Error('Invalid test token'), { code: 'auth/invalid-id-token' });
  return { uid: token };
};
const clientApps = [];
const clientDb = (uid) => {
  const app = initializeApp({ projectId: namespace, databaseURL: process.env.FIREBASE_DATABASE_URL }, `client-${uid}`);
  clientApps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 19000, { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const integratorDb = clientDb('integrator');
const val = async (path) => (await adminDb.ref(path).get()).val();
const txKey = (rid) => getStoreRewardTransactionKey(rid);
const call = async (token, body, { method = 'POST' } = {}) => {
  const response = await handler({
    httpMethod: method,
    headers: { origin: 'capacitor://localhost', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null, headers: response.headers };
};
const reserve = (uid, db = clientDb(uid)) =>
  reserveStoreRewardPoints({ userKey: uid, reward, cartAmount: 1200, settings: { enabled: true, amountPerPoint: 15, pointsPerAmount: 1 }, databaseInstance: db });
const orderFor = (uid, reserved, number) => ({
  canal: 'tienda_virtual', storeUserKey: uid, cliente: 'Cliente de prueba', fecha: '2026-12-18', id: number,
  estado: 'Pendiente', total: 1200, storeBranchId: 'granada', fulfillmentType: 'delivery',
  rewardRedemption: reserved.rewardSnapshot,
});
const writeOrder = (db, uid, reserved, number) =>
  update(ref(db), { [`orders/2026-12-18-GR-${String(number).padStart(4, '0')}`]: orderFor(uid, reserved, number) });

let checks = 0;
const test = async (name, fn) => { await fn(); checks++; console.log(`PASS ${name}`); };

try {
  await test('the request needs a session, a POST and a valid redemption id', async () => {
    assert.equal((await call('', { reservationId: 'rr_x' })).status, 401);
    assert.equal((await call('stranger', { reservationId: 'rr_x' })).status, 401);
    assert.equal((await call('cust-a', { reservationId: 'rr_x' }, { method: 'GET' })).status, 405);
    const options = await call('cust-a', '', { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    assert.equal(options.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
    assert.equal((await call('cust-a', { reservationId: 'a/b' })).status, 400);
    assert.equal((await call('cust-a', '{not json')).status, 400);
    assert.equal((await call('cust-a', { reservationId: 'rr_missing' })).status, 404);
  });

  await test('order not saved: the points come back once and the redemption can no longer be used', async () => {
    const db = clientDb('cust-a');
    const reserved = await reserve('cust-a', db);
    assert.equal(await val('storeRewardAccounts/cust-a/pointsBalance'), 80);
    const result = await call('cust-a', { reservationId: reserved.reservationId });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(result.body, { released: true, alreadyReleased: false, refundedPoints: 1500, balanceAfter: 1580 });
    const stored = await val('storeRewardAccounts/cust-a');
    assert.equal(stored.pointsBalance, 1580);
    assert.equal(stored.pendingReservationId, '');
    assert.equal(stored.holds, undefined);
    assert.equal(stored.lifetimePointsRedeemed, 0);
    assert.equal(stored.goldNote, 'kept', 'fields the function does not know survive');
    assert.equal(stored.releasedReservationIds[reserved.reservationId].points, 1500);
    const ledger = await val(`storeRewardTransactions/cust-a/${txKey(reserved.reservationId)}`);
    assert.equal(ledger.status, 'reversed');
    assert.equal(ledger.releasingAt, undefined);
    const reverse = await val(`storeRewardTransactions/cust-a/${txKey(`reverse_${reserved.reservationId}`)}`);
    assert.equal(reverse.type, 'reversed');
    assert.equal(reverse.signedPoints, 1500);
    await assert.rejects(writeOrder(db, 'cust-a', reserved, 1), /permission_denied/i, 'the released redemption cannot ride on an order');
    const again = await call('cust-a', { reservationId: reserved.reservationId });
    assert.equal(again.status, 200);
    assert.equal(again.body.alreadyReleased, true);
    assert.equal(await val('storeRewardAccounts/cust-a/pointsBalance'), 1580, 'a repeated call returns nothing more');
    const another = await reserve('cust-a', db);
    assert.ok(another.reservationId, 'the customer can redeem again right away');
  });

  await test('same receipt and ledger as the Delivery Manager release', async () => {
    const reserved = await reserve('cust-parity');
    const viaApp = await releaseStoreRewardReservation({
      userKey: 'cust-parity', reservationId: reserved.reservationId, note: 'x', databaseInstance: integratorDb,
    });
    assert.equal(viaApp.restored, true);
    const reservedB = await reserve('cust-b');
    assert.equal((await call('cust-b', { reservationId: reservedB.reservationId })).status, 200);
    const strip = ({ releasedAt, createdAt, note, ...rest }) => rest;
    assert.deepEqual(
      strip((await val('storeRewardAccounts/cust-b')).releasedReservationIds[reservedB.reservationId]),
      strip((await val('storeRewardAccounts/cust-parity')).releasedReservationIds[reserved.reservationId])
    );
    const fieldsOf = (record) => ({ ...strip(record), customerId: 'x' });
    assert.deepEqual(
      fieldsOf(await val(`storeRewardTransactions/cust-b/${txKey(`reverse_${reservedB.reservationId}`)}`)),
      fieldsOf(await val(`storeRewardTransactions/cust-parity/${txKey(`reverse_${reserved.reservationId}`)}`))
    );
  });

  await test("another customer's redemption is not found", async () => {
    const reserved = await reserve('cust-gone');
    assert.equal((await call('cust-a', { reservationId: reserved.reservationId })).status, 404);
    assert.equal(await val('storeRewardAccounts/cust-gone/pointsBalance'), 80);
  });

  await test('order saved with the prize: nothing comes back and the redemption stays usable', async () => {
    const db = clientDb('cust-order');
    const reserved = await reserve('cust-order', db);
    await writeOrder(db, 'cust-order', reserved, 2);
    const result = await call('cust-order', { reservationId: reserved.reservationId });
    assert.equal(result.status, 409);
    assert.equal(result.body.code, 'ORDER_EXISTS');
    assert.equal(await val('storeRewardAccounts/cust-order/pointsBalance'), 80);
    assert.ok(await val(`storeRewardAccounts/cust-order/holds/${reserved.reservationId}`));
    const ledger = await val(`storeRewardTransactions/cust-order/${txKey(reserved.reservationId)}`);
    assert.equal(ledger.status, 'reserved', 'the lock is undone');
    assert.equal(ledger.releasingAt, undefined);
  });

  await test('a hold already linked to an order, or older than 30 minutes, is left to Delivery Manager', async () => {
    const linked = await reserve('cust-linked');
    await adminDb.ref(`storeRewardAccounts/cust-linked/holds/${linked.reservationId}/orderKey`).set('2026-12-18-GR-0009');
    const linkedResult = await call('cust-linked', { reservationId: linked.reservationId });
    assert.equal(linkedResult.status, 409);
    assert.equal(linkedResult.body.code, 'ORDER_LINKED');
    const old = await reserve('cust-old');
    await adminDb.ref(`storeRewardAccounts/cust-old/holds/${old.reservationId}/requestedAt`).set(Date.now() - STORE_REWARD_RELEASE_WINDOW_MS - 60000);
    const oldResult = await call('cust-old', { reservationId: old.reservationId });
    assert.equal(oldResult.status, 409);
    assert.equal(oldResult.body.code, 'HOLD_TOO_OLD');
    assert.equal(await val('storeRewardAccounts/cust-old/pointsBalance'), 80);
    assert.equal(await val(`storeRewardTransactions/cust-old/${txKey(old.reservationId)}/status`), 'reserved');
  });

  await test('two calls at once return the points once', async () => {
    const reserved = await reserve('cust-twice');
    const results = await Promise.all([1, 2, 3].map(() => call('cust-twice', { reservationId: reserved.reservationId })));
    const released = results.filter((result) => result.status === 200 && result.body.alreadyReleased === false);
    assert.equal(released.length, 1, JSON.stringify(results.map((result) => result.body)));
    assert.equal(await val('storeRewardAccounts/cust-twice/pointsBalance'), 1580);
  });

  await test('order and release racing: never both the prize and the points', async () => {
    for (const [index, uid] of races.entries()) {
      const db = clientDb(uid);
      const reserved = await reserve(uid, db);
      const [order, release] = await Promise.allSettled([
        writeOrder(db, uid, reserved, 20 + index),
        call(uid, { reservationId: reserved.reservationId }),
      ]);
      const orderSaved = order.status === 'fulfilled';
      const pointsBack = release.status === 'fulfilled' && release.value.status === 200;
      assert.notEqual(orderSaved && pointsBack, true, `${uid}: order and refund both happened`);
      assert.equal(orderSaved || pointsBack, true, `${uid}: one of them must happen`);
      assert.equal(await val(`storeRewardAccounts/${uid}/pointsBalance`), pointsBack ? 1580 : 80);
    }
  });

  await test('the store helper reaches the function and picks the message the customer sees', async () => {
    const urls = [];
    const fetchThroughHandler = async (url, init) => {
      urls.push(url);
      const response = await handler({
        httpMethod: init.method,
        headers: { origin: 'https://tienda.sanmartinsr.com', authorization: init.headers.Authorization },
        body: init.body,
      });
      return { ok: response.statusCode < 400, status: response.statusCode, json: async () => JSON.parse(response.body) };
    };
    const asCustomer = (uid) => ({ getIdToken: async () => uid });
    const reserved = await reserve('cust-chain');
    const outcome = await releaseRewardAfterFailedOrder({ reservationId: reserved.reservationId, user: asCustomer('cust-chain'), fetchImpl: fetchThroughHandler });
    assert.equal(outcome, 'released');
    assert.equal(urls[0], 'https://tienda.sanmartinsr.com/.netlify/functions/store-reward-release');
    assert.equal(await val('storeRewardAccounts/cust-chain/pointsBalance'), 1580);
    assert.equal(getFailedOrderRewardMessage(outcome), 'Los puntos del premio ya volvieron a tu cuenta.');

    const db = clientDb('cust-chain-order');
    const withOrder = await reserve('cust-chain-order', db);
    await writeOrder(db, 'cust-chain-order', withOrder, 40);
    const orderOutcome = await releaseRewardAfterFailedOrder({ reservationId: withOrder.reservationId, user: asCustomer('cust-chain-order'), fetchImpl: fetchThroughHandler });
    assert.equal(orderOutcome, 'order_exists');
    assert.match(getFailedOrderRewardMessage(orderOutcome), /sí quedó registrado/);
    assert.equal(await val('storeRewardAccounts/cust-chain-order/pointsBalance'), 80);

    const offline = await releaseRewardAfterFailedOrder({ reservationId: 'rr_any', user: asCustomer('cust-chain'), fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
    assert.equal(offline, 'kept');
    assert.match(getFailedOrderRewardMessage(offline), /quedaron apartados/);
    assert.equal(await releaseRewardAfterFailedOrder({ reservationId: 'rr_any', user: null, fetchImpl: fetchThroughHandler }), 'kept');
    assert.equal(getFailedOrderRewardMessage(''), '', 'no reward, no extra text');
  });

  await test('a balance that went negative after the reservation is credited from where it is', async () => {
    const reserved = await reserve('cust-neg');
    const twin = await reserve('cust-neg-twin');
    // An annulled Gold invoice took points away while the prize was held.
    await adminDb.ref('storeRewardAccounts/cust-neg/pointsBalance').set(-100);
    await adminDb.ref('storeRewardAccounts/cust-neg-twin/pointsBalance').set(-100);
    const result = await call('cust-neg', { reservationId: reserved.reservationId });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.balanceAfter, 1400);
    assert.equal(await val('storeRewardAccounts/cust-neg/pointsBalance'), 1400);
    const viaApp = await releaseStoreRewardReservation({
      userKey: 'cust-neg-twin', reservationId: twin.reservationId, note: 'x', databaseInstance: integratorDb,
    });
    assert.equal(viaApp.restored, true);
    assert.equal(await val('storeRewardAccounts/cust-neg-twin/pointsBalance'), 1400);
    const strip = ({ releasedAt, createdAt, note, customerId, ...rest }) => rest;
    assert.deepEqual(
      strip((await val('storeRewardAccounts/cust-neg')).releasedReservationIds[reserved.reservationId]),
      strip((await val('storeRewardAccounts/cust-neg-twin')).releasedReservationIds[twin.reservationId])
    );
    assert.deepEqual(
      strip(await val(`storeRewardTransactions/cust-neg/${txKey(`reverse_${reserved.reservationId}`)}`)),
      strip(await val(`storeRewardTransactions/cust-neg-twin/${txKey(`reverse_${twin.reservationId}`)}`))
    );
  });

  console.log(`Store reward release (emulator, ${rulesFile}): ${checks} scenarios passed.`);
} finally {
  for (const app of clientApps) await deleteApp(app);
  await deleteAdminApp(adminApp);
}
