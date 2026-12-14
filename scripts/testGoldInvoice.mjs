// Miembro Gold invoices: points library, database rules, the gold-invoice
// function and the annulment/return ledger. Runs only against a local emulator:
//   firebase emulators:exec --only database --project demo-gold-invoice \
//     --config firebase.gold-invoice-test.json "npm run test:gold-invoice"
// Token verification is stubbed. No production data is read or written.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from 'firebase/app';
import {
  connectDatabaseEmulator,
  get as clientGet,
  getDatabase as getClientDatabase,
  orderByChild,
  query,
  ref as clientRef,
  set as clientSet,
  update as clientUpdate,
} from 'firebase/database';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import {
  addMonthsManagua,
  applyInvoiceDeduction,
  calculateGoldInvoicePoints,
  computeEligibleAmountV2,
  computeExpirySchedule,
  computeReturnDeduction,
  computeReturnTarget,
  effectiveInvoiceStatus,
  invoiceCustomerCheck,
  isInvoiceInScope,
  isWellFormedGoldToken,
  managuaDayKey,
  netFromTaxIncluded,
  normalizeGoldInvoiceSettings,
  resolveLastEarnAt,
} from '../src/services/goldInvoiceCore.js';
import { calculateEarnedRewardPoints } from '../src/services/storeRewardFormula.js';

const NAMESPACE = 'demo-gold-invoice';
const HOST = '127.0.0.1';
const PORT = 19350;
const BASE = `http://${HOST}:${PORT}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let checks = 0;
const ok = (value, message) => {
  assert.ok(value, message);
  checks += 1;
};
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
  if (process.env.GOLD_TEST_TRACE) console.log('ok', message);
};

// ---------------------------------------------------------------------------
// 1. Points library (pure)
// ---------------------------------------------------------------------------
const reward10 = { amountPerPoint: 10, pointsPerAmount: 1 };

{
  const v2 = computeEligibleAmountV2([
    { netAmount: 400 },
    { netAmount: 130 },
    { netAmount: 50, service: true },
    { netAmount: 60, delivery: true },
    { netAmount: -5 },
    { netAmount: 'x' },
  ]);
  eq(v2.eligibleAmount, 530, 'services, delivery and invalid lines never earn');
  eq(v2.basis, { productsNet: 530, servicesNet: 50, deliveryNet: 60, headerDiscount: 0, headerDiscountShare: 0, ignoredLines: 2 }, 'basis');
  eq(netFromTaxIncluded(115, 0.15), 100, 'IVA removed from a tax-included price');
  eq(netFromTaxIncluded(57.5, 0.15), 50, 'IVA removed, cents');
  const discounted = computeEligibleAmountV2([{ netAmount: 500 }, { netAmount: 100, service: true }], { headerDiscount: 60 });
  eq(discounted.eligibleAmount, 450, 'invoice discount spread by amount: products take 500/600 of 60');
  eq(computeEligibleAmountV2([{ netAmount: 100 }], { headerDiscount: 999 }).eligibleAmount, 0, 'discount larger than the invoice');
  eq(computeEligibleAmountV2([{ netAmount: 0.1 }, { netAmount: 0.2 }]).eligibleAmount, 0.3, 'cents add without float drift');

  eq(calculateGoldInvoicePoints(530, reward10), { points: 53, formulaVersion: 2, amountPerPoint: 10, pointsPerAmount: 1 }, 'v2 points');
  eq(calculateGoldInvoicePoints(529.99, reward10).points, 52, 'floor just below a point');
  eq(calculateGoldInvoicePoints(9.99, reward10).points, 0, 'below one point');
  eq(calculateGoldInvoicePoints(10, reward10).points, 1, 'exactly one point');
  eq(calculateGoldInvoicePoints(44.99, { amountPerPoint: 15, pointsPerAmount: 1 }).points, 2, 'C$15 per point, below');
  eq(calculateGoldInvoicePoints(45, { amountPerPoint: 15, pointsPerAmount: 1 }).points, 3, 'C$15 per point, exact');
  eq(calculateGoldInvoicePoints(100, { amountPerPoint: 10, pointsPerAmount: 2 }).points, 20, 'two points per amount');
  eq(calculateGoldInvoicePoints(530.004, reward10).points, 53, 'amount rounded to cents first');
  for (let cents = 0; cents <= 200000; cents += 37) {
    const amount = cents / 100;
    assert.equal(calculateGoldInvoicePoints(amount, reward10).points, calculateEarnedRewardPoints(amount, reward10));
  }
  checks += 1; // same formula as online orders across C$0–2000

  const settings = normalizeGoldInvoiceSettings({ enabled: 'true', scope: { Granada: { 3: true, 1: false } } });
  eq(settings.enabled, false, 'only a real true enables the program');
  eq(normalizeGoldInvoiceSettings(null).enabled, false, 'missing settings stay off');
  eq(normalizeGoldInvoiceSettings({ enabled: true }).enabled, true, 'explicit true');
  ok(isInvoiceInScope(settings, { branchId: 'granada', tillId: '3' }), 'Granada till 3 in scope');
  ok(!isInvoiceInScope(settings, { branchId: 'granada', tillId: '1' }), 'till 1 off');
  ok(!isInvoiceInScope(settings, { branchId: 'masaya', tillId: '3' }), 'Masaya off');

  ok(isWellFormedGoldToken('AbCdEfGhIjKlMnOpQrSt_-'), 'well-formed token');
  ok(!isWellFormedGoldToken('short') && !isWellFormedGoldToken('AbCdEfGhIjKlMnOpQrSt_=') && !isWellFormedGoldToken(''), 'malformed tokens');

  const generatedAt = Date.UTC(2027, 0, 5, 15);
  const qrSettings = normalizeGoldInvoiceSettings({ enabled: true });
  eq(effectiveInvoiceStatus({ status: 'claimable', generatedAt }, generatedAt + DAY - 1, qrSettings), 'claimable', 'valid until 24 h');
  eq(effectiveInvoiceStatus({ status: 'claimable', generatedAt }, generatedAt + DAY, qrSettings), 'expired', 'expired at 24 h');
  eq(effectiveInvoiceStatus({ status: 'claimable' }, generatedAt, qrSettings), 'expired', 'no generation time: never valid');
  eq(effectiveInvoiceStatus({ status: 'claimed', generatedAt }, generatedAt + 2 * DAY, qrSettings), 'claimed', 'other statuses unchanged');

  eq(invoiceCustomerCheck({ sicarCustomer: { isGeneric: true } }, { codigo: 'X' }), { allowed: true, bearer: true }, 'Público en general is bearer');
  eq(invoiceCustomerCheck({}, {}), { allowed: true, bearer: true }, 'no customer is bearer');
  eq(invoiceCustomerCheck({ sicarCustomer: { code: 'tv-0001m-k3px' } }, { codigo: ' TV-0001M-K3PX ' }), { allowed: true, bearer: false }, 'code match ignores case and spaces');
  eq(invoiceCustomerCheck({ sicarCustomer: { code: 'TV-0001M-K3PX' } }, { codigo: 'TV-0002A-ZZZZ' }).allowed, false, 'other customer');
  eq(invoiceCustomerCheck({ sicarCustomer: { code: 'TV-0001M-K3PX' } }, {}).allowed, false, 'account without code');

  eq(managuaDayKey(Date.UTC(2027, 0, 1, 5, 59)), '2026-12-31', 'Managua day before 6:00 UTC');
  eq(managuaDayKey(Date.UTC(2027, 0, 1, 6, 0)), '2027-01-01', 'Managua day from 6:00 UTC');

  // Partial returns and annulments.
  const invoice = { eligibleAmount: 530, amountPerPoint: 10, pointsPerAmount: 1, returns: { D1: { eligibleAmount: 120 } } };
  eq(computeReturnTarget(invoice), { returnedEligible: 120, remainingEligible: 410, targetPoints: 41 }, 'return target');
  eq(computeReturnDeduction({ points: 53, deducted: 0 }, 41), 12, 'deduct only the difference');
  const twoReturns = { ...invoice, returns: { ...invoice.returns, D2: { eligibleAmount: 100 } } };
  eq(computeReturnTarget(twoReturns).targetPoints, 31, 'second return');
  eq(computeReturnDeduction({ points: 53, deducted: 12 }, 31), 10, 'second deduction');
  eq(computeReturnDeduction({ points: 53, deducted: 12 }, 60), 0, 'never adds points back');
  eq(computeReturnTarget({ ...invoice, returns: { D1: { eligibleAmount: 900 } } }).targetPoints, 0, 'over-return stops at 0');
  eq(computeReturnTarget({ ...invoice, amountPerPoint: 15, returns: {} }).targetPoints, 35, 'frozen invoice parameters');

  const account = { pointsBalance: 5, lifetimePointsEarned: 53, holds: { r1: { points: 40 } }, earnedOrderPoints: { inv_x: { points: 53, deducted: 0, awardedAt: 1 } } };
  const first = applyInvoiceDeduction(account, { earnKey: 'inv_x', adjustmentKey: 'reversed_inv_x', points: 53, now: 2 });
  eq([first.changed, first.balanceAfter, first.account.lifetimePointsEarned], [true, -48, 0], 'deduction may leave a negative balance');
  eq(first.account.holds, account.holds, 'holds untouched');
  eq(applyInvoiceDeduction(first.account, { earnKey: 'inv_x', adjustmentKey: 'reversed_inv_x', points: 53, now: 3 }).reason, 'already_applied', 'same key twice');
  eq(applyInvoiceDeduction(account, { earnKey: 'inv_y', adjustmentKey: 'k', points: 1, now: 3 }).reason, 'not_credited', 'no credit, no deduction');

  // Expiry: activation 1 January 2027, 00:00 in Managua.
  const activationAt = Date.UTC(2027, 0, 1, 6);
  const expirySettings = { inactivityMonths: 3, monthlyPoints: 100, warningDays: 7 };
  const earnedBefore = { pointsBalance: 250, earnedOrderPoints: { o1: { points: 30, awardedAt: Date.UTC(2026, 10, 2) } } };
  const firstDue = Date.UTC(2027, 3, 1, 6);
  let schedule = computeExpirySchedule({ now: firstDue - 1, account: earnedBefore, activationAt, settings: expirySettings });
  eq([schedule.anchorAt, schedule.deductions.length, schedule.nextDueAt], [activationAt, 0, firstDue], 'nothing expires before 3 months from activation');
  eq(schedule.warningAt, Date.UTC(2027, 2, 25, 6), 'warning one week before');
  ok(schedule.shouldWarn, 'warning inside the last week');
  ok(!computeExpirySchedule({ now: Date.UTC(2027, 2, 25, 5, 59), account: earnedBefore, activationAt, settings: expirySettings }).shouldWarn, 'no warning earlier');
  schedule = computeExpirySchedule({ now: firstDue, account: earnedBefore, activationAt, settings: expirySettings });
  eq(schedule.deductions.map((entry) => entry.points), [100], 'first month: 100');
  eq(schedule.nextState, { anchorAt: activationAt, appliedPeriods: 1 }, 'period recorded');
  schedule = computeExpirySchedule({ now: Date.UTC(2027, 5, 15), account: earnedBefore, activationAt, settings: expirySettings });
  eq(schedule.deductions.map((entry) => entry.points), [100, 100, 50], 'stops at 0');
  eq([schedule.balanceAfter, schedule.shouldWarn], [0, false], 'empty balance: no warning');
  schedule = computeExpirySchedule({ now: Date.UTC(2027, 5, 15), account: earnedBefore, activationAt, settings: expirySettings, state: { anchorAt: activationAt, appliedPeriods: 1 } });
  eq(schedule.deductions.map((entry) => entry.period), [2, 3], 'applied periods are not repeated');
  schedule = computeExpirySchedule({ now: Date.UTC(2027, 5, 15), account: earnedBefore, activationAt, settings: expirySettings, state: { anchorAt: 123, appliedPeriods: 9 } });
  eq(schedule.deductions.length, 3, 'a new anchor starts over');
  const earnedAfter = { pointsBalance: 400, earnedOrderPoints: { inv_a: { points: 53, deducted: 0, awardedAt: Date.UTC(2027, 1, 10, 18) } } };
  schedule = computeExpirySchedule({ now: Date.UTC(2027, 4, 10, 17, 59), account: earnedAfter, activationAt, settings: expirySettings });
  eq([schedule.deductions.length, schedule.nextDueAt], [0, Date.UTC(2027, 4, 10, 18)], 'a later earn moves the anchor');
  const fullyReversed = { pointsBalance: 400, earnedOrderPoints: { inv_a: { points: 53, deducted: 53, awardedAt: Date.UTC(2027, 1, 10) } } };
  eq(resolveLastEarnAt(fullyReversed), 0, 'a fully reversed invoice is not an earn');
  schedule = computeExpirySchedule({ now: Date.UTC(2027, 5, 15), account: { pointsBalance: -40, earnedOrderPoints: {} }, activationAt, settings: expirySettings });
  eq([schedule.deductions.map((entry) => entry.points), schedule.balanceAfter, schedule.shouldWarn], [[0, 0, 0], -40, false], 'negative balance: periods pass, nothing taken');
  schedule = computeExpirySchedule({ now: firstDue, account: { pointsBalance: 50, holds: { r1: { points: 200 } } }, activationAt, settings: expirySettings });
  eq(schedule.deductions.map((entry) => entry.points), [50], 'reserved points are never expired');
  eq(new Date(addMonthsManagua(Date.UTC(2027, 0, 31, 16), 1)).toISOString(), '2027-02-28T16:00:00.000Z', '31 January + 1 month');
  eq(new Date(addMonthsManagua(Date.UTC(2027, 10, 30, 16), 3)).toISOString(), '2028-02-29T16:00:00.000Z', 'leap February');
  eq(new Date(addMonthsManagua(Date.UTC(2027, 0, 1, 2), 1)).toISOString(), '2027-02-01T02:00:00.000Z', 'Managua 31 Dec 20:00 + 1 month = 31 Jan 20:00');
}
console.log(`OK gold points library: ${checks} checks`);

// ---------------------------------------------------------------------------
// Emulator setup
// ---------------------------------------------------------------------------
try {
  await fetch(`${BASE}/.json?ns=${NAMESPACE}&shallow=true`);
} catch {
  console.error(`No emulator on ${BASE}. Run through firebase emulators:exec with firebase.gold-invoice-test.json.`);
  process.exit(1);
}
process.env.FIREBASE_DATABASE_EMULATOR_HOST = `${HOST}:${PORT}`;
process.env.FIREBASE_DATABASE_URL = `https://${NAMESPACE}.firebaseio.com`;

const ownerPut = async (path, body) => {
  const response = await fetch(`${BASE}/${path}.json?ns=${NAMESPACE}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, await response.text());
};
await ownerPut('.settings/rules', JSON.parse(await readFile('firebase.database.rules.json', 'utf8')));

const adminApp = initializeApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL });
const db = getDatabase(adminApp);
const auth = getAuth(adminApp);
auth.verifyIdToken = async (token) => {
  if (!/^(c\d+|admin1|svc|nostore)$/.test(String(token))) throw Object.assign(new Error('Invalid test token'), { code: 'auth/invalid-id-token' });
  return { uid: token };
};

// Imported after the emulator environment is set: the function reuses this app.
const { handler } = await import('../netlify/functions/gold-invoice.mjs');
const {
  claimGoldInvoice,
  applyGoldInvoiceReturn,
  mintGoldToken,
  repairStaleGoldClaims,
  voidGoldInvoice,
} = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');

const now = Date.now();
const clients = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c12', 'c13'];
await db.ref().set({
  userRoles: {
    admin1: { role: 'admin' },
    svc: { role: 'service', branchId: 'granada' },
    disp1: { role: 'gold_display', displayId: 'granada_caja3' },
    ...Object.fromEntries(clients.map((uid) => [uid, { role: 'client' }])),
    nostore: { role: 'client' },
  },
  storeUsers: {
    ...Object.fromEntries(clients.map((uid, index) => [uid, { nombre: `Cliente ${index + 1}`, codigo: `TV-000${index + 1}X-TEST` }])),
    c1: { nombre: 'Cliente uno', codigo: 'TV-0001M-K3PX' },
  },
  storeRewardSettings: { enabled: true, amountPerPoint: 10, pointsPerAmount: 1 },
  goldInvoiceSettings: { enabled: false },
  goldConnectorState: { granada: { lastStatusCheckAt: now, lastHeartbeatAt: now } },
  goldDisplays: { granada_caja3: { branchId: 'granada', tillId: '3', updatedAt: now }, masaya_caja1: { branchId: 'masaya', tillId: '1' } },
});

let venId = 1000;
const createInvoice = async ({
  branchId = 'granada',
  tillId = '3',
  eligibleAmount = 530,
  generatedAt = Date.now(),
  status = 'claimable',
  sicarCustomer = { code: '', isGeneric: true },
  extra = {},
} = {}) => {
  venId += 1;
  const invoiceId = `${branchId}_1_${venId}`;
  const { token, tokenHash } = mintGoldToken();
  const lines = [{ netAmount: eligibleAmount }, { netAmount: 25, service: true }];
  const { basis } = computeEligibleAmountV2(lines);
  await db.ref().update({
    [`goldInvoices/${invoiceId}`]: {
      branchId,
      instanceId: '1',
      tillId,
      venId: String(venId),
      reference: `A-${venId}`,
      sicarDate: '2027-01-05T10:00:00',
      detectedAt: generatedAt,
      generatedAt,
      status,
      eligibleAmount,
      amountBasis: basis,
      ...calculateGoldInvoicePoints(eligibleAmount, reward10),
      sicarCustomer,
      tokenHash,
      ...extra,
    },
    [`goldInvoiceTokens/${tokenHash}`]: { invoiceId, createdAt: generatedAt },
  });
  return { invoiceId, token };
};

const call = async (body, { uid = '', ip = '198.51.100.7', method = 'POST', rawBody } = {}) => {
  const response = await handler({
    httpMethod: method,
    headers: { origin: 'https://tienda.sanmartinsr.com', 'x-nf-client-connection-ip': ip, ...(uid ? { authorization: `Bearer ${uid}` } : {}) },
    body: rawBody ?? JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : {} };
};
const expectStatus = async (promise, status, code, message) => {
  const response = await promise;
  assert.equal(response.status, status, `${message}: ${JSON.stringify(response.body)}`);
  if (code) assert.equal(response.body.code, code, message);
  checks += 1;
  if (process.env.GOLD_TEST_TRACE) console.log('ok', message);
  return response.body;
};
const value = async (path) => (await db.ref(path).get()).val();
const balance = async (uid) => Math.trunc(Number(await value(`storeRewardAccounts/${uid}/pointsBalance`)) || 0);
const setSettings = (patch) => db.ref('goldInvoiceSettings').update(patch);

// ---------------------------------------------------------------------------
// 2. Database rules
// ---------------------------------------------------------------------------
const clientApps = [];
const clientDb = (uid) => {
  const app = initializeClientApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }, `rules-${uid}`);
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

const rulesInvoice = await createInvoice();
await db.ref(`goldEarnRegistry/inv_${rulesInvoice.invoiceId}`).set({ uid: 'c1', state: 'claimed', updatedAt: now });
await db.ref('goldInvoiceLimits/claims/2027-01-05/c1').set(1);
const tokenHashes = Object.keys((await value('goldInvoiceTokens')) || {});

try {
  const [c1, adminDb, disp, svc] = ['c1', 'admin1', 'disp1', 'svc'].map(clientDb);
  const goldReads = [
    'goldInvoiceSettings',
    'goldInvoices',
    `goldInvoices/${rulesInvoice.invoiceId}`,
    `goldInvoiceTokens/${tokenHashes[0]}`,
    'goldEarnRegistry',
    'goldConnectorState/granada',
    'goldDisplays',
    'goldDisplays/granada_caja3',
    'goldInvoiceLimits',
  ];
  for (const path of goldReads) await deny(`client reads ${path}`, clientGet(clientRef(c1, path)));
  const goldWrites = {
    'goldInvoiceSettings/enabled': true,
    [`goldInvoices/${rulesInvoice.invoiceId}/status`]: 'claimed',
    'goldInvoices/granada_1_1/status': 'claimable',
    [`goldInvoiceTokens/${'a'.repeat(64)}`]: { invoiceId: rulesInvoice.invoiceId },
    [`goldEarnRegistry/inv_${rulesInvoice.invoiceId}/uid`]: 'c1',
    'goldConnectorState/granada/lastStatusCheckAt': now,
    'goldDisplays/granada_caja3/current': { token: 'x' },
    'goldInvoiceLimits/claims/2027-01-05/c1': 0,
  };
  for (const [path, data] of Object.entries(goldWrites)) await deny(`client writes ${path}`, clientSet(clientRef(c1, path), data));

  await allow('admin reads the settings', clientGet(clientRef(adminDb, 'goldInvoiceSettings')));
  await allow('admin reads invoices by date', clientGet(query(clientRef(adminDb, 'goldInvoices'), orderByChild('detectedAt'))));
  await allow('admin reads the registry', clientGet(clientRef(adminDb, 'goldEarnRegistry')));
  await allow('admin reads connector state', clientGet(clientRef(adminDb, 'goldConnectorState')));
  await allow('admin reads displays', clientGet(clientRef(adminDb, 'goldDisplays')));
  await deny('admin reads token hashes', clientGet(clientRef(adminDb, 'goldInvoiceTokens')));
  await deny('admin reads limits', clientGet(clientRef(adminDb, 'goldInvoiceLimits')));
  for (const path of [`goldInvoices/${rulesInvoice.invoiceId}/status`, 'goldEarnRegistry/inv_x/state', 'goldDisplays/granada_caja3/updatedAt']) {
    await deny(`admin writes ${path} from the browser`, clientSet(clientRef(adminDb, path), 'x'));
  }

  // The owner approved that only an admin turns the program on or off from Delivery Manager.
  await allow('admin turns the program on', clientUpdate(clientRef(adminDb, 'goldInvoiceSettings'), {
    enabled: true,
    activationAt: Date.UTC(2027, 0, 1, 6),
    'scope/granada/3': true,
    'expiry/enabled': false,
    updatedAt: Date.now(),
    updatedBy: 'admin1',
  }));
  await allow('admin turns the program off', clientSet(clientRef(adminDb, 'goldInvoiceSettings/enabled'), false));
  await allow('admin changes the QR validity', clientSet(clientRef(adminDb, 'goldInvoiceSettings/qrValidityHours'), 24));
  await deny('admin writes a non-boolean switch', clientSet(clientRef(adminDb, 'goldInvoiceSettings/enabled'), 'x'));
  await deny('admin sets a QR validity over 72 h', clientSet(clientRef(adminDb, 'goldInvoiceSettings/qrValidityHours'), 500));
  await deny('admin sets zero claims per day', clientSet(clientRef(adminDb, 'goldInvoiceSettings/maxClaimsPerAccountPerDay'), 0));
  await deny('admin changes the formula version', clientSet(clientRef(adminDb, 'goldInvoiceSettings/formulaVersion'), 3));
  await deny('admin adds an unknown setting', clientSet(clientRef(adminDb, 'goldInvoiceSettings/bonus'), 100));
  await deny('admin adds an unknown expiry setting', clientSet(clientRef(adminDb, 'goldInvoiceSettings/expiry/bonus'), 1));
  await deny('admin writes a non-boolean till', clientSet(clientRef(adminDb, 'goldInvoiceSettings/scope/granada/3'), 'yes'));
  await deny('admin signs as someone else', clientSet(clientRef(adminDb, 'goldInvoiceSettings/updatedBy'), 'other'));
  await deny('client turns the program on', clientSet(clientRef(c1, 'goldInvoiceSettings/enabled'), true));
  await deny('display turns the program on', clientSet(clientRef(disp, 'goldInvoiceSettings/enabled'), true));
  await deny('service turns the program on', clientSet(clientRef(svc, 'goldInvoiceSettings/enabled'), true));
  // Leave the program off for the function tests that follow.
  await db.ref('goldInvoiceSettings').set({ enabled: false });

  await allow('display reads its own display', clientGet(clientRef(disp, 'goldDisplays/granada_caja3')));
  await deny('display reads another display', clientGet(clientRef(disp, 'goldDisplays/masaya_caja1')));
  await deny('display lists displays', clientGet(clientRef(disp, 'goldDisplays')));
  await deny('display reads invoices', clientGet(clientRef(disp, `goldInvoices/${rulesInvoice.invoiceId}`)));
  await deny('display reads settings', clientGet(clientRef(disp, 'goldInvoiceSettings')));
  await deny('display writes its own display', clientUpdate(clientRef(disp, 'goldDisplays/granada_caja3'), { updatedAt: 1 }));
  await deny('display becomes admin', clientSet(clientRef(disp, 'userRoles/disp1'), { role: 'admin' }));
  await deny('display becomes client', clientSet(clientRef(disp, 'userRoles/disp1'), { role: 'client' }));
  await deny('display moves to another till', clientSet(clientRef(disp, 'userRoles/disp1/displayId'), 'masaya_caja1'));
  await deny('client makes itself a display', clientSet(clientRef(c1, 'userRoles/c1'), { role: 'gold_display', displayId: 'granada_caja3' }));
  await deny('service reads invoices', clientGet(clientRef(svc, 'goldInvoices')));
  await deny('service writes invoices', clientSet(clientRef(svc, 'goldInvoices/granada_1_9/status'), 'claimable'));
  await allow('client still reads its own reward account', clientGet(clientRef(c1, 'storeRewardAccounts/c1')));
  // Pending invoice points: each customer reads only their own list.
  await allow('client reads its own pending invoices', clientGet(clientRef(c1, 'goldPendingInvoices/c1')));
  await deny('client reads another pending list', clientGet(clientRef(c1, 'goldPendingInvoices/c2')));
  await deny('client lists all pending invoices', clientGet(clientRef(c1, 'goldPendingInvoices')));
  await deny('client writes its own pending invoices', clientSet(clientRef(c1, 'goldPendingInvoices/c1/x'), { points: 10 }));
  await deny('display reads pending invoices', clientGet(clientRef(disp, 'goldPendingInvoices/disp1')));
  await deny('service writes pending invoices', clientSet(clientRef(svc, 'goldPendingInvoices/c1/x'), { points: 10 }));
  console.log(`OK gold rules: ${checks} checks so far`);
} finally {
  await Promise.all(clientApps.map((app) => deleteClientApp(app)));
}

// ---------------------------------------------------------------------------
// 3. The gold-invoice function and the ledger
// ---------------------------------------------------------------------------
const sample = await createInvoice();

await expectStatus(call({}, { method: 'OPTIONS' }), 204, '', 'preflight');
await expectStatus(call({}, { method: 'GET' }), 405, '', 'GET refused');
await expectStatus(call({ action: 'other' }), 400, 'INVALID_ACTION', 'unknown action');
await expectStatus(call(null, { rawBody: '{bad' }), 400, 'INVALID_BODY', 'bad JSON');
await expectStatus(call(null, { rawBody: JSON.stringify({ action: 'preview', token: 'x'.repeat(2000) }) }), 413, 'TOO_LARGE', 'oversized body');
await expectStatus(call({ action: 'claim', token: sample.token }), 401, 'SESSION_REQUIRED', 'claim without session');
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'forged' }), 401, 'SESSION_REQUIRED', 'claim with an invalid session');

// Off by default.
let body = await expectStatus(call({ action: 'preview', token: sample.token }), 503, 'PROGRAM_DISABLED', 'preview while off');
eq(body.error, 'Programa no disponible.', 'disabled message');
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'c1' }), 503, 'PROGRAM_DISABLED', 'claim while off');
eq(await value(`goldInvoices/${sample.invoiceId}/openedAt`), null, 'nothing marked while off');

// status: public, says only whether the program is on.
body = await expectStatus(call({ action: 'status' }), 200, '', 'status while off');
eq(body, { enabled: false, qrValidityHours: 24 }, 'status while off: only the switch and the QR validity');
body = await expectStatus(call({ action: 'status', token: sample.token }), 200, '', 'status ignores a token');
eq(Object.keys(body).sort(), ['enabled', 'qrValidityHours'], 'status never returns invoice data');
eq(await value(`goldInvoices/${sample.invoiceId}/openedAt`), null, 'status does not touch invoices');

await setSettings({ enabled: true, activationAt: Date.UTC(2027, 0, 1, 6), scope: { granada: { 3: true } } });
body = await expectStatus(call({ action: 'status' }, { uid: 'c1' }), 200, '', 'status with a session');
eq(body, { enabled: true, qrValidityHours: 24 }, 'status while on');
await setSettings({ qrValidityHours: 12 });
eq((await call({ action: 'status' })).body.qrValidityHours, 12, 'status follows the QR validity');
await setSettings({ qrValidityHours: 24 });

// Preview.
const unknown = mintGoldToken().token;
const unknownBody = await expectStatus(call({ action: 'preview', token: unknown }), 404, 'INVALID_QR', 'unknown token');
const malformedBody = await expectStatus(call({ action: 'preview', token: 'abc' }), 404, 'INVALID_QR', 'malformed token');
eq(unknownBody, malformedBody, 'one generic answer for unknown and malformed tokens');
const before = await value(`goldInvoices/${sample.invoiceId}`);
body = await expectStatus(call({ action: 'preview', token: sample.token }), 200, '', 'preview');
eq(
  Object.keys(body).sort(),
  ['bearer', 'branchId', 'eligibleAmount', 'expiresAt', 'message', 'points', 'reference', 'sicarDate', 'status', 'tillId'],
  'preview fields: no customer data'
);
eq([body.status, body.points, body.eligibleAmount, body.bearer, body.expiresAt], ['claimable', 53, 530, true, before.generatedAt + DAY], 'preview values');
const opened = await value(`goldInvoices/${sample.invoiceId}`);
ok(opened.openedAt > 0, 'preview marks openedAt');
const { openedAt, ...openedRest } = opened;
eq(openedRest, before, 'preview changes nothing else');
await expectStatus(call({ action: 'preview', token: sample.token }), 200, '', 'second preview');
eq(await value(`goldInvoices/${sample.invoiceId}/openedAt`), openedAt, 'openedAt kept from the first preview');
eq(await value(`storeRewardAccounts`), null, 'preview credits nothing');

await db.ref('goldInvoiceLimits').update({ 'preview/1/oldhash': 4, 'claims/2020-01-01/c1': 3 });
await setSettings({ previewLimitPerHour: 3 });
for (let index = 0; index < 3; index += 1) {
  await expectStatus(call({ action: 'preview', token: sample.token }, { ip: '203.0.113.9' }), 200, '', `preview ${index + 1} of 3`);
}
await expectStatus(call({ action: 'preview', token: sample.token }, { ip: '203.0.113.9' }), 429, 'PREVIEW_LIMIT', 'preview limit per IP');
await expectStatus(call({ action: 'preview', token: unknown }, { ip: '203.0.113.9' }), 429, 'PREVIEW_LIMIT', 'limit applies to guesses too');
await expectStatus(call({ action: 'preview', token: sample.token }, { ip: '203.0.113.10' }), 200, '', 'another IP is not limited');
const limitsJson = JSON.stringify(await value('goldInvoiceLimits'));
ok(!limitsJson.includes('203.0.113') && !limitsJson.includes('198.51.100'), 'IP addresses stored only as hashes');
eq(await value('goldInvoiceLimits/preview/1'), null, 'old preview counters are pruned');
await setSettings({ previewLimitPerHour: 30 });

// Statuses that cannot be claimed.
const expired = await createInvoice({ generatedAt: Date.now() - DAY - 1000 });
body = await expectStatus(call({ action: 'claim', token: expired.token }, { uid: 'c1' }), 410, 'EXPIRED', 'expired QR');
eq(body.error, 'Este QR venció (vale 24 horas).', 'expired message');
eq((await call({ action: 'preview', token: expired.token })).body.status, 'expired', 'preview shows expired');
const voidedBefore = await createInvoice({ status: 'voided' });
await expectStatus(call({ action: 'claim', token: voidedBefore.token }, { uid: 'c1' }), 410, 'VOIDED', 'voided invoice');
const linked = await createInvoice({ status: 'linked_online', extra: { orderKey: '2027-01-05-001' } });
body = await expectStatus(call({ action: 'claim', token: linked.token }, { uid: 'c1' }), 409, 'LINKED_ONLINE', 'online-linked invoice');
eq(body.error, 'Este pedido ya sumó sus puntos.', 'online-linked message');
eq((await call({ action: 'preview', token: linked.token })).body.message, 'Este pedido ya sumó sus puntos.', 'online-linked preview');
const otherTill = await createInvoice({ tillId: '1' });
await expectStatus(call({ action: 'claim', token: otherTill.token }, { uid: 'c1' }), 409, 'OUT_OF_SCOPE', 'till outside the pilot');
const tiny = await createInvoice({ eligibleAmount: 9.99 });
await expectStatus(call({ action: 'claim', token: tiny.token }, { uid: 'c1' }), 409, 'NO_POINTS', 'below one point');
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'nostore' }), 403, 'STORE_ACCOUNT_REQUIRED', 'store account required');
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'admin1' }), 403, 'STORE_ACCOUNT_REQUIRED', 'staff accounts cannot claim');
await expectStatus(call({ action: 'claim', token: unknown }, { uid: 'c1' }), 404, 'INVALID_QR', 'claim with an unknown token');

await db.ref('goldConnectorState/granada/lastStatusCheckAt').set(Date.now() - 11 * 60 * 1000);
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'c1' }), 503, 'CONNECTOR_STALE', 'connector not checking annulments');
await db.ref('goldConnectorState/granada/lastStatusCheckAt').set(Date.now() + DAY);
eq(await value(`goldEarnRegistry/inv_${sample.invoiceId}`), null, 'refusals leave no registry entry');

// Wrong customer, then review after five attempts.
const named = await createInvoice({ sicarCustomer: { code: 'TV-0001M-K3PX', isGeneric: false } });
for (let attempt = 1; attempt <= 5; attempt += 1) {
  body = await expectStatus(call({ action: 'claim', token: named.token }, { uid: 'c2' }), 403, 'WRONG_CUSTOMER', `wrong customer ${attempt}`);
}
eq(body.error, 'Esta factura está a nombre de otro cliente.', 'wrong customer message');
eq(await value(`goldInvoices/${named.invoiceId}/status`), 'review', 'five failed attempts send the invoice to review');
await expectStatus(call({ action: 'claim', token: named.token }, { uid: 'c1' }), 409, 'IN_REVIEW', 'owner waits for the review');
const namedLower = await createInvoice({ sicarCustomer: { code: 'tv-0001m-k3px', isGeneric: false } });
body = await expectStatus(call({ action: 'claim', token: namedLower.token }, { uid: 'c1' }), 200, '', 'named invoice claimed by its customer');
eq([body.points, body.balance, body.sicarCustomerUpdate], [53, 53, 'not_needed'], 'named invoice: no SICAR change needed');

// Bearer invoice: first signed-in claim wins; repeated claims are one movement.
body = await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'c1' }), 200, '', 'bearer claim');
eq([body.status, body.points, body.balance, body.sicarCustomerUpdate, body.resumed], ['claimed', 53, 106, 'pending', false], 'bearer claim result');
const claimedInvoice = await value(`goldInvoices/${sample.invoiceId}`);
eq([claimedInvoice.status, claimedInvoice.claim.uid, claimedInvoice.claim.sicarCustomerUpdate], ['claimed', 'c1', 'pending'], 'invoice closed with the SICAR update recorded as intent');
const earned = await value(`storeRewardTransactions/c1/earned_inv_${sample.invoiceId}`);
eq([earned.type, earned.signedPoints, earned.balanceBefore, earned.balanceAfter, earned.source, earned.formulaVersion], ['earned', 53, 53, 106, 'gold_invoice', 2], 'earned movement');
eq(await value(`goldEarnRegistry/inv_${sample.invoiceId}/state`), 'claimed', 'registry closed');
body = await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'c1' }), 200, '', 'same customer again');
eq([body.balance, body.resumed], [106, true], 'second claim adds nothing');
await expectStatus(call({ action: 'claim', token: sample.token }, { uid: 'c2' }), 409, 'ALREADY_CLAIMED', 'another customer after the claim');
eq((await call({ action: 'preview', token: sample.token })).body.status, 'claimed', 'preview after the claim');

// The till display: the claim marks its ticket in the same write.
{
  const shown = await createInvoice({ extra: { displayId: 'granada_caja3' } });
  const ticketPath = `goldDisplays/granada_caja3/tickets/${shown.invoiceId}`;
  await db.ref(ticketPath).set({ ref: 'A-shown', soldAt: 1, eligibleAmount: 530, points: 53, status: 'available', token: shown.token, generatedAt: 1, expiresAt: 2 });
  await expectStatus(call({ action: 'claim', token: shown.token }, { uid: 'c1' }), 200, '', 'claim of a ticket on the till display');
  const ticket = await value(ticketPath);
  eq([ticket.status, ticket.token, ticket.points, ticket.ref], ['claimed', undefined, 53, 'A-shown'], 'the display ticket turns claimed and loses its token');
  eq(ticket.claimedAt, await value(`goldInvoices/${shown.invoiceId}/claim/claimedAt`), 'the display shows the claim time of the invoice');
  const unlisted = await createInvoice({ extra: { displayId: 'granada_caja3' } });
  await expectStatus(call({ action: 'claim', token: unlisted.token }, { uid: 'c1' }), 200, '', 'claim of an invoice the display does not list');
  eq(await value(`goldDisplays/granada_caja3/tickets/${unlisted.invoiceId}`), null, 'no ticket is created on the display');
  eq(await value('goldDisplays/granada_caja3/branchId'), 'granada', 'the rest of the display node is untouched');
}

// Ten simultaneous claims of one QR by the same customer.
const burst = await createInvoice();
const burstResults = await Promise.all(Array.from({ length: 10 }, () => call({ action: 'claim', token: burst.token }, { uid: 'c3' })));
ok(burstResults.every((response) => response.status === 200), `10 simultaneous claims answer 200: ${burstResults.map((r) => r.status)}`);
eq(await balance('c3'), 53, 'credited once');
eq(Object.keys((await value('storeRewardTransactions/c3')) || {}).length, 1, 'one movement');
eq(await value(`goldInvoiceLimits/claims/${managuaDayKey(Date.now())}/c3`), 1, 'one daily slot used');
eq(await value('goldInvoiceLimits/claims/2020-01-01'), null, 'old daily counters are pruned');

// Two accounts at once on one bearer QR.
const race = await createInvoice();
const raceResults = await Promise.all(
  Array.from({ length: 10 }, (_, index) => call({ action: 'claim', token: race.token }, { uid: index % 2 ? 'c4' : 'c5' }))
);
const raceWinner = await value(`goldEarnRegistry/inv_${race.invoiceId}/uid`);
const raceLoser = raceWinner === 'c4' ? 'c5' : 'c4';
ok(['c4', 'c5'].includes(raceWinner), 'one winner');
raceResults.forEach((response, index) => {
  const uid = index % 2 ? 'c4' : 'c5';
  assert.equal(response.status, uid === raceWinner ? 200 : 409, JSON.stringify(response.body));
  if (uid !== raceWinner) assert.equal(response.body.code, 'ALREADY_CLAIMED');
});
checks += 1; // the winner's five calls succeed, the loser's five are refused
eq([await balance(raceWinner), await balance(raceLoser)], [53, 0], 'only the winner is credited');
eq(raceResults.filter((response) => response.status === 409).length, 5, 'the loser gets five refusals');

// An attempt that this process has not had confirmed yet decides nothing.
// A second Admin app keeps the whole database in its cache and goes offline:
// c12's attempt stays pending there while c13 wins through another instance.
{
  const settle = (promise) => promise.then((result) => ({ result }), (error) => ({ error }));
  const target = await createInvoice();
  const pendingApp = initializeApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }, 'pending-claims');
  const pendingDb = getDatabase(pendingApp);
  const listener = pendingDb.ref().on('value', () => {});
  await pendingDb.ref().once('value');
  pendingDb.goOffline();
  const pendingLoser = settle(claimGoldInvoice(pendingDb, { uid: 'c12', token: target.token }));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const pendingWinner = settle(claimGoldInvoice(pendingDb, { uid: 'c13', token: target.token }));
  await new Promise((resolve) => setTimeout(resolve, 300));
  eq((await claimGoldInvoice(db, { uid: 'c13', token: target.token })).status, 'claimed', 'c13 wins on the server');
  pendingDb.goOnline();
  const [loser, winner] = await Promise.all([pendingLoser, pendingWinner]);
  eq(loser.error?.code, 'ALREADY_CLAIMED', 'the pending attempt of c12 is refused once the server answers');
  eq([winner.error?.code, winner.result?.status, winner.result?.resumed], [undefined, 'claimed', true], 'c13 is not refused because of c12 pending');
  eq([await balance('c13'), await balance('c12')], [53, 0], 'credited once, to the server owner');
  pendingDb.ref().off('value', listener);
  await deleteApp(pendingApp);
}

// A cut at each step: the same customer's retry, or the repair, finishes it.
const cut = (step) => ({ [step]: async () => { throw new Error(`cut ${step}`); } });
for (const [step, uid] of [['afterRegistry', 'c6'], ['afterCredit', 'c7'], ['afterTransaction', 'c8']]) {
  const target = await createInvoice();
  await assert.rejects(claimGoldInvoice(db, { uid, token: target.token, hooks: cut(step) }), new RegExp(`cut ${step}`));
  eq(await value(`goldEarnRegistry/inv_${target.invoiceId}/state`), 'claiming', `${step}: registry left claiming`);
  eq(await balance(uid), step === 'afterRegistry' ? 0 : 53, `${step}: credit state after the cut`);
  await expectStatus(call({ action: 'claim', token: target.token }, { uid: 'c2' }), 409, 'ALREADY_CLAIMED', `${step}: another customer cannot take it`);
  body = await expectStatus(call({ action: 'claim', token: target.token }, { uid }), 200, '', `${step}: retry`);
  eq([body.balance, body.resumed, await value(`goldInvoices/${target.invoiceId}/status`)], [53, true, 'claimed'], `${step}: finished once`);
  eq(Object.keys((await value(`storeRewardTransactions/${uid}`)) || {}), [`earned_inv_${target.invoiceId}`], `${step}: one movement`);
}
const abandoned = await createInvoice();
await assert.rejects(claimGoldInvoice(db, { uid: 'c9', token: abandoned.token, hooks: cut('afterCredit') }), /cut afterCredit/);
eq(await repairStaleGoldClaims(db, { now: Date.now() }), [], 'recent claims are left to the customer');
const repaired = await repairStaleGoldClaims(db, { now: Date.now() + 10 * 60 * 1000 });
eq(repaired.map((entry) => [entry.invoiceId, entry.status, entry.points]), [[abandoned.invoiceId, 'claimed', 53]], 'repair finishes an abandoned claim');
eq(await balance('c9'), 53, 'repair does not credit twice');

// Daily limit per account.
const limitA = await createInvoice();
const limitB = await createInvoice();
await expectStatus(call({ action: 'claim', token: limitA.token }, { uid: 'c2' }), 200, '', 'c2 first claim of the day');
await setSettings({ maxClaimsPerAccountPerDay: 1 });
body = await expectStatus(call({ action: 'claim', token: limitB.token }, { uid: 'c2' }), 429, 'DAILY_LIMIT', 'daily limit');
eq(await value(`goldEarnRegistry/inv_${limitB.invoiceId}`), null, 'the invoice is given back');
await expectStatus(call({ action: 'claim', token: limitB.token }, { uid: 'c4' }), 200, '', 'another customer can still claim it');
await setSettings({ maxClaimsPerAccountPerDay: 10 });

// Annulment after the points were spent: the balance goes negative.
const spent = await createInvoice();
await expectStatus(call({ action: 'claim', token: spent.token }, { uid: 'c5' }), 200, '', 'c5 claims');
await db.ref('storeRewardAccounts/c5').update({ pointsBalance: 10, holds: { r1: { points: 43, rewardId: 'torta' } }, pendingReservationId: 'r1' });
let result = await voidGoldInvoice(db, { invoiceId: spent.invoiceId });
eq([result.status, result.uid, result.adjustments.map((entry) => entry.deduction)], ['voided', 'c5', [53]], 'annulment takes back everything held');
const afterVoid = await value('storeRewardAccounts/c5');
eq([afterVoid.pointsBalance, afterVoid.holds, afterVoid.pendingReservationId], [-43, { r1: { points: 43, rewardId: 'torta' } }, 'r1'], 'negative balance, hold untouched');
ok(afterVoid.earnedOrderPoints[`inv_${spent.invoiceId}`].points === 53, 'original credit kept');
const reversed = await value(`storeRewardTransactions/c5/reversed_inv_${spent.invoiceId}`);
eq([reversed.type, reversed.signedPoints, reversed.balanceBefore, reversed.balanceAfter], ['reversed', -53, 10, -43], 'reversal movement');
ok(await value(`storeRewardTransactions/c5/earned_inv_${spent.invoiceId}`), 'earned movement kept');
result = await voidGoldInvoice(db, { invoiceId: spent.invoiceId });
eq([result.adjustments.length, await balance('c5')], [0, -43], 'a second annulment changes nothing');
await expectStatus(call({ action: 'claim', token: spent.token }, { uid: 'c5' }), 410, 'VOIDED', 'a voided QR cannot be claimed again');
const makeUp = await createInvoice();
body = await expectStatus(call({ action: 'claim', token: makeUp.token }, { uid: 'c5' }), 200, '', 'next purchase');
eq(body.balance, 10, 'new points make up the negative balance');

// The same partial return applied twice is deducted once.
const returned = await createInvoice();
await expectStatus(call({ action: 'claim', token: returned.token }, { uid: 'c6' }), 200, '', 'c6 claims 53');
result = await applyGoldInvoiceReturn(db, { invoiceId: returned.invoiceId, docId: 'DEV-77', eligibleAmount: 120 });
eq([result.alreadyRegistered, result.remainingEligibleAmount, result.adjustments.map((entry) => entry.deduction), await balance('c6')], [false, 410, [12], 94], 'return 120: deduct 12');
result = await applyGoldInvoiceReturn(db, { invoiceId: returned.invoiceId, docId: 'DEV-77', eligibleAmount: 120 });
eq([result.alreadyRegistered, result.adjustments.length, await balance('c6')], [true, 0, 94], 'same return document again: no change');
result = await applyGoldInvoiceReturn(db, { invoiceId: returned.invoiceId, docId: 'DEV-78', eligibleAmount: 100 });
eq([result.adjustments.map((entry) => entry.deduction), await balance('c6')], [[10], 84], 'second document: deduct 10');
result = await voidGoldInvoice(db, { invoiceId: returned.invoiceId });
eq([result.adjustments.map((entry) => entry.deduction), await balance('c6')], [[31], 53], 'annulment after returns takes what is left');
const c6Movements = await value('storeRewardTransactions/c6');
eq(
  [`adj_inv_${returned.invoiceId}_DEV-77`, `adj_inv_${returned.invoiceId}_DEV-78`, `reversed_inv_${returned.invoiceId}`].map((key) => c6Movements[key]?.signedPoints),
  [-12, -10, -31],
  'one movement per document'
);
await assert.rejects(applyGoldInvoiceReturn(db, { invoiceId: returned.invoiceId, docId: 'bad/doc', eligibleAmount: 1 }), /inválido/);
checks += 1;

// Returns before the claim.
const partialFirst = await createInvoice();
await applyGoldInvoiceReturn(db, { invoiceId: partialFirst.invoiceId, docId: 'D1', eligibleAmount: 120 });
eq((await call({ action: 'preview', token: partialFirst.token })).body.points, 41, 'the QR only gives what is left');
body = await expectStatus(call({ action: 'claim', token: partialFirst.token }, { uid: 'c7' }), 200, '', 'claim after a partial return');
eq(body.points, 41, 'credited 41');
const fullFirst = await createInvoice();
result = await applyGoldInvoiceReturn(db, { invoiceId: fullFirst.invoiceId, docId: 'D1', eligibleAmount: 530 });
eq(result.status, 'returned', 'a full return ends the QR');
await expectStatus(call({ action: 'claim', token: fullFirst.token }, { uid: 'c7' }), 410, 'RETURNED', 'fully returned');

// Annulments and returns that race an in-flight claim.
const voidMid = await createInvoice();
await assert.rejects(
  claimGoldInvoice(db, { uid: 'c8', token: voidMid.token, hooks: { afterRegistry: () => voidGoldInvoice(db, { invoiceId: voidMid.invoiceId }) } }),
  (error) => error.code === 'VOIDED'
);
checks += 1;
eq(await balance('c8'), 53, 'annulled before the credit: nothing credited');
const voidAfterCredit = await createInvoice();
await assert.rejects(
  claimGoldInvoice(db, { uid: 'c8', token: voidAfterCredit.token, hooks: { afterCredit: () => voidGoldInvoice(db, { invoiceId: voidAfterCredit.invoiceId }) } }),
  (error) => error.code === 'VOIDED'
);
checks += 1;
eq(await balance('c8'), 53, 'annulled after the credit: taken back');
const returnMid = await createInvoice();
result = await claimGoldInvoice(db, {
  uid: 'c9',
  token: returnMid.token,
  hooks: { afterCredit: () => applyGoldInvoiceReturn(db, { invoiceId: returnMid.invoiceId, docId: 'D9', eligibleAmount: 120 }) },
});
eq([result.status, result.points, await balance('c9')], ['claimed', 53, 53 + 41], 'return during the claim: 53 credited, 12 deducted');

// Tokens exist only as hashes.
const stored = JSON.stringify({ invoices: await value('goldInvoices'), tokens: await value('goldInvoiceTokens'), registry: await value('goldEarnRegistry') });
ok([sample, burst, race, spent, returned].every(({ token }) => !stored.includes(token)), 'no full token stored in Firebase');

// ---------------------------------------------------------------------------
// 4. Negative balances in the existing reward code
// ---------------------------------------------------------------------------
const { applyStoreRewardEarnedPoints, adjustStoreRewardPoints, normalizeStoreRewardAccount, reverseStoreRewardEarnedPoints } =
  await import('../src/services/storeRewards.js');
eq(normalizeStoreRewardAccount({ pointsBalance: -43 }).pointsBalance, -43, 'normalizer keeps a negative balance');
eq(normalizeStoreRewardAccount({ pointsBalance: 'x' }).pointsBalance, 0, 'normalizer still cleans bad values');
const integratorApp = initializeClientApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }, 'integrator');
try {
  await db.ref('userRoles/integrator').set({ role: 'admin' });
  const integrator = getClientDatabase(integratorApp);
  connectDatabaseEmulator(integrator, HOST, PORT, { mockUserToken: { sub: 'integrator', user_id: 'integrator' } });
  await db.ref('storeRewardAccounts/c10').set({ customerId: 'c10', pointsBalance: -43, lifetimePointsEarned: 53, earnedOrderPoints: { '2027-01-04-001': { points: 20, awardedAt: 1 } } });
  await applyStoreRewardEarnedPoints({ userKey: 'c10', orderKey: '2027-01-05-001', points: 30, databaseInstance: integrator });
  eq(await balance('c10'), -13, 'an online order reduces the negative balance');
  await reverseStoreRewardEarnedPoints({ userKey: 'c10', orderKey: '2027-01-04-001', databaseInstance: integrator });
  eq(await balance('c10'), -13, 'an online annulment never erases a negative balance');
  await assert.rejects(adjustStoreRewardPoints({ userKey: 'c10', pointsDelta: -5, note: 'x', databaseInstance: integrator }), /negativo/);
  checks += 1;
  await adjustStoreRewardPoints({ userKey: 'c10', pointsDelta: 20, note: 'x', databaseInstance: integrator });
  eq(await balance('c10'), 7, 'a manual addition can lift a negative balance');
  await db.ref('storeRewardAccounts/c11').set({ customerId: 'c11', pointsBalance: 30, earnedOrderPoints: { o: { points: 50, awardedAt: 1 } } });
  await reverseStoreRewardEarnedPoints({ userKey: 'c11', orderKey: 'o', databaseInstance: integrator });
  eq(await balance('c11'), 0, 'online annulment on a positive balance: unchanged rule (stops at 0)');
} finally {
  await deleteClientApp(integratorApp);
}

console.log(`OK gold invoice: ${checks} checks. No production data read or written.`);
process.exit(0);
