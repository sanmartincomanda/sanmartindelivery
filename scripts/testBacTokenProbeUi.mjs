// Laboratorio, saved cards, first check: the "Guardar esta tarjeta" box of the
// store's card sheet (src/components/storefront/BacCardPayment.jsx), in a
// browser, alone, with a stand-in payment service (tests/bac/bacPaymentsStub.js).
// Nothing here talks to Firebase, Netlify or Powertranz.
//
//   npm run test:bac-token-ui
//   BAC_TOKEN_SHOTS=<folder> saves phone and desktop screenshots.
//
// The server side (Tokenize only in the lab against staging, only yes or no
// noted, the token never kept) is in scripts/testBacPayments.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';

// The browser comes with the machine, like in scripts/testBacTienda.mjs.
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(import.meta.dirname, '..');
const shots = process.env.BAC_TOKEN_SHOTS || '';
if (shots) fs.mkdirSync(shots, { recursive: true });

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  plugins: [react()],
  resolve: {
    alias: [{ find: /^\.\.\/\.\.\/services\/bacPayments(\.js)?$/, replacement: path.join(root, 'tests/bac/bacPaymentsStub.js') }],
  },
  server: { host: '127.0.0.1', port: 0, strictPort: false },
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);

const browser = await chromium.launch();
const VIEWPORTS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 860 } },
};
// Screenshots wait for the sheet's opening animation.
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
const snap = async (page, name) => {
  if (!shots) return;
  await settle(page);
  await page.screenshot({ path: path.join(shots, name) });
};
let checks = 0;
const failures = [];
const step = async (name, run) => {
  try {
    await run();
    checks++;
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n${error.stack || error}`);
  }
};

try {
  for (const [kind, options] of Object.entries(VIEWPORTS)) {
    const context = await browser.newContext({ ...options, ...(shots ? { deviceScaleFactor: 2 } : {}), locale: 'es-NI', timezoneId: 'America/Managua' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Nothing leaves this machine; the bank frame gets an empty page.
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/__qa/bac-frame') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body style="font:14px system-ui;padding:16px">Página de BAC (prueba)</body></html>' });
      return url.origin === origin ? route.continue() : route.abort();
    });
    const calls = () => page.evaluate(() => window.__bacStub.calls.filter((call) => call.action === 'start'));
    const sheet = page.getByRole('dialog', { name: 'Pago con tarjeta' });
    const box = sheet.getByRole('checkbox', { name: /Guardar esta tarjeta/ });

    await step(`${kind}: outside the lab there is no box and nothing asks to save the card`, async () => {
      await page.goto(`${origin}/tests/bac/index.html`);
      await sheet.getByText('Reserva en tu tarjeta').waitFor();
      assert.equal(await sheet.getByRole('checkbox').count(), 0);
      assert.deepEqual((await calls()).map((call) => call.saveCard), [false]);
      await snap(page, `${kind}-0-tienda-real.png`);
    });

    await step(`${kind}: in the lab the box is there, unticked, and the first page opens without it`, async () => {
      await page.goto(`${origin}/tests/bac/index.html?lab=1`);
      await box.waitFor();
      assert.equal(await box.isChecked(), false);
      assert.deepEqual((await calls()).map((call) => call.saveCard), [false]);
      await sheet.locator('.bac-frame').waitFor();
      await snap(page, `${kind}-1-casilla.png`);
    });

    await step(`${kind}: ticking it opens the bank page again, asking to save the card`, async () => {
      await box.check();
      await page.waitForFunction(() => window.__bacStub.calls.length >= 2);
      await box.waitFor();
      assert.equal(await box.isChecked(), true);
      assert.deepEqual((await calls()).map((call) => call.saveCard), [false, true]);
      await snap(page, `${kind}-2-marcada.png`);
    });

    await step(`${kind}: a declined card tries again with the same choice`, async () => {
      await page.evaluate(() => window.__bacStub.push({ status: 'declined', declineReason: 'ISSUER_DECLINED' }));
      await sheet.getByText('Tu banco no aprobó el pago').waitFor();
      await sheet.getByRole('button', { name: 'Intentar de nuevo' }).click();
      await box.waitFor();
      assert.equal(await box.isChecked(), true);
      assert.deepEqual((await calls()).map((call) => call.saveCard), [false, true, true]);
    });

    await step(`${kind}: unticking it goes back to the usual request`, async () => {
      await box.uncheck();
      await page.waitForFunction(() => window.__bacStub.calls.length >= 4);
      await box.waitFor();
      assert.deepEqual((await calls()).map((call) => call.saveCard), [false, true, true, false]);
    });

    await step(`${kind}: the box fits the sheet and nothing broke`, async () => {
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(width <= VIEWPORTS[kind].viewport.width, `page wider than the screen: ${width}`);
      const label = await sheet.locator('.bac-save-card').boundingBox();
      const summary = await sheet.locator('.bac-summary').boundingBox();
      assert.ok(Math.abs(label.width - summary.width) < 2, `box ${label.width} vs summary ${summary.width}`);
      assert.deepEqual(errors, []);
    });
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.log(`BAC token probe UI: ${failures.length} failed (${failures.join('; ')}).`);
  process.exit(1);
}
console.log(`BAC token probe UI: ${checks} checks passed.`);
