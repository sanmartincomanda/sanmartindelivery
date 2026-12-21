// BAC card payments in the store (step 5 of docs/bac-powertranz-plan.md), in a
// browser, against a QA build wired to the local emulators.
//
// The bac-payment and bac-payment-response Netlify functions run in this
// process (the real handlers, on the emulator database, with real emulator ID
// tokens) and talk to a local simulated Powertranz (scripts/qa/fakePowertranz.mjs)
// whose hosted page has a "Pagar" button. Every other non-local request from
// the browser is aborted, so production and Powertranz are never reached.
//
//   VITE_QA_PROJECT_ID=demo-bac-tienda VITE_QA_AUTH_PORT=19370 VITE_QA_DATABASE_PORT=19371 \
//     QA_OUT=/tmp/qa-bac-tienda npx vite build --config scripts/qa/vite.emulator.config.mjs
//   npx firebase-tools emulators:exec --only auth,database --project demo-bac-tienda \
//     --config firebase.bac-tienda-test.json \
//     "npm run test:bac-tienda -- --dist /tmp/qa-bac-tienda"
//
// BAC_TIENDA_SHOTS=<folder> saves a phone and a desktop screenshot of each step.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { startFakePowertranz } from './qa/fakePowertranz.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const DIST = path.resolve(argValue('dist', process.env.BAC_TIENDA_DIST || ''));
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  throw new Error(`Missing emulator build at ${DIST}. See the header of this script.`);
}
if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19370' || process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:19371') {
  throw new Error('Run through firebase emulators:exec with firebase.bac-tienda-test.json (auth 19370, database 19371).');
}
const builtCode = fs
  .readdirSync(path.join(DIST, 'assets'))
  .filter((file) => file.endsWith('.js'))
  .map((file) => fs.readFileSync(path.join(DIST, 'assets', file), 'utf8'))
  .join('\n');
assert.ok(
  builtCode.includes('19370') && builtCode.includes('19371') && builtCode.includes('demo-bac-tienda'),
  'The QA build must use the demo-bac-tienda project on the auth 19370 and database 19371 emulators.'
);
assert.ok(!builtCode.includes('comanda-digital-ac1ec'), 'The QA build must not contain the production database.');

// ---------- Simulated Powertranz and the real functions ----------
const STORE_ORIGIN = 'https://tienda.sanmartinsr.com';
const BAC_API = `${STORE_ORIGIN}/.netlify/functions/bac-payment`;
const BAC_RESPONSE = `${STORE_ORIGIN}/.netlify/functions/bac-payment-response`;
const PTZ_ID = 'fake-merchant-id';
const PTZ_PASSWORD = 'fake-password-never-stored';
const escapeAttribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// What Powertranz's hosted page does when the customer pays: post SpiToken and
// Response to the MerchantResponseUrl, inside the iframe.
const hostedPage = (request, spiToken) => `<!doctype html><html lang="es"><head><meta charset="utf-8">
<style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;color:#1f2937}h2{font-size:18px;margin:0 0 6px}p{margin:0 0 16px;color:#586875;font-size:14px}
label{display:block;font-size:13px;margin:10px 0 4px}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #c0c9d2;border-radius:6px;font-size:15px}
button{margin-top:18px;width:100%;padding:12px;border:0;border-radius:6px;background:#d71920;color:#fff;font-size:16px;font-weight:600}</style></head>
<body><form method="post" action="${escapeAttribute(request.ExtendedData.MerchantResponseUrl)}">
<h2>Página de pago de prueba</h2><p>Simulada para QA. Monto C$${Number(request.TotalAmount).toFixed(2)}</p>
<label>Número de tarjeta<input value="4111 1111 1111 1111" readonly></label>
<label>Vence<input value="12/30" readonly></label>
<input type="hidden" name="SpiToken" value="${escapeAttribute(spiToken)}">
<input type="hidden" name="Response" value="${escapeAttribute(JSON.stringify({
  SpiToken: spiToken, TransactionIdentifier: request.TransactionIdentifier, OrderIdentifier: request.OrderIdentifier,
  IsoResponseCode: '3D0', RiskManagement: { ThreeDSecure: { AuthenticationStatus: 'Y', Eci: '05' } },
}))}">
<button type="submit">Pagar</button></form></body></html>`;
const fake = await startFakePowertranz({ powerTranzId: PTZ_ID, powerTranzPassword: PTZ_PASSWORD, hostedPage });
Object.assign(process.env, {
  BAC_PTZ_ENV: 'staging',
  BAC_PTZ_BASE_URL: fake.url,
  BAC_PTZ_ID: PTZ_ID,
  BAC_PTZ_PASSWORD: PTZ_PASSWORD,
  BAC_HPP_PAGESET: 'PTZ/sanmartin',
  BAC_HPP_PAGENAME: 'pagos',
  BAC_CURRENCY: '558',
  BAC_TIMEOUT_MS: '3000',
  BAC_RESPONSE_URL: BAC_RESPONSE,
  FIREBASE_DATABASE_URL: 'https://demo-bac-tienda-default-rtdb.firebaseio.com',
});
const app = initializeApp({ projectId: 'demo-bac-tienda', databaseURL: process.env.FIREBASE_DATABASE_URL });
const auth = getAuth(app);
const db = getDatabase(app);
// Imported after the default app exists: the functions reuse it.
const { handler: bacHandler } = await import('../netlify/functions/bac-payment.mjs');
const { handler: responseHandler } = await import('../netlify/functions/bac-payment-response.mjs');

// ---------- Fake data ----------
const PORT = 5186;
const DATABASE_HOST = 'demo-bac-tienda-default-rtdb.firebaseio.com';
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'qa-local-2026';
const ANA = { uid: 'qa-bac-ana', email: 'ana.bac.qa@example.com', nombre: 'Ana Prueba', codigo: 'TV-0003C-QA03', telefono: '88880003' };
const PRODUCTS = {
  QA_LOMO: { code: 'QA_LOMO', name: 'LOMO DE RES QA', price: 300, unit: 'lb', category: 'res', active: true, minQuantity: 1, quantityStep: 1, image: '/tienda/page/product-gold.jpg' },
  QA_SALSA: { code: 'QA_SALSA', name: 'SALSA CRIOLLA QA', price: 80, unit: 'unidad', category: 'res', active: true, minQuantity: 1, quantityStep: 1, image: '/tienda/page/product-birria.jpg' },
};
const allDay = { enabled: true, open: '00:00', close: '23:59' };
const OPEN_ALL_DAY = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, allDay]));
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua' }).format(new Date());

const heldOrder = (key, { minutesAgo = 2, total = 380 } = {}) => {
  const since = Date.now() - minutesAgo * 60_000;
  return {
    id: Number(key.split('-').pop()), orderNumber: key.split('-').slice(-2).join('-'), orderPrefix: 'GR', fecha: todayIso(),
    canal: 'tienda_virtual', estado: 'Pendiente', cliente: ANA.nombre, clienteCodigo: ANA.codigo, storeUserKey: ANA.uid,
    telefono: ANA.telefono, direccion: 'Pickup en Carnes San Martín Granada', fulfillmentType: 'pickup',
    storeBranchId: 'granada', storeBranchCode: 'granada', storeBranchName: 'Carnes San Martín Granada',
    metodoPago: 'TARJETA EN LINEA BAC', paymentHold: 'bac', paymentHoldSince: since, timestampIngresoMs: since, timestamp: since,
    timestampIngreso: '10:00', justAdded: true, total,
    pedido: 'Pedido QA\nMetodo de pago: TARJETA EN LINEA BAC',
    items: [
      { codigo: 'QA_LOMO', nombre: 'LOMO DE RES QA', cantidad: 1, unidad: 'lb', precioUnitario: 300, subtotal: 300 },
      { codigo: 'QA_SALSA', nombre: 'SALSA CRIOLLA QA', cantidad: 1, unidad: 'unidad', precioUnitario: 80, subtotal: 80 },
    ],
    sicarQuote: { status: 'pending' },
  };
};

async function seed({ enabled, orders = {} }) {
  await db.ref().set({
    userRoles: { [ANA.uid]: { role: 'client' }, 'qa-admin': { role: 'admin', username: 'admin' } },
    storeUsers: {
      [ANA.uid]: { nombre: ANA.nombre, email: ANA.email, telefono: ANA.telefono, codigo: ANA.codigo, authUid: ANA.uid, direccion: 'Calle QA, Granada' },
    },
    storeCatalog: PRODUCTS,
    storeDeliverySettings: { operationHours: OPEN_ALL_DAY },
    storePaymentSettings: { bac: { enabled, marginPercent: 10, maxScheduleDays: 3 } },
    storeRewardSettings: { enabled: false },
    ...(Object.keys(orders).length ? { orders } : {}),
  });
}

async function ensureUser() {
  for (const uid of [ANA.uid, 'qa-admin']) {
    try { await auth.deleteUser(uid); } catch { /* first run */ }
  }
  await auth.createUser({ uid: ANA.uid, email: ANA.email, password: PASSWORD });
  await auth.createUser({ uid: 'qa-admin', email: 'admin@admin.auth.sanmartinsr.local', password: PASSWORD });
}

const value = async (key) => (await db.ref(key).get()).val();
const anaOrders = async () => Object.entries((await value('orders')) || {}).filter(([, order]) => order.storeUserKey === ANA.uid);

// ---------- Static server for the QA build ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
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
let bacCalls = [];

const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 860 } },
};

async function openContext(browser, label, kind = 'phone') {
  const context = await browser.newContext({ ...VIEWPORTS[kind], timezoneId: 'America/Managua', locale: 'es-NI' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    const target = url.split(/[?#]/)[0];
    if (target === BAC_API) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const body = request.postData() || '';
      try { bacCalls.push(JSON.parse(body).action); } catch { bacCalls.push('?'); }
      const authorization = request.headers().authorization;
      const response = await bacHandler({
        httpMethod: request.method(),
        headers: { origin: STORE_ORIGIN, 'x-nf-client-connection-ip': '198.51.100.30', ...(authorization ? { authorization } : {}) },
        body,
      });
      return route.fulfill({ status: response.statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: response.body || '' });
    }
    if (target === BAC_RESPONSE) {
      // The bank's page posts here inside the iframe: the real response page.
      bacCalls.push('response');
      const response = await responseHandler({
        httpMethod: request.method(),
        headers: { 'content-type': request.headers()['content-type'] || '' },
        body: request.postData() || '',
      });
      // Its CSP lets only the real store frame it (tested in testBacPayments);
      // the local QA store is http://127.0.0.1, so it is added here only.
      const headers = { ...response.headers };
      headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace('frame-ancestors', `frame-ancestors ${BASE}`);
      return route.fulfill({ status: response.statusCode, headers, body: response.body });
    }
    const { hostname, pathname, search } = new URL(url);
    if (hostname === DATABASE_HOST && pathname.endsWith('.json')) {
      // The store reads the catalog over REST from the database URL: the emulator answers.
      const params = new URLSearchParams(search);
      params.set('ns', 'demo-bac-tienda-default-rtdb');
      const response = await route.fetch({ url: `http://127.0.0.1:19371${pathname}?${params}` });
      return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } });
    }
    if (['127.0.0.1', 'localhost'].includes(hostname) || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`));
  return { context, page };
}

const SHOTS = process.env.BAC_TIENDA_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let shotNumber = 0;
async function shot(page, name) {
  if (!SHOTS) return;
  // On the order screen, show the card payment part.
  if (!(await page.locator('.bac-sheet').count())) {
    await page.locator('.bac-order-note').first().scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
  }
  await page.waitForTimeout(450); // entrance animations
  shotNumber += 1;
  await page.screenshot({ path: path.join(SHOTS, `${String(shotNumber).padStart(2, '0')}-${name}.png`) }).catch(() => {});
}
// A failed step skips the rest of its flow (startFlow resets it).
let flowFailed = false;
const startFlow = () => { flowFailed = false; };
async function step(name, run, page) {
  if (flowFailed) {
    results.push(`SKIP ${name}`);
    return;
  }
  try {
    await run();
    results.push(`PASS ${name}`);
  } catch (error) {
    flowFailed = true;
    results.push(`FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' | ')}`);
    if (SHOTS && page) await page.screenshot({ path: path.join(SHOTS, `fail-${results.length}.png`) }).catch(() => {});
  }
}
const expectText = async (locator, text, timeout = 15000) => {
  await locator.getByText(text, { exact: false }).first().waitFor({ timeout });
};
const waitFor = async (check, label, timeout = 15000) => {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out: ${label}`);
};

async function signIn(page) {
  await page.goto(`${BASE}/granada`);
  const form = page.locator('form.store-form');
  await page.getByRole('button', { name: /^(Ingresar|Iniciar sesi[oó]n)$/ }).first().click();
  await form.waitFor({ timeout: 20000 });
  await form.locator('input[aria-label="Correo o telefono"]').fill(ANA.email);
  await form.locator('input[aria-label="Contrasena"]').fill(PASSWORD);
  await form.locator('button[type="submit"]').click();
  await form.waitFor({ state: 'detached', timeout: 20000 });
  await page.goto(`${BASE}/granada`);
  await closePopups(page, 6000);
}
// A first login gets the store's welcome coupon (min. C$700, more than these
// carts): close it, as a customer would.
async function closePopups(page, wait = 1500) {
  const close = page.locator('button[aria-label="Cerrar promocion"]').first();
  try {
    await close.waitFor({ state: 'visible', timeout: wait });
    await close.click();
    await close.waitFor({ state: 'hidden', timeout: 6000 });
  } catch {
    // No coupon shown.
  }
}

const checkout = (page) => page.locator('.retail-checkout-screen').first();
const bacSheet = (page) => page.locator('.bac-sheet');
const next = (page) => checkout(page).getByRole('button', { name: /^Continuar/ }).click();
const heading = (page, text) => checkout(page).getByRole('heading', { name: text, exact: true }).waitFor({ timeout: 15000 });

// Home → cart with 2 lb of lomo and 1 salsa → pickup → payment step.
// onStep(name) runs on each screen (screenshots of the store with BAC off).
async function toPaymentStep(page, onStep = async () => {}) {
  await page.getByRole('button', { name: 'Agregar LOMO DE RES QA' }).first().click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Agregar LOMO DE RES QA' }).first().click();
  await page.getByRole('button', { name: 'Agregar SALSA CRIOLLA QA' }).first().click();
  await page.getByRole('button', { name: /carrito/i }).first().click();
  await heading(page, 'Tu carrito');
  await onStep('cart');
  await next(page);
  await heading(page, 'Cómo lo recibís');
  await checkout(page).getByRole('button', { name: 'Retiro en tienda', exact: true }).click();
  await onStep('delivery');
  await next(page);
  await heading(page, 'Retiro en tienda');
  await onStep('pickup');
  await next(page);
  await heading(page, 'Método de pago');
}
// Actividad → the order, as a customer opens it.
async function openOrder(page, orderNumber) {
  await page.goto(`${BASE}/granada`);
  await closePopups(page);
  await page.getByRole('button', { name: /^Actividad/ }).first().click();
  await page.getByRole('button', { name: new RegExp(`Pedido #${orderNumber}`) }).first().click();
  const card = page.locator('.store-status-card').first();
  await card.waitFor({ timeout: 15000 });
  return card;
}
const paymentOptions = async (page) =>
  checkout(page).locator('.retail-option strong').allInnerTexts();

// The bank's page inside the sheet: pay.
async function payInFrame(page) {
  const frame = page.frameLocator('.bac-frame');
  await frame.getByRole('button', { name: 'Pagar' }).click({ timeout: 15000 });
}

// Expected reserve for 2 lb of lomo (C$600) + 1 salsa (C$80), pickup: total 680, margin 10% of 600.
const RESERVE = 740;
// A cash order, to see that ordinary orders look as before.
const cashOrder = (key) => ({
  ...heldOrder(key), metodoPago: 'EFECTIVO', paymentHold: null, paymentHoldSince: null,
  timestampIngresoMs: 1797778800000, timestamp: 1797778800000, pedido: 'Pedido QA\nMetodo de pago: EFECTIVO',
});
// A build from before BAC (for the visual comparison) never asks for it.
const BUILD_HAS_BAC = builtCode.includes('sanmartin-bac');
const moneyText = (amount) => new RegExp(`C\\$\\s?${Math.floor(amount).toLocaleString('en-US').replace(',', ',?')}[.,]00`);

const server = await serve(DIST, PORT);
const browser = await chromium.launch();
try {
  await ensureUser();

  // ---------------------------------------------------------------------
  // BAC off: the store asks once and shows exactly today's payment methods.
  // ---------------------------------------------------------------------
  const CASH = `${todayIso()}-GR-700`;
  await seed({ enabled: false, orders: { [CASH]: cashOrder(CASH) } });
  for (const kind of ['phone', 'desktop']) {
    bacCalls = [];
    startFlow();
    const { context, page } = await openContext(browser, `off-${kind}`, kind);
    try {
      await step(`off ${kind}: the checkout lists only POS, Poket and cash`, async () => {
        await signIn(page);
        await shot(page, `off-${kind}-home`);
        await toPaymentStep(page, (name) => shot(page, `off-${kind}-${name}`));
        assert.deepEqual(await paymentOptions(page), ['POS / TARJETA', 'Poket', 'Efectivo']);
        assert.equal(await page.getByText('Reservamos').count(), 0, 'no reserve notice');
        assert.deepEqual([...new Set(bacCalls)], BUILD_HAS_BAC ? ['config'] : [], 'only config asked');
        await shot(page, `off-${kind}-payment`);
        await next(page);
        await heading(page, 'Tus beneficios');
        await next(page);
        await heading(page, 'Revisá tu pedido');
        assert.equal(await checkout(page).getByRole('button', { name: /Confirmar pedido/ }).count(), 1);
        await shot(page, `off-${kind}-review`);
      }, page);
      await step(`off ${kind}: a cash order looks as before`, async () => {
        const card = await openOrder(page, 'GR-700');
        await expectText(card, 'Pedido recibido');
        assert.equal(await page.locator('.bac-order-note').count(), 0);
        await shot(page, `off-${kind}-order`);
      }, page);
    } finally {
      await context.close();
    }
  }
  if (process.env.BAC_TIENDA_ONLY_OFF) throw Object.assign(new Error('only off'), { onlyOff: true });

  // ---------------------------------------------------------------------
  // BAC on, phone: checkout, decline, retry, authorize, order status.
  // ---------------------------------------------------------------------
  await seed({ enabled: true });
  for (const kind of ['phone', 'desktop']) {
    bacCalls = [];
    startFlow();
    fake.calls.length = 0;
    const { context, page } = await openContext(browser, `on-${kind}`, kind);
    let orderKey = '';
    try {
      await step(`${kind}: card in line first, with the reserve for weighed products`, async () => {
        await signIn(page);
        await toPaymentStep(page);
        assert.deepEqual(await paymentOptions(page), ['Tarjeta en línea', 'POS / TARJETA', 'Poket', 'Efectivo']);
        await checkout(page).getByRole('button', { name: /Tarjeta en línea/ }).click();
        const notice = checkout(page).locator('.bac-reserve-notice');
        await notice.getByText(moneyText(RESERVE)).first().waitFor({ timeout: 10000 });
        await expectText(notice, 'Es el total aproximado más 10% de los productos por peso.');
        await expectText(notice, 'Te cobramos solo el total final');
        await expectText(notice, 'página segura de BAC');
        await shot(page, `${kind}-payment`);
      }, page);

      await step(`${kind}: review says the reserve and "Confirmar y pagar"`, async () => {
        await next(page);
        await heading(page, 'Tus beneficios');
        await next(page);
        await heading(page, 'Revisá tu pedido');
        await checkout(page).getByText(/Tarjeta en línea · Reserva hasta/).waitFor();
        assert.equal(await checkout(page).getByRole('button', { name: /Confirmar y pagar/ }).count(), 1);
        await shot(page, `${kind}-review`);
      }, page);

      await step(`${kind}: confirming creates the order on hold and opens the bank's page`, async () => {
        const before = new Set((await anaOrders()).map(([key]) => key));
        await checkout(page).getByRole('button', { name: /Confirmar y pagar/ }).click();
        await bacSheet(page).waitFor({ timeout: 20000 });
        await page.frameLocator('.bac-frame').getByRole('button', { name: 'Pagar' }).waitFor({ timeout: 15000 });
        const created = (await anaOrders()).filter(([key]) => !before.has(key));
        assert.equal(created.length, 1, 'one new order');
        const [key, order] = created[0];
        orderKey = key;
        assert.equal(order.metodoPago, 'TARJETA EN LINEA BAC');
        assert.equal(order.paymentHold, 'bac');
        assert.ok(Math.abs(order.paymentHoldSince - Date.now()) < 60_000, 'hold time from the server clock');
        assert.equal(await value(`sicarQuoteQueue/${key}`), null, 'SICAR not asked yet');
        const payment = await value(`storePayments/bac/${key}`);
        assert.equal(payment.reservedAmount, RESERVE);
        assert.equal(fake.calls.find((call) => call.path === '/spi/auth')?.body?.TotalAmount, RESERVE, 'the bank is asked for the reserve');
        await bacSheet(page).getByText(moneyText(RESERVE)).first().waitFor();
        await expectText(bacSheet(page), 'Tienes hasta las');
        await shot(page, `${kind}-bank-page`);
      }, page);

      await step(`${kind}: a declined card offers to try again or switch method`, async () => {
        fake.once('spi/payment', 'decline');
        await payInFrame(page);
        await expectText(bacSheet(page), 'Tu banco no aprobó el pago');
        await bacSheet(page).getByRole('button', { name: 'Intentar de nuevo' }).waitFor();
        await bacSheet(page).getByRole('button', { name: 'Cambiar método de pago' }).waitFor();
        assert.equal(await value(`orders/${orderKey}/paymentHold`), 'bac', 'still on hold');
        await shot(page, `${kind}-declined`);
      }, page);

      await step(`${kind}: trying again and paying authorizes and sends the order to the store`, async () => {
        await bacSheet(page).getByRole('button', { name: 'Intentar de nuevo' }).click();
        await payInFrame(page);
        await expectText(bacSheet(page), 'Tarjeta autorizada');
        await expectText(bacSheet(page), 'Tu pedido ya está en la tienda');
        const order = await value(`orders/${orderKey}`);
        assert.equal(order.paymentHold ?? null, null, 'hold lifted');
        assert.equal(order.justAdded, true, 'kitchen notified');
        assert.equal((await value(`sicarQuoteQueue/${orderKey}`))?.status, 'pending', 'SICAR asked');
        assert.equal((await value(`storePayments/bac/${orderKey}`)).status, 'authorized');
        assert.equal(fake.countCalls('/spi/auth'), 2, 'two attempts');
        await shot(page, `${kind}-authorized`);
      }, page);

      await step(`${kind}: the order shows the card authorized`, async () => {
        await bacSheet(page).getByRole('button', { name: 'Ver estado del pedido' }).click();
        await bacSheet(page).waitFor({ state: 'detached' });
        const note = page.locator('.bac-order-note').first();
        await expectText(note, 'Tarjeta autorizada');
        await note.getByText(moneyText(RESERVE)).first().waitFor();
        await expectText(page.locator('.store-status-card').first(), 'Pedido recibido');
        await shot(page, `${kind}-order-authorized`);
      }, page);
    } finally {
      await context.close();
    }
  }

  // ---------------------------------------------------------------------
  // From the order: an order waiting for the card, switching method, and
  // an order whose time ran out.
  // ---------------------------------------------------------------------
  const today = todayIso();
  const WAITING = `${today}-GR-701`;
  const LATE = `${today}-GR-702`;
  await seed({ enabled: true, orders: { [WAITING]: heldOrder(WAITING), [LATE]: heldOrder(LATE, { minutesAgo: 40 }) } });
  for (const kind of ['phone', 'desktop']) {
    startFlow();
    const { context, page } = await openContext(browser, `order-${kind}`, kind);
    try {
      if (kind === 'desktop') {
        await db.ref(`orders/${WAITING}`).set(heldOrder(WAITING));
        await db.ref(`orders/${LATE}`).set(heldOrder(LATE, { minutesAgo: 40 }));
        await db.ref(`storePayments/bac`).remove();
        await db.ref('sicarQuoteQueue').remove();
      }
      await step(`${kind}: a waiting order says so and offers to pay or switch`, async () => {
        await signIn(page);
        const card = await openOrder(page, 'GR-701');
        await expectText(card, 'Esperando tu tarjeta');
        await expectText(card, 'Tu pedido pasa a la tienda cuando tu banco autorice la tarjeta.');
        await card.getByRole('button', { name: 'Pagar con tarjeta' }).waitFor();
        await card.getByRole('button', { name: 'Cambiar método de pago' }).waitFor();
        await shot(page, `${kind}-order-waiting`);
      }, page);

      await step(`${kind}: switching to cash sends the order to the store, nothing charged`, async () => {
        await page.locator('.store-status-card').first().getByRole('button', { name: 'Cambiar método de pago' }).click();
        await bacSheet(page).waitFor();
        await expectText(bacSheet(page), '¿Cómo quieres pagar?');
        await bacSheet(page).getByRole('button', { name: /Efectivo/ }).click();
        await shot(page, `${kind}-switch`);
        await bacSheet(page).getByRole('button', { name: 'Usar este método' }).click();
        await expectText(bacSheet(page), 'Tu pedido ya está en la tienda');
        await expectText(bacSheet(page), 'Pagarás con Efectivo.');
        const order = await value(`orders/${WAITING}`);
        assert.equal(order.metodoPago, 'EFECTIVO');
        assert.equal(order.paymentHold ?? null, null);
        assert.equal((await value(`sicarQuoteQueue/${WAITING}`))?.status, 'pending');
        await shot(page, `${kind}-switched`);
        await bacSheet(page).getByRole('button', { name: 'Ver estado del pedido' }).click();
        await bacSheet(page).waitFor({ state: 'detached' });
      }, page);

      await step(`${kind}: an order past its 30 minutes is cancelled when the customer tries to pay`, async () => {
        const card = await openOrder(page, 'GR-702');
        await card.getByRole('button', { name: 'Pagar con tarjeta' }).click();
        await expectText(bacSheet(page), 'El tiempo para pagar terminó');
        const order = await value(`orders/${LATE}`);
        assert.equal(order.estado, 'Cancelado');
        assert.equal(order.paymentHold, 'bac_closed');
        assert.equal(order.canceladoOrigen, 'pago_bac');
        assert.equal(await value(`sicarQuoteQueue/${LATE}`), null, 'never sent to SICAR');
        await shot(page, `${kind}-closed`);
        await bacSheet(page).getByRole('button', { name: 'Volver a la tienda' }).click();
        await bacSheet(page).waitFor({ state: 'detached' });
        await expectText(page.locator('.bac-order-note').first(), 'Tarjeta no autorizada');
      }, page);
    } finally {
      await context.close();
    }
  }

  // ---------------------------------------------------------------------
  // Comanda: orders waiting for the card, or cancelled unpaid, are not there.
  // ---------------------------------------------------------------------
  {
    startFlow();
    const WAITING_AGAIN = `${today}-GR-703`;
    await db.ref(`orders/${WAITING_AGAIN}`).set(heldOrder(WAITING_AGAIN));
    const { context, page } = await openContext(browser, 'comanda', 'desktop');
    try {
      await step('Comanda lists the order switched to cash, not the held or unpaid ones', async () => {
        await page.goto(`${BASE}/`);
        await page.waitForSelector('input[placeholder="Usuario"]', { timeout: 20000 });
        await page.fill('input[placeholder="Usuario"]', 'admin');
        await page.fill('input[type="password"]', PASSWORD);
        await page.click('button[type="submit"]');
        await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 20000 });
        await page.goto(`${BASE}/comanda`);
        await page.waitForSelector('text=Por enviar', { timeout: 20000 });
        await page.getByText(/GR-701/).first().waitFor({ timeout: 15000 });
        await page.waitForTimeout(1000);
        const text = await page.locator('body').innerText();
        // Cancelled orders are not in this default view anyway; the held one is the real check.
        assert.ok(!/GR-702/.test(text), 'the unpaid cancelled order is hidden');
        assert.ok(!/GR-703/.test(text), 'the order waiting for the card is hidden');
        assert.equal(await value(`orders/${WAITING_AGAIN}/paymentHold`), 'bac', 'and it is still waiting');
        await shot(page, 'comanda');
      }, page);
    } finally {
      await context.close();
    }
  }
} catch (error) {
  if (!error.onlyOff) throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await fake.close();
  await deleteApp(app);
}

for (const line of results) console.log(line);
const skipped = results.filter((line) => line.startsWith('SKIP')).length;
for (const line of problems) console.log(`PROBLEM ${line}`);
const failed = results.filter((line) => line.startsWith('FAIL')).length + problems.length + skipped;
console.log(`BAC store: ${results.length - results.filter((line) => line.startsWith('FAIL')).length}/${results.length} steps passed${problems.length ? `, ${problems.length} page errors` : ''}.`);
if (failed) process.exitCode = 1;
