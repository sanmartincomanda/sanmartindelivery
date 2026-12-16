// Delivery Manager › Fidelización › Puntos por factura (admin only).
//
// Emulators only: production is never reached. The app is built against the
// local emulators (project demo-gold-admin) and every non-local request from
// the browser is aborted; the gold-invoice function runs in this process with
// the Admin SDK on the same emulator.
//
//   firebase emulators:exec --only auth,database --project demo-gold-admin \
//     --config firebase.gold-admin-test.json "npm run test:gold-admin"
//
// It builds the app wired to the emulators into tmp/qa-gold-admin unless
// --dist DIR points to such a build. GOLD_ADMIN_SHOTS=DIR saves screenshots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from 'firebase/app';
import {
  connectDatabaseEmulator,
  get as clientGet,
  getDatabase as getClientDatabase,
  orderByChild,
  query as clientQuery,
  ref as clientRef,
  update as clientUpdate,
  equalTo,
  limitToFirst,
} from 'firebase/database';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import {
  buildProgramSwitch,
  buildSettingsUpdate,
  canRecover,
  canResolve,
  connectorRows,
  countByStatus,
  dayKey,
  enableBlockers,
  enableConsequences,
  filterInvoiceRows,
  formatWhen,
  invoiceDayRange,
  invoiceDetail,
  invoiceRows,
  normalizeConnectorState,
  settingsToForm,
  validateReason,
  validateSettingsForm,
  validateTillEntry,
} from '../src/apps/manager/gold/goldAdminModel.js';
import { computeEligibleAmountV2 } from '../src/services/goldInvoiceCore.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(import.meta.dirname, '..');
const PROJECT = 'demo-gold-admin';
const AUTH_PORT = 19390;
const DATABASE_PORT = 19391;
const WEB_PORT = 5186;
const BASE = `http://127.0.0.1:${WEB_PORT}`;
const GOLD_ADMIN_API = 'https://admintv.sanmartinsr.com/.netlify/functions/gold-invoice';
const PASSWORD = 'qa-admin-local-2026';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let checks = 0;
const ok = (value, message) => {
  assert.ok(value, message);
  checks += 1;
};
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
};

// ---------------------------------------------------------------------------
// 1. Pure model (no emulator)
// ---------------------------------------------------------------------------
{
  const now = Date.parse('2027-01-05T10:00:00-06:00');
  eq(invoiceDayRange('today', now), {
    day: 'today', from: Date.parse('2027-01-05T00:00:00-06:00'), to: Date.parse('2027-01-06T00:00:00-06:00') - 1, key: '2027-01-05',
  }, 'today in Managua');
  eq(invoiceDayRange('yesterday', now).key, '2027-01-04', 'yesterday in Managua');
  // 23:30 in Managua is already the next day in UTC.
  eq(invoiceDayRange('today', Date.parse('2027-01-05T23:30:00-06:00')).key, '2027-01-05', 'late evening stays in its Managua day');
  eq(formatWhen(now - 2 * HOUR, now), '08:00', 'time today');
  eq(formatWhen(now - DAY, now), 'ayer 10:00', 'yesterday');
  eq(formatWhen(now - 3 * DAY, now), '02/01 10:00', 'older date');

  const defaults = settingsToForm(null);
  eq(defaults, {
    activationDate: '', scope: [], qrValidityHours: '24', maxClaimsPerAccountPerDay: '10', maxFailedAttemptsPerInvoice: '5',
    previewLimitPerHour: '30', maxConnectorStalenessMinutes: '10',
  }, 'empty node shows the defaults');
  ok(validateSettingsForm(defaults).valid, 'defaults are valid');
  for (const [value, valid] of [['0', false], ['73', false], ['1.5', false], ['abc', false], ['', false], [' 72 ', true], ['1', true]]) {
    eq(validateSettingsForm({ ...defaults, qrValidityHours: value }).valid, valid, `QR validity "${value}"`);
  }
  eq(validateSettingsForm({ ...defaults, maxClaimsPerAccountPerDay: '101' }).errors.maxClaimsPerAccountPerDay, 'Escribí un número entero entre 1 y 100.', 'claims limit message');
  ok(!validateSettingsForm({ ...defaults, maxFailedAttemptsPerInvoice: '21' }).valid, 'attempts max 20');
  ok(!validateSettingsForm({ ...defaults, previewLimitPerHour: '1001' }).valid, 'previews max 1000');
  ok(!validateSettingsForm({ ...defaults, maxConnectorStalenessMinutes: '121' }).valid, 'staleness max 120');
  ok(!validateSettingsForm({ ...defaults, activationDate: '2027-02-30' }).valid, 'impossible date');
  ok(!validateSettingsForm({ ...defaults, activationDate: '01/01/2027' }).valid, 'date format');
  eq(validateSettingsForm({ ...defaults, activationDate: '2027-01-01' }).values.activationAt, Date.parse('2027-01-01T00:00:00-06:00'), 'activation at Managua midnight');
  eq(
    validateSettingsForm({ ...defaults, scope: [{ branchId: 'granada', tillId: '3' }, { branchId: 'granada', tillId: '3' }] }).values.scope,
    [{ branchId: 'granada', tillId: '3' }],
    'duplicate tills collapse'
  );
  ok(validateTillEntry({ branchId: 'granada', tillId: '' }).error, 'till required');
  ok(validateTillEntry({ branchId: 'granada', tillId: 'Caja 3' }).error, 'no spaces in a till id');
  eq(validateTillEntry({ branchId: 'granada', tillId: ' A1 ' }).entry, { branchId: 'granada', tillId: 'a1' }, 'till id lower case');
  ok(validateTillEntry({ branchId: 'granada', tillId: '3' }, [{ branchId: 'granada', tillId: '3' }]).error.includes('ya está'), 'duplicate till');

  // Exactly the keys the admin rule validates (enabled only from the switch).
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.database.rules.json'), 'utf8')).rules.goldInvoiceSettings;
  const ruleKeys = Object.keys(rules).filter((key) => !key.startsWith('.') && !key.startsWith('$')).sort();
  const values = validateSettingsForm({ ...defaults, activationDate: '2027-01-01', scope: [{ branchId: 'granada', tillId: '3' }] }).values;
  const update = buildSettingsUpdate(values, null, { uid: 'u1', updatedAt: 123 });
  eq([...Object.keys(update), 'enabled'].sort(), ruleKeys, 'settings write covers the rule keys, nothing else');
  eq(Object.keys(rules.expiry).filter((key) => !key.startsWith('$')).sort(), Object.keys(update.expiry).sort(), 'expiry keys');
  eq(update.expiry.enabled, false, 'expiry stays off when it was off');
  const keptOn = buildSettingsUpdate(values, { expiry: { enabled: true, inactivityMonths: 3, monthlyPoints: 100, warningDays: 7 } }, { uid: 'u1', updatedAt: 123 });
  eq(keptOn.expiry.enabled, true, 'saving the form never turns expiry off');
  eq(update.scope, { granada: { 3: true } }, 'scope object');
  eq(update.formulaVersion, 2, 'formula version 2');
  eq(buildSettingsUpdate({ ...values, scope: [] }, null, { uid: 'u1', updatedAt: 1 }).scope, null, 'no tills removes scope');
  const keptAt = Date.parse('2027-01-01T08:00:00-06:00');
  eq(buildSettingsUpdate(values, { activationAt: keptAt }, { uid: 'u1', updatedAt: 1 }).activationAt, keptAt, 'same day keeps the stored moment');
  eq(buildProgramSwitch(true, { uid: 'u1', updatedAt: 5 }), { enabled: true, updatedAt: 5, updatedBy: 'u1' }, 'switch write');
  eq(enableBlockers(null).length, 2, 'off and empty: two blockers');
  eq(enableBlockers({ activationAt: keptAt, scope: { granada: { 3: true } } }), [], 'ready to enable');
  const consequences = enableConsequences({ activationAt: keptAt, scope: { granada: { 3: true } }, qrValidityHours: 24 }).join(' ');
  ok(consequences.includes('Granada · Caja 3') && consequences.includes('24 horas') && consequences.includes('1 de enero de 2027'), 'confirmation text');

  const connectors = connectorRows({
    granada: { mode: 'live', lastStatusCheckAt: now - MIN, lastHeartbeatAt: now, cursor: { venId: 48236 } },
    masaya: { mode: 'shadow', lastStatusCheckAt: now - 30 * MIN, cursor: 9120 },
    nindiri: {},
    'Bad Id': { mode: 'live' },
  }, { now, staleMinutes: 10 });
  eq(connectors.map((row) => [row.branchId, row.health, row.modeLabel, row.cursor]), [
    ['granada', 'ok', 'En vivo', '48236'],
    ['masaya', 'stale', 'Sombra', '9120'],
    ['nindiri', 'never', 'Sin dato', ''],
  ], 'connector rows');
  eq(normalizeConnectorState('granada', { lastStatusCheckAt: now - 11 * MIN }, { now, staleMinutes: 12 }).health, 'ok', 'staleness follows the setting');

  const token = 'Abcdefghijklmnopqrstu1';
  const hash = 'f'.repeat(64);
  const raw = {
    a: { branchId: 'granada', tillId: '3', reference: 'A-1', detectedAt: now - HOUR, generatedAt: now - HOUR, status: 'claimable', eligibleAmount: 530, points: 53, tokenHash: hash, token },
    b: { branchId: 'granada', tillId: '3', reference: 'A-2', detectedAt: now - 2 * HOUR, generatedAt: now - 25 * HOUR, status: 'claimable', points: 10, tokenHash: hash },
    c: { branchId: 'granada', tillId: '3', reference: 'A-3', detectedAt: now - 3 * HOUR, status: 'review', reviewReason: 'too_many_attempts' },
    d: { branchId: 'masaya', tillId: '1', reference: 'M-1', detectedAt: now - 4 * HOUR, status: 'claimed', sicarCustomer: { code: 'tv-0001a-qa01' } },
  };
  const rows = invoiceRows(raw, { now });
  eq(rows.map((row) => [row.id, row.status]), [['a', 'claimable'], ['b', 'expired'], ['c', 'review'], ['d', 'claimed']], 'rows, newest first, effective status');
  eq(rows[3].customer, 'TV-0001A-QA01', 'named customer');
  eq(rows[0].customer, 'Público en general', 'bearer invoice');
  ok(!JSON.stringify(rows).includes(hash) && !JSON.stringify(rows).includes(token), 'rows never carry the token or its hash');
  eq(filterInvoiceRows(rows, { status: 'expired' }).map((row) => row.id), ['b'], 'status filter');
  eq(filterInvoiceRows(rows, { query: 'm-1' }).map((row) => row.id), ['d'], 'search');
  eq(countByStatus(rows), { claimable: 1, expired: 1, review: 1, claimed: 1 }, 'counts');
  ok(canRecover(rows[1]) && !canRecover(rows[0]) && !canRecover(rows[3]), 'only an expired claimable invoice is recoverable');
  ok(canResolve(rows[2]) && !canResolve(rows[1]), 'only review is resolvable');
  const { basis } = computeEligibleAmountV2([{ netAmount: 500 }, { netAmount: 30 }, { netAmount: 25, service: true }]);
  const detail = invoiceDetail('a', {
    ...raw.a,
    amountBasis: basis,
    formulaVersion: 2,
    amountPerPoint: 10,
    pointsPerAmount: 1,
    openedAt: now - 30 * MIN,
    statusHistory: { [`${now - 10 * MIN}_review`]: { status: 'review', at: now - 10 * MIN, reason: 'too_many_attempts' } },
  }, { now });
  eq(detail.basisLines.map((line) => [line.key, line.amount]), [['productsNet', 530], ['servicesNet', 25]], 'basis lines');
  eq(detail.events.map((event) => event.title), ['Detectada en SICAR', 'QR abierto', 'Pasó a revisión'], 'timeline in order');
  ok(!JSON.stringify(detail).includes(hash) && !JSON.stringify(detail).includes(token), 'detail never carries the token or its hash');
  ok(validateReason('abc').error && validateReason('x'.repeat(201)).error && validateReason('  Cliente en caja  ').reason === 'Cliente en caja', 'reason');
  eq(dayKey(now), '2027-01-05', 'day key');
}
console.log(`OK gold admin model: ${checks} checks`);

// ---------------------------------------------------------------------------
// 2. Emulators, build and static server
// ---------------------------------------------------------------------------
const local = (value, port) => value === `127.0.0.1:${port}` || value === `localhost:${port}`;
if (!local(process.env.FIREBASE_AUTH_EMULATOR_HOST, AUTH_PORT) || !local(process.env.FIREBASE_DATABASE_EMULATOR_HOST, DATABASE_PORT)) {
  throw new Error('Run through firebase emulators:exec with firebase.gold-admin-test.json (auth 19390, database 19391).');
}

const args = process.argv.slice(2);
const distArg = args.indexOf('--dist');
const DIST = path.resolve(distArg >= 0 ? args[distArg + 1] : path.join(ROOT, 'tmp/qa-gold-admin'));
if (distArg < 0) {
  const build = spawnSync('npx', ['vite', 'build', '--config', 'scripts/qa/vite.emulator.config.mjs', '--logLevel', 'warn'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      QA_OUT: DIST,
      VITE_QA_PROJECT_ID: PROJECT,
      VITE_QA_AUTH_PORT: String(AUTH_PORT),
      VITE_QA_DATABASE_PORT: String(DATABASE_PORT),
    },
  });
  if (build.status !== 0) throw new Error('Emulator build failed.');
}
{
  const code = fs
    .readdirSync(path.join(DIST, 'assets'))
    .filter((file) => file.endsWith('.js'))
    .map((file) => fs.readFileSync(path.join(DIST, 'assets', file), 'utf8'))
    .join('\n');
  ok(code.includes(String(AUTH_PORT)) && code.includes(String(DATABASE_PORT)) && code.includes(PROJECT), 'QA build uses this suite\'s emulators');
  ok(!code.includes('comanda-digital-ac1ec'), 'QA build has no production database');
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const server = await new Promise((resolve) => {
  const instance = http.createServer((request, response) => {
    const urlPath = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let file = path.join(DIST, urlPath);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(response);
  });
  instance.listen(WEB_PORT, '127.0.0.1', () => resolve(instance));
});

process.env.FIREBASE_DATABASE_URL = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const app = initializeApp({ projectId: PROJECT, databaseURL: process.env.FIREBASE_DATABASE_URL });
const auth = getAuth(app);
const db = getDatabase(app);
// Imported after the default app exists: the function reuses it.
const { handler } = await import('../netlify/functions/gold-invoice.mjs');
const { hashGoldToken, mintGoldToken } = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');

const USERS = {
  admin: { uid: 'qa-admin', username: 'admin', role: { role: 'admin', username: 'admin' } },
  branch: { uid: 'qa-branch', username: 'granada', role: { role: 'branch_admin', username: 'granada', branchId: 'granada', branchName: 'Granada' } },
  operator: { uid: 'qa-operator', username: 'operador', role: { role: 'operator', username: 'operador' } },
  client: { uid: 'qa-client', email: 'ana.gold.qa@example.com', role: { role: 'client' } },
};
const CLIENT_CODE = 'TV-0001A-QA01';
for (const user of Object.values(USERS)) {
  await auth.deleteUser(user.uid).catch(() => {});
  await auth.createUser({ uid: user.uid, email: user.email || `${user.username}@admin.auth.sanmartinsr.local`, password: PASSWORD });
}

// Seed: one Managua day of invoices plus yesterday's, older ones and the review queue.
const NOW = Date.now();
const todayStart = Date.parse(`${dayKey(NOW)}T00:00:00-06:00`);
const yesterdayStart = todayStart - DAY;
const todayAt = (minutesAgo, order) => Math.max(todayStart + (order + 1) * MIN, NOW - minutesAgo * MIN);
const tokens = new Set();
const hashes = new Set();
const withToken = () => {
  const minted = mintGoldToken();
  tokens.add(minted.token);
  hashes.add(minted.tokenHash);
  return minted;
};
const reward = { formulaVersion: 2, amountPerPoint: 10, pointsPerAmount: 1 };
let venId = 48200;
const INV = {};
const seed = {
  userRoles: Object.fromEntries(Object.values(USERS).map((user) => [user.uid, user.role])),
  storeUsers: { [USERS.client.uid]: { codigo: CLIENT_CODE, nombre: 'Ana Prueba', telefono: '88880001' } },
  goldConnectorState: {
    granada: { mode: 'live', lastStatusCheckAt: NOW - MIN, lastHeartbeatAt: NOW - 20 * 1000, cursor: { venId: 48236 }, startVenId: 48100 },
    masaya: { mode: 'shadow', lastStatusCheckAt: NOW - 45 * MIN, lastHeartbeatAt: NOW - 44 * MIN, cursor: 9120, lastError: 'MySQL no responde', lastErrorAt: NOW - 44 * MIN },
  },
  goldDisplays: { granada_caja3: { label: 'Granada · Caja 3', branchId: 'granada', tillId: '3', programEnabled: false, tickets: {} } },
  goldInvoiceTokens: {},
  goldInvoices: {},
};
const addInvoice = (key, { detectedAt, generatedAt = detectedAt, status = 'claimable', eligibleAmount = 742, display = false, token = status === 'claimable', extra = {} }) => {
  venId += 1;
  const invoiceId = `granada_1_${venId}`;
  const { basis } = computeEligibleAmountV2([{ netAmount: eligibleAmount }, { netAmount: 35, service: true }]);
  const invoice = {
    branchId: 'granada', instanceId: '1', tillId: '3', venId: String(venId), reference: `3-${venId}`,
    sicarDate: new Date(detectedAt - 6 * HOUR).toISOString().slice(0, 19), detectedAt, generatedAt, status,
    eligibleAmount, amountBasis: basis, points: Math.floor(eligibleAmount / 10), ...reward,
    sicarCustomer: { code: '', isGeneric: true }, statusHistory: { [`${detectedAt}_${status}`]: { status, at: detectedAt } },
    ...(display ? { displayId: 'granada_caja3' } : {}),
    ...extra,
  };
  let minted = null;
  if (token) {
    minted = withToken();
    invoice.tokenHash = minted.tokenHash;
    seed.goldInvoiceTokens[minted.tokenHash] = { invoiceId, createdAt: generatedAt };
  }
  if (display) {
    seed.goldDisplays.granada_caja3.tickets[invoiceId] = {
      ref: invoice.reference, soldAt: detectedAt, eligibleAmount, points: invoice.points,
      status: status === 'claimable' ? 'available' : status === 'claimed' ? 'claimed' : 'review',
      ...(minted ? { token: minted.token } : {}), generatedAt, expiresAt: generatedAt + 24 * HOUR,
    };
  }
  seed.goldInvoices[invoiceId] = invoice;
  INV[key] = { invoiceId, ...invoice, token: minted?.token || '' };
};
// Today
addInvoice('available', { detectedAt: todayAt(10, 9), display: true });
addInvoice('claimed', {
  detectedAt: todayAt(40, 8), status: 'claimed', token: true, eligibleAmount: 1186.5,
  extra: { claim: { uid: USERS.client.uid, claimedAt: todayAt(38, 8), points: 118, balanceAfter: 240, sicarCustomerUpdate: 'pending' } },
});
addInvoice('voided', { detectedAt: todayAt(60, 7), status: 'voided', token: false });
addInvoice('online', { detectedAt: todayAt(70, 6), status: 'linked_online', token: false });
addInvoice('shadow', { detectedAt: todayAt(80, 5), status: 'shadow', token: false });
addInvoice('review', {
  detectedAt: todayAt(90, 4), status: 'review', token: true, display: true,
  extra: { reviewReason: 'too_many_attempts', failedAttempts: 5, sicarCustomer: { code: 'TV-0009Z-QA09', isGeneric: false } },
});
addInvoice('reviewOnline', { detectedAt: todayAt(95, 3), status: 'review', token: true, display: true, extra: { reviewReason: 'possible_online_order' } });
addInvoice('expiredNoDisplay', { detectedAt: todayAt(100, 2), generatedAt: Math.min(todayAt(100, 2), NOW - 25 * HOUR), token: true });
// Yesterday
const yDetected = yesterdayStart + 60 * MIN;
addInvoice('expired', { detectedAt: yDetected, generatedAt: Math.min(yDetected, NOW - 25 * HOUR), display: true });
addInvoice('yClaimed', { detectedAt: yesterdayStart + 120 * MIN, status: 'claimed', extra: { claim: { uid: USERS.client.uid, claimedAt: yesterdayStart + 125 * MIN, points: 74 } } });
// Older: never in the day lists; the old review is in the review queue.
addInvoice('old', { detectedAt: todayStart - 3 * DAY, status: 'claimed' });
addInvoice('oldReview', { detectedAt: todayStart - 5 * DAY, status: 'review', token: false, extra: { reviewReason: 'possible_online_order' } });

const TODAY_KEYS = ['available', 'claimed', 'voided', 'online', 'shadow', 'review', 'reviewOnline', 'expiredNoDisplay'];
const YESTERDAY_KEYS = ['expired', 'yClaimed'];
await db.ref().set(seed);
const value = async (refPath) => (await db.ref(refPath).get()).val();

// ---------------------------------------------------------------------------
// 3. Rules: what the screen writes is exactly what the admin rule accepts
// ---------------------------------------------------------------------------
const clientApps = [];
const clientDb = (uid) => {
  const instance = initializeClientApp({ projectId: PROJECT, databaseURL: process.env.FIREBASE_DATABASE_URL }, `rules-${uid}`);
  clientApps.push(instance);
  const database = getClientDatabase(instance);
  connectDatabaseEmulator(database, '127.0.0.1', DATABASE_PORT, { mockUserToken: { sub: uid, user_id: uid } });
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
{
  const adminDb = clientDb(USERS.admin.uid);
  const form = { ...settingsToForm(null), activationDate: '2027-01-01', scope: [{ branchId: 'granada', tillId: '3' }] };
  const { values } = validateSettingsForm(form);
  const settingsRef = clientRef(adminDb, 'goldInvoiceSettings');
  await allow('admin saves the settings form', clientUpdate(settingsRef, buildSettingsUpdate(values, null, { uid: USERS.admin.uid, updatedAt: Date.now() })));
  await allow('admin switches the program', clientUpdate(settingsRef, buildProgramSwitch(false, { uid: USERS.admin.uid, updatedAt: Date.now() })));
  await deny('QR validity 73 h', clientUpdate(settingsRef, { qrValidityHours: 73 }));
  await deny('enabled must be boolean', clientUpdate(settingsRef, { enabled: 'yes' }));
  await deny('branch ids are lower case', clientUpdate(settingsRef, { scope: { Granada: { 3: true } } }));
  await deny('unknown setting', clientUpdate(settingsRef, { showEverything: true }));
  await deny('updatedBy is the writer', clientUpdate(settingsRef, { updatedBy: 'someone-else' }));
  await deny('formula version is 2', clientUpdate(settingsRef, { formulaVersion: 1 }));
  await allow('admin reads a bounded day', clientGet(clientQuery(clientRef(adminDb, 'goldInvoices'), orderByChild('status'), equalTo('review'), limitToFirst(5))));
  await deny('admin cannot write an invoice', clientUpdate(clientRef(adminDb, `goldInvoices/${INV.review.invoiceId}`), { status: 'claimable' }));
  for (const key of ['branch', 'operator', 'client']) {
    const other = clientDb(USERS[key].uid);
    await deny(`${key} reads the settings`, clientGet(clientRef(other, 'goldInvoiceSettings')));
    await deny(`${key} writes the settings`, clientUpdate(clientRef(other, 'goldInvoiceSettings'), { enabled: true, updatedBy: USERS[key].uid, updatedAt: Date.now() }));
    await deny(`${key} reads invoices`, clientGet(clientQuery(clientRef(other, 'goldInvoices'), orderByChild('status'), equalTo('review'), limitToFirst(5))));
    await deny(`${key} reads connectors`, clientGet(clientRef(other, 'goldConnectorState')));
  }
  await db.ref('goldInvoiceSettings').remove();
}
console.log(`OK gold admin rules (${checks} checks so far)`);

// ---------------------------------------------------------------------------
// 4. gold-invoice admin actions, called directly
// ---------------------------------------------------------------------------
const idTokenOf = async (user) => {
  const response = await fetch(
    `http://127.0.0.1:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email || `${user.username}@admin.auth.sanmartinsr.local`, password: PASSWORD, returnSecureToken: true }),
    }
  );
  const data = await response.json();
  assert.ok(data.idToken, `sign in ${user.uid}: ${JSON.stringify(data)}`);
  return data.idToken;
};
const call = async (body, idToken = '', origin = 'https://admintv.sanmartinsr.com') => {
  const response = await handler({
    httpMethod: 'POST',
    headers: { origin, 'x-nf-client-connection-ip': '198.51.100.30', ...(idToken ? { authorization: `Bearer ${idToken}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : {} };
};
const expectCall = async (promise, status, code, message) => {
  const response = await promise;
  assert.equal(response.status, status, `${message}: ${JSON.stringify(response.body)}`);
  if (code) assert.equal(response.body.code, code, message);
  checks += 1;
  return response.body;
};
const TOKENS = {};
for (const key of Object.keys(USERS)) TOKENS[key] = await idTokenOf(USERS[key]);
{
  const reason = 'Prueba de permisos';
  const target = INV.expired.invoiceId;
  await expectCall(call({ action: 'adminRecover', invoiceId: target, reason }), 401, 'SESSION_REQUIRED', 'no session');
  await expectCall(call({ action: 'adminRecover', invoiceId: target, reason }, TOKENS.client), 403, 'ADMIN_REQUIRED', 'a store client');
  await expectCall(call({ action: 'adminRecover', invoiceId: target, reason }, TOKENS.branch), 403, 'ADMIN_REQUIRED', 'a branch admin');
  await expectCall(call({ action: 'adminResolve', invoiceId: INV.review.invoiceId, resolution: 'release', reason }, TOKENS.operator), 403, 'ADMIN_REQUIRED', 'an operator');
  await expectCall(call({ action: 'adminRecover', invoiceId: target, reason: 'no' }, TOKENS.admin), 400, 'INVALID_REASON', 'reason required');
  await expectCall(call({ action: 'adminRecover', invoiceId: '../x', reason }, TOKENS.admin), 400, 'INVALID_INVOICE', 'invoice id');
  await expectCall(call({ action: 'adminRecover', invoiceId: 'granada_1_1', reason }, TOKENS.admin), 404, 'NOT_FOUND', 'unknown invoice');
  await expectCall(call({ action: 'adminRecover', invoiceId: INV.available.invoiceId, reason }, TOKENS.admin), 409, 'NOT_RECOVERABLE', 'a valid QR is not recovered');
  await expectCall(call({ action: 'adminRecover', invoiceId: INV.claimed.invoiceId, reason }, TOKENS.admin), 409, 'NOT_RECOVERABLE', 'a claimed invoice is not recovered');
  const before = await value('goldInvoiceTokens');
  await expectCall(call({ action: 'adminRecover', invoiceId: INV.expiredNoDisplay.invoiceId, reason }, TOKENS.admin), 409, 'NO_DISPLAY_TICKET', 'nowhere to show a new QR');
  eq(await value('goldInvoiceTokens'), before, 'a refused recovery writes no token');
  eq((await value(`goldInvoices/${INV.expiredNoDisplay.invoiceId}`)).tokenHash, INV.expiredNoDisplay.tokenHash, 'invoice unchanged');
  await expectCall(call({ action: 'adminResolve', invoiceId: INV.available.invoiceId, resolution: 'release', reason }, TOKENS.admin), 409, 'NOT_IN_REVIEW', 'not in review');
  await expectCall(call({ action: 'adminResolve', invoiceId: INV.review.invoiceId, resolution: 'credit', reason }, TOKENS.admin), 400, 'INVALID_RESOLUTION', 'unknown resolution');
  await expectCall(call({ action: 'adminDelete', invoiceId: INV.review.invoiceId }, TOKENS.admin), 400, 'INVALID_ACTION', 'unknown action');
  // linked_online takes the QR off the display ticket in one write.
  const linked = await expectCall(
    call({ action: 'adminResolve', invoiceId: INV.reviewOnline.invoiceId, resolution: 'linked_online', reason: 'Es el pedido GR-131' }, TOKENS.admin),
    200, '', 'review resolved as online'
  );
  eq([linked.status, linked.displayUpdated], ['linked_online', true], 'online resolution result');
  const linkedInvoice = await value(`goldInvoices/${INV.reviewOnline.invoiceId}`);
  eq([linkedInvoice.status, linkedInvoice.reviewReason ?? null, linkedInvoice.reviewResolution.by], ['linked_online', null, USERS.admin.uid], 'online invoice');
  const linkedTicket = await value(`goldDisplays/granada_caja3/tickets/${INV.reviewOnline.invoiceId}`);
  eq([linkedTicket.status, linkedTicket.token ?? null], ['online', null], 'display ticket online, token removed');
  await expectCall(
    call({ action: 'adminResolve', invoiceId: INV.reviewOnline.invoiceId, resolution: 'release', reason }, TOKENS.admin),
    409, 'NOT_IN_REVIEW', 'resolved once'
  );
}
console.log(`OK gold admin function (${checks} checks so far)`);

// ---------------------------------------------------------------------------
// 5. Browser
// ---------------------------------------------------------------------------
const SHOTS = process.env.GOLD_ADMIN_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const problems = [];
const isLocalUrl = (value) => {
  const url = new URL(value);
  return ['127.0.0.1', 'localhost'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol);
};
const browser = await chromium.launch();
const adminCalls = [];

// Every RTDB request the page sends: [action, path, query].
const watchDatabase = (page, reads) => {
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      let frame;
      try {
        frame = JSON.parse(String(payload));
      } catch {
        return;
      }
      const request = frame?.d;
      if (frame?.t !== 'd' || !request?.b?.p) return;
      const query = request.b.q && Object.keys(request.b.q).length ? request.b.q : null;
      if (['q', 'g'].includes(request.a)) reads.push({ action: request.a, path: request.b.p, query });
    });
  });
};

const openAs = async (userKey, { viewport = { width: 1366, height: 900 }, deviceScaleFactor = 1 } = {}) => {
  const context = await browser.newContext({ viewport, deviceScaleFactor, timezoneId: 'America/Managua', locale: 'es-NI' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(GOLD_ADMIN_API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const body = request.postData() || '';
      adminCalls.push(JSON.parse(body).action);
      const authorization = request.headers().authorization;
      const response = await handler({
        httpMethod: request.method(),
        headers: { origin: 'https://admintv.sanmartinsr.com', ...(authorization ? { authorization } : {}) },
        body,
      });
      return route.fulfill({ status: response.statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: response.body || '' });
    }
    if (isLocalUrl(url)) return route.continue();
    return route.abort();
  });
  await context.routeWebSocket((url) => !isLocalUrl(url.href), (socket) => socket.close());
  const page = await context.newPage();
  const reads = [];
  watchDatabase(page, reads);
  page.on('pageerror', (error) => problems.push(`${userKey} pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Failed to load resource|ERR_FAILED|net::|Error iniciando sesion admin|Permissions policy/i.test(text)) return;
    problems.push(`${userKey} console: ${text.slice(0, 200)}`);
  });
  if (userKey) {
    const user = USERS[userKey];
    await page.goto(`${BASE}/`);
    await page.waitForSelector('input[placeholder="Usuario"]', { timeout: 30000 });
    await page.fill('input[placeholder="Usuario"]', user.username);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 30000 });
  }
  return { context, page, reads };
};
const navigate = async (page, pathname) => {
  // Client-side navigation, as the sidebar does (no full reload).
  await page.evaluate((target) => {
    window.history.pushState(null, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, pathname);
};
const shot = async (page, name, options = {}) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), ...options });
};
const screen = (page) => page.locator('[data-screen="gold-invoices"]');
const panel = (page, id) => page.locator(`section:has(> .sm-panel__head #${id})`);
const settingsNode = () => value('goldInvoiceSettings');

try {
  // Signed out: the address asks for a session.
  {
    const { context, page } = await openAs('');
    await page.goto(`${BASE}/fidelizacion/facturas`);
    await page.waitForSelector('input[placeholder="Usuario"]', { timeout: 30000 });
    eq(await screen(page).count(), 0, 'signed out: login form, no screen');
    await context.close();
  }

  // A branch administrator never reaches it.
  {
    const { context, page } = await openAs('branch');
    await page.waitForURL(/\/sucursal\/tienda$/, { timeout: 30000 });
    eq(await page.getByRole('button', { name: 'Fidelización' }).count(), 0, 'branch admin: no Fidelización group');
    await navigate(page, '/fidelizacion/facturas');
    await page.waitForURL(/\/sucursal\/tienda$/, { timeout: 10000 });
    eq(await screen(page).count(), 0, 'branch admin redirected away');
    await context.close();
  }

  // An operator stays in Comanda.
  {
    const { context, page } = await openAs('operator');
    await page.waitForURL(/\/comanda$/, { timeout: 30000 });
    await navigate(page, '/fidelizacion/facturas');
    await page.waitForURL(/\/comanda$/, { timeout: 10000 });
    eq(await screen(page).count(), 0, 'operator redirected to Comanda');
    await context.close();
  }

  // The administrator.
  const { context, page, reads } = await openAs('admin', { deviceScaleFactor: SHOTS ? 2 : 1 });
  await page.waitForURL(/\/inicio\/resumen$/, { timeout: 30000 });
  await page.getByRole('button', { name: 'Fidelización' }).click();
  await page.waitForURL(/\/fidelizacion\/gold$/);
  await page.waitForTimeout(2500);
  // From here on, only this screen's reads are checked (Miembro Gold reads its own nodes).
  reads.length = 0;
  await page.locator('.dm-tools').getByRole('button', { name: 'Puntos por factura' }).click();
  await page.waitForURL(/\/fidelizacion\/facturas$/);
  await screen(page).waitFor({ timeout: 30000 });
  eq(await page.locator('.dm-tools [aria-current="page"]').innerText(), 'Puntos por factura', 'tool selected in the row');

  // Off by default, and says so.
  const program = panel(page, 'gi-program');
  await program.getByText('Apagado.', { exact: false }).first().waitFor();
  eq(await program.locator('.sm-status').innerText(), 'Apagado', 'off badge');
  ok(await program.getByRole('button', { name: 'Encender programa…' }).isDisabled(), 'cannot turn on without date and tills');
  ok((await program.locator('.gi-blockers').innerText()).includes('fecha de inicio'), 'blockers listed');
  await panel(page, 'gi-invoices').locator('tbody tr').first().waitFor();
  await shot(page, 'desk-01-apagado', { fullPage: true });

  // Settings: validation errors, nothing written.
  const settingsPanel = panel(page, 'gi-settings');
  const qrInput = settingsPanel.locator('input[name="qrValidityHours"]');
  for (const bad of ['0', '73', '2.5']) {
    await qrInput.fill(bad);
    await settingsPanel.getByRole('button', { name: 'Guardar cambios' }).click();
    await settingsPanel.getByText('Escribí un número entero entre 1 y 72.').waitFor();
  }
  ok(true, 'QR validity errors shown');
  await settingsPanel.locator('input[name="maxConnectorStalenessMinutes"]').fill('500');
  await settingsPanel.getByRole('button', { name: 'Guardar cambios' }).click();
  await settingsPanel.getByText('Escribí un número entero entre 1 y 120.').waitFor();
  ok((await settingsPanel.locator('.gi-notice--error').innerText()).includes('Revisá los campos'), 'form error summary');
  ok(await program.getByText('Guardá o descartá los cambios').isVisible(), 'program switch waits for the form');
  eq(await settingsNode(), null, 'invalid form writes nothing');
  await shot(page, 'desk-02-errores');

  // Scope edits.
  await qrInput.fill('24');
  await settingsPanel.locator('input[name="maxConnectorStalenessMinutes"]').fill('10');
  await settingsPanel.locator('input[name="activationDate"]').fill('2027-01-01');
  const addTill = async (branch, till) => {
    await settingsPanel.getByLabel('Sucursal de la caja').selectOption(branch);
    await settingsPanel.locator('input[name="tillId"]').fill(till);
    await settingsPanel.getByRole('button', { name: 'Agregar caja' }).click();
  };
  const tillRowCenters = await settingsPanel.locator('.gi-scope__add').evaluate((row) =>
    [row.querySelector('select'), row.querySelector('input[name="tillId"]'), row.querySelector('button')].map((element) => {
      const box = element.getBoundingClientRect();
      return Math.round((box.top + box.height / 2) * 2) / 2;
    })
  );
  ok(Math.max(...tillRowCenters) - Math.min(...tillRowCenters) <= 1, `till row controls aligned (${tillRowCenters.join(', ')})`);
  await addTill('granada', '3');
  await addTill('masaya', '1');
  await addTill('granada', '3');
  await settingsPanel.getByText('Granada · Caja 3 ya está en la lista.').waitFor();
  await addTill('granada', 'Caja 3');
  await settingsPanel.getByText('Escribí la caja').waitFor();
  eq(await settingsPanel.locator('.gi-scope__list li').allInnerTexts().then((items) => items.map((item) => item.split('\n')[0])), ['Granada · Caja 3', 'Masaya · Caja 1'], 'two tills listed');
  await settingsPanel.getByRole('button', { name: 'Quitar Masaya · Caja 1' }).click();
  await settingsPanel.getByRole('button', { name: 'Guardar cambios' }).click();
  await settingsPanel.getByText('Configuración guardada.').waitFor();
  let stored = await settingsNode();
  eq(stored.scope, { granada: { 3: true } }, 'scope saved');
  eq(stored.activationAt, Date.parse('2027-01-01T00:00:00-06:00'), 'activation date saved');
  eq([stored.qrValidityHours, stored.maxConnectorStalenessMinutes, stored.formulaVersion], [24, 10, 2], 'numbers saved');
  eq(stored.expiry, { enabled: false, inactivityMonths: 3, monthlyPoints: 100, warningDays: 7 }, 'expiry off');
  eq([stored.enabled ?? false, stored.updatedBy, typeof stored.updatedAt], [false, USERS.admin.uid, 'number'], 'saving the form never turns it on');

  // Add a till and remove it again: the scope follows.
  await addTill('nindiri', '2');
  await settingsPanel.getByRole('button', { name: 'Guardar cambios' }).click();
  await settingsPanel.getByText('Configuración guardada.').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.gi-scope__list li').length === 2);
  eq((await settingsNode()).scope, { granada: { 3: true }, nindiri: { 2: true } }, 'till added');
  await settingsPanel.getByRole('button', { name: 'Quitar Nindirí · Caja 2' }).click();
  await settingsPanel.getByRole('button', { name: 'Guardar cambios' }).click();
  await settingsPanel.getByText('Configuración guardada.').waitFor();
  await page.waitForTimeout(300);
  eq((await settingsNode()).scope, { granada: { 3: true } }, 'till removed');

  // Turning it on asks for an explicit confirmation.
  const enable = program.getByRole('button', { name: 'Encender programa…' });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent === 'Encender programa…');
    return button && !button.disabled;
  });
  await enable.click();
  const sheet = page.locator('.sm-sheet');
  await sheet.getByRole('heading', { name: 'Encender Puntos por factura' }).waitFor();
  const sheetText = await sheet.innerText();
  ok(sheetText.includes('Granada · Caja 3') && sheetText.includes('Escanear factura') && sheetText.includes('24 horas'), 'says what changes for customers');
  await shot(page, 'desk-03-confirmar-encender');
  await sheet.getByRole('button', { name: 'Encender programa' }).click();
  await sheet.getByText('Marcá la casilla para confirmar.').waitFor();
  eq((await settingsNode()).enabled ?? false, false, 'not on without the check');
  await sheet.getByRole('button', { name: 'Cancelar' }).click();
  await sheet.waitFor({ state: 'detached' });
  eq((await settingsNode()).enabled ?? false, false, 'cancel keeps it off');
  await enable.click();
  await sheet.getByLabel('Entiendo lo que cambia para los clientes').check();
  await sheet.getByRole('button', { name: 'Encender programa' }).click();
  await program.getByText('Programa encendido.').waitFor();
  stored = await settingsNode();
  eq([stored.enabled, stored.updatedBy], [true, USERS.admin.uid], 'turned on by the admin');
  eq(await program.locator('.sm-status').innerText(), 'Encendido', 'on badge');

  // While the form has changes, the switch waits.
  await qrInput.fill('12');
  ok(await program.getByRole('button', { name: 'Apagar programa…' }).isDisabled(), 'switch disabled with unsaved changes');
  await settingsPanel.getByRole('button', { name: 'Descartar cambios' }).click();
  eq(await qrInput.inputValue(), '24', 'discard restores the stored value');
  await shot(page, 'desk-04-encendido');

  // Turning it off, also confirmed.
  await program.getByRole('button', { name: 'Apagar programa…' }).click();
  await sheet.getByRole('heading', { name: 'Apagar Puntos por factura' }).waitFor();
  ok((await sheet.innerText()).includes('se conservan'), 'off keeps credited points');
  await sheet.getByRole('button', { name: 'Apagar programa' }).click();
  await program.getByText('Programa apagado.').waitFor();
  eq((await settingsNode()).enabled, false, 'turned off');

  // Connectors.
  const connectorsPanel = panel(page, 'gi-connectors');
  const granadaRow = connectorsPanel.locator('tr[data-branch="granada"]');
  const masayaRow = connectorsPanel.locator('tr[data-branch="masaya"]');
  ok((await granadaRow.innerText()).includes('En vivo') && (await granadaRow.innerText()).includes('Al día'), 'Granada live and up to date');
  ok((await granadaRow.innerText()).includes('Venta 48236'), 'cursor');
  const masayaText = await masayaRow.innerText();
  ok(masayaText.includes('Sombra') && masayaText.includes('Atrasado') && masayaText.includes('no acepta reclamos de Masaya'), 'Masaya stale warning');
  ok(masayaText.includes('MySQL no responde'), 'last connector error');

  // Review queue: today's and an older one.
  const reviewPanel = panel(page, 'gi-review');
  const reviewIds = await reviewPanel.locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.dataset.invoice));
  eq(reviewIds.sort(), [INV.review.invoiceId, INV.oldReview.invoiceId].sort(), 'review queue (online one already resolved)');
  ok((await reviewPanel.innerText()).includes('Varios intentos fallidos'), 'review reason');

  // Today's invoices, bounded to the day.
  const invoicesPanel = panel(page, 'gi-invoices');
  const listedIds = async () => invoicesPanel.locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.dataset.invoice));
  eq((await listedIds()).sort(), TODAY_KEYS.map((key) => INV[key].invoiceId).sort(), 'today: exactly today\'s invoices');
  ok((await invoicesPanel.locator('.gi-summary').innerText()).startsWith('8 facturas'), 'day summary');
  await invoicesPanel.getByLabel('Estado').selectOption('claimed');
  eq(await listedIds(), [INV.claimed.invoiceId], 'status filter');
  await invoicesPanel.getByLabel('Estado').selectOption('all');
  await invoicesPanel.getByLabel('Buscar factura').fill(INV.voided.reference);
  eq(await listedIds(), [INV.voided.invoiceId], 'search by reference');
  await invoicesPanel.getByLabel('Buscar factura').fill('');
  const statusOf = (key) => invoicesPanel.locator(`tr[data-invoice="${INV[key].invoiceId}"] .sm-status`).innerText();
  eq(
    [await statusOf('available'), await statusOf('claimed'), await statusOf('voided'), await statusOf('online'), await statusOf('shadow'), await statusOf('expiredNoDisplay')],
    ['Disponible', 'Reclamada', 'Anulada', 'Ya sumó online', 'Modo sombra', 'Vencida'],
    'status labels'
  );

  // Claimed invoice detail: the account code, never a token.
  await invoicesPanel.getByRole('button', { name: `Ver la factura ${INV.claimed.reference}` }).click();
  await sheet.getByText(CLIENT_CODE).waitFor();
  const claimedText = await sheet.innerText();
  ok(claimedText.includes('Puntos acreditados') && claimedText.includes('118') && claimedText.includes('Pendiente de aprobar el cambio en SICAR'), 'claim summary');
  ok(claimedText.includes('C$1,186.50') || claimedText.includes('C$1.186,50') || claimedText.includes('C$1 186,50'), 'eligible amount');
  ok(!claimedText.includes('88880001') && !claimedText.includes('Ana Prueba'), 'no name or phone of the customer');
  await shot(page, 'desk-05-detalle');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();

  await invoicesPanel.getByRole('button', { name: `Ver la factura ${INV.available.reference}` }).click();
  await sheet.getByText('Cálculo del subtotal elegible').waitFor();
  ok((await sheet.innerText()).includes('Servicios (no suman)'), 'basis shown');
  ok((await sheet.innerText()).includes('QR válido hasta'), 'validity shown');
  eq(await sheet.getByRole('button', { name: /Recuperar QR/ }).count(), 0, 'a valid QR offers no recovery');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();

  // Yesterday.
  await invoicesPanel.getByRole('button', { name: 'Ayer' }).click();
  await page.waitForFunction(
    (ids) => {
      const listed = [...document.querySelectorAll('section:has(> .sm-panel__head #gi-invoices) tbody tr')].map((row) => row.dataset.invoice).sort();
      return JSON.stringify(listed) === JSON.stringify(ids);
    },
    YESTERDAY_KEYS.map((key) => INV[key].invoiceId).sort(),
    { timeout: 10000 }
  );
  ok(true, 'yesterday: exactly yesterday\'s invoices');

  // Recover the expired QR (exceptional).
  const oldTicketToken = INV.expired.token;
  await invoicesPanel.getByRole('button', { name: `Ver la factura ${INV.expired.reference}` }).click();
  await sheet.getByRole('button', { name: 'Recuperar QR (excepcional)' }).click();
  await sheet.getByRole('heading', { name: 'Recuperar QR' }).waitFor();
  await sheet.getByRole('button', { name: 'Recuperar QR' }).click();
  await sheet.getByText('Escribí el motivo').waitFor();
  await sheet.locator('textarea[name="reason"]').fill('El cliente estaba en caja y no pudo escanear');
  await shot(page, 'desk-06-recuperar');
  await sheet.getByRole('button', { name: 'Recuperar QR' }).click();
  await sheet.getByText('QR recuperado.', { exact: false }).waitFor({ timeout: 15000 });
  const recovered = await value(`goldInvoices/${INV.expired.invoiceId}`);
  const ticket = await value(`goldDisplays/granada_caja3/tickets/${INV.expired.invoiceId}`);
  ok(recovered.tokenHash && recovered.tokenHash !== INV.expired.tokenHash, 'new token hash');
  eq(hashGoldToken(ticket.token), recovered.tokenHash, 'the display ticket holds the new token');
  eq([ticket.status, ticket.expiresAt], ['available', recovered.generatedAt + 24 * HOUR], 'ticket available for 24 h');
  ok(Math.abs(recovered.generatedAt - Date.now()) < 60 * 1000, 'new validity from now');
  const history = Object.values(recovered.statusHistory).find((entry) => entry.reason === 'recovered');
  eq([history.by, history.note], [USERS.admin.uid, 'El cliente estaba en caja y no pudo escanear'], 'who and why');
  eq(await value(`goldInvoiceTokens/${INV.expired.tokenHash}`), null, 'old token index removed');
  eq((await value(`goldInvoiceTokens/${recovered.tokenHash}`)).invoiceId, INV.expired.invoiceId, 'new token index');
  tokens.add(ticket.token);
  hashes.add(recovered.tokenHash);
  await sheet.locator('.sm-status', { hasText: 'Disponible' }).waitFor({ timeout: 10000 });
  ok(true, 'detail refreshed to available');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();

  // Resolve the review: the right customer can claim it again.
  await reviewPanel.getByRole('button', { name: `Ver la factura ${INV.review.reference}` }).click();
  await sheet.getByRole('button', { name: 'Resolver revisión' }).click();
  await sheet.getByRole('heading', { name: 'Resolver revisión' }).waitFor();
  await sheet.locator('textarea[name="reason"]').fill('Revisado con el cliente TV-0009Z');
  await shot(page, 'desk-07-resolver');
  await sheet.getByRole('button', { name: 'Guardar resolución' }).click();
  await sheet.getByText('Listo: la factura puede reclamarse.').waitFor({ timeout: 15000 });
  const released = await value(`goldInvoices/${INV.review.invoiceId}`);
  eq([released.status, released.failedAttempts, released.reviewResolution.resolution], ['claimable', 0, 'release'], 'released');
  const releasedTicket = await value(`goldDisplays/granada_caja3/tickets/${INV.review.invoiceId}`);
  eq(
    [releasedTicket.status, Boolean(releasedTicket.token), releasedTicket.token !== INV.review.token, released.tokenHash !== INV.review.tokenHash],
    ['available', true, true, true],
    'release puts a new QR on the till ticket'
  );
  eq(await value(`goldInvoiceTokens/${INV.review.tokenHash}`), null, 'the QR from before the review no longer leads anywhere');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await page.waitForFunction(
    (id) => ![...document.querySelectorAll('section:has(> .sm-panel__head #gi-review) tbody tr')].some((row) => row.dataset.invoice === id),
    INV.review.invoiceId
  );
  ok(true, 'leaves the review queue');

  // The older review becomes an online order.
  await reviewPanel.getByRole('button', { name: `Ver la factura ${INV.oldReview.reference}` }).click();
  await sheet.getByRole('button', { name: 'Resolver revisión' }).click();
  await sheet.getByLabel(/Es de un pedido en línea/).check();
  await sheet.locator('textarea[name="reason"]').fill('Pedido en línea del mismo día');
  await sheet.getByRole('button', { name: 'Guardar resolución' }).click();
  await sheet.getByText('Listo: quedó como pedido en línea.').waitFor({ timeout: 15000 });
  eq((await value(`goldInvoices/${INV.oldReview.invoiceId}`)).status, 'linked_online', 'old review linked online');
  await sheet.locator('.sm-status', { hasText: 'Ya sumó online' }).waitFor({ timeout: 10000 });
  ok(true, 'detail refreshed after it left both lists');
  await sheet.getByRole('button', { name: 'Cerrar' }).click();
  await reviewPanel.getByText('No hay facturas en revisión').waitFor();
  eq(adminCalls, ['adminRecover', 'adminResolve', 'adminResolve'], 'only the confirmed actions reached the function');

  // No token, and no token hash, anywhere in the page.
  const html = await page.content();
  for (const token of tokens) ok(!html.includes(token), 'no token in the DOM');
  for (const hash of hashes) ok(!html.includes(hash), 'no token hash in the DOM');

  // Bounded reads only.
  const goldReads = reads.filter((read) => /^(gold|storeUsers|storeRewardAccounts|storeRewardTransactions)/.test(read.path.replace(/^\//, '')));
  const describe = (read) => `${read.action} ${read.path} ${JSON.stringify(read.query)}`;
  for (const read of goldReads) {
    const pathName = read.path.replace(/^\//, '');
    const allowed =
      (['goldInvoiceSettings', 'goldConnectorState'].includes(pathName) && !read.query) ||
      (pathName === 'goldInvoices' && ['detectedAt', 'status'].includes(read.query?.i) && Number(read.query?.l) > 0 && Number(read.query?.l) <= 300) ||
      (/^goldInvoices\/[a-z0-9_-]+$/.test(pathName) && !read.query) ||
      (pathName === `storeUsers/${USERS.client.uid}/codigo` && read.action === 'g');
    ok(allowed, `bounded read: ${describe(read)}`);
  }
  ok(goldReads.some((read) => read.query?.i === 'detectedAt'), 'day query seen');
  ok(goldReads.some((read) => read.query?.i === 'status'), 'review query seen');
  ok(!reads.some((read) => /^\/?(goldInvoiceTokens|goldDisplays|goldEarnRegistry|goldInvoiceLimits|goldPendingInvoices|storeRewardAccounts|storeRewardTransactions)/.test(read.path)), 'no token, display, registry or account reads');
  const dayReads = goldReads.filter((read) => read.query?.i === 'detectedAt');
  ok(dayReads.every((read) => Number(read.query.ep) - Number(read.query.sp) === DAY - 1), 'each day query spans one Managua day');

  // End to end: turned on again, the recovered QR is claimed by the store client; the old one is unknown.
  await db.ref('goldInvoiceSettings/enabled').set(true);
  await db.ref('goldConnectorState/granada/lastStatusCheckAt').set(Date.now());
  const claim = await call({ action: 'claim', token: ticket.token }, TOKENS.client, 'https://tienda.sanmartinsr.com');
  eq([claim.status, claim.body.status, claim.body.points], [200, 'claimed', INV.expired.points], 'recovered QR claimed once');
  const stale = await call({ action: 'claim', token: oldTicketToken }, TOKENS.client, 'https://tienda.sanmartinsr.com');
  eq([stale.status, stale.body.code], [404, 'INVALID_QR'], 'the expired QR no longer leads anywhere');
  const releasedClaim = await call({ action: 'claim', token: releasedTicket.token }, TOKENS.client, 'https://tienda.sanmartinsr.com');
  eq([releasedClaim.status, releasedClaim.body.code], [403, 'WRONG_CUSTOMER'], 'a released named invoice still checks the customer');
  const preReviewClaim = await call({ action: 'claim', token: INV.review.token }, TOKENS.client, 'https://tienda.sanmartinsr.com');
  eq([preReviewClaim.status, preReviewClaim.body.code], [404, 'INVALID_QR'], 'the QR from before the review is unknown');
  await db.ref('goldInvoiceSettings/enabled').set(false);

  // Phone.
  {
    const phone = await openAs('admin', { viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await phone.page.waitForURL(/\/inicio\/resumen$/, { timeout: 30000 });
    await navigate(phone.page, '/fidelizacion/facturas');
    await screen(phone.page).waitFor({ timeout: 30000 });
    await panel(phone.page, 'gi-invoices').locator('tbody tr').first().waitFor();
    const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(overflow <= 0, `phone: no horizontal overflow (${overflow}px)`);
    await shot(phone.page, 'phone-01-inicio');
    await panel(phone.page, 'gi-invoices').scrollIntoViewIfNeeded();
    await shot(phone.page, 'phone-02-facturas');
    await panel(phone.page, 'gi-invoices').locator('tbody tr').first().getByRole('button').click();
    await phone.page.locator('.sm-sheet').waitFor();
    await shot(phone.page, 'phone-03-detalle');
    await phone.context.close();
  }

  await context.close();
  eq(problems, [], 'no page errors');
} finally {
  await browser.close();
  server.close();
  await Promise.all(clientApps.map((instance) => deleteClientApp(instance)));
}

console.log(`OK gold admin: ${checks} checks (model, rules, function, browser)`);
process.exit(0);
