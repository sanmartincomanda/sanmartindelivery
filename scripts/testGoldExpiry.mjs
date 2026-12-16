// Miembro Gold points expiry (decision 9) on the database emulator, with a
// fake clock: warning, first deduction, monthly deductions, stop at 0, holds
// untouched, idempotent re-runs, activation baseline, online / QR / manual
// earnings resetting the clock, switching expiry off and on, a settings
// change, recovery after a cut run, and that only due accounts are read.
//
//   firebase emulators:exec --only database --project demo-gold-expiry \
//     --config firebase.gold-online-test.json "npm run -s test:gold-expiry"
//
// Emulator data only: never point it at production.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from 'firebase/app';
import {
  connectDatabaseEmulator,
  getDatabase as getClientDatabase,
  onValue as clientOnValue,
  ref as clientRef,
} from 'firebase/database';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import {
  addMonthsManagua,
  calculateGoldInvoicePoints,
  computeExpirySchedule,
  planGoldExpiry,
} from '../src/services/goldInvoiceCore.js';
import { adjustStoreRewardPoints, applyStoreRewardEarnedPoints } from '../src/services/storeRewards.js';

const NAMESPACE = 'demo-gold-expiry';
const HOST = '127.0.0.1';
const PORT = 19400;
const BASE = `http://${HOST}:${PORT}`;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let checks = 0;
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
  if (process.env.GOLD_TEST_TRACE) console.log('ok', message);
};
const ok = (value, message) => eq(Boolean(value), true, message);

// 1 Jan 2026, 00:00 in Managua. Every date below is in Managua (UTC-6).
const ACT = Date.UTC(2026, 0, 1, 6);
const at = (month, day, hour = 12) => Date.UTC(2026, month - 1, day, hour);
const due = (period, anchor = ACT) => addMonthsManagua(anchor, 3 + period - 1);
const warn = (period, anchor = ACT, days = 7) => due(period, anchor) - days * DAY;

// ---------------------------------------------------------------------------
// 1. Pure schedule
// ---------------------------------------------------------------------------
{
  eq([due(1), due(2), due(3)], [Date.UTC(2026, 3, 1, 6), Date.UTC(2026, 4, 1, 6), Date.UTC(2026, 5, 1, 6)], 'periods fall on the 1st, 00:00 Managua');
  eq(addMonthsManagua(Date.UTC(2026, 0, 31, 18), 1), Date.UTC(2026, 1, 28, 18), '31 Jan + 1 month = 28 Feb');
  const settings = { inactivityMonths: 3, monthlyPoints: 100, warningDays: 7 };
  const old = { pointsBalance: 250, earnedOrderPoints: { x: { points: 250, awardedAt: Date.UTC(2025, 9, 1) } } };
  eq(computeExpirySchedule({ now: at(3, 31), account: old, activationAt: ACT, settings }).anchorAt, ACT, 'an earning before the activation counts from the activation');
  eq(computeExpirySchedule({ now: at(3, 31), account: old, activationAt: 0, settings }).anchorAt, Date.UTC(2025, 9, 1), 'without the activation the earning is the anchor (job is off then)');
  const late = computeExpirySchedule({ now: at(8, 2), account: old, activationAt: ACT, settings });
  eq([late.deductions.map((entry) => entry.points), late.balanceAfter], [[100, 100, 50, 0, 0], 0], 'stops at 0; later months are consumed with nothing to take');
  const paused = computeExpirySchedule({ now: at(6, 10), account: old, activationAt: ACT, settings, notBefore: at(6, 10) });
  eq([paused.pointsToExpire, paused.nextState.appliedPeriods], [0, 3], 'months that passed while expiry was off take nothing');
  const reversed = { pointsBalance: 0, earnedOrderPoints: { y: { points: 40, deducted: 40, awardedAt: at(3, 1) } } };
  eq(computeExpirySchedule({ now: at(3, 2), account: reversed, activationAt: ACT, settings }).anchorAt, ACT, 'an earning taken back in full does not reset the clock');
  const negative = planGoldExpiry({ account: { pointsBalance: -68 }, now: at(5, 2), activationAt: ACT, settings });
  eq([negative.account.pointsBalance, negative.applied, negative.nextCheckAt], [-68, [], 0], 'a negative balance is left as it is and leaves the index');
}
console.log(`OK gold expiry schedule: ${checks} checks`);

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
const ownerPut = async (path, body) => {
  const response = await fetch(`${BASE}/${path}.json?ns=${NAMESPACE}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, await response.text());
};
await ownerPut('.settings/rules', JSON.parse(await readFile('firebase.database.rules.json', 'utf8')));

const adminApp = initializeApp({ projectId: NAMESPACE, databaseURL: DATABASE_URL }, 'gold-expiry-admin');
const db = getDatabase(adminApp);
const { runGoldExpiry, expireAccount } = await import('../netlify/functions/_shared/goldExpiry.mjs');
const { claimGoldInvoice, mintGoldToken } = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');
const { handler } = await import('../netlify/functions/gold-expiry.mjs');

const clientApps = [];
const clientDb = (uid) => {
  const app = initializeClientApp({ projectId: NAMESPACE, databaseURL: DATABASE_URL }, `expiry-${uid}-${clientApps.length}`);
  clientApps.push(app);
  const database = getClientDatabase(app);
  connectDatabaseEmulator(database, HOST, PORT, { mockUserToken: { sub: uid, user_id: uid } });
  return database;
};

const value = async (path) => (await db.ref(path).get()).val();
const accountOf = (uid) => value(`storeRewardAccounts/${uid}`);
const movementsOf = async (uid) =>
  Object.entries((await value(`storeRewardTransactions/${uid}`)) || {}).filter(([, entry]) => entry.type === 'expired');

const expirySettings = (overrides = {}) => ({ enabled: true, inactivityMonths: 3, monthlyPoints: 100, warningDays: 7, ...overrides });
const account = (uid, balance, extra = {}) => ({
  customerId: uid,
  pointsBalance: balance,
  lifetimePointsEarned: Math.max(0, balance),
  lifetimePointsRedeemed: 0,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});
const oldEarn = { 'pre-activation': { points: 300, awardedAt: Date.UTC(2025, 9, 1), deducted: 0 } };
const world = (accounts, { expiry = expirySettings(), extra = {} } = {}) => ({
  userRoles: {
    admin1: { role: 'admin' },
    h: { role: 'client' },
  },
  storeUsers: { h: { nombre: 'Cliente H', codigo: 'TV-0001X-TEST' } },
  storeRewardSettings: { enabled: true, amountPerPoint: 10, pointsPerAmount: 1 },
  goldInvoiceSettings: { enabled: true, activationAt: ACT, scope: { granada: { 3: true } }, expiry },
  storeRewardAccounts: accounts,
  ...extra,
});

try {
  // -------------------------------------------------------------------------
  // 2. Off: nothing is read beyond the settings and nothing is written
  // -------------------------------------------------------------------------
  {
    await db.ref().set(world({ a: account('a', 250, { earnedOrderPoints: oldEarn }) }, { expiry: expirySettings({ enabled: false }) }));
    eq((await runGoldExpiry(db, { now: at(6, 1) })).status, 'off', 'expiry switched off');
    await db.ref('goldInvoiceSettings').update({ activationAt: 0, expiry: expirySettings() });
    eq((await runGoldExpiry(db, { now: at(6, 1) })).status, 'off', 'no activation date: off');
    await db.ref('goldInvoiceSettings/activationAt').set(at(7, 1));
    eq((await runGoldExpiry(db, { now: at(6, 1) })).status, 'off', 'before the activation: off');
    eq([await value('goldExpiryJob'), (await accountOf('a')).goldExpiryCheckAt ?? null, (await accountOf('a')).pointsBalance], [null, null, 250], 'nothing written while off');
  }

  // -------------------------------------------------------------------------
  // 3. A season on the fake clock
  // -------------------------------------------------------------------------
  {
    const pAnchor = Date.UTC(2026, 1, 15, 18);
    await db.ref().set(world({
      a: account('a', 250, { earnedOrderPoints: oldEarn }), // earned before the activation
      b: account('b', 0, { holds: { h1: { rewardId: 'tbone', points: 100, requestedAt: 1 } }, pendingReservationId: 'h1' }),
      c: account('c', 150, { holds: { h2: { rewardId: 'ribeye', points: 200, requestedAt: 1 } }, pendingReservationId: 'h2' }),
      d: account('d', 0), // nothing to take: never read
      f: account('f', 300, { earnedOrderPoints: oldEarn }), // earns online later
      h: account('h', 200, { earnedOrderPoints: oldEarn }), // earns with a QR later
      p: account('p', 120, { earnedOrderPoints: { 'feb-order': { points: 120, awardedAt: pAnchor } } }),
      n: account('n', -68, { goldExpiryCheckAt: at(3, 19) }), // online annulment left it negative
      s: { goldExpiryCheckAt: at(3, 1) }, // stray field, not an account
    }));

    // Seed and first look, 20 Mar: nothing is due yet.
    const t1 = at(3, 20);
    let run = await runGoldExpiry(db, { now: t1 });
    let job = await value('goldExpiryJob');
    eq([run.status, run.due, run.processed, run.expiredPoints, run.seedDone], ['on', 8, 7, 0, true], '20 Mar: seeded accounts looked at, nothing taken');
    eq([job.enabledSince, job.seed.marked, job.seed.done, job.seed.key], [t1, 6, true, `${ACT}|3|100|7`], 'seed marked the accounts that hold points');
    let a = await accountOf('a');
    eq([a.goldExpiryCheckAt, a.goldExpiryState, a.goldExpiryNotice ?? null, a.pointsBalance], [warn(1), { anchorAt: ACT, appliedPeriods: 0 }, null, 250],
      'activation baseline: next look is the warning before 1 Apr');
    eq((await accountOf('b')).goldExpiryCheckAt, due(1), 'reserved points only: next look is the due date');
    eq((await accountOf('p')).goldExpiryCheckAt, warn(1, pAnchor), 'an earning after the activation is its own anchor');
    eq((await accountOf('d')).goldExpiryCheckAt ?? null, null, 'an account without points is never marked');
    const n = await accountOf('n');
    eq([n.pointsBalance, n.goldExpiryCheckAt ?? null], [-68, null], 'negative balance untouched and off the index');
    eq(await value('storeRewardAccounts/s'), null, 'a stray record leaves the index');

    run = await runGoldExpiry(db, { now: t1 });
    eq([run.due, run.processed], [0, 0], 'same moment again: no account is read');

    // Warning, 26 Mar.
    run = await runGoldExpiry(db, { now: at(3, 26) });
    eq([run.due, run.warned, run.expiredPoints], [4, 4, 0], '26 Mar: four warnings');
    a = await accountOf('a');
    eq([a.goldExpiryNotice, a.goldExpiryCheckAt, a.pointsBalance], [{ at: due(1), points: 100 }, due(1), 250], 'warning 7 days before: 100 points on 1 Apr');
    eq((await accountOf('c')).goldExpiryNotice, { at: due(1), points: 100 }, 'warning counts the available points only');
    eq((await accountOf('b')).goldExpiryNotice ?? null, null, 'no warning when only reserved points remain');

    // Online earning, 28 Mar.
    const adminClient = clientDb('admin1');
    const t3 = at(3, 28);
    await applyStoreRewardEarnedPoints({ userKey: 'f', orderKey: '2026-03-28-GR-0001', points: 30, databaseInstance: adminClient, now: t3 });
    let f = await accountOf('f');
    eq([f.pointsBalance, f.goldExpiryNotice ?? null, f.goldExpiryCheckAt], [330, null, t3], 'online earning clears the warning and puts the account back');

    // QR earning in store, 30 Mar.
    const t4 = at(3, 30);
    const { token, tokenHash } = mintGoldToken();
    await db.ref().update({
      'goldInvoices/granada_1_9001': {
        branchId: 'granada', instanceId: '1', tillId: '3', venId: '9001', reference: 'A-9001',
        sicarDate: '2026-03-30T05:00:00', detectedAt: t4 - HOUR, generatedAt: t4 - HOUR, status: 'claimable',
        eligibleAmount: 530, ...calculateGoldInvoicePoints(530, { amountPerPoint: 10, pointsPerAmount: 1 }),
        sicarCustomer: { code: '', isGeneric: true }, tokenHash,
      },
      [`goldInvoiceTokens/${tokenHash}`]: { invoiceId: 'granada_1_9001', createdAt: t4 - HOUR },
      'goldConnectorState/granada': { lastStatusCheckAt: t4, lastHeartbeatAt: t4 },
    });
    const claimed = await claimGoldInvoice(db, { uid: 'h', token, now: t4 });
    eq([claimed.status, claimed.balance], ['claimed', 253], 'QR claimed');
    let h = await accountOf('h');
    eq([h.goldExpiryNotice ?? null, h.goldExpiryCheckAt], [null, t4], 'QR earning clears the warning and puts the account back');

    run = await runGoldExpiry(db, { now: at(3, 30, 13) });
    eq([run.due, run.warned], [2, 0], 'the two that earned are looked at again');
    f = await accountOf('f');
    h = await accountOf('h');
    eq([f.goldExpiryState.anchorAt, f.goldExpiryCheckAt], [t3, warn(1, t3)], 'online earning moves the anchor');
    eq([h.goldExpiryState.anchorAt, h.goldExpiryCheckAt], [t4, warn(1, t4)], 'QR earning moves the anchor');

    // First deduction, 1 Apr.
    const t6 = due(1) + HOUR;
    run = await runGoldExpiry(db, { now: t6 });
    eq([run.due, run.movements, run.expiredPoints], [3, 2, 200], '1 Apr: a and c lose 100 each, b has only reserved points');
    a = await accountOf('a');
    eq([a.pointsBalance, a.goldExpiryNotice ?? null, a.goldExpiryCheckAt, a.goldExpiryState], [150, null, warn(2), { anchorAt: ACT, appliedPeriods: 1 }], 'a: 250 → 150');
    const [[movementKey, movement]] = await movementsOf('a');
    eq(movementKey, `exp_${ACT}_1`, 'movement keyed by anchor and month');
    eq(
      [movement.type, movement.status, movement.points, movement.signedPoints, movement.balanceBefore, movement.balanceAfter, movement.source, movement.period, movement.dueAt, movement.createdAt, movement.customerId],
      ['expired', 'applied', 100, -100, 250, 150, 'gold_expiry', 1, due(1), t6, 'a'],
      '"Vencimiento" movement'
    );
    ok(movement.note.startsWith('Vencimiento'), 'movement note');
    const b = await accountOf('b');
    eq([b.pointsBalance, b.holds, b.pendingReservationId, b.goldExpiryState, b.goldExpiryCheckAt], [0, { h1: { rewardId: 'tbone', points: 100, requestedAt: 1 } }, 'h1', { anchorAt: ACT, appliedPeriods: 1 }, due(2)],
      'reserved points untouched');
    eq((await accountOf('c')).pointsBalance, 50, 'c: 150 → 50, its reservation apart');
    eq([(await accountOf('f')).pointsBalance, (await accountOf('h')).pointsBalance], [330, 253], 'customers who earned keep their points');

    run = await runGoldExpiry(db, { now: t6 });
    eq([run.due, run.movements], [0, 0], 'same hour again: nothing read, nothing taken');
    const direct = await expireAccount(db, { uid: 'a', now: t6, settings: { activationAt: ACT, expiry: expirySettings() }, notBefore: t1 });
    eq([direct.expiredPoints, (await accountOf('a')).pointsBalance, (await movementsOf('a')).length], [0, 150, 1], 'even when read again the month is taken once');

    // Second month.
    run = await runGoldExpiry(db, { now: at(4, 25) });
    eq([(await accountOf('a')).goldExpiryNotice, (await accountOf('c')).goldExpiryNotice], [{ at: due(2), points: 100 }, { at: due(2), points: 50 }], 'warning says how much will go');
    run = await runGoldExpiry(db, { now: due(2) + HOUR });
    eq([run.due, run.expiredPoints], [3, 150], '1 May: a loses 100, c its last 50');
    const c = await accountOf('c');
    eq([c.pointsBalance, c.holds.h2.points, c.goldExpiryCheckAt, c.goldExpiryNotice ?? null], [0, 200, due(3), null], 'c stops at 0 and keeps its reservation');

    // b's reservation is released (storeRewards sets the check time): the
    // months that passed while the points were reserved are not taken.
    const t9 = at(5, 10);
    await db.ref('storeRewardAccounts/b').update({ pointsBalance: 100, holds: null, pendingReservationId: null, goldExpiryCheckAt: t9 });
    run = await runGoldExpiry(db, { now: t9 });
    eq([run.due, run.expiredPoints, (await accountOf('b')).goldExpiryCheckAt], [2, 0, warn(3)], 'released points wait for the next month');
    eq((await accountOf('p')).goldExpiryNotice, { at: due(1, pAnchor), points: 100 }, 'p is warned in the same run');

    run = await runGoldExpiry(db, { now: at(5, 15, 19) });
    eq([run.due, run.expiredPoints, (await accountOf('p')).pointsBalance], [1, 100, 20], 'p: its own anchor, 15 May');

    // Third month: a reaches 0 and leaves the index.
    run = await runGoldExpiry(db, { now: due(3) + HOUR });
    a = await accountOf('a');
    eq([a.pointsBalance, a.goldExpiryCheckAt ?? null, a.goldExpiryNotice ?? null], [0, null, null], 'a stops at 0 and leaves the index');
    eq((await movementsOf('a')).map(([, entry]) => entry.points), [100, 100, 50], 'a: three movements, 250 in all');
    eq([(await accountOf('b')).pointsBalance, (await accountOf('c')).goldExpiryState.appliedPeriods], [0, 3], 'b loses the released 100; c consumes the month');

    run = await runGoldExpiry(db, { now: due(4) + HOUR });
    eq(run.due, 4, '1 Jul: c (reserved), p, f and h due; a, b and d are not read');
    eq([(await accountOf('a')).pointsBalance, (await movementsOf('a')).length], [0, 3], 'nothing more for a');
    eq([(await accountOf('f')).pointsBalance, (await accountOf('h')).pointsBalance, (await accountOf('p')).pointsBalance], [230, 153, 0],
      'f and h: first month after their own earnings; p reaches 0');
  }

  // -------------------------------------------------------------------------
  // 4. A cut run is finished by the next one; a settings change re-seeds
  // -------------------------------------------------------------------------
  {
    const appliedAt = due(1) + HOUR;
    const entry = { points: 100, period: 1, dueAt: due(1), anchorAt: ACT, balanceBefore: 250, balanceAfter: 150, appliedAt };
    const cut = (uid) => account(uid, 150, {
      earnedOrderPoints: oldEarn,
      goldExpiryState: { anchorAt: ACT, appliedPeriods: 1, unrecorded: { [`exp_${ACT}_1`]: entry } },
      goldExpiryCheckAt: appliedAt,
    });
    await db.ref().set(world({ r: cut('r'), r2: cut('r2') }, {
      extra: { storeRewardTransactions: { r2: { [`exp_${ACT}_1`]: { type: 'expired', points: 100, signedPoints: -100, createdAt: appliedAt, marker: 'first' } } } },
    }));
    let run = await runGoldExpiry(db, { now: appliedAt + HOUR });
    eq([run.due, run.movements], [2, 2], 'the missing movements are written');
    eq([(await accountOf('r')).pointsBalance, (await accountOf('r2')).pointsBalance], [150, 150], 'nothing taken twice');
    const r = await accountOf('r');
    eq([r.pointsBalance, r.goldExpiryState, r.goldExpiryCheckAt], [150, { anchorAt: ACT, appliedPeriods: 1 }, warn(2)], 'the pending movement is written and the account rescheduled');
    const [[, written]] = await movementsOf('r');
    eq([written.balanceBefore, written.balanceAfter, written.createdAt], [250, 150, appliedAt], 'the movement keeps the original times');
    eq((await value(`storeRewardTransactions/r2/exp_${ACT}_1`)).marker, 'first', 'an existing movement is not rewritten');
    eq((await accountOf('r2')).goldExpiryState, { anchorAt: ACT, appliedPeriods: 1 }, 'and the pending mark is cleared');

    await db.ref('goldInvoiceSettings/expiry').update({ monthlyPoints: 50, warningDays: 14 });
    run = await runGoldExpiry(db, { now: appliedAt + 2 * HOUR });
    const job = await value('goldExpiryJob');
    eq([job.seed.key, job.seed.marked, run.due], [`${ACT}|3|50|14`, 2, 2], 'new settings: the accounts are marked again');
    eq((await accountOf('r')).goldExpiryCheckAt, warn(2, ACT, 14), 'next look follows the new warning days');
    run = await runGoldExpiry(db, { now: due(2) + HOUR });
    eq([run.expiredPoints, (await accountOf('r')).pointsBalance], [100, 100], 'and the new monthly points');
  }

  // -------------------------------------------------------------------------
  // 5. Switching expiry off and on again never takes the months in between
  // -------------------------------------------------------------------------
  {
    await db.ref().set(world({ k: account('k', 500, { earnedOrderPoints: oldEarn }) }));
    await runGoldExpiry(db, { now: at(3, 20) });
    eq((await accountOf('k')).goldExpiryCheckAt, warn(1), 'k marked');
    await db.ref('goldInvoiceSettings/expiry/enabled').set(false);
    eq((await runGoldExpiry(db, { now: at(3, 22) })).status, 'off', 'switched off');
    eq((await value('goldExpiryJob')).enabledSince ?? null, null, 'the job forgets when it was on');
    await db.ref('goldInvoiceSettings/expiry/enabled').set(true);
    const back = at(6, 10);
    const run = await runGoldExpiry(db, { now: back });
    const k = await accountOf('k');
    eq([run.due, run.expiredPoints, k.pointsBalance, k.goldExpiryState.appliedPeriods, k.goldExpiryCheckAt, (await value('goldExpiryJob')).enabledSince],
      [1, 0, 500, 3, warn(4), back], 'on again on 10 Jun: April to June are not taken');
    eq((await runGoldExpiry(db, { now: due(4) + HOUR })).expiredPoints, 100, 'the next month is');
  }

  // -------------------------------------------------------------------------
  // 6. A manual addition resets the clock; the scheduled handler itself
  //    (real clock, Admin SDK app of this test)
  // -------------------------------------------------------------------------
  {
    const realNow = Date.now();
    const lastDue = (() => {
      let period = 1;
      while (due(period + 1) <= realNow) period += 1;
      return period;
    })();
    const waiting = (uid) => account(uid, 500, {
      earnedOrderPoints: oldEarn,
      goldExpiryState: { anchorAt: ACT, appliedPeriods: lastDue },
      goldExpiryCheckAt: due(lastDue + 1),
    });
    await db.ref().set(world({ g: waiting('g'), g2: waiting('g2') }, {
      extra: { goldExpiryJob: { enabledSince: ACT, seed: { key: `${ACT}|3|100|7`, cursor: 'g2', done: true, marked: 2, startedAt: ACT } } },
    }));
    const adminClient = clientDb('admin1');
    const stop = clientOnValue(clientRef(adminClient, 'storeRewardAccounts/g'), () => {});
    await adjustStoreRewardPoints({ userKey: 'g', pointsDelta: 10, note: 'cortesía', databaseInstance: adminClient });
    stop();
    const manualAt = (await accountOf('g')).goldLastManualEarnAt;
    ok(manualAt >= realNow, 'manual addition recorded');

    process.env.FIREBASE_DATABASE_URL = DATABASE_URL;
    const response = await handler();
    const summary = JSON.parse(response.body);
    eq([response.statusCode, summary.status, summary.due, summary.expiredPoints], [200, 'on', 1, 0], 'scheduled handler: only the adjusted account is read');
    const g = await accountOf('g');
    eq([g.pointsBalance, g.goldExpiryState, g.goldExpiryCheckAt], [510, { anchorAt: manualAt, appliedPeriods: 0 }, warn(1, manualAt)], 'manual addition is an earning: new anchor');
    eq((await accountOf('g2')).goldExpiryCheckAt, due(lastDue + 1), 'the other account keeps waiting for its month');
    delete process.env.FIREBASE_DATABASE_URL;
  }

  console.log(`OK gold expiry: ${checks} checks`);
} finally {
  await Promise.all(clientApps.map((app) => deleteClientApp(app)));
  await deleteApp(adminApp);
}
process.exit(0);
