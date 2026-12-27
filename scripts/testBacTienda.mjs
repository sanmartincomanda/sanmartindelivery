// BAC card payments in the store (step 5 of docs/bac-powertranz-plan.md), in a
// browser, against a QA build wired to the local emulators.
//
// The bac-payment and bac-payment-response Netlify functions run in this
// process (the real handlers, on the emulator database, with real emulator ID
// tokens) and talk to a local simulated Powertranz (scripts/qa/fakePowertranz.mjs).
// Like the real one, its hosted page opens on its own origin inside the store's
// iframe, takes the card, and loads our response page in a frame of its own.
// Every other non-local request from the browser is aborted, so production and
// Powertranz are never reached.
//
// It also checks that no card data ends up anywhere of ours: the database, the
// functions' logs, the store's code or the store page.
//
// Every page of the QA build is served with the web's Content Security Policy,
// report-only, as Netlify sends it (scripts/lib/contentSecurityPolicy.mjs, plus
// the local emulators and the simulated Powertranz). Its reports go to the real
// csp-report function. A step near the end checks that the policy would block
// nothing, and that a planted inline script is reported.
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
import { CSP_REPORT_PATH, buildContentSecurityPolicy } from './lib/contentSecurityPolicy.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

// Everything logged in this process (the functions run here), to check later
// that no card data is ever logged.
const capturedLogs = [];
for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...parts) => {
    capturedLogs.push(parts.map((part) => (part instanceof Error ? part.stack : typeof part === 'string' ? part : JSON.stringify(part))).join(' '));
    original(...parts);
  };
}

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
const BAC_FRAME = `${STORE_ORIGIN}/.netlify/functions/bac-hosted-frame`;
const STAFF_ORIGIN = 'https://admintv.sanmartinsr.com';
const STAFF_BAC_API = `${STAFF_ORIGIN}/.netlify/functions/bac-payment`;
const STAFF_SECURITY_API = `${STAFF_ORIGIN}/.netlify/functions/staff-security`;
const CANCEL_PIN = '2468';
const PTZ_ID = 'fake-merchant-id';
const PTZ_PASSWORD = 'fake-password-never-stored';
const escapeAttribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// What the customer types on the bank's page, and card details a bank could send back.
const CARD = { number: '4111 1111 1111 1111', expiry: '12/30', cvv: '972' };
const BANK_EXTRAS = { PanToken: 'qa-pan-token-5f2c9a', MaskedPan: '411111******1111', CardholderName: 'ANA TARJETA QA' };
const CAVV = 'qa-cavv-AAABBBCCC';
// RedirectData: like Powertranz's, a page of its own that has to run. Its
// script (or an onload) fills in the browser's details and opens the hosted
// page on Powertranz's origin. Copied and submitted without running it, the
// hosted page answers "Invalid transaction" at once, as staging did.
// 'probe' tries to reach the store from there: it must not.
let redirectVariant = 'script';
const hostedPage = (request, spiToken) => {
  const action = `${fake.origin}/hpp/${encodeURIComponent(spiToken)}`;
  const fields = `<input type="hidden" name="SpiToken" value="${escapeAttribute(spiToken)}"><input type="hidden" name="BrowserInfo" value="">`;
  const fill = "document.querySelector('[name=BrowserInfo]').value = JSON.stringify({ lang: navigator.language, width: screen.width, tz: new Date().getTimezoneOffset() });";
  return {
    script: `<!doctype html><html><body>
<form id="ptz" method="post" action="${action}">${fields}</form>
<script>${fill} document.getElementById('ptz').submit();</script></body></html>`,
    onload: `<!doctype html><html><body onload="${escapeAttribute(fill)} document.forms[0].submit()">
<form method="POST" action="${action}">${fields}<input type="submit" value="Continuar"></form></body></html>`,
    probe: `<!doctype html><html><body><p>Prueba de aislamiento</p>
<script>
var result = { ran: true, origin: String(self.origin) };
try { parent.document.body.innerHTML = 'tomada'; result.storePage = 'reached'; } catch (e) { result.storePage = 'blocked'; }
try { result.storeStorage = 'reached ' + parent.localStorage.length; } catch (e) { result.storeStorage = 'blocked'; }
try { localStorage.setItem('qa', '1'); result.storage = 'reached'; } catch (e) { result.storage = 'blocked'; }
try { indexedDB.open('firebaseLocalStorageDb'); result.indexedDb = 'reached'; } catch (e) { result.indexedDb = 'blocked'; }
try { top.location.href = 'https://evil.example/tomada'; } catch (e) {}
parent.postMessage({ source: 'qa-probe', result: result }, '*');
</script></body></html>`,
  }[redirectVariant];
};
// Powertranz's hosted page: the card form, then our response page in a frame
// of its own. The card fields have no name: they never leave the bank's page.
const gatewayPage = ({ token, transaction, fields = {} }) => {
  if (token === 'frame-check') return `<!doctype html><html><body><iframe title="Respuesta" src="${BAC_RESPONSE}"></iframe></body></html>`;
  if (!transaction) return null;
  if (!fields.BrowserInfo) {
    // What staging did when the store submitted a copy of the form: no card
    // page, "Invalid transaction" straight to our response page.
    const invalid = { SpiToken: token, TransactionIdentifier: transaction.id, OrderIdentifier: transaction.orderId, IsoResponseCode: '12', ResponseMessage: 'Invalid transaction' };
    return `<!doctype html><html><body><form id="answer" method="post" action="${escapeAttribute(transaction.responseUrl)}">
<input type="hidden" name="SpiToken" value="${escapeAttribute(token)}">
<input type="hidden" name="Response" value="${escapeAttribute(JSON.stringify(invalid))}"></form>
<script>document.getElementById('answer').submit();</script></body></html>`;
  }
  // 3D Secure refuses billing data in the wrong format, as staging did on 22 Dec.
  const response = transaction.threeDsProblems.length
    ? { SpiToken: token, TransactionIdentifier: transaction.id, OrderIdentifier: transaction.orderId, IsoResponseCode: '3D3', ResponseMessage: '3DS2 error' }
    : {
      SpiToken: token, TransactionIdentifier: transaction.id, OrderIdentifier: transaction.orderId, IsoResponseCode: '3D0',
      RiskManagement: { ThreeDSecure: { AuthenticationStatus: 'Y', Eci: '05', Cavv: CAVV } }, CardBrand: 'Visa', ...BANK_EXTRAS,
    };
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;color:#1f2937}h2{font-size:18px;margin:0 0 6px}p{margin:0 0 16px;color:#586875;font-size:14px}
label{display:block;font-size:13px;margin:10px 0 4px}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #c0c9d2;border-radius:6px;font-size:15px}
button{margin-top:18px;width:100%;padding:12px;border:0;border-radius:6px;background:#d71920;color:#fff;font-size:16px;font-weight:600}
iframe{display:none;width:100%;height:320px;border:0}.done #card{display:none}.done iframe{display:block}</style></head>
<body><form id="card">
<h2>Página de pago de prueba</h2><p>Simulada para QA. Monto C$${Number(transaction.amount).toFixed(2)}</p>
<label>Número de tarjeta<input autocomplete="cc-number" value="${CARD.number}" readonly></label>
<label>Vence<input autocomplete="cc-exp" value="${CARD.expiry}" readonly></label>
<label>Código de seguridad<input autocomplete="cc-csc" value="${CARD.cvv}" readonly></label>
<button type="submit">Pagar</button></form>
<form id="answer" method="post" action="${escapeAttribute(transaction.responseUrl)}" target="merchant">
<input type="hidden" name="SpiToken" value="${escapeAttribute(token)}">
<input type="hidden" name="Response" value="${escapeAttribute(JSON.stringify(response))}"></form>
<iframe name="merchant" title="Respuesta del comercio"></iframe>
<script>document.getElementById('card').addEventListener('submit', function (event) {
  event.preventDefault(); document.body.className = 'done'; document.getElementById('answer').submit();
});</script></body></html>`;
};
const fake = await startFakePowertranz({
  powerTranzId: PTZ_ID, powerTranzPassword: PTZ_PASSWORD, hostedPage, gatewayPage,
  paymentExtras: { ...BANK_EXTRAS, CardBrand: 'Visa' },
});
// The payment sheet's iframe, as the store builds it.
const BAC_FRAME_SANDBOX = fs.readFileSync(new URL('../src/components/storefront/BacCardPayment.jsx', import.meta.url), 'utf8')
  .match(/className="bac-frame"[\s\S]*?sandbox="([^"]+)"/)[1];
Object.assign(process.env, {
  BAC_PTZ_ENV: 'staging',
  BAC_PTZ_BASE_URL: fake.url,
  BAC_PTZ_ID: PTZ_ID,
  BAC_PTZ_PASSWORD: PTZ_PASSWORD,
  BAC_HPP_PAGESET: 'SanMartin',
  BAC_HPP_PAGENAME: 'sanmartin1',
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
const { handler: frameHandler } = await import('../netlify/functions/bac-hosted-frame.mjs');
const { handler: cspReportHandler } = await import('../netlify/functions/csp-report.mjs');

// ---------- Fake data ----------
const PORT = 5186;
const DATABASE_HOST = 'demo-bac-tienda-default-rtdb.firebaseio.com';
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'qa-local-2026';
const ANA = { uid: 'qa-bac-ana', email: 'ana.bac.qa@example.com', nombre: 'Ana Peña Prueba', codigo: 'TV-0003C-QA03', telefono: '88880003' };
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

async function seed({ enabled, orders = {}, payments = {} }) {
  await db.ref().set({
    userRoles: { [ANA.uid]: { role: 'client' }, 'qa-admin': { role: 'admin', username: 'admin' }, 'qa-operator': { role: 'operator', username: 'operador' } },
    storeUsers: {
      [ANA.uid]: { nombre: ANA.nombre, email: ANA.email, telefono: ANA.telefono, codigo: ANA.codigo, authUid: ANA.uid, direccion: 'Calle QA, Granada' },
    },
    storeCatalog: PRODUCTS,
    storeDeliverySettings: { operationHours: OPEN_ALL_DAY },
    storePaymentSettings: { bac: { enabled, marginPercent: 10, maxScheduleDays: 3 } },
    storeRewardSettings: { enabled: false },
    ...(Object.keys(orders).length ? { orders } : {}),
    ...(Object.keys(payments).length ? { storePayments: { bac: payments } } : {}),
  });
}

async function ensureUser() {
  for (const uid of [ANA.uid, 'qa-admin', 'qa-operator']) {
    try { await auth.deleteUser(uid); } catch { /* first run */ }
  }
  await auth.createUser({ uid: ANA.uid, email: ANA.email, password: PASSWORD });
  await auth.createUser({ uid: 'qa-admin', email: 'admin@admin.auth.sanmartinsr.local', password: PASSWORD });
  await auth.createUser({ uid: 'qa-operator', email: 'operador@admin.auth.sanmartinsr.local', password: PASSWORD });
}

const value = async (key) => (await db.ref(key).get()).val();
const anaOrders = async () => Object.entries((await value('orders')) || {}).filter(([, order]) => order.storeUserKey === ANA.uid);

// ---------- Static server for the QA build ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
// The production policy, report-only, plus the local stand-ins only: the
// emulators and the simulated Powertranz (in production, Powertranz's origins
// are already in it).
const QA_CSP = () => buildContentSecurityPolicy({
  extra: {
    'connect-src': ['http://127.0.0.1:19370', 'http://127.0.0.1:19371', 'ws://127.0.0.1:19371'],
    'frame-src': [fake.origin],
  },
});
let cspReportsReceived = 0;
function serve(dir, port, pages = {}) {
  const server = http.createServer((request, response) => {
    const urlPath = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (urlPath === CSP_REPORT_PATH) {
      // The real receiver. The local page stands for the store: the receiver
      // only keeps reports from our own domains.
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', async () => {
        if (request.method === 'POST') cspReportsReceived += 1;
        const answer = await cspReportHandler({
          httpMethod: request.method,
          headers: { 'content-type': request.headers['content-type'] || '', 'user-agent': request.headers['user-agent'] || '' },
          body: Buffer.concat(chunks).toString('utf8').split(BASE).join(STORE_ORIGIN),
        });
        response.writeHead(answer.statusCode, answer.headers);
        response.end(answer.body || '');
      });
      return undefined;
    }
    if (pages[urlPath]) {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end(pages[urlPath]());
    }
    let file = path.join(dir, urlPath);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' };
    if (file === path.join(dir, 'index.html')) headers['Content-Security-Policy-Report-Only'] = QA_CSP();
    response.writeHead(200, headers);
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
// Violations each page saw (securitypolicyviolation), besides the reports: a
// report can be lost when a test closes its window.
const cspEvents = [];
let bacCalls = [];
let frameCalls = 0;
let answerTamper = '';

const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 860 } },
};

async function openContext(browser, label, kind = 'phone') {
  // Screenshots for people are sharper (BAC_TIENDA_SHOTS); the check itself is the same.
  const scale = process.env.BAC_TIENDA_SHOTS && kind === 'desktop' ? { deviceScaleFactor: 2 } : {};
  const context = await browser.newContext({ ...VIEWPORTS[kind], ...scale, timezoneId: 'America/Managua', locale: 'es-NI' });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    const target = url.split(/[?#]/)[0];
    if (target === BAC_API || target === STAFF_BAC_API) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const body = request.postData() || '';
      try { bacCalls.push(JSON.parse(body).action); } catch { bacCalls.push('?'); }
      const authorization = request.headers().authorization;
      const response = await bacHandler({
        httpMethod: request.method(),
        headers: {
          origin: target === STAFF_BAC_API ? STAFF_ORIGIN : STORE_ORIGIN,
          'x-nf-client-connection-ip': '198.51.100.30',
          ...(authorization ? { authorization } : {}),
        },
        body,
      });
      // An answer changed on the way (only where a step asks for it).
      let answer = response.body || '';
      if (answerTamper && response.statusCode === 200 && JSON.parse(body).action === 'start') {
        const data = JSON.parse(answer);
        if (answerTamper === 'no-ticket') delete data.frameTicket;
        if (answerTamper === 'changed') data.redirectData = data.redirectData.replace('<body>', '<body><p>Cambiada</p>');
        answer = JSON.stringify(data);
      }
      // Staff calls answer only the AdminTV origin; the QA page is local.
      return route.fulfill({ status: response.statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: answer });
    }
    if (target === BAC_FRAME) {
      // The card frame opens Powertranz's answer here: the real function.
      frameCalls += 1;
      const response = await frameHandler({
        httpMethod: request.method(),
        headers: { 'content-type': request.headers()['content-type'] || '', 'sec-fetch-dest': request.headers()['sec-fetch-dest'] || '' },
        body: request.postData() || '',
      });
      // Like the response page: the local QA store may frame it, and the page
      // may post to the local simulated Powertranz (http). Nothing else changes.
      const headers = { ...response.headers };
      headers['Content-Security-Policy'] = headers['Content-Security-Policy']
        .replace('frame-ancestors', `frame-ancestors ${BASE}`)
        .replace('form-action https:', `form-action https: ${fake.origin}`);
      return route.fulfill({ status: response.statusCode, headers, body: response.body });
    }
    if (target === STAFF_SECURITY_API) {
      // The cancel PIN (staff-security has its own tests): a fixed QA PIN.
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const ok = JSON.parse(request.postData() || '{}').pin === CANCEL_PIN;
      return route.fulfill({
        status: ok ? 200 : 403,
        headers: { ...CORS, 'Content-Type': 'application/json' },
        body: JSON.stringify(ok ? { ok: true } : { error: 'PIN incorrecto.', code: 'WRONG_PIN' }),
      });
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
  await context.addInitScript(() => {
    window.qaProbe = [];
    window.addEventListener('message', (event) => {
      if (event.data && event.data.source === 'qa-probe') window.qaProbe.push(event.data.result);
    });
    document.addEventListener('securitypolicyviolation', (event) => {
      const strip = (value) => String(value || '').split(/[?#]/)[0];
      console.warn(`CSPV ${JSON.stringify({ directive: event.effectiveDirective, blocked: strip(event.blockedURI), page: strip(event.documentURI) })}`);
    });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.text().startsWith('CSPV ')) {
      cspEvents.push({ label, ...JSON.parse(message.text().slice(5)) });
      return;
    }
    // A frame the browser refused to show (frame-ancestors) shows up here.
    if (message.type() === 'error' && /Content Security Policy|frame-ancestors/i.test(message.text())) {
      problems.push(`${label} CSP: ${message.text().slice(0, 200)}`);
    }
  });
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
// Card data anywhere in the database: the card itself, what a bank could send
// back, the Powertranz password or a raw SPI token.
const cardSecrets = () => [
  CARD.number, CARD.number.replace(/ /g, ''), CARD.expiry, CAVV, ...Object.values(BANK_EXTRAS), PTZ_PASSWORD,
  ...[...fake.transactions.values()].map((transaction) => transaction.token),
];
const CARD_FIELD = /^(cvv2?|cvc|csc|pan|pantoken|maskedpan|cardnumber|card_number|cardholder|cardholdername|expirydate|expirationdate|cavv|spitoken)$/i;
async function cardDataInDatabase() {
  const secrets = cardSecrets();
  const found = [];
  const walk = (value, where) => {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (CARD_FIELD.test(key)) found.push(`field ${where}/${key}`);
        walk(child, `${where}/${key}`);
      }
      return;
    }
    const text = String(value);
    if (text === CARD.cvv) found.push(`security code at ${where}`);
    for (const secret of secrets) if (text.includes(secret)) found.push(`"${secret.slice(0, 8)}…" at ${where}`);
  };
  walk((await db.ref().get()).val(), '');
  return found;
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
    const found = await check();
    if (found) return found;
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

// A store page with the payment sheet's iframe, opening a Powertranz page that
// frames our response page: store > Powertranz > response. Served by the local
// server like the store (Chromium blocks local frames in intercepted pages).
const frameCheckPage = () => `<!doctype html><html><body>
<script>window.bacMessages = []; addEventListener('message', function (event) {
  if (event.data && event.data.source === 'sanmartin-bac') window.bacMessages.push({ origin: event.origin, outcome: event.data.outcome });
});</script>
<iframe class="bac-frame" title="Banco" sandbox="${BAC_FRAME_SANDBOX}" src="${fake.origin}/hpp/frame-check"></iframe></body></html>`;
const server = await serve(DIST, PORT, { '/__qa/frame-check': frameCheckPage });
// The card frame first opens bac-hosted-frame on the store's https domain,
// which then posts to the simulated Powertranz on 127.0.0.1. Chromium blocks a
// public page from reaching a local address (Local Network Access); the real
// Powertranz is public, so that check is turned off for this local stand-in only.
const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks'] });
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
    // Both ways Powertranz may submit its form: a script on the phone, an onload on the computer.
    redirectVariant = kind === 'phone' ? 'script' : 'onload';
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
        // The saved-card check is only in the laboratorio: no box, no Tokenize.
        assert.equal(await bacSheet(page).getByRole('checkbox').count(), 0, 'no "Guardar esta tarjeta" outside the lab');
        assert.equal(fake.calls.find((call) => call.path === '/spi/auth')?.body?.Tokenize, undefined, 'no Tokenize outside the lab');
        await bacSheet(page).getByText(moneyText(RESERVE)).first().waitFor();
        await expectText(bacSheet(page), 'Tienes hasta las');
        // The card is typed on the bank's page, on its own origin: the store cannot read it.
        const bankFrame = await waitFor(() => page.frames().find((frame) => frame.url().startsWith(`${fake.origin}/hpp/`)), 'the bank page');
        assert.notEqual(new URL(bankFrame.url()).origin, new URL(BASE).origin);
        const readable = await page.evaluate(() => {
          try { return Boolean(document.querySelector('.bac-frame').contentDocument); } catch { return false; }
        });
        assert.equal(readable, false, 'the store cannot read the bank page');
        assert.ok(!(await page.content()).includes(CARD.number.slice(0, 4)), 'no card number in the store page');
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
        // Of the card, only its brand is kept.
        assert.equal((await value(`storePayments/bac/${orderKey}`)).cardBrand, 'Visa');
        assert.deepEqual(await cardDataInDatabase(), [], 'card data in the database');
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
  // The bank's page runs isolated: it cannot reach the store. An answer
  // without its ticket opens nothing, and one changed on the way is refused by
  // our page; neither reaches Powertranz.
  // ---------------------------------------------------------------------
  {
    startFlow();
    const ODD = `${today}-GR-705`;
    await db.ref(`orders/${ODD}`).set(heldOrder(ODD));
    await db.ref(`storePaymentLimits/bac/${ANA.uid}`).remove();
    const { context, page } = await openContext(browser, 'odd-answer', 'phone');
    const elsewhere = [];
    page.on('request', (request) => { if (/evil\.example/.test(request.url())) elsewhere.push(request.url()); });
    try {
      await step('the bank page runs in an origin of its own: it cannot reach the store', async () => {
        await signIn(page);
        redirectVariant = 'probe';
        const card = await openOrder(page, 'GR-705');
        const storeUrl = page.url();
        await card.getByRole('button', { name: 'Pagar con tarjeta' }).click();
        await page.waitForFunction(() => window.qaProbe.length > 0, null, { timeout: 15000 });
        const [result] = await page.evaluate(() => window.qaProbe);
        assert.deepEqual(result, {
          ran: true, origin: 'null', storePage: 'blocked', storeStorage: 'blocked', storage: 'blocked', indexedDb: 'blocked',
        }, 'its scripts run, apart from the store');
        await page.waitForTimeout(500);
        assert.equal(page.url(), storeUrl, 'it cannot move the store window');
        // (The hidden form holds the answer's text; the page itself must be untouched.)
        assert.notEqual(await page.evaluate(() => document.body.innerHTML), 'tomada', 'the store page is intact');
        await bacSheet(page).getByText('Reserva en tu tarjeta').waitFor();
        assert.deepEqual(elsewhere, [], 'nothing was sent to another site');
        await shot(page, 'odd-answer-probe');
      }, page);
      await step('an answer without its ticket opens nothing; a changed one is refused', async () => {
        redirectVariant = 'script';
        answerTamper = 'no-ticket';
        const card = await openOrder(page, 'GR-705');
        await card.getByRole('button', { name: 'Pagar con tarjeta' }).click();
        await expectText(bacSheet(page), 'No pudimos abrir la página de pago de BAC');
        assert.equal(await page.locator('.bac-frame, .bac-hosted-form').count(), 0, 'no frame and no form');
        const gatewayVisits = fake.calls.filter((call) => call.path.startsWith('/hpp/')).length;
        const framesBefore = frameCalls;
        answerTamper = 'changed';
        await bacSheet(page).getByRole('button', { name: 'Intentar de nuevo' }).click();
        await page.frameLocator('.bac-frame').getByText('Esta página de pago ya no es válida').waitFor({ timeout: 15000 });
        assert.equal(frameCalls, framesBefore + 1, 'our page was asked once');
        assert.equal(fake.calls.filter((call) => call.path.startsWith('/hpp/')).length, gatewayVisits, 'Powertranz was not opened');
        assert.equal(await page.frameLocator('.bac-frame').getByText('Cambiada').count(), 0, 'the changed answer is not shown');
        await shot(page, 'odd-answer-refused');
      }, page);
      await step('trying again with a good answer opens the bank page', async () => {
        answerTamper = '';
        const card = await openOrder(page, 'GR-705');
        await card.getByRole('button', { name: 'Pagar con tarjeta' }).click();
        await page.frameLocator('.bac-frame').getByRole('button', { name: 'Pagar' }).waitFor({ timeout: 15000 });
        assert.equal(await page.locator('.bac-frame').count(), 1, 'one frame');
      }, page);
    } finally {
      redirectVariant = 'script';
      answerTamper = '';
      await context.close();
      await db.ref(`orders/${ODD}`).remove();
      await db.ref(`storePayments/bac/${ODD}`).remove();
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

  // ---------------------------------------------------------------------
  // Comanda with card orders: the mark, the brake, charging on its own,
  // releasing on cancel and the refund, for admins only.
  // ---------------------------------------------------------------------
  {
    const RESERVED = 410; // 300 lb product + 10%, 80 by unit
    const READY = `${today}-GR-710`;
    const CANCEL = `${today}-GR-711`;
    const CHARGED = `${today}-GR-712`;
    const cardOrder = (key) => ({ ...heldOrder(key, { minutesAgo: 20 }), paymentHold: null, paymentHoldSince: null, totalAproximado: true });
    const authorizedPayment = (key, { minutesAgo = 15 } = {}) => {
      const at = Date.now() - minutesAgo * 60_000;
      const transactionId = `qa-tx-${key}`;
      fake.transactions.set(transactionId, {
        id: transactionId, orderId: key, amount: RESERVED, currency: '558', state: 'authorized', captured: 0, refunded: 0, token: `spi_qa_${key}`, paymentCalls: 1,
      });
      return {
        provider: 'bac', orderKey: key, storeUserKey: ANA.uid, storeBranchId: 'granada', currency: '558', environment: 'staging',
        reservedAmount: RESERVED, transactionId, status: 'authorized', authorizedAt: at, authorizedAmount: RESERVED,
        captureDeadline: at + 96 * 3_600_000, createdAt: at, updatedAt: at, cardBrand: 'Visa',
      };
    };
    const chargedPayment = () => {
      const payment = authorizedPayment(CHARGED, { minutesAgo: 90 });
      const transaction = fake.transactions.get(payment.transactionId);
      Object.assign(transaction, { state: 'captured', captured: 395 });
      return { ...payment, status: 'captured', capturedAmount: 395, releasedAmount: 15, capturedAt: Date.now() - 30 * 60_000 };
    };
    await seed({
      enabled: false,
      orders: {
        [READY]: cardOrder(READY),
        [CANCEL]: cardOrder(CANCEL),
        [CHARGED]: { ...cardOrder(CHARGED), estado: 'Entregado', total: 395, totalAproximado: false },
      },
      payments: { [READY]: authorizedPayment(READY), [CANCEL]: authorizedPayment(CANCEL), [CHARGED]: chargedPayment() },
    });
    const staffLogin = async (page, username) => {
      await page.goto(`${BASE}/`);
      await page.waitForSelector('input[placeholder="Usuario"]', { timeout: 20000 });
      await page.fill('input[placeholder="Usuario"]', username);
      await page.fill('input[type="password"]', PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 20000 });
    };
    const row = (page, number) => page.locator('.lp-row').filter({ has: page.locator('.lp-row__number', { hasText: new RegExp(`^#${number}$`) }) });
    const openDetail = async (page, number) => {
      await row(page, number).locator('.lp-row__open').click();
      await page.locator('.lp-detail__head h2', { hasText: `#${number}` }).waitFor({ timeout: 10000 });
      return page.locator('.lp-bac');
    };
    const payment = (key) => value(`storePayments/bac/${key}`);

    startFlow();
    bacCalls = [];
    const { context, page } = await openContext(browser, 'comanda-card', 'desktop');
    const dialogs = [];
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.message());
      if (dialog.type() === 'prompt') return dialog.accept(CANCEL_PIN);
      return dialog.accept();
    });
    try {
      await step('Comanda marks card orders: reserved, waiting for the weighed total', async () => {
        await staffLogin(page, 'admin');
        await page.goto(`${BASE}/comanda`);
        await page.waitForSelector('text=Por enviar', { timeout: 20000 });
        await expectText(row(page, 'GR-710').locator('.lp-row__meta'), 'Tarjeta · Reservado');
        await expectText(row(page, 'GR-711').locator('.lp-row__meta'), 'Tarjeta · Reservado');
        const panel = await openDetail(page, 'GR-710');
        await expectText(panel, 'Fondos reservados C$410.00');
        await expectText(panel, 'Se cobra solo cuando el pedido quede preparado con el total pesado.');
        await panel.getByRole('button', { name: 'Liberar sin cobrar' }).waitFor();
        assert.equal(await panel.getByRole('button', { name: /^Cobrar/ }).count(), 0, 'nothing to charge yet');
        assert.ok(!bacCalls.includes('capture') && !bacCalls.includes('void'), `no action yet: ${bacCalls}`);
        await shot(page, 'comanda-card-reserved');
      }, page);

      await step('the brake: a weighed total above the reserve is not saved', async () => {
        const before = await value(`orders/${READY}`);
        await page.getByLabel('Cantidad real de LOMO DE RES QA en lb').fill('1.5'); // 450 + 80 = 530 > 410
        await page.getByRole('button', { name: 'Guardar cantidades y sincronizar SICAR' }).click();
        const expected = 'El total pesado (C$530.00) pasa lo reservado en la tarjeta (C$410.00). Ajustá las cantidades: no se puede cobrar más de lo reservado.';
        await waitFor(() => dialogs.includes(expected) || null, 'the brake message');
        await expectText(page.locator('.lp-message--error'), expected);
        const after = await value(`orders/${READY}`);
        assert.deepEqual([after.total, after.totalAproximado, after.totalActualizadoAt ?? null], [before.total, true, null], 'order unchanged');
        assert.equal((await payment(READY)).status, 'authorized');
        await shot(page, 'comanda-card-brake');
        await page.getByLabel('Cantidad real de LOMO DE RES QA en lb').fill('1');
      }, page);

      await step('a prepared order with its weighed total is charged on its own, once', async () => {
        // What Cocina and the SICAR quote leave on the order.
        await db.ref(`orders/${READY}`).update({
          estado: 'Preparado', total: 395, totalAproximado: false, totalActualizadoAt: new Date().toISOString(), sicarQuote: { status: 'synced' },
        });
        const charged = await waitFor(async () => {
          const current = await payment(READY);
          return current?.status === 'captured' ? current : null;
        }, 'the capture');
        assert.deepEqual([charged.capturedAmount, charged.releasedAmount], [395, 15]);
        const transaction = fake.transactions.get(charged.transactionId);
        assert.deepEqual([transaction.state, transaction.captured], ['captured', 395]);
        const panel = page.locator('.lp-bac');
        await expectText(panel, 'Cobrado C$395.00');
        await expectText(panel, 'Liberado C$15.00 · Visa');
        await expectText(row(page, 'GR-710').locator('.lp-row__meta'), 'Tarjeta · Cobrado');
        await page.waitForTimeout(1500);
        assert.equal(bacCalls.filter((action) => action === 'capture').length, 1, `captured once: ${bacCalls}`);
        assert.equal(fake.countCalls('/capture', (call) => call.body?.TransactionIdentifier === charged.transactionId), 1);
        await shot(page, 'comanda-card-charged');
      }, page);

      await step('cancelling a card order releases the reserve, with the PIN', async () => {
        const panel = await openDetail(page, 'GR-711');
        await expectText(panel, 'Fondos reservados C$410.00');
        await page.locator('.lp-more > summary', { hasText: 'Más acciones' }).click();
        await page.getByRole('button', { name: 'Anular Pedido' }).click();
        const released = await waitFor(async () => {
          const current = await payment(CANCEL);
          return current?.status === 'voided' ? current : null;
        }, 'the release');
        assert.equal(fake.transactions.get(released.transactionId).state, 'voided');
        assert.ok(dialogs.some((text) => text.includes('Se libera la reserva en la tarjeta del cliente.')), 'the confirm says it');
        assert.equal((await value(`orders/${CANCEL}`)).estado, 'Cancelado');
        assert.equal(fake.countCalls('/void', (call) => call.body?.TransactionIdentifier === released.transactionId), 1, 'released once');
      }, page);

      await step('refund: an admin refunds part of a charged order, with a reason', async () => {
        await page.getByRole('button', { name: /^Entregados/ }).first().click().catch(() => {});
        await row(page, 'GR-712').waitFor({ timeout: 10000 });
        const panel = await openDetail(page, 'GR-712');
        await expectText(panel, 'Cobrado C$395.00');
        await panel.getByRole('button', { name: 'Reembolsar' }).click();
        const form = panel.locator('form');
        await form.getByLabel(/Monto/).fill('50');
        await form.getByRole('button', { name: 'Reembolsar' }).click();
        await expectText(panel, 'Escribí el motivo (al menos 5 letras).');
        await form.getByLabel('Motivo').fill('Cliente devolvió una salsa');
        await shot(page, 'comanda-card-refund-form');
        await form.getByRole('button', { name: 'Reembolsar' }).click();
        await expectText(panel, 'Reembolso parcial hecho.');
        const refunded = await payment(CHARGED);
        assert.deepEqual([refunded.status, refunded.refundedAmount], ['captured', 50]);
        assert.equal(fake.transactions.get(refunded.transactionId).refunded, 50);
        await expectText(panel, 'Reembolsado C$50.00');
        await expectText(row(page, 'GR-712').locator('.lp-row__meta'), 'Tarjeta · Reembolso parcial');
        await shot(page, 'comanda-card-refunded');
      }, page);
    } finally {
      await context.close();
    }

    startFlow();
    const operator = await openContext(browser, 'comanda-operator', 'desktop');
    try {
      await step('an operator sees the payment but cannot refund or release it', async () => {
        await staffLogin(operator.page, 'operador');
        await operator.page.goto(`${BASE}/comanda`);
        await operator.page.waitForSelector('text=Por enviar', { timeout: 20000 });
        await operator.page.getByRole('button', { name: /^Entregados/ }).first().click().catch(() => {});
        await row(operator.page, 'GR-712').waitFor({ timeout: 10000 });
        const panel = await openDetail(operator.page, 'GR-712');
        await expectText(panel, 'Cobrado C$395.00');
        assert.equal(await panel.locator('button').count(), 0, 'no buttons for an operator');
        // The server refuses it too (testBacPayments: refund by kitchen staff is 403).
        assert.equal((await payment(CHARGED)).refundedAmount, 50, 'nothing more refunded');
      }, operator.page);
    } finally {
      await operator.context.close();
    }

    // -------------------------------------------------------------------
    // Delivery Manager › Operación › Pagos con tarjeta.
    // -------------------------------------------------------------------
    startFlow();
    await db.ref(`storePayments/bac/${today}-GR-713`).set({
      provider: 'bac', orderKey: `${today}-GR-713`, storeBranchId: 'granada', status: 'verifying', pendingOperation: 'capture',
      reservedAmount: 260, updatedAt: Date.now() - 20 * 60_000, attention: { code: 'VERIFY_CAPTURE', at: Date.now() - 20 * 60_000 },
    });
    const manager = await openContext(browser, 'manager-bac', 'desktop');
    try {
      const screen = manager.page.locator('[data-screen="bac-payments"]');
      const panel = (id) => manager.page.locator(`section:has(> .sm-panel__head #${id})`);
      await step('Delivery Manager › Pagos con tarjeta: off, 10%, 3 days', async () => {
        await staffLogin(manager.page, 'admin');
        await manager.page.getByRole('button', { name: 'Operación' }).click();
        await manager.page.locator('.dm-tools').getByRole('button', { name: 'Pagos con tarjeta' }).click();
        await manager.page.waitForURL(/\/operacion\/pagos$/);
        await screen.waitFor({ timeout: 20000 });
        await expectText(panel('bp-switch').locator('.sm-status'), 'Apagado');
        await expectText(panel('bp-switch'), 'Nadie ve la tarjeta BAC en la tienda.');
        await expectText(panel('bp-switch'), '10% en productos que se pesan');
        await expectText(panel('bp-switch'), 'De hoy a 3 días');
        await expectText(panel('bp-review'), 'Powertranz no confirmó el cobro.');
        await expectText(panel('bp-review'), `${today}-GR-713`);
        await shot(manager.page, 'manager-bac');
      }, manager.page);

      await step('Delivery Manager: margin saved, a test account added', async () => {
        const margin = panel('bp-settings').getByLabel(/Margen de la reserva/);
        await margin.fill('40');
        await panel('bp-settings').getByRole('button', { name: 'Guardar configuración' }).click();
        await expectText(panel('bp-settings'), 'Escribí un número entre 0 y 30');
        await margin.fill('12');
        await panel('bp-settings').getByRole('button', { name: 'Guardar configuración' }).click();
        await expectText(panel('bp-settings'), 'Configuración guardada.');
        const saved = await value('storePaymentSettings/bac');
        assert.deepEqual([saved.enabled, saved.marginPercent, saved.maxScheduleDays, saved.updatedBy], [false, 12, 3, 'qa-admin']);
        await panel('bp-testers').getByLabel('Agregar una cuenta').fill(ANA.email.toUpperCase());
        await panel('bp-testers').getByRole('button', { name: 'Buscar' }).click();
        await expectText(panel('bp-testers'), ANA.nombre);
        await panel('bp-testers').getByRole('button', { name: 'Agregar' }).click();
        await expectText(panel('bp-testers'), 'Cuenta de prueba agregada.');
        assert.deepEqual((await value('storePaymentSettings/bac')).testers, { [ANA.uid]: true });
        assert.equal((await value('storePaymentSettings/bac')).marginPercent, 12, 'the margin stays');
        await expectText(panel('bp-switch'), 'Solo la cuenta de prueba ve la tarjeta BAC en la tienda.');
        await shot(manager.page, 'manager-bac-tester');
      }, manager.page);

      await step('Delivery Manager: turning it on asks first, then off again', async () => {
        await panel('bp-switch').getByRole('button', { name: 'Encender para todos…' }).click();
        const sheet = manager.page.getByRole('dialog', { name: 'Encender la tarjeta BAC' });
        await expectText(sheet, 'Se reserva el total más 12% en los productos que se pesan');
        await sheet.getByRole('button', { name: 'Encender para todos' }).click();
        await expectText(sheet, 'Marcá la casilla para confirmar.');
        assert.equal((await value('storePaymentSettings/bac')).enabled, false, 'still off');
        await sheet.getByRole('checkbox').check();
        await shot(manager.page, 'manager-bac-switch');
        await sheet.getByRole('button', { name: 'Encender para todos' }).click();
        await sheet.waitFor({ state: 'detached' });
        await expectText(panel('bp-switch').locator('.sm-status'), 'Encendido');
        assert.equal((await value('storePaymentSettings/bac')).enabled, true);
        await panel('bp-switch').getByRole('button', { name: 'Apagar para todos…' }).click();
        const off = manager.page.getByRole('dialog', { name: 'Apagar la tarjeta BAC' });
        await off.getByRole('button', { name: 'Apagar para todos' }).click();
        await off.waitFor({ state: 'detached' });
        const final = await value('storePaymentSettings/bac');
        assert.deepEqual([final.enabled, final.marginPercent, final.testers], [false, 12, { [ANA.uid]: true }]);
      }, manager.page);
    } finally {
      await manager.context.close();
    }
  }

  // ---------------------------------------------------------------------
  // Inside Powertranz's frame our response page still shows and tells the store.
  // ---------------------------------------------------------------------
  {
    startFlow();
    const { context, page } = await openContext(browser, 'frame-check', 'phone');
    try {
      await step('the bank page can show our response page, and it reaches the store', async () => {
        await page.goto(`${BASE}/__qa/frame-check`);
        const answer = await waitFor(() => page.frames().find((frame) => frame.url() === BAC_RESPONSE), 'our page inside the bank page');
        assert.ok(answer.parentFrame().url().startsWith(`${fake.origin}/hpp/`), 'framed by the bank page');
        await answer.getByText('Este intento de pago ya no está activo').waitFor({ timeout: 10000 });
        const messages = await waitFor(async () => {
          const list = await page.evaluate(() => window.bacMessages);
          return list.length ? list : null;
        }, 'the message to the store');
        assert.deepEqual(messages, [{ origin: STORE_ORIGIN, outcome: 'unknown' }]);
      }, page);
    } finally {
      await context.close();
    }
  }

  // ---------------------------------------------------------------------
  // Content Security Policy, report-only: the store, the card flow, Comanda
  // and Delivery Manager ran under it, and it would block nothing: the bank's
  // page opens from the store's own code, without inline scripts. A control at
  // the end (an injected inline script) shows that reports do arrive.
  // ---------------------------------------------------------------------
  startFlow();
  await step('CSP report-only: nothing would be blocked, and a planted script is reported', async () => {
    const reports = () => capturedLogs.filter((line) => line.startsWith('csp-report ')).map((line) => JSON.parse(line.slice('csp-report '.length)));
    assert.equal(cspReportsReceived, 0, `reports before the control: ${JSON.stringify(reports().slice(0, 4))}`);
    assert.equal(cspEvents.length, 0, `what the policy would block: ${JSON.stringify(cspEvents.slice(0, 4))}`);
    const { context, page } = await openContext(browser, 'csp-control', 'phone');
    try {
      await page.goto(`${BASE}/granada`);
      await page.evaluate(() => {
        const planted = document.createElement('script');
        planted.textContent = 'window.planted = true';
        document.head.appendChild(planted);
      });
      await waitFor(async () => reports().length > 0, 'the report of the planted script', 10000);
    } finally {
      await context.close();
    }
    assert.deepEqual(reports().map((report) => [report.page, report.directive, report.blocked, report.disposition]), [
      [`${STORE_ORIGIN}/granada`, 'script-src-elem', 'inline', 'report'],
    ]);
    assert.deepEqual(cspEvents.map((event) => [event.directive, event.blocked]), [['script-src-elem', 'inline']]);
  });

  // ---------------------------------------------------------------------
  // No card data anywhere of ours.
  // ---------------------------------------------------------------------
  startFlow();
  await step('no card data kept: database, function logs and store code', async () => {
    assert.ok(fake.transactions.size >= 4, 'the flows above paid with the card');
    assert.deepEqual(await cardDataInDatabase(), [], 'card data in the database');
    const logs = capturedLogs.join('\n');
    for (const secret of cardSecrets()) assert.ok(!logs.includes(secret), `card data in the logs: "${secret.slice(0, 8)}…"`);
    const code = builtCode.toLowerCase();
    for (const word of ['powertranzpassword', 'powertranzid', 'bac_ptz_password', 'bac_ptz_id', 'cc-number', 'cc-csc', 'cc-exp', PTZ_PASSWORD]) {
      assert.ok(!code.includes(word), `the store code contains "${word}"`);
    }
  });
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
