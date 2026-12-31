// Store prices from SICAR on their own (scripts/sicarPriceSync.mjs), against
// the Realtime Database emulator with the repository's rules and a simulated
// SICAR. Nothing here reaches SICAR, Firebase or the real store.
//
//   npx firebase-tools emulators:exec --only database --project demo-sicar-price \
//     --config firebase.sicar-price-test.json "npm run test:sicar-price-sync"
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deleteApp, initializeApp as initializeClientApp, setLogLevel } from 'firebase/app';
import { connectDatabaseEmulator, get, getDatabase as getClientDatabase, ref } from 'firebase/database';
import { initializeApp } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';
import {
  SICAR_PRICE_SYNC_INTERVAL_MS,
  createSicarPriceSyncManager,
  planSicarPriceUpdates,
} from './sicarPriceSync.mjs';

setLogLevel('error'); // the refused writes below are expected
const NAMESPACE = 'demo-sicar-price';
const HOST = '127.0.0.1';
const PORT = 19410;
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== `${HOST}:${PORT}`) {
  throw new Error('Run through firebase emulators:exec with firebase.sicar-price-test.json (database 19410).');
}
process.env.FIREBASE_DATABASE_URL = `https://${NAMESPACE}.firebaseio.com`;
// The emulator starts without rules for this namespace: load the repository's.
const RULES = JSON.parse(await readFile('firebase.database.rules.json', 'utf8'));
const loadRules = async (rules) => {
  const response = await fetch(`http://${HOST}:${PORT}/.settings/rules.json?ns=${NAMESPACE}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(rules),
  });
  assert.ok(response.ok, await response.text());
};
await loadRules(RULES);

let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const ok = (value, message) => { assert.ok(value, message); checks++; };

const linked = (price, extra = {}) => ({ source: 'sicar', sicarPrice: price, syncedAt: '2026-12-01T00:00:00.000Z', sicarName: 'X', overrides: { name: true, price: false, image: true }, ...extra });
const product = (code, price, more = {}) => ({ code, name: `Producto ${code}`, price, unit: 'lb', active: true, image: `https://example.com/${code}.jpg`, ...more });
const CATALOG = {
  '00010': product('00010', 100, { sync: linked(100) }),
  '00020': product('00020', 50, { sync: linked(50) }),
  '00030': product('00030', 80, { sync: linked(75, { overrides: { name: true, price: true, image: true } }) }),
  '00040': product('00040', 70),
  '00050': product('00050', 100, { sync: linked(100) }),
  '00060': product('00060', 200, { sync: linked(200), branchSettings: { granada: { active: true, price: 200, updatedBy: 'sicar:ana', updatedAt: 1 }, masaya: { active: true, price: 999, updatedBy: 'sicar:luis', updatedAt: 1 } } }),
  '00070': product('00070', 200, { sync: linked(200), branchSettings: { granada: { active: true, price: 190, updatedBy: 'maria', updatedAt: 1 } } }),
  '00080': product('00080', 150, { sync: linked(150), branchSettings: { granada: { active: false, price: 150, updatedBy: 'maria', updatedAt: 1 } } }),
  '00090': product('00090', 10, { active: false, sync: linked(10) }),
  '00100': product('00100', 40, { sync: linked(40) }),
  BOX_LOMO: product('BOX_LOMO', 2400, { unit: 'caja', boxSale: { poundsPerBox: 10, pricePerPound: 240 }, sync: linked(2400) }),
};
// What SICAR answers (price with tax). 00100 is not in SICAR any more.
const SICAR = { '00010': 120, '00020': 50, '00030': 90, '00040': 75, '00050': 300, '00060': 210, '00070': 210, '00080': 160, '00090': 11, BOX_LOMO: 9999, '00999': 5 };
const rowsFor = (codes, table = SICAR) => codes.filter((code) => table[code]).map((code) => ({ code, price: table[code], name: `SICAR ${code}` }));

// ---------------------------------------------------------------------------
// 1. The plan, without Firebase
// ---------------------------------------------------------------------------
{
  const now = Date.UTC(2026, 11, 31, 16);
  const plan = planSicarPriceUpdates({ catalog: CATALOG, sicarRows: rowsFor(Object.keys(SICAR)), now });
  eq(plan.updates, {
    '00010/price': 120, '00010/sync/sicarPrice': 120, '00010/sync/syncedAt': new Date(now).toISOString(),
    '00060/price': 210, '00060/sync/sicarPrice': 210, '00060/sync/syncedAt': new Date(now).toISOString(),
    '00060/branchSettings/granada/price': 210, '00060/branchSettings/granada/updatedAt': now, '00060/branchSettings/granada/updatedBy': 'sicar:auto',
    '00070/price': 210, '00070/sync/sicarPrice': 210, '00070/sync/syncedAt': new Date(now).toISOString(),
    '00080/price': 160, '00080/sync/sicarPrice': 160, '00080/sync/syncedAt': new Date(now).toISOString(),
    '00080/branchSettings/granada/price': 160, '00080/branchSettings/granada/updatedAt': now, '00080/branchSettings/granada/updatedBy': 'sicar:auto',
    '00090/price': 11, '00090/sync/sicarPrice': 11, '00090/sync/syncedAt': new Date(now).toISOString(),
  }, 'only the prices that follow SICAR and changed');
  eq(plan.manual.sort(), ['00030', '00070'], 'a "Precio manual" and a Granada price typed by hand are left alone');
  eq(plan.unlinked, ['00040'], 'a product not linked to SICAR is left alone');
  eq(plan.review, [{ code: '00050', from: 100, to: 300 }], 'tripling is not applied on its own');
  eq(Object.keys(plan.updates).some((path) => path.startsWith('BOX_')), false, 'box sales keep their own price');
  eq(Object.keys(plan.updates).some((path) => path.includes('masaya')), false, 'Masaya is not touched');

  const limits = (from, to) => planSicarPriceUpdates({ catalog: { A: product('A', from, { sync: linked(from) }) }, sicarRows: [{ code: 'A', price: to }] });
  eq(Object.keys(limits(100, 50).updates).length, 3, 'half is applied');
  eq(limits(100, 49.99).review.length, 1, 'less than half waits for review');
  eq(Object.keys(limits(100, 200).updates).length, 3, 'double is applied');
  eq(limits(100, 200.01).review.length, 1, 'more than double waits for review');
  eq(Object.keys(limits(0, 80).updates).length, 3, 'a product without a price gets SICAR\'s');
  eq(planSicarPriceUpdates({ catalog: CATALOG, sicarRows: [{ code: '00010', price: 0 }, { code: '00020', price: -4 }, { code: '00060', price: 'x' }] }).changed, [], 'no zero, negative or unreadable price');
  eq(planSicarPriceUpdates({ catalog: { 'otra-clave': product('00010', 100, { sync: linked(100) }) }, sicarRows: [{ code: '00010', price: 120 }] }).changed, [], 'only products stored under their code, like the buttons');
  eq(planSicarPriceUpdates({ catalog: CATALOG, sicarRows: [{ code: '00010', price: 100.004 }] }).changed, [], 'cents rounding is no change');
}

// ---------------------------------------------------------------------------
// 2. Against the emulator, as Granada's integrator (admin session)
// ---------------------------------------------------------------------------
const adminDb = getDatabase(initializeApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }));
const clientApps = [];
const clientDb = (uid) => {
  const app = initializeClientApp({ projectId: NAMESPACE, databaseURL: process.env.FIREBASE_DATABASE_URL }, `client-${uid}-${clientApps.length}`);
  clientApps.push(app);
  const database = getClientDatabase(app);
  connectDatabaseEmulator(database, HOST, PORT, uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined);
  return database;
};
const val = async (path) => (await adminDb.ref(path).get()).val();
const seed = async () => {
  await adminDb.ref().set({
    userRoles: { 'integrador-granada': { role: 'admin' }, 'admin-granada': { role: 'branch_admin', branchId: 'granada' } },
    storeCatalog: CATALOG,
    storeCatalogMeta: { updatedAt: 1000, updatedAtIso: new Date(1000).toISOString() },
  });
};
const quiet = { log() {}, warn() {}, error() {} };
let clock = Date.UTC(2026, 11, 31, 16);
const managerFor = (uid, fetchSicarPrices, extra = {}) => {
  const database = clientDb(uid);
  const calls = [];
  const manager = createSicarPriceSyncManager({
    getDatabase: () => database,
    fetchSicarPrices: async (codes) => { calls.push([...codes].sort()); return fetchSicarPrices(codes); },
    now: () => clock,
    log: quiet,
    ...extra,
  });
  return { manager, calls };
};

{
  await seed();
  const { manager, calls } = managerFor('integrador-granada', (codes) => rowsFor(codes));
  const result = await manager.runOnce();
  eq(calls, [['00010', '00020', '00030', '00050', '00060', '00070', '00080', '00090', '00100']], 'SICAR is asked only for products linked to it, no boxes');
  eq([result.ok, result.changed, result.manual, result.unlinked, result.missing, result.review, result.reviewCount],
    [true, 7, 2, 0, 1, ['00050'], 1], 'the run counts what it did and what it left');
  eq(await val('storeCatalog/00010/price'), 120, 'a SICAR price change reaches the store');
  eq(await val('storeCatalog/00010/sync/sicarPrice'), 120, 'and its last SICAR price');
  eq(await val('storeCatalog/00060/branchSettings/granada/price'), 210, 'Granada\'s own price follows SICAR');
  eq(await val('storeCatalog/00060/branchSettings/granada/updatedBy'), 'sicar:auto', 'marked as written by SICAR');
  eq(await val('storeCatalog/00080/branchSettings/granada'), { active: false, price: 160, updatedBy: 'sicar:auto', updatedAt: clock }, 'a Granada price still equal to SICAR\'s follows it; its other settings stay');
  eq(await val('storeCatalog/00070/branchSettings/granada/price'), 190, 'a Granada price typed by hand stays');
  eq(await val('storeCatalog/00030'), CATALOG['00030'], '"Precio manual" stays as it was');
  eq(await val('storeCatalog/00040'), CATALOG['00040'], 'a product not linked to SICAR stays');
  eq(await val('storeCatalog/00050'), CATALOG['00050'], 'a price that would triple stays, for review');
  eq(await val('storeCatalog/BOX_LOMO'), CATALOG.BOX_LOMO, 'a box sale stays');
  eq(await val('storeCatalog/00060/branchSettings/masaya'), CATALOG['00060'].branchSettings.masaya, 'Masaya stays');
  const changedProduct = await val('storeCatalog/00010');
  eq({ ...changedProduct, price: 100, sync: { ...changedProduct.sync, sicarPrice: 100, syncedAt: CATALOG['00010'].sync.syncedAt } }, CATALOG['00010'], 'nothing else of the product changes');
  const meta = await val('storeCatalogMeta');
  eq(meta.updatedAt, clock, 'the stores are told to download the catalog again');
  eq(meta.sicarPriceSync.changedAt, clock, 'the status says when prices changed');

  // Nothing changed in SICAR: no writes to the catalog and the stores keep their copy.
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  const before = await val('storeCatalog');
  const second = await manager.runOnce();
  eq([second.ok, second.changed], [true, 0], 'a second run finds nothing to change');
  eq(await val('storeCatalog'), before, 'the catalog is not written');
  eq((await val('storeCatalogMeta')).updatedAt, clock - SICAR_PRICE_SYNC_INTERVAL_MS, 'the stores do not download the catalog again');
  eq((await val('storeCatalogMeta/sicarPriceSync')).checkedAt, clock, 'only the check time moves');
  eq((await val('storeCatalogMeta/sicarPriceSync')).changedAt, clock - SICAR_PRICE_SYNC_INTERVAL_MS, 'the last change time stays');

  // A price set by hand afterwards is respected on the next run.
  await adminDb.ref('storeCatalog/00020').update({ price: 45, 'sync/overrides/price': true });
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  eq((await manager.runOnce()).changed, 0, 'a price set by hand is not reverted');
  eq(await val('storeCatalog/00020/price'), 45, 'it stays');

  // SICAR down: nothing changes and the status says where it failed, without the error text.
  const down = managerFor('integrador-granada', () => { throw new Error('mysql.exe: Access denied for user root@localhost (password)'); });
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  const catalogBefore = await val('storeCatalog');
  const failed = await down.manager.runOnce();
  eq([failed.ok, failed.failedAt], [false, 'sicar'], 'SICAR down is reported');
  eq(await val('storeCatalog'), catalogBefore, 'and nothing is written');
  const status = await val('storeCatalogMeta/sicarPriceSync');
  eq(status.ok, false, 'the status shows the failure');
  ok(!JSON.stringify(status).includes('mysql') && !JSON.stringify(status).includes('password'), 'without the error text (the node is public)');
  eq((await managerFor('integrador-granada', () => []).manager.runOnce()).failedAt, 'sicar', 'an empty answer from SICAR is a failure, not "all gone"');

  // Anyone can read the status (the store reads storeCatalogMeta), nobody else writes it.
  const anonymous = clientDb(null);
  ok((await get(ref(anonymous, 'storeCatalogMeta/sicarPriceSync'))).exists(), 'the status is readable like the rest of storeCatalogMeta');
}

// ---------------------------------------------------------------------------
// 3. Rules: only an admin session can write prices
// ---------------------------------------------------------------------------
{
  await seed();
  const { manager } = managerFor('admin-granada', (codes) => rowsFor(codes));
  const result = await manager.runOnce();
  eq([result.ok, result.failedAt], [false, 'firebase'], 'a branch admin session cannot write the master prices');
  eq(await val('storeCatalog'), CATALOG, 'and nothing changed');
}

// ---------------------------------------------------------------------------
// 4. On its own: first run after a minute, then every 30 minutes, one at a time
// ---------------------------------------------------------------------------
{
  await seed();
  let resolveSicar;
  let asked = 0;
  const { manager } = managerFor('integrador-granada', (codes) => {
    asked++;
    return new Promise((resolve) => { resolveSicar = () => resolve(rowsFor(codes)); });
  }, { firstRunMs: 30, intervalMs: 60 });
  await manager.initAutoSync();
  await new Promise((resolve) => setTimeout(resolve, 200));
  eq(asked, 1, 'a run still waiting for SICAR is not started again');
  resolveSicar();
  await new Promise((resolve) => setTimeout(resolve, 150));
  ok(asked >= 2, 'the next run starts on the interval');
  resolveSicar?.();
  manager.stop();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const after = asked;
  await new Promise((resolve) => setTimeout(resolve, 200));
  eq(asked, after, 'stop() stops it');
  eq(await val('storeCatalog/00010/price'), 120, 'the automatic run wrote the change');
  eq(SICAR_PRICE_SYNC_INTERVAL_MS, 30 * 60 * 1000, 'every 30 minutes');
}

// ---------------------------------------------------------------------------
// 5. Prices written but the stores not told (storeCatalogMeta refused once):
//    the next run tells them, even with nothing new from SICAR
// ---------------------------------------------------------------------------
{
  await seed();
  const { manager } = managerFor('integrador-granada', (codes) => rowsFor(codes));
  const noMeta = structuredClone(RULES);
  noMeta.rules.storeCatalogMeta = { '.read': true, '.write': false };
  await loadRules(noMeta);
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  const refused = await manager.runOnce();
  eq([refused.ok, refused.failedAt], [false, 'firebase'], 'the refused meta write is a failure');
  eq(await val('storeCatalog/00010/price'), 120, 'the prices were written');
  eq((await val('storeCatalogMeta')).updatedAt, 1000, 'but the stores were not told');
  await loadRules(RULES);
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  const retried = await manager.runOnce();
  eq([retried.ok, retried.changed], [true, 0], 'nothing new from SICAR');
  eq((await val('storeCatalogMeta')).updatedAt, clock, 'and the stores are told now');
  clock += SICAR_PRICE_SYNC_INTERVAL_MS;
  await manager.runOnce();
  eq((await val('storeCatalogMeta')).updatedAt, clock - SICAR_PRICE_SYNC_INTERVAL_MS, 'only once');
}

await Promise.all(clientApps.map((app) => deleteApp(app)));
console.log(`SICAR prices on their own: ${checks} checks passed.`);
process.exit(0);
