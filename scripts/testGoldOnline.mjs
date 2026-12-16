// Miembro Gold for online orders: formula 2 from the activation, negative
// balances on cancellation, one credit per purchase (online + QR), the rules
// the integrator needs, and the new account fields surviving every
// transaction. Runs only against a local emulator:
//   firebase emulators:exec --only database --project demo-gold-online \
//     --config firebase.gold-online-test.json "npm run test:gold-online"
// The integrator runs through the browser SDK like on the SICAR PC: with the
// admin account it signs in with today (firebaseScriptAuth.mjs default) and,
// for decision 17, with a 'service' account. The gold-invoice ledger runs
// with the Admin SDK. No production
// data is read or written: every call gets the emulator database.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from 'firebase/app';
import {
  connectDatabaseEmulator,
  get as clientGet,
  getDatabase as getClientDatabase,
  onValue as clientOnValue,
  ref as clientRef,
  set as clientSet,
  update as clientUpdate,
} from 'firebase/database';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import { calculateGoldInvoicePoints, GOLD_FORMULA_VERSION } from '../src/services/goldInvoiceCore.js';
import {
  buildGoldOnlineBasis,
  GOLD_ONLINE_BASIS_MAPPING,
  goldOrderPurchaseKey,
  isGoldOnlineOrder,
  readOnlineGoldBasis,
  resolveOrderPlacedAt,
} from '../src/services/goldOnlineRewards.js';
import {
  adjustStoreRewardPoints,
  applyStoreRewardEarnedPoints,
  normalizeStoreRewardAccount,
  releaseStoreRewardReservation,
} from '../src/services/storeRewards.js';
import { createStoreRewardsSyncManager } from './storeRewardsSync.mjs';
import { resolveSicarCustomerQuote } from './sicarCouponPricing.mjs';

const NAMESPACE = 'demo-gold-online';
const HOST = '127.0.0.1';
const PORT = 19400;
const BASE = `http://${HOST}:${PORT}`;
const DAY = 24 * 60 * 60 * 1000;

let checks = 0;
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
  if (process.env.GOLD_TEST_TRACE) console.log('ok', message);
};
const ok = (value, message) => eq(Boolean(value), true, message);

// ---------------------------------------------------------------------------
// 1. Pure: activation gate and the IVA-free basis of a quote
// ---------------------------------------------------------------------------
const activationAt = Date.UTC(2026, 10, 1, 6); // 1 Nov 2026, 00:00 in Managua
{
  eq(resolveOrderPlacedAt({ timestamp: 123 }), 123, 'creation time');
  eq(resolveOrderPlacedAt({ fecha: '2026-11-01' }), activationAt, 'no time: start of the day in Managua');
  eq(resolveOrderPlacedAt({}), 0, 'no time, no date');
  const settings = { activationAt };
  ok(!isGoldOnlineOrder({ timestamp: activationAt - 1 }, settings), 'placed before the activation: old rules');
  ok(isGoldOnlineOrder({ timestamp: activationAt }, settings), 'placed at the activation: formula 2');
  ok(!isGoldOnlineOrder({ timestamp: activationAt + DAY }, { activationAt: 0 }), 'activationAt 0: never');
  ok(!isGoldOnlineOrder({ timestamp: activationAt + DAY }, null), 'no settings: never');
  eq(goldOrderPurchaseKey('2026-11-05-GR-0007'), 'order_2026-11-05-GR-0007', 'purchase key of an order');

  // A quote as getQuoteSnapshot returns it: line totals with IVA (total) and
  // without (subtotalWithoutTax), after each line's own discount.
  const isDeliveryCode = (code) => code === '00171';
  const items = [
    { code: '00052', total: 1150, subtotalWithoutTax: 1000, service: false }, // 15 % IVA
    { code: '00100', total: 300, subtotalWithoutTax: 300, service: false }, // exempt
    { code: '00900', total: 115, subtotalWithoutTax: 100, service: true }, // service article
    { code: '00171', total: 57.5, subtotalWithoutTax: 50, service: true }, // delivery
    { code: '00053', total: 0, subtotalWithoutTax: 0, service: false }, // reward gift at C$0
  ];
  const plain = buildGoldOnlineBasis({ cotId: 9, items, customerDiscount: 0 }, { isDeliveryCode, computedAt: 5 });
  eq(plain.eligibleAmount, 1300, 'products without IVA; service, delivery and gift excluded');
  eq([plain.formulaVersion, plain.mapping, plain.cotId, plain.computedAt], [2, GOLD_ONLINE_BASIS_MAPPING, 9, 5], 'basis metadata');
  eq([plain.basis.servicesNet, plain.basis.deliveryNet, plain.basis.ignoredLines], [100, 50, 1], 'basis breakdown');

  // A store coupon outside SICAR (no [CSM-P1]) is a discount with IVA on the
  // products: C$145 over 1150 + 300 + 115 → 106.55 / 27.80 / 10.65 with IVA.
  const coupon = buildGoldOnlineBasis({ cotId: 9, items, customerDiscount: 145 }, { isDeliveryCode });
  eq(coupon.basis.couponDiscount, 145, 'coupon with IVA');
  eq(coupon.eligibleAmount, Math.round((1300 - 106.55 / 1.15 - 27.8) * 100) / 100, 'coupon taken without IVA at each line rate, service share excluded');
  // With [CSM-P1] the coupon is already inside the SICAR lines.
  const p1 = buildGoldOnlineBasis({ cotId: 9, items, customerDiscount: 145, lineDiscountsIncluded: true }, { isDeliveryCode });
  eq(p1.eligibleAmount, 1300, 'coupon in the lines is not taken twice');
  eq(calculateGoldInvoicePoints(coupon.eligibleAmount, { amountPerPoint: 10, pointsPerAmount: 1 }).points, 117, 'points of the coupon example');

  // The resolver the quote sync uses passes the service flag through.
  const resolved = resolveSicarCustomerQuote({ cotId: 9, total: 1622.5, items }, { deliveryFee: 57.5, cupon: { type: 'amount', value: 145 } });
  const fromResolved = buildGoldOnlineBasis(resolved, { isDeliveryCode });
  eq(fromResolved.basis.couponDiscount, 145, 'coupon from resolveSicarCustomerQuote');
  eq(fromResolved.eligibleAmount, coupon.eligibleAmount, 'same base through the quote resolver');

  eq(readOnlineGoldBasis({ sicarQuote: { cotId: 9, goldBasis: plain } })?.eligibleAmount, 1300, 'stored basis read back');
  eq(readOnlineGoldBasis({ sicarQuote: { cotId: 10, goldBasis: plain } }), null, 'basis of another quote is ignored');
  eq(readOnlineGoldBasis({ sicarQuote: { cotId: 9, goldBasis: { ...plain, formulaVersion: 1 } } }), null, 'only formula 2');
  eq(readOnlineGoldBasis({ sicarQuote: { cotId: 9 } }), null, 'no basis yet');

  // The account normalizer keeps the Gold fields (storeRewards.js transactions write it back).
  const kept = normalizeStoreRewardAccount({
    pointsBalance: 5,
    goldExpiryCheckAt: 77,
    goldLastManualEarnAt: 66,
    goldExpiryNotice: { at: 99, points: 100 },
    goldExpiryState: { anchorAt: 11, appliedPeriods: 2, unrecorded: { exp_11_3: { points: 5 } } },
  });
  eq([kept.goldExpiryCheckAt, kept.goldLastManualEarnAt, kept.goldExpiryNotice, kept.goldExpiryState],
    [77, 66, { at: 99, points: 100 }, { anchorAt: 11, appliedPeriods: 2, unrecorded: { exp_11_3: { points: 5 } } }], 'normalizer keeps Gold fields');
  const empty = normalizeStoreRewardAccount({ pointsBalance: 5 });
  eq([empty.goldExpiryCheckAt, empty.goldLastManualEarnAt, empty.goldExpiryState, empty.goldExpiryNotice], [null, null, null, null], 'absent Gold fields stay absent');
}
console.log(`OK gold online library: ${checks} checks`);

// ---------------------------------------------------------------------------
// Emulator setup
// ---------------------------------------------------------------------------
try {
  await fetch(`${BASE}/.json?ns=${NAMESPACE}&shallow=true`);
} catch {
  console.error(`No emulator on ${BASE}. Run through firebase emulators:exec with firebase.gold-online-test.json.`);
  process.exit(1);
}
process.env.FIREBASE_DATABASE_EMULATOR_HOST = `${HOST}:${PORT}`;
const DATABASE_URL = `https://${NAMESPACE}.firebaseio.com`;
const rulesText = await readFile('firebase.database.rules.json', 'utf8');
const ownerPut = async (path, body) => {
  const response = await fetch(`${BASE}/${path}.json?ns=${NAMESPACE}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, await response.text());
};
await ownerPut('.settings/rules', JSON.parse(rulesText));

const adminApp = initializeApp({ projectId: NAMESPACE, databaseURL: DATABASE_URL }, 'gold-online-admin');
const db = getDatabase(adminApp);
const { claimGoldInvoice, mintGoldToken } = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');

const clientApps = [];
const clientDb = (uid) => {
  const app = initializeClientApp({ projectId: NAMESPACE, databaseURL: DATABASE_URL }, `online-${uid}-${clientApps.length}`);
  clientApps.push(app);
  const database = getClientDatabase(app);
  connectDatabaseEmulator(database, HOST, PORT, { mockUserToken: { sub: uid, user_id: uid } });
  return database;
};
const allow = async (label, promise) => {
  try {
    await promise;
  } catch (error) {
    throw new Error(`Expected allow: ${label}\n${error.message}`);
  }
  checks += 1;
};
const deny = async (label, promise) => {
  await assert.rejects(promise, /permission[_ ]denied/i, `Expected deny: ${label}`);
  checks += 1;
};
const value = async (path) => (await db.ref(path).get()).val();
const balance = async (uid) => Math.trunc(Number(await value(`storeRewardAccounts/${uid}/pointsBalance`)) || 0);

const clients = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'];
const now = Date.now();
await db.ref().set({
  userRoles: {
    admin1: { role: 'admin' },
    integrator: { role: 'admin' },
    svc: { role: 'service', branchId: 'granada' },
    disp1: { role: 'gold_display', displayId: 'granada_caja3' },
    ...Object.fromEntries(clients.map((uid) => [uid, { role: 'client' }])),
    fresh: { role: 'client' },
  },
  storeUsers: Object.fromEntries(clients.map((uid, index) => [uid, { nombre: `Cliente ${index + 1}`, codigo: `TV-00${index + 1}0X-TEST` }])),
  storeRewardSettings: { enabled: true, amountPerPoint: 10, pointsPerAmount: 1 },
  goldInvoiceSettings: { enabled: false, activationAt: 0 },
  goldConnectorState: { granada: { lastStatusCheckAt: now, lastHeartbeatAt: now } },
});

const svcDb = clientDb('svc');
const intDb = clientDb('integrator');
let clockNow = Date.UTC(2026, 10, 20, 18);
// Settings are cached for a minute in production; each test gets a new manager.
const freshManager = (databaseInstance = intDb) =>
  createStoreRewardsSyncManager({ databaseInstance, authenticate: async () => {}, clock: () => clockNow });
const manager = freshManager();

const basisOf = (eligibleAmount, cotId = 77) => ({
  formulaVersion: 2,
  mapping: GOLD_ONLINE_BASIS_MAPPING,
  cotId,
  eligibleAmount,
  basis: { productsNet: eligibleAmount, servicesNet: 0, deliveryNet: 50, headerDiscount: 0, headerDiscountShare: 0, ignoredLines: 0 },
  computedAt: 1,
});
let orderSeq = 0;
const makeOrder = (uid, { placedAt, basis = null, extra = {} } = {}) => {
  orderSeq += 1;
  const fecha = new Date(placedAt - 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const orderKey = `${fecha}-GR-${String(orderSeq).padStart(4, '0')}`;
  return {
    orderKey,
    order: {
      canal: 'tienda_virtual',
      storeUserKey: uid,
      cliente: `Cliente ${uid}`,
      fecha,
      id: orderSeq,
      estado: 'Enviado',
      timestamp: placedAt,
      total: 1240,
      totalAproximado: false,
      deliveryFee: 57.5,
      sicarQuote: { cotId: 77, subtotal: 1150, total: 1207.5, ...(basis ? { goldBasis: basis } : {}) },
      rewardPoints: { status: 'pending', estimatedPoints: 115 },
      ...extra,
    },
  };
};
const syncOrder = async (sync, orderKey, order) => {
  await db.ref(`orders/${orderKey}`).set(order);
  await sync.syncOrderRewards(orderKey, order);
  return value(`orders/${orderKey}`);
};
const placedBefore = activationAt - 2 * DAY;
const placedAfter = activationAt + 4 * DAY;

try {
  // -------------------------------------------------------------------------
  // 2. Rules the integrator and the expiry need
  // -------------------------------------------------------------------------
  const [c1, adminDb, disp, fresh] = ['c1', 'admin1', 'disp1', 'fresh'].map(clientDb);
  await allow('service reads the Gold settings', clientGet(clientRef(svcDb, 'goldInvoiceSettings')));
  await deny('client reads the Gold settings', clientGet(clientRef(c1, 'goldInvoiceSettings')));
  await deny('display reads the Gold settings', clientGet(clientRef(disp, 'goldInvoiceSettings')));
  await deny('service changes the Gold settings', clientSet(clientRef(svcDb, 'goldInvoiceSettings/activationAt'), 1));

  const entry = (orderKey, extra = {}) => ({ purchaseKey: `order_${orderKey}`, orderKey, uid: 'c1', source: 'online', state: 'crediting', createdAt: now, updatedAt: now, ...extra });
  await allow('service registers an online purchase', clientSet(clientRef(svcDb, 'goldEarnRegistry/order_rk1'), entry('rk1')));
  await allow('service updates its online purchase', clientUpdate(clientRef(svcDb, 'goldEarnRegistry/order_rk1'), { state: 'credited', points: 10, updatedAt: now }));
  await allow('service reads an online purchase', clientGet(clientRef(svcDb, 'goldEarnRegistry/order_rk1')));
  await deny('service lists the registry', clientGet(clientRef(svcDb, 'goldEarnRegistry')));
  await deny('service reads an invoice entry', clientGet(clientRef(svcDb, 'goldEarnRegistry/inv_granada_1_1')));
  await deny('service writes an invoice entry', clientSet(clientRef(svcDb, 'goldEarnRegistry/inv_granada_1_1'), entry('x')));
  await deny('service registers under another order key', clientSet(clientRef(svcDb, 'goldEarnRegistry/order_rk2'), entry('rk3')));
  await deny('service registers as the in-store QR', clientSet(clientRef(svcDb, 'goldEarnRegistry/order_rk2'), entry('rk2', { source: 'gold_invoice' })));
  await deny('service moves a purchase to another customer', clientUpdate(clientRef(svcDb, 'goldEarnRegistry/order_rk1'), { uid: 'c2' }));
  await deny('service deletes a purchase', clientSet(clientRef(svcDb, 'goldEarnRegistry/order_rk1'), null));
  await db.ref('goldEarnRegistry/order_rk4').set(entry('rk4', { source: 'gold_invoice', invoiceId: 'granada_1_5' }));
  await deny('service overwrites a purchase the QR won', clientSet(clientRef(svcDb, 'goldEarnRegistry/order_rk4'), entry('rk4')));
  await deny('client registers a purchase', clientSet(clientRef(c1, 'goldEarnRegistry/order_rk5'), entry('rk5')));
  await deny('client reads a purchase', clientGet(clientRef(c1, 'goldEarnRegistry/order_rk1')));
  await allow('the admin-role integrator registers an online purchase', clientSet(clientRef(adminDb, 'goldEarnRegistry/order_rk6'), entry('rk6')));
  await deny('admin registers as the in-store QR from the browser', clientSet(clientRef(adminDb, 'goldEarnRegistry/order_rk7'), entry('rk7', { source: 'gold_invoice' })));
  await deny('admin writes an invoice entry from the browser', clientSet(clientRef(adminDb, 'goldEarnRegistry/inv_granada_1_1'), entry('x')));

  const newAccount = { customerId: 'fresh', pointsBalance: 0, lifetimePointsEarned: 0, lifetimePointsRedeemed: 0, createdAt: now, updatedAt: now };
  await deny('client creates its account with a future manual earn (would never expire)',
    clientSet(clientRef(fresh, 'storeRewardAccounts/fresh'), { ...newAccount, goldLastManualEarnAt: Date.UTC(2099, 0, 1) }));
  await allow('client still creates its account at zero', clientSet(clientRef(fresh, 'storeRewardAccounts/fresh'), newAccount));
  await deny('admin writes a manual earn in the future', clientSet(clientRef(adminDb, 'storeRewardAccounts/fresh/goldLastManualEarnAt'), now + 3 * DAY));
  await allow('admin reads the expiry job', clientGet(clientRef(adminDb, 'goldExpiryJob')));
  await deny('service reads the expiry job', clientGet(clientRef(svcDb, 'goldExpiryJob')));
  await deny('admin writes the expiry job from the browser', clientSet(clientRef(adminDb, 'goldExpiryJob/enabledSince'), 1));
  const rules = JSON.parse(rulesText).rules;
  ok(rules.storeRewardAccounts['.indexOn'].includes('goldExpiryCheckAt'), 'expiry index on the accounts');
  console.log(`OK gold online rules: ${checks} checks so far`);

  // -------------------------------------------------------------------------
  // 3. Online orders through the integrator
  // -------------------------------------------------------------------------
  // activationAt 0: nothing changes, even with a stored basis.
  {
    const { orderKey, order } = makeOrder('c1', { placedAt: placedAfter, basis: basisOf(980.5) });
    const saved = await syncOrder(manager, orderKey, order);
    eq([saved.rewardPoints.status, saved.rewardPoints.points, saved.rewardPoints.basedOnTotal], ['awarded', 115, 1150], 'activationAt 0: old base (quote subtotal)');
    eq(saved.rewardPoints.formulaVersion, undefined, 'activationAt 0: no formula version');
    eq(await value(`goldEarnRegistry/${goldOrderPurchaseKey(orderKey)}`), null, 'activationAt 0: no registry entry');
    const record = await value(`storeRewardAccounts/c1/earnedOrderPoints/${orderKey}`);
    eq([record.points, record.formulaVersion, record.awardedAt], [115, undefined, clockNow], 'credited on the server-corrected clock');
  }

  await db.ref('goldInvoiceSettings/activationAt').set(activationAt);
  const sync = freshManager();

  // Placed before the activation: old rules.
  {
    const { orderKey, order } = makeOrder('c2', { placedAt: placedBefore, basis: basisOf(980.5) });
    const saved = await syncOrder(sync, orderKey, order);
    eq([saved.rewardPoints.points, saved.rewardPoints.basedOnTotal, saved.rewardPoints.formulaVersion], [115, 1150, undefined], 'placed before the activation: old base');
    eq(await value(`goldEarnRegistry/${goldOrderPurchaseKey(orderKey)}`), null, 'placed before: no registry entry');
  }

  // Placed after the activation: formula 2 on the stored basis.
  let goldOrderKey = '';
  let goldOrder = null;
  {
    await db.ref('storeRewardAccounts/c3').set({
      customerId: 'c3', pointsBalance: 20, lifetimePointsEarned: 20, lifetimePointsRedeemed: 0,
      goldExpiryNotice: { at: clockNow + 3 * DAY, points: 20 },
      goldExpiryState: { anchorAt: activationAt, appliedPeriods: 0 },
      createdAt: 1, updatedAt: 1,
    });
    ({ orderKey: goldOrderKey, order: goldOrder } = makeOrder('c3', { placedAt: placedAfter, basis: basisOf(980.5) }));
    const saved = await syncOrder(sync, goldOrderKey, goldOrder);
    eq([saved.rewardPoints.status, saved.rewardPoints.points, saved.rewardPoints.basedOnTotal, saved.rewardPoints.formulaVersion],
      ['awarded', 98, 980.5, GOLD_FORMULA_VERSION], 'formula 2: 980.50 without IVA → 98 points');
    eq(await balance('c3'), 118, 'balance 20 + 98');
    const account = await value('storeRewardAccounts/c3');
    eq([account.earnedOrderPoints[goldOrderKey].formulaVersion, account.earnedOrderPoints[goldOrderKey].eligibleAmount], [2, 980.5], 'earned record keeps the formula');
    eq([account.goldExpiryCheckAt, account.goldExpiryNotice ?? null], [clockNow, null], 'earning puts the account on the expiry index and clears the warning');
    eq(account.goldExpiryState, { anchorAt: activationAt, appliedPeriods: 0 }, 'expiry state survives the online credit');
    const movement = await value(`storeRewardTransactions/c3/earned_${goldOrderKey}`);
    eq([movement.signedPoints, movement.formulaVersion, movement.eligibleAmount, movement.createdAt], [98, 2, 980.5, clockNow], 'movement records the formula');
    const registry = await value(`goldEarnRegistry/${goldOrderPurchaseKey(goldOrderKey)}`);
    eq([registry.source, registry.uid, registry.state, registry.points, registry.orderKey], ['online', 'c3', 'credited', 98, goldOrderKey], 'purchase registered as online');

    await sync.syncOrderRewards(goldOrderKey, saved);
    await sync.syncOrderRewards(goldOrderKey, { ...goldOrder, rewardPoints: { status: 'pending', estimatedPoints: 115 } });
    eq(await balance('c3'), 118, 'repeated syncs never credit twice');
  }

  // The service account of decision 17 cannot write orders/ under today's rules
  // (only admin, branch_admin, operator/kitchen of Granada): the integrator keeps
  // its admin sign-in until that decision lands. The registry rules above already
  // accept the service role, so nothing here has to change then.


  // No basis yet: wait, never use the old base.
  {
    const { orderKey, order } = makeOrder('c4', { placedAt: placedAfter });
    let saved = await syncOrder(sync, orderKey, order);
    eq([saved.rewardPoints.status, saved.rewardPoints.waitingFor, saved.rewardPoints.awarded], ['pending', 'gold_basis', undefined], 'formula 2 without basis waits');
    eq(await balance('c4'), 0, 'nothing credited while waiting');
    const before = saved.rewardPoints.updatedAt;
    await sync.syncOrderRewards(orderKey, saved);
    eq((await value(`orders/${orderKey}/rewardPoints`)).updatedAt, before, 'waiting is written once (no update loop)');
    const withBasis = { ...saved, sicarQuote: { ...saved.sicarQuote, goldBasis: basisOf(455.99) } };
    saved = await syncOrder(sync, orderKey, withBasis);
    eq([saved.rewardPoints.status, saved.rewardPoints.points, saved.rewardPoints.waitingFor], ['awarded', 45, undefined], 'credited once the basis arrives');
    const stale = { ...saved, rewardPoints: { status: 'pending' }, sicarQuote: { ...saved.sicarQuote, cotId: 78 } };
    ok(readOnlineGoldBasis(stale) === null, 'a basis of an older quote is not used');
  }

  // Cancelled after the points were spent: the balance may go negative.
  {
    await db.ref('storeRewardAccounts/c3/pointsBalance').set(30);
    const cancelled = { ...(await value(`orders/${goldOrderKey}`)), estado: 'Cancelado' };
    const saved = await syncOrder(sync, goldOrderKey, cancelled);
    eq([saved.rewardPoints.status, saved.rewardPoints.reversedPoints], ['reversed', 98], 'formula 2 order reversed');
    eq(await balance('c3'), -68, '30 − 98 = −68: negative allowed from the activation');
    eq((await value(`storeRewardTransactions/c3/reversed_${goldOrderKey}`)).signedPoints, -98, 'reversal movement');
    eq((await value(`goldEarnRegistry/${goldOrderPurchaseKey(goldOrderKey)}`)).state, 'reversed', 'registry keeps the purchase as reversed');
  }

  // Older order cancelled with spent points: still stops at 0.
  {
    const { orderKey, order } = makeOrder('c5', { placedAt: placedBefore });
    await syncOrder(sync, orderKey, order);
    await db.ref('storeRewardAccounts/c5/pointsBalance').set(40);
    const saved = await syncOrder(sync, orderKey, { ...(await value(`orders/${orderKey}`)), estado: 'Cancelado' });
    eq([saved.rewardPoints.status, await balance('c5')], ['reversed', 0], 'order placed before the activation: stops at 0 as today');
  }

  // -------------------------------------------------------------------------
  // 4. One purchase, one credit: in-store QR and online order
  // -------------------------------------------------------------------------
  await db.ref('goldInvoiceSettings').update({ enabled: true, scope: { granada: { 3: true } } });
  let venId = 5000;
  const createInvoice = async (extra = {}) => {
    venId += 1;
    const invoiceId = `granada_1_${venId}`;
    const { token, tokenHash } = mintGoldToken();
    const generatedAt = Date.now();
    await db.ref().update({
      [`goldInvoices/${invoiceId}`]: {
        branchId: 'granada', instanceId: '1', tillId: '3', venId: String(venId), reference: `A-${venId}`,
        sicarDate: '2026-11-06T10:00:00', detectedAt: generatedAt, generatedAt, status: 'claimable',
        eligibleAmount: 530, ...calculateGoldInvoicePoints(530, { amountPerPoint: 10, pointsPerAmount: 1 }),
        sicarCustomer: { code: '', isGeneric: true }, tokenHash, ...extra,
      },
      [`goldInvoiceTokens/${tokenHash}`]: { invoiceId, createdAt: generatedAt },
    });
    return { invoiceId, token };
  };
  const claimNow = () => Date.now();

  // QR first, then the order is sent.
  {
    const { orderKey, order } = makeOrder('c6', { placedAt: placedAfter, basis: basisOf(530) });
    const { invoiceId, token } = await createInvoice({ linkedOrderKey: orderKey });
    const claimed = await claimGoldInvoice(db, { uid: 'c6', token, now: claimNow() });
    eq([claimed.status, claimed.points, claimed.balance], ['claimed', 53, 53], 'QR claimed first');
    const registry = await value(`goldEarnRegistry/${goldOrderPurchaseKey(orderKey)}`);
    eq([registry.source, registry.invoiceId, registry.uid], ['gold_invoice', invoiceId, 'c6'], 'the QR took the purchase');
    const account = await value('storeRewardAccounts/c6');
    ok(account.goldExpiryCheckAt > 0 && !account.goldExpiryNotice, 'QR credit puts the account on the expiry index');
    const saved = await syncOrder(sync, orderKey, order);
    eq([saved.rewardPoints.status, saved.rewardPoints.points, saved.rewardPoints.invoiceId], ['already_earned_in_store', 0, invoiceId], 'the order does not earn again');
    eq(await balance('c6'), 53, 'one credit for the purchase');
    await sync.syncOrderRewards(orderKey, saved);
    eq(await balance('c6'), 53, 'repeated sync still one credit');
    // The 6-hour reconcile of archived orders skips it.
    await db.ref().update({ [`orderHistory/${saved.fecha}/${orderKey}`]: saved, [`orders/${orderKey}`]: null });
    const reconcile = await sync.reconcileArchivedRewards();
    ok(!reconcile.candidates.some((candidate) => candidate.orderKey === orderKey), 'reconcile skips an order earned in store');
  }

  // Order first, then the linked invoice is claimed.
  {
    const { orderKey, order } = makeOrder('c7', { placedAt: placedAfter, basis: basisOf(530) });
    await syncOrder(sync, orderKey, order);
    eq(await balance('c7'), 53, 'order credited first');
    const { invoiceId, token } = await createInvoice({ linkedOrderKey: orderKey });
    await assert.rejects(claimGoldInvoice(db, { uid: 'c7', token, now: claimNow() }), (error) => error.code === 'LINKED_ONLINE');
    checks += 1;
    eq((await value(`goldInvoices/${invoiceId}`)).status, 'linked_online', 'invoice closed as linked to the order');
    eq((await value(`goldEarnRegistry/inv_${invoiceId}`)).state, 'linked_online', 'invoice registry entry closed');
    eq(await balance('c7'), 53, 'still one credit');
  }

  // An order credited before the activation has no registry entry: its record decides.
  {
    const { orderKey, order } = makeOrder('c8', { placedAt: placedBefore });
    await syncOrder(sync, orderKey, order);
    eq(await value(`goldEarnRegistry/${goldOrderPurchaseKey(orderKey)}`), null, 'old order: no registry entry');
    const { token } = await createInvoice({ linkedOrderKey: orderKey });
    await assert.rejects(claimGoldInvoice(db, { uid: 'c8', token, now: claimNow() }), (error) => error.code === 'LINKED_ONLINE');
    checks += 1;
    eq((await value(`goldEarnRegistry/${goldOrderPurchaseKey(orderKey)}`)).backfilledFrom, 'order', 'the registry learns from the order record');
    eq(await balance('c8'), 115, 'only the online credit');
  }

  // Both at the same time: exactly one of them earns.
  for (let round = 0; round < 4; round += 1) {
    const uid = 'c9';
    const start = await balance(uid);
    const { orderKey, order } = makeOrder(uid, { placedAt: placedAfter, basis: basisOf(530) });
    const { token } = await createInvoice({ linkedOrderKey: orderKey });
    await db.ref(`orders/${orderKey}`).set(order);
    const results = await Promise.allSettled([
      claimGoldInvoice(db, { uid, token, now: claimNow() }),
      sync.syncOrderRewards(orderKey, order),
    ]);
    eq(await balance(uid), start + 53, `simultaneous QR and order earn once (round ${round + 1})`);
    const qrWon = results[0].status === 'fulfilled';
    const savedOrder = await value(`orders/${orderKey}`);
    eq(savedOrder.rewardPoints.status, qrWon ? 'already_earned_in_store' : 'awarded', `order status matches the winner (round ${round + 1})`);
  }

  // If the integrator cannot read the settings, online orders keep today's
  // rules and the bridge status says why.
  {
    // Simulated: a sign-in that may write orders but not read the settings
    // (e.g. the future service account before its rule is deployed).
    const oldRules = JSON.parse(rulesText);
    oldRules.rules.goldInvoiceSettings['.read'] = false;
    await ownerPut('.settings/rules', oldRules);
    const legacy = freshManager(intDb);
    const { orderKey, order } = makeOrder('c2', { placedAt: placedAfter, basis: basisOf(980.5) });
    const saved = await syncOrder(legacy, orderKey, order);
    eq([saved.rewardPoints.points, saved.rewardPoints.formulaVersion], [115, undefined], 'settings unreadable: old base');
    ok(/permission/i.test(legacy.state.goldSettingsError), 'the bridge status shows the missing rule');
    await ownerPut('.settings/rules', JSON.parse(rulesText));
  }

  // -------------------------------------------------------------------------
  // 5. Other paths that move the expiry clock, and fields that must survive
  // -------------------------------------------------------------------------
  {
    const adminClient = clientDb('admin1');
    // The admin screens keep the account subscribed while adjusting it.
    const stopWatching = clientOnValue(clientRef(adminClient, 'storeRewardAccounts/c1'), () => {});
    await db.ref('storeRewardAccounts/c1').update({ goldExpiryNotice: { at: Date.now() + DAY, points: 100 }, goldExpiryCheckAt: 5 });
    const before = Date.now();
    await adjustStoreRewardPoints({ userKey: 'c1', pointsDelta: 10, note: 'prueba', databaseInstance: adminClient });
    let account = await value('storeRewardAccounts/c1');
    ok(account.goldLastManualEarnAt >= before && account.goldExpiryCheckAt === account.goldLastManualEarnAt && !account.goldExpiryNotice,
      'manual addition counts as earning and clears the warning');
    const manualAt = account.goldLastManualEarnAt;
    await adjustStoreRewardPoints({ userKey: 'c1', pointsDelta: -5, note: 'prueba', databaseInstance: adminClient });
    account = await value('storeRewardAccounts/c1');
    eq([account.goldLastManualEarnAt, account.goldExpiryCheckAt], [manualAt, manualAt], 'a manual deduction does not');
    stopWatching();

    // A released reservation brings points back: the job must look again.
    await db.ref('storeRewardAccounts/c2').update({
      pendingReservationId: 'rr1',
      holds: { rr1: { rewardId: 'tbone', rewardName: 'T-Bone', points: 100, requestedAt: 1 } },
      goldExpiryState: { anchorAt: activationAt, appliedPeriods: 1, unrecorded: { [`exp_${activationAt}_2`]: { points: 7 } } },
      goldExpiryCheckAt: 9,
    });
    await db.ref('storeRewardTransactions/c2/rr1').set({ customerId: 'c2', type: 'redeemed', status: 'reserved', points: 100, signedPoints: -100, createdAt: 1 });
    const released = await releaseStoreRewardReservation({ userKey: 'c2', reservationId: 'rr1', orderKey: 'x', databaseInstance: svcDb });
    ok(released.restored, 'reservation released');
    account = await value('storeRewardAccounts/c2');
    ok(account.goldExpiryCheckAt > 9, 'released points put the account back on the expiry index');
    eq(account.goldExpiryState, { anchorAt: activationAt, appliedPeriods: 1, unrecorded: { [`exp_${activationAt}_2`]: { points: 7 } } }, 'expiry state survives a reservation release');

    // applyStoreRewardEarnedPoints keeps the expiry state too (it rewrites the normalized account).
    await applyStoreRewardEarnedPoints({ userKey: 'c2', orderKey: 'manual-test', points: 3, databaseInstance: svcDb, now: 1234 });
    account = await value('storeRewardAccounts/c2');
    eq([account.goldExpiryState.appliedPeriods, account.goldExpiryCheckAt, account.earnedOrderPoints['manual-test'].awardedAt], [1, 1234, 1234], 'online credit keeps the expiry state');
  }

  console.log(`OK gold online: ${checks} checks`);
} finally {
  manager.stopAutoSync();
  await Promise.all(clientApps.map((app) => deleteClientApp(app)));
  await deleteApp(adminApp);
}
process.exit(0);
