// Laboratorio: the lab build never uses the real Firebase, and a lab deploy's
// functions never touch real data, Powertranz production or Poket.
//   npm run test:lab
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { IS_LAB, readLabFirebaseConfig as readLab, resolveFunctionOrigin } from '../src/services/labEnvironment.js';
import { assertLabFirebase, isLabDeploy, labOrigin } from '../netlify/functions/_shared/labGuard.mjs';
import { DEPLOY_CONTEXT, DEPLOY_PRIME_URL } from '../netlify/functions/_shared/deployContext.mjs';
import { renderDeployContext } from './writeDeployContext.mjs';
import { bacReturnOrigin, getBacConfig } from '../netlify/functions/_shared/bacPayments.mjs';
import { getFirebaseAdmin, getPoketConfig } from '../netlify/functions/_shared/poket.mjs';

// The real config lives only in src/firebase.js (QA builds replace that file).
const FIREBASE_SOURCE = readFileSync(new URL('../src/firebase.js', import.meta.url), 'utf8');
const PRODUCTION_FIREBASE_CONFIG = Object.freeze(
  new Function(`return ${FIREBASE_SOURCE.match(/const PRODUCTION_FIREBASE_CONFIG = (\{[\s\S]*?\});/)[1]}`)()
);
const readLabFirebaseConfig = (raw) => readLab(raw, PRODUCTION_FIREBASE_CONFIG);
const LAB = {
  apiKey: 'lab-api-key',
  authDomain: 'sanmartin-lab.firebaseapp.com',
  databaseURL: 'https://sanmartin-lab-default-rtdb.firebaseio.com',
  projectId: 'sanmartin-lab',
  storageBucket: 'sanmartin-lab.firebasestorage.app',
  messagingSenderId: '111',
  appId: '1:111:web:abc',
};
const PRIME = 'https://bac-lab--sanmartin.netlify.app';
const BRANCH = { context: 'branch-deploy', primeUrl: PRIME };
const PRODUCTION = { context: 'production', primeUrl: 'https://main--sanmartin.netlify.app' };
const BAC_ENV = { BAC_PTZ_ID: '1', BAC_PTZ_PASSWORD: 'x', BAC_HPP_PAGESET: 'PTZ/test', BAC_HPP_PAGENAME: 'page' };

test('without a lab config the app uses the real Firebase, untouched', () => {
  assert.equal(IS_LAB, false);
  assert.equal(PRODUCTION_FIREBASE_CONFIG.projectId, 'comanda-digital-ac1ec');
  for (const raw of [undefined, null, '', '   ']) assert.equal(readLabFirebaseConfig(raw), null);
  assert.match(
    FIREBASE_SOURCE,
    /const firebaseConfig = readLabFirebaseConfig\(LAB_FIREBASE_CONFIG_RAW, PRODUCTION_FIREBASE_CONFIG\) \|\| PRODUCTION_FIREBASE_CONFIG;\s+const app = initializeApp\(firebaseConfig\);/
  );
  // QA builds must not even contain the real project's name: it stays in firebase.js.
  const labSource = readFileSync(new URL('../src/services/labEnvironment.js', import.meta.url), 'utf8');
  assert.ok(!labSource.includes('comanda-digital-ac1ec'));
});

test('a lab config is read as the lab project', () => {
  const config = readLabFirebaseConfig(JSON.stringify({ ...LAB, extra: 'ignored', apiKey: ` ${LAB.apiKey} ` }));
  assert.deepEqual(config, LAB);
  assert.ok(Object.isFrozen(config));
  const europe = readLabFirebaseConfig(JSON.stringify({ ...LAB, databaseURL: 'https://sanmartin-lab-default-rtdb.europe-west1.firebasedatabase.app' }));
  assert.equal(europe.projectId, 'sanmartin-lab');
});

test('a doubtful lab config stops the app instead of using the real project', () => {
  const refuse = (raw, pattern) => assert.throws(() => readLabFirebaseConfig(raw), pattern, String(raw).slice(0, 80));
  refuse('{not json', /JSON válido/);
  refuse('[1]', /objeto/);
  refuse('"text"', /objeto/);
  refuse(JSON.stringify({ ...LAB, appId: '' }), /falta appId/);
  refuse(JSON.stringify({ ...LAB, databaseURL: undefined }), /falta databaseURL/);
  refuse(JSON.stringify({ ...LAB, databaseURL: 'http://sanmartin-lab-default-rtdb.firebaseio.com' }), /Realtime Database/);
  refuse(JSON.stringify({ ...LAB, databaseURL: 'https://evil.example/db' }), /Realtime Database/);
  refuse(JSON.stringify({ ...LAB, databaseURL: 'https://x.firebaseio.com.evil.example' }), /Realtime Database/);
  refuse(JSON.stringify({ ...LAB, databaseURL: 'nada' }), /no es una dirección/);
  refuse(JSON.stringify(PRODUCTION_FIREBASE_CONFIG), /tienda real/);
  refuse(JSON.stringify({ ...LAB, databaseURL: PRODUCTION_FIREBASE_CONFIG.databaseURL }), /tienda real/);
  refuse(JSON.stringify({ ...LAB, projectId: 'comanda-digital-ac1ec' }), /tienda real/);
  refuse(JSON.stringify({ ...LAB, apiKey: PRODUCTION_FIREBASE_CONFIG.apiKey }), /tienda real/);
  refuse(JSON.stringify({ ...LAB, authDomain: 'comanda-digital-ac1ec.web.app' }), /tienda real/);
  assert.throws(() => readLab(JSON.stringify(LAB), undefined), /configuración real/);
});

test('the lab calls its own functions; the real app keeps its addresses', () => {
  const location = { origin: PRIME };
  assert.equal(resolveFunctionOrigin('', 'https://tienda.sanmartinsr.com', { lab: false, location }), 'https://tienda.sanmartinsr.com');
  assert.equal(resolveFunctionOrigin(undefined, 'https://admintv.sanmartinsr.com/', { lab: false, location }), 'https://admintv.sanmartinsr.com');
  assert.equal(resolveFunctionOrigin('', 'https://tienda.sanmartinsr.com', { lab: true, location }), PRIME);
  assert.equal(resolveFunctionOrigin('https://other.example/', 'https://tienda.sanmartinsr.com', { lab: true, location }), 'https://other.example');
  assert.throws(() => resolveFunctionOrigin('', 'https://tienda.sanmartinsr.com', { lab: true, location: undefined }), /dirección/);
});

test('the build records the deploy context safely', () => {
  assert.equal(DEPLOY_CONTEXT, '');
  assert.equal(DEPLOY_PRIME_URL, '');
  const written = renderDeployContext({ context: 'branch-deploy', primeUrl: `${PRIME}/path?x=1` });
  assert.match(written, /DEPLOY_CONTEXT = "branch-deploy";/);
  assert.match(written, new RegExp(`DEPLOY_PRIME_URL = "${PRIME.replace(/[.]/g, '\\.')}";`));
  const hostile = renderDeployContext({ context: '"; process.exit(1); "', primeUrl: 'javascript:alert(1)' });
  assert.match(hostile, /DEPLOY_CONTEXT = "";/);
  assert.match(hostile, /DEPLOY_PRIME_URL = "";/);
  assert.match(renderDeployContext({ context: 'production', primeUrl: 'http://plain.example' }), /DEPLOY_PRIME_URL = "";/);
  assert.match(renderDeployContext(), /DEPLOY_CONTEXT = "";/);
});

test('only a known non-production deploy is a lab', () => {
  assert.equal(isLabDeploy({ context: '' }), false);
  assert.equal(isLabDeploy(PRODUCTION), false);
  assert.equal(isLabDeploy(BRANCH), true);
  assert.equal(isLabDeploy({ context: 'deploy-preview' }), true);
  assert.equal(isLabDeploy(), false);
  assert.equal(labOrigin(BRANCH), PRIME);
  assert.equal(labOrigin(PRODUCTION), '');
});

test('a lab deploy refuses the real Firebase, even with inherited variables', () => {
  const real = { databaseURL: 'https://comanda-digital-ac1ec-default-rtdb.firebaseio.com', projectId: 'comanda-digital-ac1ec' };
  assert.doesNotThrow(() => assertLabFirebase(real, PRODUCTION));
  assert.doesNotThrow(() => assertLabFirebase(real, { context: '' }));
  assert.throws(() => assertLabFirebase(real, BRANCH), /tienda real/);
  assert.throws(() => assertLabFirebase({ databaseURL: LAB.databaseURL, projectId: 'comanda-digital-ac1ec' }, BRANCH), /tienda real/);
  assert.throws(() => assertLabFirebase({ databaseURL: real.databaseURL, projectId: 'sanmartin-lab' }, BRANCH), /tienda real/);
  assert.throws(() => assertLabFirebase({ databaseURL: LAB.databaseURL, projectId: '' }, BRANCH), /proyecto/);
  assert.doesNotThrow(() => assertLabFirebase({ databaseURL: LAB.databaseURL, projectId: 'sanmartin-lab' }, BRANCH));
});

test('Firebase Admin checks the lab before connecting', () => {
  const saved = { url: process.env.FIREBASE_DATABASE_URL, account: process.env.FIREBASE_SERVICE_ACCOUNT_JSON };
  try {
    process.env.FIREBASE_DATABASE_URL = 'https://comanda-digital-ac1ec-default-rtdb.firebaseio.com';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'comanda-digital-ac1ec', client_email: 'x@y', private_key: 'not-a-key' });
    assert.throws(() => getFirebaseAdmin(BRANCH), (error) => error.code === 'LAB_GUARD');
    // The real site goes on to connect as before (here it fails on the fake key, not on the guard).
    assert.throws(() => getFirebaseAdmin(PRODUCTION), (error) => error.code !== 'LAB_GUARD');
  } finally {
    if (saved.url === undefined) delete process.env.FIREBASE_DATABASE_URL; else process.env.FIREBASE_DATABASE_URL = saved.url;
    if (saved.account === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON; else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saved.account;
  }
});

test('a lab deploy never calls Poket', () => {
  assert.throws(() => getPoketConfig(BRANCH), (error) => error.code === 'LAB_GUARD');
  assert.throws(() => getPoketConfig(PRODUCTION), (error) => error.code !== 'LAB_GUARD');
});

test('BAC in a lab: staging only, and the bank answers to the lab', () => {
  const config = getBacConfig(BAC_ENV, BRANCH);
  assert.equal(config.environment, 'staging');
  assert.equal(config.responseUrl, `${PRIME}/.netlify/functions/bac-payment-response`);
  assert.equal(config.returnOrigin, PRIME);
  assert.equal(bacReturnOrigin({}, BRANCH), PRIME);

  const refuse = (env, deploy, pattern) => assert.throws(() => getBacConfig({ ...BAC_ENV, ...env }, deploy), pattern);
  refuse({ BAC_PTZ_ENV: 'production' }, BRANCH, /solo usa staging/);
  refuse({ BAC_RESPONSE_URL: 'https://tienda.sanmartinsr.com/.netlify/functions/bac-payment-response' }, BRANCH, /no a la tienda real/);
  refuse({ BAC_RETURN_ORIGIN: 'https://tienda.sanmartinsr.com' }, BRANCH, /no a la tienda real/);
  refuse({}, { context: 'branch-deploy', primeUrl: '' }, /https|no a la tienda real/);
  assert.equal(bacReturnOrigin({}, { context: 'branch-deploy', primeUrl: '' }), '');
});

test('BAC on the real site is unchanged', () => {
  for (const deploy of [PRODUCTION, { context: '' }]) {
    const config = getBacConfig(BAC_ENV, deploy);
    assert.equal(config.responseUrl, 'https://tienda.sanmartinsr.com/.netlify/functions/bac-payment-response');
    assert.equal(config.returnOrigin, 'https://tienda.sanmartinsr.com');
    assert.equal(getBacConfig({ ...BAC_ENV, BAC_PTZ_ENV: 'production' }, deploy).environment, 'production');
  }
  assert.equal(bacReturnOrigin({}, PRODUCTION), 'https://tienda.sanmartinsr.com');
});

test('the lab never calls the SICAR bridge, and Comanda can still confirm a weighed total', async () => {
  const { SICAR_LAB_MESSAGE, labSicarQuote, sicarBridgeRequest, syncSicarQuoteForOrder } = await import('../src/services/sicarCatalog.js');
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return { ok: true, json: async () => ({}) }; };

  // The bridge runs on the store computer and works on the real database.
  await assert.rejects(sicarBridgeRequest('/api/sicar/health', {}, { lab: true, fetchImpl }), { message: SICAR_LAB_MESSAGE });
  await assert.rejects(sicarBridgeRequest('/api/sicar/quote', { method: 'POST' }, { lab: true, fetchImpl }), { message: SICAR_LAB_MESSAGE });
  assert.deepEqual(calls, []);
  // Outside the lab, nothing changes.
  await sicarBridgeRequest('/api/sicar/health', {}, { lab: false, fetchImpl });
  assert.deepEqual(calls, ['http://127.0.0.1:3077/api/sicar/health']);

  // Saving quantities in the lab marks the quote ready, only on that order.
  const writes = [];
  const writeLabQuote = async (orderKey, patch) => { writes.push([orderKey, patch]); };
  const result = await syncSicarQuoteForOrder('2026-12-22-GR-006', { applyToFirebase: true, lab: true, writeLabQuote });
  assert.equal(result.labSimulated, true);
  assert.deepEqual(result.quote.items, []);
  assert.equal(result.whatsappMessage, '', 'no message for the customer');
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], '2026-12-22-GR-006');
  assert.equal(writes[0][1].status, 'linked');
  assert.equal(writes[0][1].labSimulated, true);
  assert.deepEqual(calls, ['http://127.0.0.1:3077/api/sicar/health'], 'SICAR not called');
  // Without applyToFirebase nothing is written.
  await labSicarQuote('2026-12-22-GR-006', { applyToFirebase: false, writeQuote: writeLabQuote });
  assert.equal(writes.length, 1);

  // Every call to the bridge goes through the lab check.
  const source = readFileSync(new URL('../src/services/sicarCatalog.js', import.meta.url), 'utf8');
  assert.equal((source.match(/(?<![\w.])fetch\(/g) || []).length, 0, 'no direct fetch');
  assert.equal((source.match(/\bfetchImpl\(/g) || []).length, 1, 'one fetch, behind the lab check');
  assert.match(source, /if \(lab\) throw new Error\(SICAR_LAB_MESSAGE\);\s+try \{\s+return await fetchImpl\(/);
});

test('the other local bridges (live orders, history, CRM) stay off at the lab address', async () => {
  const { canUseLocalOpsBridge } = await import('../src/services/opsBridge.js');
  const { canUseLocalCrmBridge } = await import('../src/services/crmBridge.js');
  // historyBridge imports without extensions; its host list must match crmBridge's.
  const hostsOf = (file) => readFileSync(new URL(`../src/services/${file}`, import.meta.url), 'utf8')
    .match(/const TRUSTED_PUBLIC_BRIDGE_HOSTS = (\[[\s\S]*?\]);/)[1];
  assert.equal(hostsOf('historyBridge.js'), hostsOf('crmBridge.js'));
  assert.match(readFileSync(new URL('../src/services/historyBridge.js', import.meta.url), 'utf8'),
    /cleanHost === trustedHost \|\| cleanHost\.endsWith\(`\.\$\{trustedHost\}`\)/);

  const previous = globalThis.window;
  try {
    const at = (hostname) => { globalThis.window = { location: { hostname } }; return [canUseLocalOpsBridge(), canUseLocalCrmBridge()]; };
    assert.deepEqual(at(new URL(PRIME).hostname), [false, false]);
    assert.deepEqual(at('bac-lab--verdant-youtiao-5cd9d3.netlify.app'), [false, false]);
    // The real sites keep using them, as today.
    assert.deepEqual(at('admintv.sanmartinsr.com'), [true, true]);
    assert.deepEqual(at('verdant-youtiao-5cd9d3.netlify.app'), [true, true]);
  } finally {
    if (previous === undefined) delete globalThis.window; else globalThis.window = previous;
  }
});
