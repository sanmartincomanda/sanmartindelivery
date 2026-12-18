// Miembro Gold in the store: the invoice QR page, the new Gold screen and the
// scanner, run in a browser against a QA build wired to the local emulators.
//
// The gold-invoice Netlify function runs in this process (the real handler,
// on the emulator database, with real emulator ID tokens). Every other
// non-local request from the browser is aborted, so production is never
// reached.
//
//   VITE_QA_PROJECT_ID=demo-gold-tienda VITE_QA_AUTH_PORT=19360 VITE_QA_DATABASE_PORT=19361 \
//     QA_OUT=/tmp/qa-gold-tienda npx vite build --config scripts/qa/vite.emulator.config.mjs
//   npx firebase-tools emulators:exec --only auth,database --project demo-gold-tienda \
//     --config firebase.gold-tienda-test.json \
//     "npm run test:gold-tienda -- --dist /tmp/qa-gold-tienda"
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const DIST = path.resolve(argValue('dist', process.env.GOLD_TIENDA_DIST || ''));
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  throw new Error(`Missing emulator build at ${DIST}. See the header of this script.`);
}

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
const DATABASE_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '';
if (AUTH_HOST !== '127.0.0.1:19360' || DATABASE_HOST !== '127.0.0.1:19361') {
  throw new Error('Run through firebase emulators:exec with firebase.gold-tienda-test.json (auth 19360, database 19361).');
}
// The QA build is wired to these ports too: check it, so a build for another
// suite cannot write into this one's emulator (or the other way round).
const builtCode = fs
  .readdirSync(path.join(DIST, 'assets'))
  .filter((file) => file.endsWith('.js'))
  .map((file) => fs.readFileSync(path.join(DIST, 'assets', file), 'utf8'))
  .join('\n');
assert.ok(
  builtCode.includes('19360') && builtCode.includes('19361') && builtCode.includes('demo-gold-tienda'),
  'The QA build must use the demo-gold-tienda project on the auth 19360 and database 19361 emulators.'
);
assert.ok(!builtCode.includes('comanda-digital-ac1ec'), 'The QA build must not contain the production database.');

process.env.FIREBASE_DATABASE_URL = 'https://demo-gold-tienda-default-rtdb.firebaseio.com';
const app = initializeApp({ projectId: 'demo-gold-tienda', databaseURL: process.env.FIREBASE_DATABASE_URL });
const auth = getAuth(app);
const db = getDatabase(app);
// Imported after the default app exists: the function reuses it.
const { handler } = await import('../netlify/functions/gold-invoice.mjs');
const { mintGoldToken } = await import('../netlify/functions/_shared/goldInvoiceLedger.mjs');

const PORT = 5184;
const BASE = `http://127.0.0.1:${PORT}`;
const GOLD_API = 'https://tienda.sanmartinsr.com/.netlify/functions/gold-invoice';
const PASSWORD = 'qa-local-2026';
const ANA = { uid: 'qa-gold-ana', email: 'ana.gold.qa@example.com', nombre: 'Ana Prueba', codigo: 'TV-0001A-QA01' };
const OTHER_CODE = 'TV-0002B-QA02';
const START_BALANCE = 120;

// ---------- Fake data ----------
const now = Date.now();
const invoices = {};
const tokens = {};
let venId = 7000;
const addInvoice = (name, { status = 'claimable', generatedAt = now - 5 * 60 * 1000, sicarCustomer = { code: '', isGeneric: true }, eligibleAmount = 530 } = {}) => {
  venId += 1;
  const invoiceId = `granada_1_${venId}`;
  const { token, tokenHash } = mintGoldToken();
  invoices[invoiceId] = {
    branchId: 'granada',
    instanceId: '1',
    tillId: '3',
    venId: String(venId),
    reference: `A-${venId}`,
    sicarDate: '2027-01-05T10:00:00',
    detectedAt: generatedAt,
    generatedAt,
    status,
    eligibleAmount,
    amountBasis: 'net',
    points: Math.floor(eligibleAmount / 10),
    formulaVersion: 2,
    sicarCustomer,
    tokenHash,
  };
  tokens[tokenHash] = { invoiceId, createdAt: generatedAt };
  return { name, invoiceId, token, reference: `A-${venId}` };
};
const bearer = addInvoice('bearer');
const expired = addInvoice('expired', { generatedAt: now - 30 * 60 * 60 * 1000 });
const online = addInvoice('online', { status: 'linked_online' });
const otherCustomer = addInvoice('other customer', { sicarCustomer: { code: OTHER_CODE, isGeneric: false } });
const scanned = addInvoice('scanned', { eligibleAmount: 260 });
const appScanned = addInvoice('app scanned', { eligibleAmount: 340 });

async function seed({ enabled }) {
  await db.ref().set({
    userRoles: { [ANA.uid]: { role: 'client' } },
    storeUsers: {
      [ANA.uid]: { nombre: ANA.nombre, email: ANA.email, telefono: '88880001', codigo: ANA.codigo, authUid: ANA.uid },
    },
    storeRewardSettings: { enabled: true, amountPerPoint: 10, pointsPerAmount: 1 },
    storeRewardAccounts: {
      [ANA.uid]: { customerId: ANA.uid, pointsBalance: START_BALANCE, lifetimePointsEarned: START_BALANCE, lifetimePointsRedeemed: 0 },
    },
    goldInvoiceSettings: { enabled, scope: { granada: { 3: true } } },
    goldConnectorState: { granada: { lastStatusCheckAt: Date.now(), lastHeartbeatAt: Date.now() } },
    goldInvoices: invoices,
    goldInvoiceTokens: tokens,
    goldPendingInvoices: {
      [ANA.uid]: { granada_1_6999: { reference: 'A-6999', branchId: 'granada', tillId: '3', points: 18, status: 'claimable', createdAt: now } },
    },
  });
}

async function ensureUser() {
  try { await auth.deleteUser(ANA.uid); } catch { /* first run */ }
  await auth.createUser({ uid: ANA.uid, email: ANA.email, password: PASSWORD });
}

const value = async (key) => (await db.ref(key).get()).val();

// ---------- Static server for the QA build ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.ico': 'image/x-icon' };
function serve(dir, port) {
  const server = http.createServer((request, response) => {
    const urlPath = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let file = path.join(dir, urlPath);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

// ---------- Browser ----------
const CORS = {
  'Access-Control-Allow-Origin': BASE,
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const problems = [];
const results = [];
let goldCalls = [];

async function openContext(browser, label, { initScript, initArg } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Managua', locale: 'es-NI' });
  if (initScript) await context.addInitScript(initScript, initArg);
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(GOLD_API)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const body = request.postData() || '';
      let action = '';
      try { action = JSON.parse(body).action; } catch { /* malformed */ }
      goldCalls.push(action);
      const authorization = request.headers().authorization;
      const response = await handler({
        httpMethod: request.method(),
        headers: {
          origin: 'https://tienda.sanmartinsr.com',
          'x-nf-client-connection-ip': '198.51.100.20',
          ...(authorization ? { authorization } : {}),
        },
        body,
      });
      return route.fulfill({ status: response.statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: response.body || '' });
    }
    const { hostname } = new URL(url);
    if (['127.0.0.1', 'localhost'].includes(hostname) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`));
  return { context, page };
}

const claimUrl = (token) => `${BASE}/gold/factura#t=${token}`;
const claimScreen = (page) => page.locator('.gold-inv-screen');
const goldScreen = (page) => page.locator('.sm-gold-screen').last();

const goldTab = (page) => page.getByRole('button', { name: 'Miembro Gold', exact: true }).first();

// The login form is already open (from the invoice), or a guest opens it from
// the Gold tab, as in production.
async function signIn(page, { fromGoldTab = false } = {}) {
  const form = page.locator('form.store-form');
  if (fromGoldTab) await goldTab(page).click();
  await form.waitFor({ timeout: 20000 });
  await form.locator('input[aria-label="Correo o telefono"]').fill(ANA.email);
  await form.locator('input[aria-label="Contrasena"]').fill(PASSWORD);
  await form.locator('button[type="submit"]').click();
  await form.waitFor({ state: 'detached', timeout: 20000 });
}

// A first login gets the store's welcome coupon (created in the emulator):
// close it, as a customer would.
async function closeWelcomeCoupon(page) {
  const close = page.locator('button[aria-label="Cerrar promocion"]');
  try {
    await close.first().waitFor({ state: 'visible', timeout: 6000 });
    await close.first().click();
    await close.first().waitFor({ state: 'hidden', timeout: 6000 });
  } catch {
    // No coupon shown.
  }
}

// GOLD_TIENDA_SHOTS=<folder>: a screenshot of the screen at the end of each step.
const SHOTS = process.env.GOLD_TIENDA_SHOTS || '';
async function step(name, run, page) {
  let outcome = 'pass';
  try {
    await run();
    results.push(`PASS ${name}`);
  } catch (error) {
    outcome = 'fail';
    results.push(`FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' | ')}`);
  }
  if (SHOTS && page) {
    await page.waitForTimeout(500); // let entrance animations finish
    await page.screenshot({ path: path.join(SHOTS, `${String(results.length).padStart(2, '0')}-${outcome}.png`) }).catch(() => {});
  }
}

const expectText = async (locator, text, timeout = 15000) => {
  await locator.getByText(text, { exact: false }).first().waitFor({ timeout });
};

const server = await serve(DIST, PORT);
const browser = await chromium.launch();
try {
  await ensureUser();

  // ---------------------------------------------------------------------
  // Program off: the QR page says so, and the Gold screen is the old one.
  // ---------------------------------------------------------------------
  await seed({ enabled: false });
  {
    goldCalls = [];
    const { context, page } = await openContext(browser, 'off');
    try {
      await step('off: QR page says points by QR are not active yet', async () => {
        await page.goto(claimUrl(bearer.token));
        await expectText(claimScreen(page), 'Todavía no se suman puntos con QR');
        assert.equal(new URL(page.url()).hash, '', 'the token leaves the address bar');
      }, page);
      await step('off: home asks nothing of gold-invoice; the Gold tab asks status once and shows the old screen', async () => {
        await claimScreen(page).getByRole('button', { name: 'Ir a la tienda' }).click();
        await signIn(page, { fromGoldTab: true });
        await closeWelcomeCoupon(page);
        // A fresh load: nothing cached from the invoice page.
        goldCalls = [];
        await page.goto(`${BASE}/granada`);
        await closeWelcomeCoupon(page);
        await page.waitForTimeout(2500);
        assert.equal(await claimScreen(page).count(), 0, 'the refused invoice does not reopen');
        assert.deepEqual(goldCalls, [], 'no gold-invoice call on home');
        await goldTab(page).click();
        await goldScreen(page).waitFor({ timeout: 15000 });
        await page.waitForTimeout(1500);
        assert.deepEqual(goldCalls, ['status'], 'only status, once');
        assert.equal(await page.getByText('Escanear factura').count(), 0, 'no scanner entry');
        assert.equal(await page.getByText('Tu código de cliente').count(), 0, 'no client code card');
        await expectText(goldScreen(page), 'Premios');
      }, page);
    } finally {
      await context.close();
    }
  }

  // ---------------------------------------------------------------------
  // Program on.
  // ---------------------------------------------------------------------
  await seed({ enabled: true });
  {
    goldCalls = [];
    const { context, page } = await openContext(browser, 'on');
    try {
      await step('preview as a guest: branch, till, invoice, eligible subtotal and points', async () => {
        await page.goto(claimUrl(bearer.token));
        const screen = claimScreen(page);
        await expectText(screen, 'Vas a sumar');
        await expectText(screen, '53 puntos');
        await expectText(screen, 'Granada, Caja 3');
        await expectText(screen, bearer.reference);
        await screen.getByText(/C\$ 530[.,]00/).first().waitFor({ timeout: 15000 });
        await expectText(screen, 'Subtotal después de descuentos, sin IVA, servicios ni envío.');
        await expectText(screen, 'Factura a Público en general.');
        assert.equal(await page.locator('form.store-form').count(), 0, 'no login form over the invoice');
        assert.ok(goldCalls.includes('preview'), 'preview asked');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE, 'nothing credited by the preview');
      }, page);

      await step('sign in keeps the invoice, then claim credits once', async () => {
        await claimScreen(page).getByRole('button', { name: 'Iniciar sesión' }).click();
        await signIn(page);
        const screen = claimScreen(page);
        await expectText(screen, `código ${ANA.codigo}`);
        await screen.getByRole('button', { name: 'Sumar 53 puntos' }).click();
        await expectText(screen, 'Puntos acreditados');
        await expectText(screen, '+53');
        await expectText(screen, `${START_BALANCE + 53} puntos`);
        assert.equal(await page.getByText('quedó a tu nombre').count(), 0, 'the SICAR name change is not announced');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE + 53, 'balance in the database');
        assert.equal(await value(`goldEarnRegistry/inv_${bearer.invoiceId}/state`), 'claimed', 'registry closed');
        assert.equal(await value(`goldInvoices/${bearer.invoiceId}/claim/uid`), ANA.uid, 'invoice closed for Ana');
      }, page);

      await step('Miembro Gold shows the new balance, pending points, the client code and the movement', async () => {
        goldCalls = [];
        await claimScreen(page).getByRole('button', { name: 'Ver Miembro Gold' }).click();
        await closeWelcomeCoupon(page);
        const screen = goldScreen(page);
        await expectText(screen, 'Escanear factura');
        await expectText(screen, String(START_BALANCE + 53));
        await expectText(screen, 'Pendientes');
        await expectText(screen, '18 puntos');
        await expectText(screen, 'Tu código de cliente');
        await expectText(screen, ANA.codigo);
        assert.equal(await screen.locator('svg.gold-inv-barcode').count(), 1, 'barcode drawn');
        await screen.getByRole('button', { name: 'Movimientos' }).click();
        await expectText(screen, 'Compra en tienda');
        await expectText(screen, 'Factura A-6999');
        await screen.getByRole('button', { name: /Compra en tienda/ }).first().click();
        const detail = page.locator('.gold-inv-detail-overlay');
        await expectText(detail, bearer.reference);
        await expectText(detail, 'Granada, Caja 3');
        await expectText(detail, 'Versión 2');
        await expectText(detail, `${START_BALANCE + 53} puntos`);
        await detail.getByRole('button', { name: 'Cerrar' }).click();
        await screen.getByRole('button', { name: 'Premios' }).click();
        await screen.getByRole('button', { name: 'Cómo funciona' }).click();
        await expectText(screen, 'Una cuenta, un saldo');
        await expectText(screen, 'El QR vale 24 horas.');
        await screen.getByRole('button', { name: 'Premios' }).click();
      }, page);

      await step('the same QR again: already added, balance unchanged', async () => {
        await page.goto(claimUrl(bearer.token));
        await expectText(claimScreen(page), 'Esta factura ya sumó sus puntos');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE + 53, 'still credited once');
      }, page);

      await step('expired QR message', async () => {
        await page.goto(claimUrl(expired.token));
        await expectText(claimScreen(page), 'Este QR venció');
        await expectText(claimScreen(page), 'Los QR valen 24 horas');
        assert.equal(await claimScreen(page).getByRole('button', { name: /Sumar/ }).count(), 0, 'nothing to claim');
      }, page);

      await step('online-order invoice message', async () => {
        await page.goto(claimUrl(online.token));
        await expectText(claimScreen(page), 'Este pedido ya sumó sus puntos');
        await expectText(claimScreen(page), 'pedido en línea');
      }, page);

      await step('another customer’s invoice: preview, then the claim is refused', async () => {
        await page.goto(claimUrl(otherCustomer.token));
        const screen = claimScreen(page);
        await expectText(screen, '53 puntos');
        assert.equal(await screen.getByText('Factura a Público en general.').count(), 0, 'not a bearer invoice');
        await screen.getByRole('button', { name: 'Sumar 53 puntos' }).click();
        await expectText(screen, 'Esta factura está a nombre de otro cliente');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE + 53, 'nothing credited');
      }, page);

      await step('unknown QR message', async () => {
        await page.goto(claimUrl('A'.repeat(22)));
        await expectText(claimScreen(page), 'No reconocemos este QR');
      }, page);

      await step('scanner without BarcodeDetector: phone camera instructions, camera never requested', async () => {
        await page.goto(`${BASE}/granada`);
        await closeWelcomeCoupon(page);
        assert.equal(await claimScreen(page).count(), 0, 'an unknown QR does not reopen on the next visit');
        await page.evaluate(() => {
          window.__cameraRequests = 0;
          const original = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
          if (navigator.mediaDevices) {
            navigator.mediaDevices.getUserMedia = (...request) => {
              window.__cameraRequests += 1;
              return original ? original(...request) : Promise.reject(new Error('no camera'));
            };
          }
        });
        await goldTab(page).click();
        await goldScreen(page).getByText('Escanear factura').click();
        await expectText(page.locator('.gold-inv-screen'), 'Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja');
        assert.equal(await page.evaluate(() => window.__cameraRequests), 0, 'no camera request');
      }, page);
    } finally {
      await context.close();
    }
  }

  // Scanner with a detector (stubbed): a foreign QR is ignored, ours opens the invoice.
  await seed({ enabled: true });
  {
    const { context, page } = await openContext(browser, 'scanner', {
      initScript: () => {
        window.__cameraRequests = 0;
        window.__scanValues = [];
        window.BarcodeDetector = class {
          static async getSupportedFormats() { return ['qr_code']; }
          async detect() {
            const next = window.__scanValues.shift();
            return next ? [{ rawValue: next }] : [];
          }
        };
        const fakeStream = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 64;
          canvas.height = 64;
          canvas.getContext('2d').fillRect(0, 0, 64, 64);
          return canvas.captureStream(5);
        };
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: async () => { window.__cameraRequests += 1; return fakeStream(); } },
        });
      },
    });
    try {
      await step('scanner with a detector: camera only after the tap, other QR ignored, ours opens the invoice', async () => {
        await page.goto(claimUrl(online.token));
        await expectText(claimScreen(page), 'Este pedido ya sumó sus puntos');
        await claimScreen(page).getByRole('button', { name: 'Ir a la tienda' }).click();
        await signIn(page, { fromGoldTab: true });
        await closeWelcomeCoupon(page);
        await goldTab(page).click();
        await goldScreen(page).getByText('Escanear factura').waitFor({ timeout: 15000 });
        assert.equal(await page.evaluate(() => window.__cameraRequests), 0, 'no camera before the tap');
        await goldScreen(page).getByText('Escanear factura').click();
        await expectText(page.locator('.gold-inv-screen'), 'Apuntá al QR de la pantalla de caja.');
        assert.equal(await page.evaluate(() => window.__cameraRequests), 1, 'camera requested once, after the tap');
        await page.evaluate(() => window.__scanValues.push('https://example.com/promo'));
        await expectText(page.locator('.gold-inv-screen'), 'Ese QR no es de una factura de San Martín.');
        await page.evaluate((token) => window.__scanValues.push(`https://tienda.sanmartinsr.com/gold/factura#t=${token}`), scanned.token);
        const screen = claimScreen(page);
        await expectText(screen, '26 puntos');
        await screen.getByRole('button', { name: 'Sumar 26 puntos' }).click();
        await expectText(screen, 'Puntos acreditados');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE + 26, 'scanned invoice credited');
      }, page);
    } finally {
      await context.close();
    }
  }

  // ---------------------------------------------------------------------
  // The Android app, simulated in the browser: a stub of Capacitor's native
  // bridge. With the scanner plugin in the binary, the app's own scanner opens;
  // the stub holds each scan until the test answers it as the plugin would.
  // ---------------------------------------------------------------------
  const nativeApp = ({ withScanner }) => {
    window.__cameraRequests = 0;
    window.__scanCalls = [];
    window.__pendingScan = null;
    window.androidBridge = { postMessage() {} };
    window.Capacitor = {
      PluginHeaders: withScanner
        ? [{ name: 'CapacitorBarcodeScanner', methods: [{ name: 'scanBarcode', rtype: 'promise' }] }]
        : [],
      nativePromise: (pluginName, methodName, options) => new Promise((resolve, reject) => {
        window.__scanCalls.push({ pluginName, methodName, options });
        window.__pendingScan = { resolve, reject };
      }),
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => { window.__cameraRequests += 1; throw new Error('no web camera in the app'); } },
    });
  };
  const scanCalls = (page) => page.evaluate(() => window.__scanCalls.length);
  const waitForScan = (page, count) => page.waitForFunction((expected) => window.__scanCalls.length === expected, count, { timeout: 15000 });
  const answerScan = (page, answer) => page.evaluate((reply) => {
    const pending = window.__pendingScan;
    window.__pendingScan = null;
    if (reply.error) pending.reject(Object.assign(new Error(reply.error.message), { code: reply.error.code }));
    else pending.resolve(reply.result);
  }, answer);
  const appScreen = (page) => page.locator('.gold-inv-screen');
  // With GOLD_TIENDA_SHOTS, also the app's own states inside a step.
  const appShot = async (page, name) => {
    if (!SHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, `app-${name}.png`) }).catch(() => {});
  };
  const openAppScanner = async (page) => {
    await goldTab(page).click();
    await goldScreen(page).getByText('Escanear factura').click();
  };

  await seed({ enabled: true });
  {
    const { context, page } = await openContext(browser, 'app', { initScript: nativeApp, initArg: { withScanner: true } });
    try {
      await step('app: its scanner opens right away; cancel leaves a button, another QR is ignored, ours opens the invoice', async () => {
        await page.goto(`${BASE}/granada`);
        await closeWelcomeCoupon(page);
        await signIn(page, { fromGoldTab: true });
        await closeWelcomeCoupon(page);
        await openAppScanner(page);
        await waitForScan(page, 1);
        const call = await page.evaluate(() => window.__scanCalls[0]);
        assert.equal(call.pluginName, 'CapacitorBarcodeScanner');
        assert.equal(call.methodName, 'scanBarcode');
        assert.equal(call.options.hint, 0, 'QR only');
        assert.equal(call.options.cameraDirection, 1, 'back camera');
        assert.equal(call.options.scanButton, false);
        assert.equal(call.options.scanInstructions, 'Apuntá al QR de la pantalla de caja');
        for (const key of ['scanText', 'scanOrientation']) assert.ok(key in call.options, `iOS needs ${key}`);
        await expectText(appScreen(page), 'Abriendo la cámara…');
        await appShot(page, 'abriendo');

        await answerScan(page, { error: { code: 'OS-PLUG-BARC-0006', message: 'cancelled' } });
        const again = appScreen(page).getByRole('button', { name: 'Escanear el QR de la caja' });
        await again.waitFor({ timeout: 15000 });
        assert.equal(await appScreen(page).getByText('No pudimos abrir el escáner').count(), 0, 'a cancel is not an error');
        assert.equal(await appScreen(page).getByText('Ese QR no es').count(), 0, 'no hint after a cancel');

        await again.click();
        await waitForScan(page, 2);
        await answerScan(page, { result: { ScanResult: 'https://example.com/promo', format: 0 } });
        await expectText(appScreen(page), 'Ese QR no es de una factura de San Martín.');
        await appShot(page, 'otro-qr');

        await again.click();
        await waitForScan(page, 3);
        await answerScan(page, { result: { ScanResult: `https://tienda.sanmartinsr.com/gold/factura#t=${appScanned.token}`, format: 0 } });
        const screen = claimScreen(page);
        await expectText(screen, '34 puntos');
        await screen.getByRole('button', { name: 'Sumar 34 puntos' }).click();
        await expectText(screen, 'Puntos acreditados');
        assert.equal(await value(`storeRewardAccounts/${ANA.uid}/pointsBalance`), START_BALANCE + 34, 'invoice scanned in the app credited');
        assert.equal(await page.evaluate(() => window.__cameraRequests), 0, 'the web camera is never used in the app');
      }, page);

      await step('app: camera not allowed; settings message, phone-camera steps and a retry', async () => {
        await page.goto(`${BASE}/granada`);
        await closeWelcomeCoupon(page);
        const before = await scanCalls(page);
        await openAppScanner(page);
        await waitForScan(page, before + 1);
        await answerScan(page, { error: { code: 'OS-PLUG-BARC-0007', message: 'camera denied' } });
        await expectText(appScreen(page), 'No tenemos permiso para usar la cámara');
        await expectText(appScreen(page), 'Permití la cámara para esta app en los ajustes del teléfono.');
        await expectText(appScreen(page), 'Abrí la cámara de tu teléfono');
        await appShot(page, 'sin-permiso');
        await appScreen(page).getByRole('button', { name: 'Probar de nuevo' }).click();
        await waitForScan(page, before + 2);
        await answerScan(page, { error: { code: 'OS-PLUG-BARC-0004', message: 'scan failed' } });
        await expectText(appScreen(page), 'No pudimos abrir el escáner');
        await appShot(page, 'no-abrio');
        await appScreen(page).getByRole('button', { name: 'Volver a Miembro Gold' }).click();
        await appScreen(page).waitFor({ state: 'detached', timeout: 15000 });
      }, page);
    } finally {
      await context.close();
    }
  }

  {
    const { context, page } = await openContext(browser, 'old app', { initScript: nativeApp, initArg: { withScanner: false } });
    try {
      await step('app without the scanner plugin: phone camera instructions, nothing opens', async () => {
        await page.goto(`${BASE}/granada`);
        await closeWelcomeCoupon(page);
        await signIn(page, { fromGoldTab: true });
        await closeWelcomeCoupon(page);
        await openAppScanner(page);
        await expectText(appScreen(page), 'Esta versión de la app no puede escanear.');
        await page.waitForTimeout(800);
        assert.equal(await scanCalls(page), 0, 'no scanner call');
        assert.equal(await page.evaluate(() => window.__cameraRequests), 0, 'no camera request');
        assert.equal(await appScreen(page).getByRole('button', { name: 'Escanear el QR de la caja' }).count(), 0);
      }, page);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
  await deleteApp(app);
}

console.log(results.join('\n'));
if (problems.length) console.log(`Page errors:\n${problems.join('\n')}`);
const failed = results.filter((line) => line.startsWith('FAIL')).length + problems.length;
console.log(failed ? `${failed} problem(s)` : `OK gold tienda: ${results.length} flows (emulator only)`);
process.exitCode = failed ? 1 : 0;
