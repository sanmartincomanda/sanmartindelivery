// Miembro Gold: the SICAR invoice connector, its SICAR queries, the rules of
// its service account and the gold-invoice actions it calls. Runs only
// against a local emulator and a fake SICAR (no MySQL, no production):
//   firebase emulators:exec --only database --project demo-gold-connector \
//     --config firebase.gold-connector-test.json "npm run test:gold-connector"
// Token verification is stubbed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp, setLogLevel } from 'firebase/app';
import {
  connectDatabaseEmulator,
  equalTo,
  get as clientGet,
  getDatabase as getClientDatabase,
  goOffline,
  goOnline,
  orderByChild,
  query,
  ref as clientRef,
  set as clientSet,
  update as clientUpdate,
} from 'firebase/database';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { calculateGoldInvoicePoints, computeEligibleAmountV2, managuaDayKey } from '../src/services/goldInvoiceCore.js';
import { createGoldInvoiceConnector, parseSicarDate, readGoldConnectorConfig } from './goldInvoiceConnector.mjs';
import {
  createGoldSicarSource,
  goldMysqlCredentialProblems,
  liveSchemaProblems,
  normalizeGoldSicarSchema,
} from './goldSicarQueries.mjs';
import { assertReadOnly } from './sicarGoldDiagnostico.mjs';

setLogLevel('error'); // the denied writes below are expected
const NAMESPACE = 'demo-gold-connector';
const HOST = '127.0.0.1';
const PORT = 19380;
const BASE = `http://${HOST}:${PORT}`;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let checks = 0;
const eq = (actual, expected, message) => {
  assert.deepEqual(actual, expected, message);
  checks += 1;
  if (process.env.GOLD_TEST_TRACE) console.log('ok', message);
};
const ok = (value, message) => eq(Boolean(value), true, message);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, label, timeout = 5000) => {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${label}`);
    await sleep(25);
  }
};
const managuaText = (ms) => new Date(ms - 6 * HOUR).toISOString().slice(0, 19).replace('T', ' ');
const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

// ---------------------------------------------------------------------------
// 1. Configuration, dates and SICAR queries (no emulator)
// ---------------------------------------------------------------------------
{
  eq(parseSicarDate('2027-01-05 10:00:00'), Date.UTC(2027, 0, 5, 16), 'SICAR time is Managua (UTC-6)');
  eq(parseSicarDate('x'), 0, 'unreadable SICAR date');
  const off = readGoldConnectorConfig({}, 'granada');
  eq([off.enabled, off.mode, off.instanceId, off.displays], [false, 'shadow', '1', {}], 'off and in shadow by default');
  eq(readGoldConnectorConfig({ enableGoldInvoices: 'true' }, 'granada').enabled, true, 'enabled only by true');
  eq(readGoldConnectorConfig({ enableGoldInvoices: 1 }, 'granada').enabled, false, 'anything else stays off');
  const configured = readGoldConnectorConfig(
    {
      enableGoldInvoices: true,
      goldInvoiceMode: 'LIVE',
      goldInvoiceDisplays: { 3: { displayId: 'granada_caja3', label: 'Granada · Caja 3' }, 4: 'masaya_caja4', 5: 'bad id' },
    },
    'granada'
  );
  eq([configured.mode, Object.keys(configured.displays)], ['live', ['3']], 'displays of another branch or malformed are ignored');

  eq(liveSchemaProblems(normalizeGoldSicarSchema({})).length, 2, 'live needs a confirmed schema and the till column');
  eq(liveSchemaProblems(normalizeGoldSicarSchema({ confirmed: true, tillColumn: 'caja' })), [], 'confirmed schema with till');
  assert.throws(() => normalizeGoldSicarSchema({ tillColumn: 'caja; DROP TABLE venta' }), /no es un nombre/);
  assert.throws(() => normalizeGoldSicarSchema({ folioColumn: 'a b' }), /no es un nombre/);
  assert.throws(() => normalizeGoldSicarSchema({ returns: { table: 'devolucion' } }), /incompleto/);
  checks += 3;
  eq(goldMysqlCredentialProblems({}).length, 1, 'no MySQL user: no start');
  eq(goldMysqlCredentialProblems({ user: 'ROOT' }).length, 1, 'root is refused');
  eq(goldMysqlCredentialProblems({ user: 'csm_gold_ro' }), [], 'read-only user accepted');

  const statements = [];
  const replies = [];
  const runQuery = async (sql) => {
    statements.push(sql);
    return replies.shift() || [];
  };
  const source = createGoldSicarSource({
    runQuery,
    schema: { confirmed: true, tillColumn: 'caja', folioColumn: 'folio', headerDiscountColumn: 'descuento', quoteLinkColumn: 'cot_id' },
  });
  replies.push(['4100']);
  eq(await source.maxVenId(), 4100, 'max ven_id');
  replies.push(['4101\t2027-01-05 10:00:00\t1\t3\tA-77\t1\tNULL\t5.5000\t0', '4102\t2027-01-05 10:00:09\t-1\t3\tA-78\t9\ttv-0001m-k3px\t0\t501']);
  const sales = await source.salesAfter(4100, 50);
  eq(
    sales,
    [
      { venId: 4101, soldAtText: '2027-01-05 10:00:00', status: 1, tillId: '3', folio: 'A-77', cliId: 1, customerCode: '', headerDiscount: 5.5, cotId: 0 },
      { venId: 4102, soldAtText: '2027-01-05 10:00:09', status: -1, tillId: '3', folio: 'A-78', cliId: 9, customerCode: 'TV-0001M-K3PX', headerDiscount: 0, cotId: 501 },
    ],
    'sales parsed from mysql -B -N lines (NULL and case)'
  );
  const salesSql = statements.at(-1);
  ok(/WHERE v\.`ven_id` > 4100 ORDER BY v\.`ven_id` LIMIT 50$/.test(salesSql), 'new sales by primary key, bounded');
  ok(salesSql.includes('v.`caja`') && salesSql.includes('v.`folio`') && salesSql.includes('v.`descuento`') && salesSql.includes('v.`cot_id`'), 'confirmed columns used');
  replies.push(['4101\t400.0000\t460.0000\t0\tCAR01', '4101\t50.0000\t57.5000\t1\tSRV', '4101\t60.0000\t60.0000\t1\t00171']);
  const lines = await source.saleLines([4101, 4101, 'x']);
  eq(
    lines.get(4101),
    [
      { netAmount: 400, grossAmount: 460, service: false, delivery: false },
      { netAmount: 50, grossAmount: 57.5, service: true, delivery: false },
      { netAmount: 60, grossAmount: 60, service: true, delivery: true },
    ],
    'lines: net, gross, service and delivery'
  );
  ok(statements.at(-1).includes('IN (4101)') && statements.at(-1).includes('dv.`importeSin`'), 'lines by sale, deduplicated, net column');
  const taxSource = createGoldSicarSource({ runQuery, schema: { lineNetColumn: null } });
  await taxSource.saleLines([7]);
  ok(statements.at(-1).includes('articuloimpuesto') && statements.at(-1).includes('/ (1 + COALESCE(tax.taxRatePct, 0) / 100)'), 'without a net column the article tax rate removes IVA');
  replies.push(['4101\t1', '4102\t-1']);
  eq([...(await source.saleStatuses([4101, 4102]))], [[4101, 1], [4102, -1]], 'statuses');
  const before = statements.length;
  eq(await source.returnsFor([4101]), [], 'returns unsupported until the diagnostic shows them');
  eq(statements.length, before, 'no query for unsupported returns');
  const many = Array.from({ length: 450 }, (_, index) => index + 1);
  await source.saleStatuses(many);
  eq(statements.length, before + 3, 'IN lists split in chunks of 200');
  for (const sql of statements) assertReadOnly(sql);
  checks += 1; // every statement is a single SELECT the diagnostic's guard accepts
  ok(statements.every((sql) => !/\b(insert|update|delete|replace|alter|drop|grant)\b/i.test(sql.replace(/'[^']*'/g, ''))), 'never writes to SICAR');
  console.log(`OK connector config and SICAR queries: ${checks} checks`);
}

// ---------------------------------------------------------------------------
// Emulator setup
// ---------------------------------------------------------------------------
try {
  await fetch(`${BASE}/.json?ns=${NAMESPACE}&shallow=true`);
} catch {
  console.error(`No emulator on ${BASE}. Run through firebase emulators:exec with firebase.gold-connector-test.json.`);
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
getAuth(adminApp).verifyIdToken = async (token) => {
  if (!/^(svc|svcm|c\d|admin1)$/.test(String(token))) throw Object.assign(new Error('Invalid test token'), { code: 'auth/invalid-id-token' });
  return { uid: token };
};
const { handler } = await import('../netlify/functions/gold-invoice.mjs');

const value = async (path) => (await db.ref(path).get()).val();
const today = managuaDayKey(Date.now());
await db.ref().set({
  userRoles: {
    svc: { role: 'service', branchId: 'granada' },
    svcm: { role: 'service', branchId: 'masaya' },
    admin1: { role: 'admin' },
    disp1: { role: 'gold_display', displayId: 'granada_caja3' },
    c1: { role: 'client' },
    c2: { role: 'client' },
    c3: { role: 'client' },
  },
  storeUsers: {
    c1: { nombre: 'Cliente uno', codigo: 'TV-0001M-K3PX' },
    c2: { nombre: 'Cliente dos', codigo: 'TV-0002A-ZZZZ' },
    c3: { nombre: 'Cliente tres', codigo: 'TV-0003B-YYYY' },
  },
  storeRewardSettings: { enabled: true, amountPerPoint: 10, pointsPerAmount: 1 },
  goldInvoiceSettings: { enabled: false, qrValidityHours: 24, scope: { granada: { 3: true } } },
  sicarLinkedQuotes: {
    orderA: { cotId: 501, storeBranchId: 'granada', appOrderNumber: 131, orderDate: today, orderStatus: 'Pendiente' },
    orderB: { cotId: 502, storeBranchId: 'granada', appOrderNumber: 132, orderDate: today, orderStatus: 'Pendiente' },
    orderM: { cotId: 900, storeBranchId: 'masaya', appOrderNumber: 7, orderDate: today, orderStatus: 'Pendiente' },
  },
  goldDisplays: { masaya_caja1: { branchId: 'masaya', tillId: '1', label: 'Masaya · Caja 1' } },
});

const call = async (body, uid = '') => {
  const response = await handler({
    httpMethod: 'POST',
    headers: { origin: 'https://tienda.sanmartinsr.com', ...(uid ? { authorization: `Bearer ${uid}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : {} };
};

// A fake SICAR with the connector's source interface.
const fakeSicar = ({ quoteLinkColumn = null, pendingStatuses = [] } = {}) => {
  const sales = new Map();
  const returns = [];
  const quotes = new Map([
    [501, { cliId: 1, total: 999.99 }],
    [502, { cliId: 77, total: 10 }],
  ]);
  let maxBase = 100;
  const sale = (venId) => {
    const entry = sales.get(venId);
    const { lines, ...header } = entry;
    return header;
  };
  return {
    schema: normalizeGoldSicarSchema({ confirmed: true, tillColumn: 'caja', quoteLinkColumn, pendingStatuses }),
    capabilities: { till: true, quoteLink: Boolean(quoteLinkColumn), returns: true },
    queries: 0,
    add(venId, { at = Date.now() - 5000, status = 1, tillId = '3', cliId = 1, customerCode = '', headerDiscount = 0, cotId = 0, lines } = {}) {
      sales.set(venId, {
        venId,
        soldAtText: managuaText(at),
        status,
        tillId,
        folio: '',
        cliId,
        customerCode,
        headerDiscount,
        cotId,
        lines: lines || [
          { netAmount: 400, grossAmount: 460, service: false, delivery: false },
          { netAmount: 130, grossAmount: 149.5, service: false, delivery: false },
          { netAmount: 50, grossAmount: 57.5, service: true, delivery: false },
        ],
      });
    },
    setStatus(venId, status) {
      sales.get(venId).status = status;
    },
    addReturn(venId, docId, eligibleAmount) {
      returns.push({ venId, docId, eligibleAmount });
    },
    async maxVenId() {
      this.queries += 1;
      return Math.max(maxBase, ...sales.keys());
    },
    async salesAfter(cursor, limit) {
      this.queries += 1;
      return [...sales.keys()].filter((id) => id > cursor).sort((a, b) => a - b).slice(0, limit).map(sale);
    },
    async salesByIds(ids) {
      this.queries += 1;
      return ids.filter((id) => sales.has(id)).sort((a, b) => a - b).map(sale);
    },
    async saleLines(ids) {
      this.queries += 1;
      return new Map(ids.filter((id) => sales.has(id)).map((id) => [id, sales.get(id).lines]));
    },
    async saleStatuses(ids) {
      this.queries += 1;
      return new Map(ids.filter((id) => sales.has(id)).map((id) => [id, sales.get(id).status]));
    },
    async quoteInfo(ids) {
      this.queries += 1;
      return new Map(ids.filter((id) => quotes.has(id)).map((id) => [id, quotes.get(id)]));
    },
    async returnsFor(ids) {
      this.queries += 1;
      return returns.filter((entry) => ids.includes(entry.venId));
    },
  };
};

const clientApps = new Set();
let appSeq = 0;
const serviceDb = (uid) => {
  appSeq += 1;
  const app = initializeClientApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }, `client-${uid}-${appSeq}`);
  clientApps.add(app);
  const database = getClientDatabase(app);
  connectDatabaseEmulator(database, HOST, PORT, { mockUserToken: { sub: uid, user_id: uid } });
  return { app, database };
};
const dropApp = async (app) => {
  clientApps.delete(app);
  await deleteClientApp(app);
};
const functionAs = (uid) => async (body) => {
  const { status, body: data } = await call(body, uid);
  if (status !== 200) throw Object.assign(new Error(data.error || `status ${status}`), { code: data.code, status });
  return data;
};
const quietLog = { log() {}, error() {} };
const TIMINGS = { minShowMs: 300, aloneMs: 900, claimedHoldMs: 400, readTimeoutMs: 1500, heartbeatMs: 0 };
const DISPLAYS = { 3: { displayId: 'granada_caja3', label: 'Granada · Caja 3' } };

const makeConnector = ({ mode = 'live', stateDir, source, uid = 'svc', hooks, displays = DISPLAYS, callFunction, timings = {} }) => {
  const { app, database } = serviceDb(uid);
  const config = readGoldConnectorConfig({ enableGoldInvoices: true, goldInvoiceMode: mode, goldInvoiceDisplays: displays }, 'granada');
  const connector = createGoldInvoiceConnector({
    config,
    source,
    database,
    authenticate: async () => ({ uid }),
    callFunction: callFunction || functionAs(uid),
    stateDir,
    hooks,
    log: quietLog,
    timings: { ...TIMINGS, ...timings },
  });
  return { connector, app, database };
};
const ready = async (connector) => {
  await connector.attach();
  const live = connector.config.mode === 'live';
  await waitFor(
    () =>
      connector.runtime.rewardLoaded &&
      connector.runtime.quotesLoaded &&
      (!live || (connector.runtime.settingsLoaded && [...connector.runtime.displays.values()].every((display) => display.loaded))),
    'connector listeners'
  );
};
const expectOk = (result, label) => {
  assert.ok(result && !result.error && !result.skipped && !result.waiting, `${label}: ${JSON.stringify(result)}`);
  checks += 1;
  return result;
};
const invoicesOf = async () => Object.entries((await value('goldInvoices')) || {});
const tokensOf = async () => Object.entries((await value('goldInvoiceTokens')) || {});
const display = async () => (await value('goldDisplays/granada_caja3')) || {};
const queueOf = (node) => Object.values(node.queue || {});

// ---------------------------------------------------------------------------
// 2. Rules of the integrator's account (decision 17)
// ---------------------------------------------------------------------------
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
  const { app: svcApp, database: svc } = serviceDb('svc');
  const { app: svcmApp, database: svcm } = serviceDb('svcm');
  const { app: c1App, database: c1 } = serviceDb('c1');
  const { app: dispApp, database: disp } = serviceDb('disp1');
  const at = Date.now();
  const token = 'AbCdEfGhIjKlMnOpQrSt_-';
  const tokenHash = sha256(token);
  const { basis } = computeEligibleAmountV2([{ netAmount: 530 }]);
  const invoice = (venId, extra = {}) => ({
    branchId: 'granada',
    instanceId: '1',
    tillId: '3',
    venId: String(venId),
    reference: String(venId),
    sicarDate: '2027-01-05 10:00:00',
    soldAt: at - 5000,
    detectedAt: at,
    generatedAt: at,
    status: 'claimable',
    eligibleAmount: 530,
    amountBasis: basis,
    points: 53,
    formulaVersion: 2,
    amountPerPoint: 10,
    pointsPerAmount: 1,
    sicarCustomer: { cliId: 1, code: '', isGeneric: true },
    displayId: 'granada_caja3',
    source: 'connector',
    tokenHash,
    ...extra,
  });
  const created = (venId, extra = {}, hash = tokenHash) => ({
    [`goldInvoices/granada_1_${venId}`]: invoice(venId, { tokenHash: hash, ...extra }),
    [`goldInvoiceTokens/${hash}`]: { invoiceId: `granada_1_${venId}`, createdAt: at },
  });
  try {
    await allow('service reads the program settings', clientGet(clientRef(svc, 'goldInvoiceSettings')));
    await deny('service lists all invoices', clientGet(clientRef(svc, 'goldInvoices')));
    await allow('service reads a missing invoice of its branch', clientGet(clientRef(svc, 'goldInvoices/granada_1_900')));
    await deny('service reads an invoice of another branch', clientGet(clientRef(svc, 'goldInvoices/masaya_1_900')));
    await deny('service creates an invoice of another branch', clientUpdate(clientRef(svc), {
      'goldInvoices/masaya_1_900': { ...invoice(900), branchId: 'masaya' },
      [`goldInvoiceTokens/${tokenHash}`]: { invoiceId: 'masaya_1_900', createdAt: at },
    }));
    await deny('claimable invoice without its token index', clientSet(clientRef(svc, 'goldInvoices/granada_1_900'), invoice(900)));
    await deny('token index without its invoice', clientSet(clientRef(svc, `goldInvoiceTokens/${tokenHash}`), { invoiceId: 'granada_1_900', createdAt: at }));
    await deny('claimable invoice without a token hash', clientSet(clientRef(svc, 'goldInvoices/granada_1_900'), invoice(900, { tokenHash: null })));
    await deny('invoice created already claimed', clientUpdate(clientRef(svc), created(900, { status: 'claimed' })));
    await deny('invoice created with a claim', clientUpdate(clientRef(svc), created(900, { claim: { uid: 'c1', claimedAt: at, points: 53 } })));
    await deny('invoice with an unknown field', clientUpdate(clientRef(svc), created(900, { bonus: 10 })));
    await deny('invoice key that does not match its fields', clientUpdate(clientRef(svc), created(900, { venId: '901' })));
    await deny('invoice in the future', clientUpdate(clientRef(svc), created(900, { generatedAt: at + 10 * MINUTE })));
    await deny('fractional points', clientUpdate(clientRef(svc), created(900, { points: 53.5 })));
    await deny('formula other than 2', clientUpdate(clientRef(svc), created(900, { formulaVersion: 1 })));
    await deny('display of another branch on the invoice', clientUpdate(clientRef(svc), created(900, { displayId: 'masaya_caja1' })));
    await deny('another branch service creates a granada invoice', clientUpdate(clientRef(svcm), created(900)));
    await allow('service creates its invoice with the token index', clientUpdate(clientRef(svc), created(900)));
    await deny('service changes its invoice afterwards', clientSet(clientRef(svc, 'goldInvoices/granada_1_900/status'), 'review'));
    await deny('service marks its invoice claimed', clientSet(clientRef(svc, 'goldInvoices/granada_1_900/claim'), { uid: 'c1' }));
    await deny('service deletes its invoice', clientSet(clientRef(svc, 'goldInvoices/granada_1_900'), null));
    await deny('service repoints an existing token', clientSet(clientRef(svc, `goldInvoiceTokens/${tokenHash}`), { invoiceId: 'granada_1_901', createdAt: at }));
    await deny('service reads token hashes', clientGet(clientRef(svc, `goldInvoiceTokens/${tokenHash}`)));
    await allow('review invoice without token', clientSet(clientRef(svc, 'goldInvoices/granada_1_902'), invoice(902, { status: 'review', reviewReason: 'possible_online_order', tokenHash: null })));
    await allow('online invoice without token', clientSet(clientRef(svc, 'goldInvoices/granada_1_903'), invoice(903, { status: 'linked_online', orderKey: 'orderA', orderRef: '#131', tokenHash: null })));
    for (const path of ['goldEarnRegistry/inv_granada_1_900', 'goldInvoiceLimits/claims/x', 'goldPendingInvoices/c1/granada_1_900', 'goldInvoiceSettings/enabled']) {
      await deny(`service writes ${path}`, clientSet(clientRef(svc, path), path.endsWith('enabled') ? true : { uid: 'c1' }));
    }
    await allow('service writes its connector state', clientUpdate(clientRef(svc, 'goldConnectorState/granada'), { mode: 'live', cursor: 5, lastHeartbeatAt: at, lastStatusCheckAt: at }));
    await allow('service reads its connector state', clientGet(clientRef(svc, 'goldConnectorState/granada')));
    await deny('service reads another branch state', clientGet(clientRef(svc, 'goldConnectorState/masaya')));
    await deny('service writes another branch state', clientSet(clientRef(svc, 'goldConnectorState/masaya/lastStatusCheckAt'), at));
    await deny('status check in the future', clientSet(clientRef(svc, 'goldConnectorState/granada/lastStatusCheckAt'), at + 10 * MINUTE));
    await deny('unknown connector state field', clientSet(clientRef(svc, 'goldConnectorState/granada/enabled'), true));
    await allow('service writes its display', clientUpdate(clientRef(svc, 'goldDisplays/granada_caja3'), {
      branchId: 'granada',
      tillId: '3',
      label: 'Granada · Caja 3',
      programEnabled: false,
      lastConnectorSyncAt: at,
    }));
    await allow('service reads its display', clientGet(clientRef(svc, 'goldDisplays/granada_caja3')));
    await deny('service reads another branch display', clientGet(clientRef(svc, 'goldDisplays/masaya_caja1')));
    await deny('service writes another branch display', clientSet(clientRef(svc, 'goldDisplays/masaya_caja1/current'), 'masaya_1_1'));
    await deny('granada prefix with another branch inside', clientSet(clientRef(svc, 'goldDisplays/granada_caja9'), { branchId: 'masaya', tillId: '9' }));
    await deny('token on a claimed ticket', clientSet(clientRef(svc, 'goldDisplays/granada_caja3/tickets/granada_1_900'), { ref: '900', soldAt: at, status: 'claimed', token }));
    await deny('ticket of another branch', clientSet(clientRef(svc, 'goldDisplays/granada_caja3/tickets/masaya_1_1'), { ref: '1', soldAt: at, status: 'review' }));
    await deny('unknown ticket field', clientSet(clientRef(svc, 'goldDisplays/granada_caja3/tickets/granada_1_900'), { ref: '900', soldAt: at, status: 'review', customer: 'Ana' }));
    await deny('unknown display field', clientSet(clientRef(svc, 'goldDisplays/granada_caja3/customerName'), 'Ana'));
    await deny('service deletes its display', clientSet(clientRef(svc, 'goldDisplays/granada_caja3'), null));
    await deny('client reads a granada invoice', clientGet(clientRef(c1, 'goldInvoices/granada_1_900')));
    await deny('client writes the display', clientSet(clientRef(c1, 'goldDisplays/granada_caja3/current'), 'granada_1_900'));
    await deny('display writes its own node', clientSet(clientRef(disp, 'goldDisplays/granada_caja3/current'), 'granada_1_900'));
    await allow('display still reads its own node', clientGet(clientRef(disp, 'goldDisplays/granada_caja3')));
    await allow('service reads its branch online quotes', clientGet(query(clientRef(svc, 'sicarLinkedQuotes'), orderByChild('storeBranchId'), equalTo('granada'))));
    await deny('service reads another branch online quotes', clientGet(query(clientRef(svc, 'sicarLinkedQuotes'), orderByChild('storeBranchId'), equalTo('masaya'))));
  } finally {
    await Promise.all([svcApp, svcmApp, c1App, dispApp].map(dropApp));
  }
  // Clean the rule fixtures.
  await db.ref().update({ goldInvoices: null, goldInvoiceTokens: null, goldConnectorState: null, 'goldDisplays/granada_caja3': null });
  console.log(`OK connector rules: ${checks} checks so far`);
}

// ---------------------------------------------------------------------------
// 3. The gold-invoice actions for the connector
// ---------------------------------------------------------------------------
{
  const { mintGoldToken } = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');
  const seedInvoice = async (invoiceId, branchId, extra = {}) => {
    const { tokenHash } = mintGoldToken();
    await db.ref().update({
      [`goldInvoices/${invoiceId}`]: {
        branchId,
        instanceId: '1',
        tillId: '3',
        venId: invoiceId.split('_').pop(),
        reference: 'R',
        generatedAt: Date.now(),
        status: 'claimable',
        eligibleAmount: 530,
        points: 53,
        formulaVersion: 2,
        amountPerPoint: 10,
        pointsPerAmount: 1,
        sicarCustomer: { isGeneric: true, code: '' },
        tokenHash,
        ...extra,
      },
      [`goldInvoiceTokens/${tokenHash}`]: { invoiceId, createdAt: Date.now() },
    });
  };
  await seedInvoice('granada_1_50', 'granada');
  await seedInvoice('masaya_1_50', 'masaya');
  let response = await call({ action: 'connector_void', invoiceId: 'granada_1_50' });
  eq([response.status, response.body.code], [401, 'SESSION_REQUIRED'], 'actions need a session');
  response = await call({ action: 'connector_void', invoiceId: 'granada_1_50' }, 'c1');
  eq([response.status, response.body.code], [403, 'CONNECTOR_ONLY'], 'a store client cannot void');
  response = await call({ action: 'connector_void', invoiceId: 'granada_1_50' }, 'admin1');
  eq([response.status, response.body.code], [403, 'CONNECTOR_ONLY'], 'only the integrator account, not an admin session');
  response = await call({ action: 'connector_void', invoiceId: 'granada_1_50' }, 'svcm');
  eq([response.status, response.body.code], [403, 'OTHER_BRANCH'], 'Masaya cannot void a Granada invoice');
  response = await call({ action: 'connector_void', invoiceId: 'granada_1_404' }, 'svc');
  eq([response.status, response.body.code], [404, 'NOT_FOUND'], 'unknown invoice');
  response = await call({ action: 'connector_return', invoiceId: 'granada_1_50', docId: 'bad doc', eligibleAmount: 10 }, 'svc');
  eq([response.status, response.body.code], [400, 'INVALID_RETURN_DOC'], 'malformed return document');
  response = await call({ action: 'connector_void', invoiceId: 'granada_1_50' }, 'svc');
  eq([response.status, response.body], [200, { invoiceId: 'granada_1_50', status: 'voided', adjusted: false }], 'void before claim, nothing to take back');
  eq(await value('goldInvoices/granada_1_50/status'), 'voided', 'invoice voided');
  ok(!JSON.stringify(response.body).includes('uid'), 'no customer in the answer');

  // Stale claims: only this branch's are repaired by its connector.
  const old = Date.now() - 10 * MINUTE;
  await seedInvoice('granada_1_51', 'granada');
  await seedInvoice('masaya_1_51', 'masaya');
  await db.ref().update({
    'goldEarnRegistry/inv_granada_1_51': { invoiceId: 'granada_1_51', uid: 'c3', attemptId: 'a', state: 'claiming', updatedAt: old },
    'goldEarnRegistry/inv_masaya_1_51': { invoiceId: 'masaya_1_51', uid: 'c3', attemptId: 'b', state: 'claiming', updatedAt: old },
  });
  response = await call({ action: 'connector_repair' }, 'svc');
  eq([response.status, response.body], [200, { repaired: 1 }], 'repair: one Granada claim');
  eq(
    [await value('goldEarnRegistry/inv_granada_1_51/state'), await value('goldEarnRegistry/inv_masaya_1_51/state'), await value('storeRewardAccounts/c3/pointsBalance')],
    ['claimed', 'claiming', 53],
    'the Masaya claim is left to its own connector'
  );
  await db.ref().update({ goldInvoices: null, goldInvoiceTokens: null, goldEarnRegistry: null, storeRewardAccounts: null, storeRewardTransactions: null });
  console.log(`OK connector actions: ${checks} checks so far`);
}

const stateDirs = [];
const newStateDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'gold-connector-'));
  stateDirs.push(dir);
  return dir;
};

// Only the branch's service account may run the connector (decision 17).
{
  for (const [uid, label] of [['admin1', 'an admin session'], ['svcm', 'the Masaya service account'], ['c1', 'a store client']]) {
    const { connector, app } = makeConnector({ stateDir: newStateDir(), source: fakeSicar(), uid });
    await assert.rejects(connector.attach(), /rol service y sucursal granada/, `refuses ${label}`);
    checks += 1;
    connector.stop();
    await dropApp(app);
  }
}

// ---------------------------------------------------------------------------
// 4. Shadow mode: computes, logs, shows nothing
// ---------------------------------------------------------------------------
{
  const sicar = fakeSicar();
  const stateDir = newStateDir();
  const { connector, app } = makeConnector({ mode: 'shadow', stateDir, source: sicar, displays: { 3: { displayId: 'granada_caja3', label: 'Granada · Caja 3' } } });
  await ready(connector);
  expectOk(await connector.runSalesOnce(), 'shadow first pass');
  eq([connector.state.startVenId, connector.state.cursor, connector.state.mode], [100, 100, 'shadow'], 'shadow starts at the newest sale');
  sicar.add(101);
  sicar.add(102, { tillId: '1' });
  sicar.add(103, { lines: [{ netAmount: 9, grossAmount: 10.35 }] });
  sicar.add(104, { status: -1 });
  sicar.add(105, { cliId: 50, customerCode: 'TV-0001M-K3PX' });
  sicar.add(106, { lines: [{ netAmount: 869.56, grossAmount: 999.99 }] }); // same total as online quote 501
  expectOk(await connector.runSalesOnce(), 'shadow pass');
  eq(await invoicesOf(), [], 'shadow writes no invoice');
  eq(await tokensOf(), [], 'shadow writes no token');
  eq(await value('goldDisplays/granada_caja3'), null, 'shadow writes no display');
  const counters = await value(`goldConnectorState/granada/shadow/days/${today}`);
  eq(
    counters,
    { sales: 6, inScope: 4, eligible: 2, points: 106, eligibleAmount: 1060, belowOnePoint: 1, online: 0, review: 1, notValid: 1, voidedLater: 0 },
    'shadow counters per Managua day'
  );
  eq(await value('goldConnectorState/granada/mode'), 'shadow', 'mode mirrored');
  eq(await value('goldConnectorState/granada/cursor'), 106, 'cursor mirrored');
  eq(await value('goldConnectorState/granada/lastStatusCheckAt'), null, 'shadow never vouches for claims');
  const log = readFileSync(join(stateDir, 'gold-invoice-shadow.granada.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  eq(log.map((entry) => entry.outcome), ['claimable', 'out_of_scope', 'below_one_point', 'voided_at_detection', 'claimable', 'review'], 'one log line per sale');
  eq([log[0].eligibleAmount, log[0].points, log[0].basis.servicesNet], [530, 53, 50], 'formula v2 in the log');
  ok(!readFileSync(join(stateDir, 'gold-invoice-shadow.granada.jsonl'), 'utf8').includes('TV-'), 'no customer code in the log');
  eq(log[4].customer, 'named', 'only whether the customer is named');
  sicar.setStatus(101, -1);
  expectOk(await connector.runStatusOnce(), 'shadow status pass');
  eq(await value(`goldConnectorState/granada/shadow/days/${today}/voidedLater`), 1, 'later annulments counted');
  eq(await invoicesOf(), [], 'still nothing customer-visible');
  connector.stop();
  await dropApp(app);
  await db.ref('goldConnectorState').set(null);
  console.log(`OK shadow mode: ${checks} checks so far`);
}

// ---------------------------------------------------------------------------
// 5. Live mode
// ---------------------------------------------------------------------------
await db.ref('goldInvoiceSettings').update({ enabled: true });
const sicar = fakeSicar({ pendingStatuses: [0] });
const stateDir = newStateDir();
let live = makeConnector({ stateDir, source: sicar });
await ready(live.connector);
expectOk(await live.connector.runSalesOnce(), 'first live pass');
eq([live.connector.state.startVenId, live.connector.state.cursor], [100, 100], 'live starts at the newest sale: no QR for history');
eq(await invoicesOf(), [], 'nothing registered at activation');
const node0 = await display();
eq([node0.branchId, node0.tillId, node0.label, node0.programEnabled, typeof node0.lastConnectorSyncAt], ['granada', '3', 'Granada · Caja 3', true, 'number'], 'display heartbeat');

// Burst of sales.
const discounted = [
  { netAmount: 500, grossAmount: 575 },
  { netAmount: 100, grossAmount: 115, service: true },
];
sicar.add(201);
sicar.add(202);
sicar.add(203, { headerDiscount: 69, lines: discounted });
sicar.add(204);
sicar.add(205);
sicar.add(206, { tillId: '1' }); // till without display
sicar.add(207, { lines: [{ netAmount: 9.99, grossAmount: 11.49 }] }); // below one point
sicar.add(208, { cliId: 50, customerCode: 'TV-0001M-K3PX' }); // named store customer
sicar.add(209, { cliId: 60, customerCode: '4455' }); // named SICAR-only customer
sicar.add(210, { status: -1 }); // annulled before detection
sicar.add(211, { lines: [{ netAmount: 869.56, grossAmount: 999.99 }] }); // same total as online quote 501
sicar.add(212, { cliId: 77, lines: [{ netAmount: 300, grossAmount: 345 }] }); // customer of online quote 502
sicar.add(213, { status: 0 }); // pending status (V3)
expectOk(await live.connector.runSalesOnce(), 'burst');
const invoices = Object.fromEntries(await invoicesOf());
eq(Object.keys(invoices).sort(), ['granada_1_201', 'granada_1_202', 'granada_1_203', 'granada_1_204', 'granada_1_205', 'granada_1_208', 'granada_1_209', 'granada_1_211', 'granada_1_212'], 'only eligible sales of the till with a display');
eq(live.connector.state.cursor, 213, 'cursor at the last sale read');
eq(live.connector.state.pending['213']?.status, 0, 'pending-status sale watched');
const first = invoices.granada_1_201;
eq(
  [first.status, first.eligibleAmount, first.points, first.formulaVersion, first.displayId, first.reference, first.tillId, first.source],
  ['claimable', 530, 53, 2, 'granada_caja3', '201', '3', 'connector'],
  'invoice: amount without IVA or services, points, display'
);
eq(first.amountBasis.servicesNet, 50, 'services kept apart');
eq(first.sicarCustomer, { cliId: 1, code: '', isGeneric: true }, 'Público en general');
const expected203 = computeEligibleAmountV2(discounted, { headerDiscount: Math.round(((69 * 600) / 690) * 100) / 100 });
eq([invoices.granada_1_203.eligibleAmount, invoices.granada_1_203.points], [expected203.eligibleAmount, calculateGoldInvoicePoints(expected203.eligibleAmount, { amountPerPoint: 10, pointsPerAmount: 1 }).points], 'invoice discount without IVA, spread by amount');
eq([invoices.granada_1_208.status, invoices.granada_1_208.sicarCustomer], ['claimable', { cliId: 50, code: 'TV-0001M-K3PX', isGeneric: false }], 'named store customer');
eq([invoices.granada_1_209.status, invoices.granada_1_209.reviewReason, invoices.granada_1_209.tokenHash], ['review', 'named_customer_without_store_code', undefined], 'SICAR-only customer: review, no QR');
eq([invoices.granada_1_211.status, invoices.granada_1_211.reviewReason], ['review', 'possible_online_order'], 'same total as an online quote: review');
eq([invoices.granada_1_212.status, invoices.granada_1_212.reviewReason], ['review', 'possible_online_order'], 'customer of an online quote: review');
const tokens = Object.fromEntries(await tokensOf());
eq(Object.keys(tokens).length, 6, 'one token per claimable invoice');
for (const [hash, entry] of Object.entries(tokens)) {
  assert.equal(invoices[entry.invoiceId].tokenHash, hash);
}
checks += 1;

let node = await display();
const ticket201 = node.tickets.granada_1_201;
eq([ticket201.status, ticket201.points, ticket201.ref, ticket201.eligibleAmount], ['available', 53, '201', 530], 'ticket on the display');
eq(sha256(ticket201.token), first.tokenHash, 'the display holds the token of the invoice hash');
eq(ticket201.expiresAt - ticket201.generatedAt, DAY, 'valid 24 h');
eq(ticket201.generatedAt, first.generatedAt, 'same generation time as the invoice');
eq([node.tickets.granada_1_209.status, node.tickets.granada_1_209.token], ['review', undefined], 'review ticket without QR');
ok(!JSON.stringify(node).includes('TV-0001M'), 'no customer code on the display');
eq(node.current, 'granada_1_201', 'first invoice goes on screen');
eq(queueOf(node), ['granada_1_202', 'granada_1_203', 'granada_1_204', 'granada_1_205', 'granada_1_208'], 'the rest wait in order');

// Claims need a recent status check by the connector.
expectOk(await live.connector.runStatusOnce(), 'first status pass');
ok((await value('goldConnectorState/granada/lastStatusCheckAt')) > Date.now() - MINUTE, 'status check written');

// Preview and claim through the store, as a customer would.
let response = await call({ action: 'preview', token: ticket201.token });
eq([response.status, response.body.points, response.body.status], [200, 53, 'claimable'], 'the QR previews');
response = await call({ action: 'claim', token: ticket201.token }, 'c1');
eq([response.status, response.body.points], [200, 53], 'claimed by a store customer');
node = await display();
eq(node.tickets.granada_1_201.status, 'claimed', 'the function marked the ticket');
const liveTicket = (connector, invoiceId) => connector.runtime.displays.get('granada_caja3').node?.tickets?.[invoiceId];
await waitFor(() => liveTicket(live.connector, 'granada_1_201')?.status === 'claimed', 'claimed ticket seen by the connector');
expectOk(await live.connector.runDisplayOnce(), 'display pass during "Puntos acreditados"');
eq((await display()).current, 'granada_1_201', 'holds the claimed ticket 4 s (here 400 ms)');
await sleep(450);
expectOk(await live.connector.runDisplayOnce(), 'display pass after the hold');
node = await display();
eq([node.current, queueOf(node).length], ['granada_1_202', 4], 'next invoice after a claim');
expectOk(await live.connector.runDisplayOnce(), 'display pass before the minimum');
eq((await display()).current, 'granada_1_202', 'minimum time on screen');
await sleep(320);
expectOk(await live.connector.runDisplayOnce(), 'display pass after the minimum');
node = await display();
eq([node.current, queueOf(node)], ['granada_1_203', ['granada_1_204', 'granada_1_205', 'granada_1_208']], 'with a queue, the next one after the minimum');
ok(node.tickets.granada_1_202.status === 'available' && node.tickets.granada_1_202.token, 'a passed invoice stays claimable from the list');

// Restart: resumes from the cursor, no duplicates, takes the display back.
live.connector.stop();
await dropApp(live.app);
sicar.add(214);
sicar.add(215);
live = makeConnector({ stateDir, source: sicar });
await ready(live.connector);
expectOk(await live.connector.runSalesOnce(), 'pass after restart');
eq((await invoicesOf()).length, 11, 'only the two new sales registered');
node = await display();
eq([node.current, queueOf(node)], ['granada_1_203', ['granada_1_204', 'granada_1_205', 'granada_1_208', 'granada_1_214', 'granada_1_215']], 'queue restored and extended');

// Firebase away: nothing advances, nothing is lost.
const cursorBefore = live.connector.state.cursor;
goOffline(live.database);
sicar.add(216);
let result = await live.connector.runSalesOnce();
ok(result.error, 'pass fails while Firebase is away');
eq([live.connector.state.cursor, await value('goldInvoices/granada_1_216')], [cursorBefore, null], 'cursor kept, nothing written');
goOnline(live.database);
expectOk(await live.connector.runSalesOnce(), 'pass after Firebase is back');
eq([live.connector.state.cursor, (await value('goldInvoices/granada_1_216'))?.status], [216, 'claimable'], 'registered once Firebase is back');

// A write that never reached Firebase before the process stopped.
sicar.add(217);
let pendingPass;
{
  const stuck = makeConnector({
    stateDir,
    source: sicar,
    hooks: {
      beforeWrite: ({ sale }) => {
        if (sale.venId === 217) goOffline(stuck.database);
      },
    },
  });
  live.connector.stop();
  await dropApp(live.app);
  await ready(stuck.connector);
  pendingPass = stuck.connector.runSalesOnce();
  await sleep(300);
  eq(await value('goldInvoices/granada_1_217'), null, 'write still waiting');
  eq(JSON.parse(readFileSync(join(stateDir, 'gold-invoice-cursor.granada.json'), 'utf8')).cursor, 216, 'cursor file not advanced while waiting');
  stuck.connector.stop();
  await dropApp(stuck.app); // the process "stops": its queued write is gone
}
live = makeConnector({ stateDir, source: sicar });
await ready(live.connector);
expectOk(await live.connector.runSalesOnce(), 'pass after the stop');
eq((await value('goldInvoices/granada_1_217'))?.status, 'claimable', 'the sale is read again and registered');
const allTokens = await tokensOf();
const allInvoices = Object.fromEntries(await invoicesOf());
eq(allTokens.length, Object.values(allInvoices).filter((invoice) => invoice.status === 'claimable' || invoice.claim).length, 'no orphan token');
for (const [hash, entry] of allTokens) assert.equal(allInvoices[entry.invoiceId].tokenHash, hash);
checks += 1;
void pendingPass;

// Confirmed by Firebase, but the process stopped before saving the cursor.
sicar.add(218);
let failOnce = true;
{
  const crashing = makeConnector({
    stateDir,
    source: sicar,
    hooks: {
      afterWrite: ({ sale }) => {
        if (sale.venId === 218 && failOnce) {
          failOnce = false;
          throw new Error('process stopped');
        }
      },
    },
  });
  live.connector.stop();
  await dropApp(live.app);
  await ready(crashing.connector);
  result = await crashing.connector.runSalesOnce();
  ok(result.error, 'stopped after the write');
  eq(crashing.connector.state.cursor, 217, 'cursor not saved');
  const tokenCount = (await tokensOf()).length;
  const tokenHash = (await value('goldInvoices/granada_1_218')).tokenHash;
  expectOk(await crashing.connector.runSalesOnce(), 'pass after the stop');
  eq([crashing.connector.state.cursor, (await tokensOf()).length, (await value('goldInvoices/granada_1_218')).tokenHash], [218, tokenCount, tokenHash], 'same invoice and token, no second one');
  eq(queueOf(await display()).filter((id) => id === 'granada_1_218').length, 1, 'queued once');
  live = crashing;
}

// Detected long after the sale (reconnection): listed, never shown alone.
sicar.add(219, { at: Date.now() - 45 * MINUTE });
expectOk(await live.connector.runSalesOnce(), 'late sale');
node = await display();
eq([node.tickets.granada_1_219.recovered, node.tickets.granada_1_219.status, Boolean(node.tickets.granada_1_219.token)], [true, 'available', true], 'recovered ticket keeps its QR for the list');
ok(node.current !== 'granada_1_219' && !queueOf(node).includes('granada_1_219'), 'recovered ticket never goes on stage by itself');
eq((await value('goldInvoices/granada_1_219')).recovered, true, 'invoice marked recovered');

// Online order with the exact quote link (V7): no QR, its message on screen.
{
  const linked = fakeSicar({ quoteLinkColumn: 'cot_id' });
  const linkedDir = newStateDir();
  const other = makeConnector({ stateDir: linkedDir, source: linked });
  live.connector.stop();
  await dropApp(live.app);
  await ready(other.connector);
  await other.connector.runSalesOnce();
  linked.add(301, { cotId: 501 });
  linked.add(302, { cotId: 777 });
  expectOk(await other.connector.runSalesOnce(), 'linked pass');
  // Instance 1 again: the same branch's other fake SICAR shares the key space.
  const online = await value('goldInvoices/granada_1_301');
  eq([online.status, online.orderKey, online.orderRef, online.tokenHash], ['linked_online', 'orderA', '#131', undefined], 'linked online order');
  const onlineTicket = (await display()).tickets.granada_1_301;
  eq([onlineTicket.status, onlineTicket.orderRef, onlineTicket.token], ['online', '#131', undefined], 'display shows the order message');
  ok(queueOf(await display()).includes('granada_1_301') || (await display()).current === 'granada_1_301', 'online message takes its turn');
  eq((await value('goldInvoices/granada_1_302')).status, 'claimable', 'a quote that is not an active online order');
  other.connector.stop();
  await dropApp(other.app);
  live = makeConnector({ stateDir, source: sicar });
  await ready(live.connector);
}

// Annulments and returns.
const tokenOf = async (invoiceId) => (await display()).tickets[invoiceId].token;
const claimToken202 = await tokenOf('granada_1_202');
const claimToken204 = await tokenOf('granada_1_204');
eq((await call({ action: 'claim', token: claimToken204 }, 'c2')).status, 200, 'c2 claims invoice 204');
const balanceBefore = await value('storeRewardAccounts/c2/pointsBalance');
sicar.setStatus(202, -1); // before the claim
sicar.setStatus(204, -1); // after the claim
expectOk(await live.connector.runStatusOnce(), 'status pass with annulments');
eq(await value('goldInvoices/granada_1_202/status'), 'voided', 'annulled before the claim');
eq([(await display()).tickets.granada_1_202.status, (await display()).tickets.granada_1_202.token], ['voided', undefined], 'display withdraws it');
response = await call({ action: 'claim', token: claimToken202 }, 'c3');
eq([response.status, response.body.code], [410, 'VOIDED'], 'its QR no longer works');
eq(await value('goldInvoices/granada_1_204/status'), 'voided', 'annulled after the claim');
eq((await value('storeRewardAccounts/c2/pointsBalance')) - balanceBefore, -53, 'points taken back');
ok(await value('storeRewardTransactions/c2/reversed_inv_granada_1_204'), 'reversal movement');
ok(await value('storeRewardTransactions/c2/earned_inv_granada_1_204'), 'original movement kept');
ok(!queueOf(await display()).includes('granada_1_202'), 'out of the queue');
const statusCheck = await value('goldConnectorState/granada/lastStatusCheckAt');
ok(statusCheck > Date.now() - MINUTE, 'status check time written');
expectOk(await live.connector.runStatusOnce(), 'status pass again');
eq((await value('storeRewardAccounts/c2/pointsBalance')) - balanceBefore, -53, 'an annulment is taken once');

// Partial return after the claim, then before it, then a full return.
eq((await call({ action: 'claim', token: await tokenOf('granada_1_205') }, 'c3')).status, 200, 'c3 claims invoice 205');
const c3Before = await value('storeRewardAccounts/c3/pointsBalance');
sicar.addReturn(205, 'D1', 130);
sicar.addReturn(214, 'D2', 130);
sicar.addReturn(215, 'D3', 530);
expectOk(await live.connector.runStatusOnce(), 'status pass with returns');
eq((await value('storeRewardAccounts/c3/pointsBalance')) - c3Before, -13, 'return after the claim: only the difference');
ok(await value('storeRewardTransactions/c3/adj_inv_granada_1_205_D1'), 'adjustment movement');
eq([await value('goldInvoices/granada_1_214/points'), (await display()).tickets.granada_1_214.points], [40, 40], 'return before the claim: QR worth what is left');
eq([await value('goldInvoices/granada_1_215/status'), (await display()).tickets.granada_1_215.status], ['returned', 'voided'], 'full return before the claim ends the QR');
expectOk(await live.connector.runStatusOnce(), 'status pass, same returns');
eq((await value('storeRewardAccounts/c3/pointsBalance')) - c3Before, -13, 'a return document counts once');

// A sale first seen pending, valid later.
sicar.setStatus(213, 1);
expectOk(await live.connector.runStatusOnce(), 'pending sale turns valid');
eq((await value('goldInvoices/granada_1_213'))?.status, 'claimable', 'registered when valid');
eq(live.connector.state.pending['213'], undefined, 'no longer watched as pending');

// Without the function, an annulment keeps claims closed (stale status check).
{
  const blocked = makeConnector({
    stateDir,
    source: sicar,
    callFunction: async () => {
      throw Object.assign(new Error('sin red'), { code: 'NETWORK' });
    },
  });
  live.connector.stop();
  await dropApp(live.app);
  await ready(blocked.connector);
  await db.ref('goldConnectorState/granada/lastStatusCheckAt').set(Date.now() - 20 * MINUTE);
  sicar.setStatus(208, -1);
  result = expectOk(await blocked.connector.runStatusOnce(), 'status pass without the function');
  eq(result.unreported, 1, 'the annulment is still pending');
  ok((await value('goldConnectorState/granada/lastStatusCheckAt')) < Date.now() - 15 * MINUTE, 'status check not refreshed');
  eq((await display()).tickets.granada_1_208.status, 'voided', 'the display withdraws it anyway');
  await waitFor(async () => String(await value('goldConnectorState/granada/lastError')).includes('granada_1_208'), 'error mirrored');
  checks += 1; // the error is visible to the admin
  response = await call({ action: 'claim', token: await tokenOf('granada_1_216') }, 'c1');
  eq([response.status, response.body.code], [503, 'CONNECTOR_STALE'], 'claims wait for the connector');
  blocked.connector.stop();
  await dropApp(blocked.app);
  live = makeConnector({ stateDir, source: sicar });
  await ready(live.connector);
  expectOk(await live.connector.runStatusOnce(), 'status pass with the function back');
  eq(await value('goldInvoices/granada_1_208/status'), 'voided', 'annulment delivered later');
  ok((await value('goldConnectorState/granada/lastStatusCheckAt')) > Date.now() - MINUTE, 'claims open again');
}

// Program off: sales are not registered; the display says so.
await db.ref('goldInvoiceSettings/enabled').set(false);
await waitFor(() => live.connector.runtime.settings.enabled === false, 'settings off');
sicar.add(220);
expectOk(await live.connector.runSalesOnce(), 'pass with the program off');
eq([await value('goldInvoices/granada_1_220'), live.connector.state.cursor], [null, 220], 'no invoice while off, cursor moves on');
eq((await display()).programEnabled, false, 'display shows the program off');
await db.ref('goldInvoiceSettings/enabled').set(true);
await waitFor(() => live.connector.runtime.settings.enabled === true, 'settings on');

// The waiting screen and housekeeping.
await sleep(950);
for (let round = 0; round < 12; round += 1) {
  await live.connector.runDisplayOnce();
  await sleep(320);
}
await sleep(950);
expectOk(await live.connector.runDisplayOnce(), 'display pass after the queue');
node = await display();
eq([node.current ?? null, node.queue ?? null], [null, null], 'without a queue, back to the waiting screen');
await db.ref('goldDisplays/granada_caja3/tickets').update({
  granada_1_150: { ref: '150', soldAt: Date.now() - 3 * DAY, status: 'claimed', generatedAt: Date.now() - 3 * DAY },
  granada_1_151: { ref: '151', soldAt: Date.now() - 2 * HOUR, status: 'available', token: 'AbCdEfGhIjKlMnOpQrSt_-', generatedAt: Date.now() - 25 * HOUR, expiresAt: Date.now() - HOUR },
});
await waitFor(async () => Boolean(live.connector.runtime.displays.get('granada_caja3').node?.tickets?.granada_1_151), 'housekeeping fixtures');
expectOk(await live.connector.runHousekeepingOnce(), 'housekeeping');
node = await display();
eq(node.tickets.granada_1_150, undefined, 'tickets older than yesterday removed');
eq([node.tickets.granada_1_151.status, node.tickets.granada_1_151.token], ['expired', undefined], 'expired ticket loses its token');
eq(node.tickets.granada_1_216.status, 'available', 'current tickets kept');

// No personal data on the display, ever.
ok(!/TV-|Cliente|nombre|telefono|correo/i.test(JSON.stringify(await display())), 'display without personal data');

live.connector.stop();
await dropApp(live.app);
await Promise.all([...clientApps].map(dropApp));
stateDirs.forEach((dir) => existsSync(dir) && rmSync(dir, { recursive: true, force: true }));
console.log(`OK gold connector: ${checks} checks. Fake SICAR and local emulator only; nothing in production.`);
process.exit(0);
