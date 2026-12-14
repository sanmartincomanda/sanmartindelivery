// Puntos Gold, the cashier app (admintv /caja/): emulator + Playwright.
//
// Emulators only: production is never reached (the app is built against the
// local emulators and every non-local request from the browser is aborted).
// The test plays the SICAR connector with the Admin SDK, writing the display
// node goldDisplays/{displayId} as described in docs/gold-sicar-qr-plan.md.
//
//   firebase emulators:exec --only auth,database --project demo-comanda \
//     --config firebase.gold-caja-test.json "npm run test:gold-caja"
//
// It builds the app wired to the emulators into tmp/qa-gold-caja unless
// --dist DIR points to such a build.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import qrcode from 'qrcode-generator';
import { createGoldDisplayAccount, displayEmail } from './goldDisplayAccount.mjs';
import {
  buildClaimUrl,
  connectorReading,
  dayKey,
  formatValidUntil,
  normalizeDisplayNode,
  pickAutomatic,
  waitingCount,
} from '../src/apps/caja/cajaModel.js';
import { isCajaLocation } from '../src/apps/caja/cajaRoute.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const jsQR = require('jsqr');

const ROOT = path.resolve(import.meta.dirname, '..');
const AUTH_PORT = 19370;
const DATABASE_PORT = 19371;
const WEB_PORT = 5185;
const BASE = `http://127.0.0.1:${WEB_PORT}`;
const DISPLAY = 'granada_caja3';
const PASSWORD = 'caja-local-2026!';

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
// 1. Pure checks (no emulator needed)
// ---------------------------------------------------------------------------
const NOW = Date.now();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const todayKey = dayKey(NOW);
const startOfToday = Date.parse(`${todayKey}T00:00:00-06:00`);
// Times inside today in Managua, before now, whatever the hour of the run.
const todayAt = (minutesAgo, order = 0) => Math.max(startOfToday + (order + 1) * MIN, NOW - minutesAgo * MIN);
const yesterdayAt = (hour) => startOfToday - (24 - hour) * HOUR;

eq(buildClaimUrl('abc_DEF-123'), 'https://tienda.sanmartinsr.com/gold/factura#t=abc_DEF-123', 'claim URL');
ok(isCajaLocation({ hostname: 'admintv.sanmartinsr.com', pathname: '/caja/' }), 'caja on admintv');
ok(!isCajaLocation({ hostname: 'tienda.sanmartinsr.com', pathname: '/caja/' }), 'never on the store');
{
  const token = 'T'.repeat(22);
  const node = normalizeDisplayNode({
    label: 'Granada · Caja 3',
    programEnabled: true,
    lastConnectorSyncAt: NOW,
    current: 'b',
    queue: { 1: 'c', 2: 'gone' },
    tickets: {
      a: { ref: '1', soldAt: todayAt(30), eligibleAmount: 100, points: 10, status: 'available', token, generatedAt: NOW - 25 * HOUR },
      b: { ref: '2', soldAt: todayAt(20, 1), eligibleAmount: 1186.5, points: 118, status: 'available', token, generatedAt: NOW - MIN },
      c: { ref: '3', soldAt: todayAt(10, 2), eligibleAmount: 50, points: 5, status: 'available', token, generatedAt: NOW },
      d: { ref: '4', soldAt: todayAt(5, 3), status: 'voided', token },
      e: { ref: '5', soldAt: todayAt(4, 4), status: 'available', generatedAt: NOW },
      y: { ref: '9', soldAt: yesterdayAt(15), status: 'claimed' },
    },
  }, NOW);
  eq(node.byId.get('a').status, 'expired', 'expired after 24 h by server time');
  eq(node.byId.get('a').token, '', 'an expired ticket keeps no token');
  eq(node.byId.has('d'), false, 'annulled invoices leave the display');
  eq(node.byId.get('e').status, 'review', 'available without a token is not shown as a QR');
  eq(node.byId.get('b').amount, 'C$1,186.50', 'amount format');
  eq(node.queue, ['c'], 'queue keeps only listed tickets');
  eq(pickAutomatic(node), 'b', 'automatic stage is the current invoice');
  eq(waitingCount(node, 'b'), 1, 'one waiting');
  eq(node.yesterday.map((t) => t.id), ['y'], 'yesterday list');
  ok(node.today.every((t) => t.day === todayKey), 'today list');
  eq(connectorReading({ online: false, lastConnectorSyncAt: NOW }, NOW).text, 'Sin conexión', 'offline reading');
  ok(connectorReading({ online: true, lastConnectorSyncAt: NOW - 5 * MIN }, NOW).text.startsWith('Sin conexión con la caja desde'), 'stale connector');
  ok(formatValidUntil(NOW + 24 * HOUR, NOW).startsWith('hasta mañana a las'), 'valid until tomorrow');
}

// The QR library writes what jsQR (an independent decoder) reads back.
const decodeMatrixText = (text) => {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const count = code.getModuleCount();
  const scale = 6;
  const size = (count + 8) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!code.isDark(row, col)) continue;
      for (let y = 0; y < scale; y += 1) {
        for (let x = 0; x < scale; x += 1) {
          const offset = (((row + 4) * scale + y) * size + (col + 4) * scale + x) * 4;
          data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0;
        }
      }
    }
  }
  return jsQR(data, size, size)?.data;
};
for (const token of ['AAAAAAAAAAAAAAAAAAAAAA', 'r3J8_k-0QpZ1xY9wVb7cdA', 'z'.repeat(43)]) {
  eq(decodeMatrixText(buildClaimUrl(token)), buildClaimUrl(token), `QR round trip ${token.slice(0, 6)}`);
}
console.log(`OK gold caja model: ${checks} checks`);

// ---------------------------------------------------------------------------
// 2. Emulators, build and static server
// ---------------------------------------------------------------------------
const local = (value, port) => value === `127.0.0.1:${port}` || value === `localhost:${port}`;
if (!local(process.env.FIREBASE_AUTH_EMULATOR_HOST, AUTH_PORT) || !local(process.env.FIREBASE_DATABASE_EMULATOR_HOST, DATABASE_PORT)) {
  throw new Error('Run through firebase emulators:exec with firebase.gold-caja-test.json (auth 19370, database 19371).');
}

const args = process.argv.slice(2);
const distArg = args.indexOf('--dist');
const DIST = path.resolve(distArg >= 0 ? args[distArg + 1] : path.join(ROOT, 'tmp/qa-gold-caja'));
if (distArg < 0) {
  const build = spawnSync('npx', ['vite', 'build', '--config', 'scripts/qa/vite.emulator.config.mjs', '--logLevel', 'warn'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, QA_OUT: DIST, VITE_QA_AUTH_PORT: String(AUTH_PORT), VITE_QA_DATABASE_PORT: String(DATABASE_PORT) },
  });
  if (build.status !== 0) throw new Error('Emulator build failed.');
}
for (const file of ['index.html', 'caja/sw.js', 'caja/manifest.webmanifest', 'caja/icons/puntos-gold-512.png']) {
  ok(fs.existsSync(path.join(DIST, file)), `build has ${file}`);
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

const app = initializeApp({ projectId: 'demo-comanda', databaseURL: 'https://demo-comanda-default-rtdb.firebaseio.com' });
const auth = getAuth(app);
const db = getDatabase(app);
const nodeRef = db.ref(`goldDisplays/${DISPLAY}`);

await db.ref().set(null);
const display = await createGoldDisplayAccount({ auth, db, username: 'granada-caja3', password: PASSWORD, displayId: DISPLAY });
eq(display.email, displayEmail('granada-caja3'), 'display account e-mail');
eq((await db.ref(`userRoles/${display.uid}`).get()).val().role, 'gold_display', 'display role');
const operator = await auth.createUser({ email: 'operador@caja.auth.sanmartinsr.local', password: PASSWORD });
await db.ref(`userRoles/${operator.uid}`).set({ role: 'operator', username: 'operador' });

// ---------------------------------------------------------------------------
// 3. Browser
// ---------------------------------------------------------------------------
const token = (seed) => `${seed}`.padEnd(22, 'x').slice(0, 22).replace(/[^A-Za-z0-9_-]/g, 'x');
const tokensWritten = new Set();
const usedTokens = () => [...tokensWritten];
const ticket = (ref, soldAt, extra = {}) => remember({
  ref,
  soldAt,
  eligibleAmount: 540,
  points: 54,
  status: 'available',
  token: token(`tok${ref}`),
  generatedAt: soldAt,
  expiresAt: soldAt + 24 * HOUR,
  ...extra,
});
function remember(value) {
  if (value.token) tokensWritten.add(value.token);
  return value;
}
// Personal data the connector must never send; the screen must never show it.
const DECOY = { customerName: 'Juana Pérez Decoy', phone: '8888-1234', email: 'juana@decoy.test', customerCode: 'TV-0001M-K3PX', balance: 9876 };

const browser = await chromium.launch();
const problems = [];
let expectAuthRejection = false;
const isLocalUrl = (value) => {
  const url = new URL(value);
  return ['127.0.0.1', 'localhost'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol);
};
// strict: the caja must not ask for anything outside this machine. Other
// routes (store, internal apps) are only checked for the manifest and worker.
const newContext = async ({ viewport = { width: 1366, height: 768 }, strict = true } = {}) => {
  const context = await browser.newContext({ viewport, timezoneId: 'America/Managua', locale: 'es-NI' });
  await context.route('**/*', (route) => {
    if (isLocalUrl(route.request().url())) return route.continue();
    if (strict) problems.push(`blocked non-local request ${route.request().url()}`);
    return route.abort();
  });
  // Web sockets skip context.route: never let one leave this machine either.
  await context.routeWebSocket((url) => !isLocalUrl(url.href), (socket) => {
    if (strict) problems.push(`blocked non-local web socket ${socket.url()}`);
    socket.close();
  });
  await context.addInitScript(() => {
    window.__wake = [];
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type) => {
          const lock = { type, released: false, release: async () => { lock.released = true; } };
          window.__wake.push(lock);
          return lock;
        },
      },
    });
  });
  return context;
};
const watch = (page, label) => {
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (process.env.GOLD_CAJA_DEBUG) console.log(`[${label}] ${message.type()}: ${message.text()}`);
    if (message.type() !== 'error') return;
    const text = message.text();
    // Expected: the network while offline, the Firebase SDK's own unload
    // listener, and the auth emulator's 400 for the wrong-password step.
    if (/ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|Permissions policy violation: unload/i.test(text)) return;
    if (expectAuthRejection && /status of 400/.test(text)) return;
    problems.push(`${label} console: ${text}`);
  });
  return page;
};
const stage = (page) => page.locator('.gp-display__stage');
const decodeStageQr = (page) => page.evaluate(async () => {
  const svg = document.querySelector('.gp-display__stage svg.gp-qr');
  if (!svg) return null;
  const [, , width] = svg.getAttribute('viewBox').split(' ').map(Number);
  const scale = 8;
  const copy = svg.cloneNode(true);
  copy.setAttribute('width', String(width * scale));
  copy.setAttribute('height', String(width * scale));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = width * scale;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return window.jsQR(pixels.data, canvas.width, canvas.height)?.data || null;
});
const jsqrSource = fs.readFileSync(require.resolve('jsqr/dist/jsQR.js'), 'utf8');

try {
  const context = await newContext();
  await context.addInitScript(jsqrSource);
  const page = watch(await context.newPage(), 'caja');
  await page.clock.install();

  // /caja becomes /caja/ (the service worker's scope).
  await page.goto(`${BASE}/caja`);
  await page.waitForSelector('input[placeholder="Usuario"]');
  eq(new URL(page.url()).pathname, '/caja/', 'canonical /caja/');

  // Another role is refused.
  await page.fill('input[placeholder="Usuario"]', 'operador');
  await page.fill('input[placeholder="Contraseña"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.getByText('Esta pantalla es solo para la caja').waitFor();
  ok(true, 'non-display role refused');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await page.waitForSelector('input[placeholder="Usuario"]');

  // Wrong password.
  await page.fill('input[placeholder="Usuario"]', 'granada-caja3');
  await page.fill('input[placeholder="Contraseña"]', 'otra-clave-123');
  expectAuthRejection = true;
  await page.click('button[type="submit"]');
  await page.getByText('Usuario o contraseña incorrectos.').waitFor();
  expectAuthRejection = false;
  ok(true, 'wrong password message');

  // The till's account: nothing from the connector yet.
  await page.fill('input[placeholder="Contraseña"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.getByText('Esta caja todavía no está conectada').waitFor();
  ok(true, 'waits for the connector');

  // Program off for this till.
  await nodeRef.set({ label: 'Granada · Caja 3', programEnabled: false, lastConnectorSyncAt: Date.now() });
  await page.getByText('Puntos por factura está apagado en esta caja').waitFor();
  eq(await page.locator('svg.gp-qr').count(), 0, 'no QR while off');

  // The day so far, as the connector writes it.
  const T = {
    online: ticket('48233', todayAt(60, 0), { status: 'online', orderRef: 'GR-131', token: null, ...DECOY }),
    review: ticket('48232', todayAt(55, 1), { status: 'review', token: null }),
    older: ticket('48234', todayAt(50, 2)),
    current: ticket('48236', todayAt(45, 3), { ...DECOY }),
    yClaimed: ticket('48120', yesterdayAt(15), { status: 'claimed', token: null }),
    yExpired: ticket('48121', yesterdayAt(16), { expiresAt: Date.now() - MIN }),
  };
  await nodeRef.set({
    label: 'Granada · Caja 3',
    programEnabled: true,
    lastConnectorSyncAt: Date.now(),
    current: 'current',
    tickets: T,
    ...DECOY,
  });
  await stage(page).getByText('Factura 48236').waitFor();
  eq(await decodeStageQr(page), buildClaimUrl(T.current.token), 'stage QR reads the claim URL with the token');
  ok(await page.getByText('Vale 24 h').isVisible(), 'valid 24 h');
  ok(await page.getByText(/Conectado · última lectura/).isVisible(), 'connector reading');
  ok(await page.locator('.gp-tstatus.is-online').getByText('Ya sumó online').isVisible(), 'online status');
  ok(await page.locator('.gp-tstatus.is-review').getByText('En revisión').isVisible(), 'review status');
  eq(await page.locator('.gp-ticket').count(), 4, 'four tickets today');
  await page.getByRole('button', { name: 'Ayer' }).click();
  ok(await page.locator('.gp-tstatus.is-claimed').isVisible(), 'yesterday claimed');
  ok(await page.locator('.gp-tstatus.is-expired').isVisible(), 'yesterday expired');
  await page.getByRole('button', { name: 'Hoy' }).click();
  await page.locator('.gp-tstatus.is-online').waitFor();
  ok(true, 'Hoy/Ayer tabs');

  // A new invoice appears on the stage by itself.
  const fresh = ticket('48237', todayAt(40, 4));
  await nodeRef.update({ 'tickets/fresh': fresh, current: 'fresh', lastConnectorSyncAt: Date.now() });
  await stage(page).getByText('Factura 48237').waitFor();
  eq(await decodeStageQr(page), buildClaimUrl(fresh.token), 'new invoice QR');

  // A burst of 3: the first on the stage, two waiting.
  await nodeRef.update({
    'tickets/b1': ticket('48238', todayAt(30, 5)),
    'tickets/b2': ticket('48239', todayAt(29, 6)),
    'tickets/b3': ticket('48240', todayAt(28, 7)),
    current: 'b1',
    queue: { 1: 'b2', 2: 'b3' },
  });
  await stage(page).getByText('Factura 48238').waitFor();
  await page.getByText('+2 en espera').waitFor();
  eq(await page.locator('.gp-ticket small', { hasText: 'En espera' }).count(), 2, 'two rows waiting');

  // The customer claims the QR on the stage: thanks for 4 s, then the next.
  await nodeRef.update({ 'tickets/b1/status': 'claimed', 'tickets/b1/token': null, 'tickets/b1/claimedAt': Date.now() });
  await stage(page).getByText('Puntos acreditados').waitFor();
  ok(await stage(page).getByText('54 puntos de la factura 48238').isVisible(), 'thanks with points');
  await page.clock.runFor(4100);
  await stage(page).getByText('Factura 48239').waitFor();
  ok(true, 'moves to the next waiting invoice by itself');
  await nodeRef.update({ current: 'b2', queue: { 1: 'b3' } });
  await page.getByText('+1 en espera').waitFor();

  // Chosen in the till: double click an older ticket.
  await page.locator('.gp-ticket[data-id="older"]').dblclick();
  await page.getByText('Elegido en caja').waitFor();
  eq(await decodeStageQr(page), buildClaimUrl(T.older.token), 'chosen ticket QR');
  ok(await page.getByRole('button', { name: 'Volver a la factura nueva' }).evaluate((el) => el === document.activeElement), 'focus on Volver');
  await page.getByRole('button', { name: 'Volver a la factura nueva' }).click();
  await stage(page).getByText('Factura 48239').waitFor();
  eq(await page.getByText('Elegido en caja').count(), 0, 'back to automatic');
  ok(await page.locator('.gp-ticket[data-id="older"]').evaluate((el) => el === document.activeElement), 'focus back on the row');

  // Enter on a ticket in review; "Mostrar" on an online one.
  await page.locator('.gp-ticket[data-id="review"]').focus();
  await page.keyboard.press('Enter');
  await stage(page).getByText('Esta factura está en revisión').waitFor();
  await page.getByRole('button', { name: 'Mostrar factura 48233' }).click();
  await stage(page).getByText('Este pedido ya sumó sus puntos').waitFor();
  ok(await stage(page).getByText('del pedido en línea GR-131').isVisible(), 'online order reference');
  eq(await page.locator('.gp-display__stage svg.gp-qr').count(), 0, 'no QR for an online invoice');

  // A new invoice while a ticket is chosen: a notice, not a replacement.
  await nodeRef.update({ 'tickets/n1': ticket('48241', todayAt(20, 8)), current: 'n1', queue: { 1: 'b2', 2: 'b3' } });
  await page.getByText('Llegó una factura nueva:').waitFor();
  ok(await stage(page).getByText('Este pedido ya sumó sus puntos').isVisible(), 'chosen ticket stays');
  ok(await page.locator('.gp-ticket[data-id="n1"] small', { hasText: 'Nueva' }).isVisible(), 'new row tagged');
  await page.locator('.gp-chosen__notice').getByRole('button', { name: 'Mostrar' }).click();
  await stage(page).getByText('Factura 48241').waitFor();
  eq(await page.getByText('Elegido en caja').count(), 0, 'notice shows the new invoice');

  // The chosen ticket is claimed: thanks, then automatic.
  await page.locator('.gp-ticket[data-id="b3"]').dblclick();
  await page.getByText('Elegido en caja').waitFor();
  await nodeRef.update({ 'tickets/b3/status': 'claimed', 'tickets/b3/token': null });
  await stage(page).getByText('Puntos acreditados').waitFor();
  await page.clock.runFor(4100);
  await stage(page).getByText('Factura 48241').waitFor();
  eq(await page.getByText('Elegido en caja').count(), 0, 'claimed chosen ticket goes back to automatic');

  // 3 minutes without use: back to automatic (use restarts the count).
  await page.locator('.gp-ticket[data-id="older"]').dblclick();
  await page.getByText('Elegido en caja').waitFor();
  await page.clock.fastForward('02:00');
  ok(await page.getByText('Elegido en caja').isVisible(), 'still chosen after 2 minutes');
  await page.locator('.gp-display__head').click();
  await page.clock.fastForward('02:00');
  ok(await page.getByText('Elegido en caja').isVisible(), 'use restarts the 3 minutes');
  await page.clock.fastForward('01:05');
  await stage(page).getByText('Factura 48241').waitFor();
  eq(await page.getByText('Elegido en caja').count(), 0, 'back to automatic after 3 minutes');
  await nodeRef.update({ lastConnectorSyncAt: { '.sv': 'timestamp' } });

  // No personal data anywhere on the screen.
  const text = await page.locator('body').innerText();
  for (const value of Object.values(DECOY).map(String)) ok(!text.includes(value), `never shows ${value}`);
  ok(!text.includes('@'), 'no e-mail-like text');

  // Offline, then back.
  await context.setOffline(true);
  await page.clock.runFor(4000);
  await page.locator('.gp-caja-banner').getByText('Sin conexión').waitFor({ timeout: 20000 });
  ok(await page.locator('.gp-ticket').count() > 0, 'keeps the last list while offline');
  ok(await page.getByText('Sin conexión', { exact: true }).isVisible(), 'footer says offline');
  await context.setOffline(false);
  await page.locator('.gp-caja-banner').waitFor({ state: 'detached', timeout: 30000 });
  await nodeRef.update({ 'tickets/r1': ticket('48242', todayAt(10, 9)), current: 'r1', lastConnectorSyncAt: Date.now() });
  await stage(page).getByText('Factura 48242').waitFor();
  ok(true, 'reconnects and shows new invoices');

  // Recovered after a connector gap: listed, never shown by itself.
  await nodeRef.update({ 'tickets/rec': ticket('48243', todayAt(9, 10), { recovered: true, recoveredAt: Date.now() }) });
  await page.getByText('Volvió la conexión. Se leyó 1 factura de cuando no había: está en la lista y no se muestra sola.').waitFor();
  ok(await stage(page).getByText('Factura 48242').isVisible(), 'recovered invoice not auto-shown');
  ok(await page.locator('.gp-ticket[data-id="rec"] small', { hasText: 'Al reconectar' }).isVisible(), 'recovered tag');

  // Installed-app pieces, on /caja/ only.
  eq(await page.locator('link[rel="manifest"]').getAttribute('href'), '/caja/manifest.webmanifest', 'manifest link');
  const manifest = await page.evaluate(() => fetch('/caja/manifest.webmanifest').then((r) => r.json()));
  eq([manifest.name, manifest.scope, manifest.start_url, manifest.id], ['Puntos Gold', '/caja/', '/caja/', '/caja/'], 'manifest identity');
  ok(manifest.display_override.includes('fullscreen') && manifest.display === 'standalone', 'fullscreen with standalone fallback');
  for (const icon of manifest.icons) {
    eq(await page.evaluate((src) => fetch(src).then((r) => r.headers.get('content-type')), icon.src), 'image/png', `icon ${icon.sizes} ${icon.purpose}`);
  }
  // The first visit came in as /caja (outside the scope), so the page is not
  // controlled yet; the worker is registered and controls from the next load.
  const registrations = await page.evaluate(async () => {
    for (let tries = 0; tries < 50; tries += 1) {
      const list = await navigator.serviceWorker.getRegistrations();
      if (list.length && list.every((registration) => registration.active)) return list.map((registration) => registration.scope);
      await new Promise((resolve) => { window.setTimeout(resolve, 200); });
    }
    return (await navigator.serviceWorker.getRegistrations()).map((registration) => `${registration.scope} (not active)`);
  });
  eq(registrations, [`${BASE}/caja/`], 'one service worker, scope /caja/');
  ok((await page.evaluate(() => window.__wake.map((lock) => lock.type))).includes('screen'), 'screen wake lock');
  const relocked = await page.evaluate(async () => {
    const before = window.__wake.length;
    window.__wake.forEach((lock) => { lock.released = true; });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return window.__wake.length > before;
  });
  ok(relocked, 'wake lock asked again when visible');

  // The shell cache holds only the app shell, never tokens or Firebase data.
  await page.reload();
  await stage(page).getByText('Factura 48242').waitFor();
  eq(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), `${BASE}/caja/sw.js`, 'the worker controls /caja/');
  const cached = await page.evaluate(async () => {
    const urls = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) urls.push(`${key} ${request.url}`);
    }
    return urls;
  });
  ok(cached.length > 0, 'shell cached');
  for (const entry of cached) {
    const url = new URL(entry.split(' ')[1]);
    ok(url.origin === BASE && /^\/(caja\/|assets\/|tienda\/branding\/logo-mark\.svg|tienda\/fonts\/)/.test(url.pathname), `cached ${url.pathname}`);
    ok(!usedTokens().some((value) => entry.includes(value)) && !/goldDisplays|firebaseio|#t=/.test(entry), `no data cached ${url.pathname}`);
  }

  // Responsive at laptop sizes.
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    eq(overflow, 0, `no horizontal overflow at ${viewport.width}x${viewport.height}`);
    await page.screenshot({ path: path.join(ROOT, `tmp/gold-caja-${viewport.width}.png`) });
  }

  // Other routes never see the manifest nor register the worker.
  const other = await newContext({ strict: false });
  for (const route of ['/', '/comanda', '/granada', '/#tienda']) {
    const otherPage = await other.newPage();
    await otherPage.goto(`${BASE}${route}`);
    await otherPage.waitForLoadState('networkidle');
    eq(await otherPage.locator('link[rel="manifest"]').count(), 0, `no manifest on ${route}`);
    eq(await otherPage.evaluate(() => navigator.serviceWorker.getRegistrations().then((list) => list.length)), 0, `no worker on ${route}`);
    await otherPage.close();
  }
  await other.close();
  const sameOrigin = await context.newPage();
  await sameOrigin.goto(`${BASE}/`);
  await sameOrigin.waitForLoadState('networkidle');
  eq(await sameOrigin.evaluate(() => navigator.serviceWorker.controller), null, 'the worker never controls other pages');
  eq(await sameOrigin.locator('link[rel="manifest"]').count(), 0, 'no manifest on / after installing');
  await sameOrigin.close();

  // Offline start: the saved shell opens and says so.
  await context.setOffline(true);
  await page.reload();
  await page.getByText('Puntos Gold se abre solo cuando vuelva la conexión.').waitFor({ timeout: 20000 });
  ok(true, 'opens offline from the saved shell and says so');
  await context.setOffline(false);
  await stage(page).getByText('Factura 48242').waitFor({ timeout: 30000 });
  ok(true, 'opens by itself when the connection comes back');
  await context.close();
} finally {
  await browser.close();
  server.close();
}

eq(problems, [], 'no page errors and no non-local requests');
console.log(`OK gold caja: ${checks} checks. Emulators only; nothing written outside them.`);
process.exit(0);
