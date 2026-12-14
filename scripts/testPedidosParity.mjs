// Comanda › Pedidos parity: every action of the order list, run through the
// previous screen (OLD build) and the new list + detail screen (NEW build) on
// identical fake data in the local Firebase emulators. The resulting orders
// must match, apart from times generated at the moment of the action.
//
// Emulators only; production is never reached (every non-local request from
// the browser is aborted, and the supervisor PIN and SICAR bridge are mocked).
//
//   QA_OUT=/tmp/qa-old npx vite build --config scripts/qa/vite.emulator.config.mjs   # in the old checkout
//   QA_OUT=/tmp/qa-new npx vite build --config scripts/qa/vite.emulator.config.mjs   # in this checkout
//   npx firebase-tools emulators:exec --only auth,database --project demo-comanda \
//     --config firebase.pedidos-parity-test.json \
//     "npm run test:pedidos-parity -- --old /tmp/qa-old --new /tmp/qa-new"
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
const OLD_DIST = path.resolve(argValue('old', process.env.PARITY_OLD_DIST || ''));
const NEW_DIST = path.resolve(argValue('new', process.env.PARITY_NEW_DIST || ''));
for (const dir of [OLD_DIST, NEW_DIST]) {
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    throw new Error(`Missing emulator build at ${dir}. See the header of this script.`);
  }
}

process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:19099';
process.env.FIREBASE_DATABASE_EMULATOR_HOST ||= '127.0.0.1:19000';
if (!/^(127\.0\.0\.1|localhost):/.test(process.env.FIREBASE_DATABASE_EMULATOR_HOST)) {
  throw new Error('Refusing to run outside the local database emulator.');
}

const app = initializeApp({ projectId: 'demo-comanda', databaseURL: 'https://demo-comanda-default-rtdb.firebaseio.com' });
const auth = getAuth(app);
const db = getDatabase(app);

const PASSWORD = 'qa-local-2026';
const PIN = '4821';
const STAFF_API = 'https://admintv.sanmartinsr.com/.netlify/functions/staff-security';
const SICAR_QUOTE = 'http://127.0.0.1:3077/api/sicar/quote';
const WHATSAPP_MESSAGE = 'Hola, tu total actualizado es C$612.50 (prueba).';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Managua', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const BASE_MS = Date.parse(`${today}T09:00:00-06:00`);

// ---------- Fake data (fixed values so both runs start identical) ----------
const order = (id, number, overrides) => ({
  id,
  orderNumber: number,
  orderPrefix: number.split('-')[0],
  fecha: today,
  storeTenantId: 'sanmartinsr',
  storeBranchId: 'granada',
  storeBranchCode: 'granada',
  storeBranchName: 'Granada',
  metodoPago: 'Efectivo',
  fulfillmentType: 'delivery',
  fulfillmentLabel: 'Delivery',
  canal: 'manual',
  canalLabel: 'Ingreso Manual',
  clienteCodigo: '-',
  timestamp: BASE_MS + id * 60000,
  timestampIngresoMs: BASE_MS + id * 60000,
  ...overrides,
});

const storeItem = (codigo, nombre, cantidad, precioUnitario) => ({
  codigo, nombre, cantidad, precioUnitario, unidad: 'lb', subtotal: Number((cantidad * precioUnitario).toFixed(2)),
});

const ORDERS = {
  p1: order(41, 'GR-041', {
    cliente: 'Jorge Ruiz (prueba)', telefono: '88880004', direccion: 'Pickup en Granada', estado: 'Preparado',
    fulfillmentType: 'pickup', fulfillmentLabel: 'Pickup', timestampIngreso: '09:40', pedido: '2 lb Lomo de res',
    total: 490, timestampPreparado: '10:02',
  }),
  p2: order(43, 'GR-043', {
    cliente: 'Roberto Castillo (prueba)', telefono: '88880003', direccion: 'Barrio Xalteva, casa de prueba',
    ubicacion: { lat: 11.9299, lng: -85.9561 }, estado: 'Preparado', timestampIngreso: '10:05',
    pedido: '1.5 lb Lomo de res', total: 367.5, timestampPreparado: '10:30',
  }),
  p3: order(42, 'GR-042', {
    cliente: 'Lucía Torres (prueba)', telefono: '88880006', direccion: 'Barrio Guadalupe, prueba', estado: 'Enviado',
    timestampIngreso: '09:55', pedido: '1 lb Carne molida', total: 160, repartidor: 'Repartidor de prueba',
    repartidorPublico: 'Repartidor de prueba', repartidorCodigo: 'E-001', timestampEnviado: '10:40', timestampAsignado: '10:40',
  }),
  p4: order(46, 'GR-046', {
    cliente: 'María José Pérez (prueba)', telefono: '88880001', direccion: 'Calle Real Xalteva, prueba', estado: 'Pendiente',
    timestampIngreso: '10:42', canal: 'tienda_virtual', canalLabel: 'Tienda Virtual', storeOrderSource: 'ios',
    items: [storeItem('SIM-101', 'Lomo de res (prueba)', 2, 245), storeItem('SIM-205', 'Chuleta de cerdo (prueba)', 1.5, 118)],
    pedido: '2 lb Lomo de res\n1.5 lb Chuleta de cerdo', subtotalEstimado: 667, total: 667, totalAproximado: true,
  }),
  p5: order(44, 'GR-044', {
    cliente: 'Ana Lucía Gómez (prueba)', telefono: '88880005', direccion: 'Calle La Calzada, prueba',
    estado: 'En preparación', timestampIngreso: '10:21', pedido: '3 lb Costilla de cerdo\n1 lb Chorizo', total: 690,
    cocinero: 'Preparador de prueba', timestampPreparacion: '10:28',
  }),
  r1: order(1, 'RS-0001', {
    cliente: 'Cliente Ruta A (prueba)', telefono: '88880011', direccion: 'Nandaime, prueba', estado: 'Preparado',
    fulfillmentType: 'ruta_san_martin', fulfillmentLabel: 'Ruta San Martin', scheduledDeliveryDate: today,
    scheduledWindowLabel: '2:00 p. m. - 4:00 p. m.', pedido: '5 lb Lomo', total: 1225, timestampPreparado: '11:00',
  }),
  r2: order(2, 'RS-0002', {
    cliente: 'Cliente Ruta B (prueba)', telefono: '88880012', direccion: 'Rivas, prueba', estado: 'Preparado',
    fulfillmentType: 'ruta_san_martin', fulfillmentLabel: 'Ruta San Martin', scheduledDeliveryDate: today,
    scheduledWindowLabel: '2:00 p. m. - 4:00 p. m.', pedido: '3 lb Chuleta', total: 354, timestampPreparado: '11:05',
  }),
};

async function seed() {
  await db.ref().set({
    userRoles: { 'qa-admin': { role: 'admin', username: 'admin' } },
    orders: ORDERS,
    orderCounters: { [today]: 46 },
    deliveryDrivers: {
      ruta: { code: 'E-RUTA', name: 'Ruta San Martin', serviceArea: 'all', active: true, sortOrder: 99 },
    },
  });
}

async function ensureAdmin() {
  try { await auth.deleteUser('qa-admin'); } catch { /* first run */ }
  await auth.createUser({ uid: 'qa-admin', email: 'admin@admin.auth.sanmartinsr.local', password: PASSWORD });
}

const TIME_KEY = /^timestamp|At$|Revision$/i;
const normalize = (value, key = '') => {
  if (Array.isArray(value)) return value.map((item) => normalize(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((childKey) => [childKey, normalize(value[childKey], childKey)]));
  }
  if (TIME_KEY.test(key) && value !== null && value !== undefined) return '<time>';
  return value;
};

async function readOrders() {
  return normalize((await db.ref('orders').get()).val() || {});
}

// ---------- Static servers for both builds ----------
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
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const problems = [];

async function openComanda(browser, base, label) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 }, timezoneId: 'America/Managua', locale: 'es-NI',
  });
  await context.addInitScript(() => {
    window.__opened = [];
    window.open = (url) => { window.__opened.push(String(url)); return {}; };
  });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(STAFF_API) || url.startsWith(SICAR_QUOTE)) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const body = url.startsWith(STAFF_API)
        ? { ok: true }
        : { quote: { items: [] }, whatsappMessage: WHATSAPP_MESSAGE };
      return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    const { hostname } = new URL(url);
    if (['127.0.0.1', 'localhost'].includes(hostname) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`));
  page.on('dialog', (dialog) => (dialog.type() === 'prompt' ? dialog.accept(PIN) : dialog.accept()));
  await page.goto(`${base}/`);
  await page.waitForSelector('input[placeholder="Usuario"]', { timeout: 20000 });
  await page.fill('input[placeholder="Usuario"]', 'admin');
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 20000 });
  await page.goto(`${base}/comanda`);
  await page.waitForSelector('text=Por enviar', { timeout: 20000 });
  await page.waitForTimeout(800);
  return { context, page };
}

// The same intent, expressed for each screen.
const ui = {
  old: {
    async scope(page, label) { await page.locator("button", { hasText: label }).first().click(); await page.waitForTimeout(300); },
    async filter(page, label) { await page.click(`.admin-orders-status-tabs button:has-text("${label}")`); await page.waitForTimeout(300); },
    order(page, number) { return page.locator('.admin-order-card', { hasText: `#${number}` }); },
    async press(page, number, text) { await this.order(page, number).locator(`button:has-text("${text}")`).first().click(); },
    async more() {},
    async links(page, number) {
      return this.order(page, number).locator('a').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')).sort());
    },
    async fillQuantity(page, number, value) { await this.order(page, number).locator('.store-order-line__editor input').first().fill(value); },
    async editText(page, number, value) { await this.order(page, number).locator('textarea').fill(value); },
    async routeCheck(page, number) { await page.check(`input[aria-label="Seleccionar pedido ${number} para Ruta San Martin"]`); },
  },
  new: {
    async scope(page, label) { await page.click(`.lp-service button:has-text("${label}")`); await page.waitForTimeout(300); },
    async filter(page, label) { await page.click(`.admin-orders-status-tabs button:has-text("${label}")`); await page.waitForTimeout(300); },
    async select(page, number) {
      await page.locator('.lp-row__open', { hasText: `#${number}` }).click();
      await page.waitForSelector(`.lp-detail h2:has-text("#${number}")`);
    },
    async press(page, number, text) {
      await this.select(page, number);
      const button = page.locator(`.lp-detail button:has-text("${text}")`).first();
      if (!(await button.isVisible())) await page.click('.lp-detail .lp-more summary');
      await button.click();
    },
    async links(page, number) {
      await this.select(page, number);
      return page.locator('.lp-detail a').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')).sort());
    },
    async fillQuantity(page, number, value) { await this.select(page, number); await page.locator('.lp-detail .store-order-line__editor input').first().fill(value); },
    async editText(page, number, value) { await page.locator('.lp-detail textarea').fill(value); },
    async routeCheck(page, number) { await page.locator(`.lp-row input[aria-label="Seleccionar pedido ${number} para Ruta San Martin"]`).check(); },
  },
};

async function pickDriver(page, code, confirmPrefix) {
  await page.waitForSelector('[aria-label="Seleccionar repartidor"]');
  await page.locator('.repartidor-card', { hasText: code }).click();
  await page.locator(`[aria-label="Seleccionar repartidor"] button:has-text("${confirmPrefix}")`).click();
}

const SCENARIOS = [
  {
    id: 'pickup delivered (Marcar como Recogido)',
    run: async (page, s) => { await s.press(page, 'GR-041', 'Marcar como Recogido'); },
  },
  {
    id: 'send with driver (Enviar Pedido)',
    run: async (page, s) => { await s.press(page, 'GR-043', 'Enviar Pedido'); await pickDriver(page, 'E-002', 'Enviar con'); },
  },
  {
    id: 'change driver (Cambiar Repartidor)',
    run: async (page, s) => {
      await s.filter(page, 'Enviados');
      await s.press(page, 'GR-042', 'Cambiar Repartidor');
      await pickDriver(page, 'E-003', 'Cambiar a');
    },
  },
  {
    id: 'cancel shipment (Cancelar Envío)',
    run: async (page, s) => { await s.filter(page, 'Enviados'); await s.press(page, 'GR-042', 'Cancelar Envío'); },
  },
  {
    id: 'Ruta include + send batch',
    run: async (page, s) => {
      await s.scope(page, 'Ruta San Martin');
      await s.routeCheck(page, 'RS-0001');
      await page.click('button:has-text("Enviar 1 con Ruta")');
    },
  },
  {
    id: 'adjust quantities (Guardar cantidades y sincronizar SICAR)',
    run: async (page, s) => {
      await s.fillQuantity(page, 'GR-046', '2.5');
      await s.press(page, 'GR-046', 'Guardar cantidades');
    },
    settle: 2500,
  },
  {
    id: 'manual edit (Editar pedido)',
    run: async (page, s) => {
      await s.press(page, 'GR-044', 'Editar pedido');
      await s.editText(page, 'GR-044', '3 lb Costilla de cerdo\n2 lb Chorizo (editado)');
      await s.press(page, 'GR-044', 'Guardar cambios');
    },
  },
  {
    id: 'cancel order with PIN (Anular Pedido)',
    run: async (page, s) => { await s.press(page, 'GR-046', 'Anular Pedido'); },
    settle: 2500,
  },
  {
    id: 'update total by WhatsApp (SICAR quote)',
    run: async (page, s) => { await s.press(page, 'GR-046', 'Actualizar total por WhatsApp'); },
    extra: async (page) => page.evaluate(() => window.__opened),
    settle: 2000,
  },
  {
    id: 'call, WhatsApp and map links',
    run: async () => {},
    extra: async (page, s) => ({
      delivery: await s.links(page, 'GR-043'),
      store: await s.links(page, 'GR-046'),
    }),
  },
];

const servers = [await serve(OLD_DIST, 5191), await serve(NEW_DIST, 5192)];
const browser = await chromium.launch();
const results = [];
try {
  await ensureAdmin();
  for (const scenario of SCENARIOS) {
    const outcome = {};
    for (const [variant, base] of [['old', 'http://127.0.0.1:5191'], ['new', 'http://127.0.0.1:5192']]) {
      await seed();
      const { context, page } = await openComanda(browser, base, `${variant}/${scenario.id}`);
      try {
        await scenario.run(page, ui[variant]);
        await page.waitForTimeout(scenario.settle || 1500);
        outcome[variant] = {
          orders: await readOrders(),
          extra: scenario.extra ? await scenario.extra(page, ui[variant]) : null,
        };
      } finally {
        await context.close();
      }
    }
    const initial = normalize(ORDERS);
    const changed = JSON.stringify(outcome.old.orders) !== JSON.stringify(initial) || scenario.extra;
    try {
      assert.deepEqual(outcome.new, outcome.old);
      assert.ok(changed, 'the action changed nothing on the old screen; the scenario did not run');
      results.push(`PASS ${scenario.id}`);
    } catch (error) {
      results.push(`FAIL ${scenario.id}: ${error.message.split('\n').slice(0, 12).join(' | ')}`);
    }
  }
} finally {
  await browser.close();
  servers.forEach((server) => server.close());
  await deleteApp(app);
}

console.log(results.join('\n'));
if (problems.length) console.log(`Page errors:\n${problems.join('\n')}`);
const failed = results.filter((line) => line.startsWith('FAIL')).length + problems.length;
console.log(failed ? `${failed} problem(s)` : `OK pedidos parity: ${results.length} actions identical (emulator only)`);
process.exitCode = failed ? 1 : 0;
