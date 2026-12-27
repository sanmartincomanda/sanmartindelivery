import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getDatabase as getAdminDatabase } from 'firebase-admin/database';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectDatabaseEmulator, equalTo, get, getDatabase, limitToFirst, orderByChild, query, ref, serverTimestamp, set } from 'firebase/database';
import { startFakePowertranz, threeDsProblems } from './qa/fakePowertranz.mjs';
import { bacManaguaDate } from '../src/services/bacPaymentCore.js';
import { bacReviewRows, buildBacSettingsWrite, customerFromRecord, normalizeBacAdminSettings } from '../src/apps/manager/bac/bacAdminModel.js';

// BAC card payments (netlify/functions/bac-payment*.mjs) against the Firebase
// emulator and a local simulated Powertranz (scripts/qa/fakePowertranz.mjs).
// Nothing here talks to Powertranz or to production. Authentication is stubbed
// ONLY here.
const namespace = 'demo-bac-payments';
process.env.FIREBASE_DATABASE_EMULATOR_HOST = '127.0.0.1:19000';
process.env.FIREBASE_DATABASE_URL = `https://${namespace}.firebaseio.com`;
const PTZ_ID = 'fake-merchant-id';
const PTZ_PASSWORD = 'fake-password-never-stored';
// Card details a bank could send back with an approval: none may be stored.
const BANK_EXTRAS = { PanToken: 'qa-pan-token-31d7', MaskedPan: '411111******1111', CardholderName: 'CLIENTE TARJETA QA' };
const fake = await startFakePowertranz({ powerTranzId: PTZ_ID, powerTranzPassword: PTZ_PASSWORD, hangMs: 1500, paymentExtras: BANK_EXTRAS });
const BAC_ENV = {
  BAC_PTZ_ENV: 'staging',
  BAC_PTZ_BASE_URL: fake.url,
  BAC_PTZ_ID: PTZ_ID,
  BAC_PTZ_PASSWORD: PTZ_PASSWORD,
  BAC_HPP_PAGESET: 'SanMartin',
  BAC_HPP_PAGENAME: 'sanmartin1',
  BAC_CURRENCY: '558',
  BAC_TIMEOUT_MS: '600',
  BAC_RESPONSE_URL: 'https://lab.example/.netlify/functions/bac-payment-response',
};
Object.assign(process.env, BAC_ENV);
const { handler } = await import('../netlify/functions/bac-payment.mjs');
const { handler: responseHandler } = await import('../netlify/functions/bac-payment-response.mjs');
const bac = await import('../netlify/functions/_shared/bacPayments.mjs');

const rulesFile = process.env.BAC_RULES_FILE || 'firebase.database.rules.json';
const rest = async (method, path, body) => {
  const response = await fetch(`http://127.0.0.1:19000/${path}.json?ns=${namespace}`, {
    method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
};
await rest('PUT', '.settings/rules', JSON.parse(await readFile(rulesFile, 'utf8')));

const customers = ['cust-a', 'cust-b', 'cust-tester'];
const staff = {
  'admin-1': { role: 'admin' },
  'gr-kitchen': { role: 'kitchen' },
  'gr-operator': { role: 'operator' },
  'gr-admin': { role: 'branch_admin', branchId: 'granada' },
  'ma-admin': { role: 'branch_admin', branchId: 'masaya' },
  'driver-1': { role: 'driver', driverCode: 'D1' },
};
const SETTINGS = { enabled: true, marginPercent: 10, maxScheduleDays: 3 };
await rest('PUT', '', {
  userRoles: { ...Object.fromEntries(customers.map((uid) => [uid, { role: 'client' }])), ...staff },
  storeUsers: Object.fromEntries(customers.map((uid) => [uid, { email: `${uid}@example.com` }])),
  storePaymentSettings: { bac: SETTINGS },
});

const adminApp = initializeAdminApp({ projectId: namespace, databaseURL: process.env.FIREBASE_DATABASE_URL });
const adminDb = getAdminDatabase(adminApp);
const knownUids = new Set([...customers, ...Object.keys(staff)]);
getAdminAuth(adminApp).verifyIdToken = async (token) => {
  if (!knownUids.has(token)) throw Object.assign(new Error('Invalid test token'), { code: 'auth/invalid-id-token' });
  return { uid: token };
};
const clientApps = [];
const clientDb = (uid) => {
  const app = initializeApp({ projectId: namespace, databaseURL: process.env.FIREBASE_DATABASE_URL }, `client-${uid}-${clientApps.length}`);
  clientApps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 19000, { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};
const denied = async (promise) => {
  await assert.rejects(promise, (error) => /permission[ _]denied/i.test(`${error?.code || ''} ${error?.message || ''}`));
};

const val = async (path) => (await adminDb.ref(path).get()).val();
const paymentOf = (key) => val(`storePayments/bac/${key}`);
const call = async (token, body, { method = 'POST' } = {}) => {
  const response = await handler({
    httpMethod: method,
    headers: { origin: 'capacitor://localhost', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null, headers: response.headers };
};
const postResponse = (fields) => responseHandler({
  httpMethod: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});
const hpp = async (orderKey, { status = 'Y', iso = '3D0', token, transactionId, extra = {} } = {}) => {
  const payment = await paymentOf(orderKey);
  const txId = transactionId || payment.transactionId;
  const spiToken = token ?? fake.tokenFor(txId);
  return postResponse({
    SpiToken: spiToken,
    Response: JSON.stringify({
      IsoResponseCode: iso, TransactionIdentifier: txId, OrderIdentifier: orderKey, SpiToken: spiToken,
      ResponseMessage: `Simulated ${iso}`,
      RiskManagement: { ThreeDSecure: { AuthenticationStatus: status, Eci: '05' } },
      ...extra,
    }),
  });
};

let orderSeq = 0;
const baseOrder = (uid) => ({
  canal: 'tienda_virtual', storeUserKey: uid, cliente: 'Ana María Pérez', telefono: '8888-0000',
  metodoPago: 'TARJETA EN LINEA BAC', estado: 'Pendiente', storeBranchId: 'granada', storeBranchCode: 'granada',
  storeBranchName: 'Carnes San Martin Granada', fecha: '2026-12-20', id: orderSeq,
  orderNumber: `GR-${String(orderSeq).padStart(4, '0')}`, orderPrefix: 'GR',
  paymentHold: 'bac', timestampIngresoMs: Date.now(), justAdded: true,
  sicarQuote: { status: 'pending', appOrderNumber: orderSeq },
  pedido: 'APLICA CUPON X: -C$10.00\n\n- 2 lb Lomo\nMetodo de pago: TARJETA EN LINEA BAC\nTotal aproximado de pedido: C$650.00',
  items: [
    { codigo: '00010', nombre: 'Lomo', unidad: 'lb', cantidad: 2, precioUnitario: 250, subtotal: 500 },
    { codigo: '00020', nombre: 'Salsa', unidad: 'unidad', cantidad: 1, precioUnitario: 100, subtotal: 100 },
    { codigo: '00052', nombre: 'T-Bone premio', unidad: 'lb', cantidad: 1, precioUnitario: 0, subtotal: 0, sourceType: 'reward' },
    { codigo: '00171', nombre: 'Servicio a domicilio', unidad: 'unidad', cantidad: 1, precioUnitario: 50, subtotal: 50, sourceType: 'delivery' },
  ],
  deliveryFee: 50, total: 650, totalAproximado: true,
});
const newOrder = async (uid = 'cust-a', overrides = {}) => {
  orderSeq++;
  const key = `2026-12-20-GR-${String(orderSeq).padStart(4, '0')}`;
  await adminDb.ref(`orders/${key}`).set({ ...baseOrder(uid), ...overrides });
  return key;
};
const start = async (uid, key) => {
  const result = await call(uid, { action: 'start', orderKey: key });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result;
};
const authorized = async (uid = 'cust-a', overrides = {}) => {
  const key = await newOrder(uid, overrides);
  await start(uid, key);
  const page = await hpp(key);
  assert.match(page.body, /Tarjeta autorizada/);
  assert.equal((await paymentOf(key)).status, 'authorized');
  return key;
};
const weigh = (key, { total = 640, sicar = 'linked', estado = 'Preparado' } = {}) =>
  adminDb.ref(`orders/${key}`).update({
    estado, total, totalAproximado: false, totalActualizadoAt: new Date(Date.now() + 1000).toISOString(), sicarQuote: { status: sicar },
  });
const fakeTx = async (key) => fake.transactions.get((await paymentOf(key)).transactionId);

let checks = 0;
// Each scenario starts with no card attempts counted for anyone today.
const test = async (name, fn) => {
  await adminDb.ref('storePaymentLimits').remove();
  await fn();
  checks++;
  console.log(`PASS ${name}`);
};

try {
  await test('requests need POST, a session, JSON and a known action', async () => {
    const options = await call('cust-a', '', { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    assert.equal(options.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
    assert.equal((await call('cust-a', { action: 'config' }, { method: 'GET' })).status, 405);
    assert.equal((await call('', { action: 'config' })).status, 401);
    assert.equal((await call('stranger', { action: 'config' })).status, 401);
    assert.equal((await call('cust-a', '{not json')).status, 400);
    assert.equal((await call('cust-a', { action: 'steal' })).status, 400);
    const config = await call('cust-a', { action: 'config' });
    assert.deepEqual(config.body, { available: true, marginPercent: 10, maxScheduleDays: 3, windowMinutes: 30 });
  });

  await test('switched off, only the test accounts see BAC', async () => {
    await adminDb.ref('storePaymentSettings/bac').set({ ...SETTINGS, enabled: false, testers: { 'cust-tester': true } });
    assert.equal((await call('cust-a', { action: 'config' })).body.available, false);
    assert.equal((await call('cust-tester', { action: 'config' })).body.available, true);
    const key = await newOrder('cust-a');
    const refused = await call('cust-a', { action: 'start', orderKey: key });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'BAC_DISABLED');
    const testerKey = await newOrder('cust-tester');
    await start('cust-tester', testerKey);
    await adminDb.ref('storePaymentSettings/bac').set(SETTINGS);
  });

  await test('start reserves the total plus 10% of weighed products only, on the hosted page', async () => {
    const key = await newOrder('cust-a');
    const result = await start('cust-a', key);
    assert.equal(result.body.estimatedTotal, 650);
    assert.equal(result.body.marginAmount, 50);
    assert.equal(result.body.reservedAmount, 700);
    assert.match(result.body.redirectData, /Pagina alojada de prueba/);
    // The ticket bac-hosted-frame needs to show exactly this answer, for this order.
    const { verifyHostedFrame, getBacConfig } = await import('../netlify/functions/_shared/bacPayments.mjs');
    assert.match(result.body.frameTicket, /^\d{13}\.[A-Za-z0-9_-]{43}$/);
    assert.ok(verifyHostedFrame(getBacConfig(), { orderKey: key, html: result.body.redirectData, ticket: result.body.frameTicket }));
    assert.equal(result.body.hostedPageOrigins, undefined);
    const sent = fake.calls.filter((entry) => entry.path === '/spi/auth').pop();
    assert.equal(sent.headers['powertranz-powertranzid'], PTZ_ID);
    assert.equal(sent.headers['powertranz-powertranzpassword'], PTZ_PASSWORD);
    assert.equal(sent.body.TotalAmount, 700);
    assert.equal(sent.body.CurrencyCode, '558');
    assert.equal(sent.body.ThreeDSecure, true);
    assert.equal(sent.body.OrderIdentifier, key);
    assert.equal(sent.body.Source, undefined);
    assert.deepEqual(sent.body.ExtendedData.HostedPage, { PageSet: 'SanMartin', PageName: 'sanmartin1' });
    assert.equal(sent.body.ExtendedData.MerchantResponseUrl, BAC_ENV.BAC_RESPONSE_URL);
    // 3D Secure takes names without tildes and the phone with its country code;
    // the country alone (without line and city) failed it on staging.
    assert.deepEqual(sent.body.BillingAddress, {
      FirstName: 'Ana', LastName: 'Maria Perez', EmailAddress: 'cust-a@example.com', PhoneNumber: '50588880000',
    });
    assert.deepEqual(threeDsProblems(sent.body), []);
    const stored = await paymentOf(key);
    assert.equal(stored.status, 'awaiting_card');
    assert.equal(stored.storeBranchId, 'granada');
    assert.equal(stored.storeUserKey, 'cust-a');
    assert.ok(stored.spiTokenHash);
    const dump = JSON.stringify(stored);
    assert.ok(!dump.includes(PTZ_PASSWORD) && !dump.includes(fake.tokenFor(stored.transactionId)));
  });

  await test('3D Secure gets the customer data in a format it accepts', async () => {
    const LONG = `${'a'.repeat(40)}@example.com`;
    const cases = [
      [{ cliente: 'José Ñamendi Muñoz', telefono: '+505 8888-1111' }, 'cust-b@example.com',
        { FirstName: 'Jose', LastName: 'Namendi Munoz', EmailAddress: 'cust-b@example.com', PhoneNumber: '50588881111' }],
      [{ cliente: '  Ángela  ', telefono: '505 8888 2222' }, 'cust-b@example.com',
        { FirstName: 'Angela', LastName: 'San Martin', EmailAddress: 'cust-b@example.com', PhoneNumber: '50588882222' }],
      [{ cliente: 'Ana (frecuente) #1 & Co.', telefono: '' }, 'cust-b@example.com',
        { FirstName: 'Ana', LastName: 'frecuente 1 Co', EmailAddress: 'cust-b@example.com' }],
      [{ cliente: '🙂', telefono: '0050588883333' }, LONG,
        { FirstName: 'Cliente', LastName: 'San Martin', PhoneNumber: '50588883333' }],
      [{ cliente: 'Luis', telefono: '123' }, 'no es correo',
        { FirstName: 'Luis', LastName: 'San Martin' }],
    ];
    try {
      for (const [order, email, expected] of cases) {
        await adminDb.ref('storeUsers/cust-b/email').set(email);
        await adminDb.ref('storePaymentLimits/bac/cust-b').remove();
        await start('cust-b', await newOrder('cust-b', order));
        const sent = fake.calls.filter((entry) => entry.path === '/spi/auth').pop();
        assert.deepEqual(sent.body.BillingAddress, expected, order.cliente);
        // Without email or phone 3D Secure cannot run: that one is the only problem left.
        const problems = threeDsProblems(sent.body);
        assert.deepEqual(problems, expected.EmailAddress || expected.PhoneNumber ? [] : ['PhoneNumber or EmailAddress'], order.cliente);
      }
    } finally {
      await adminDb.ref('storeUsers/cust-b/email').set('cust-b@example.com');
      await adminDb.ref('storePaymentLimits/bac/cust-b').remove();
    }
  });

  await test('start refuses other customers, other payment methods, closed orders and far dates', async () => {
    const key = await newOrder('cust-a');
    assert.equal((await call('cust-b', { action: 'start', orderKey: key })).status, 404);
    assert.equal((await call('cust-a', { action: 'start', orderKey: 'a/b' })).status, 400);
    for (const metodoPago of ['POS BAC', 'LINK DE PAGO', 'TARJETA', 'EFECTIVO']) {
      const other = await newOrder('cust-a', { metodoPago });
      const result = await call('cust-a', { action: 'start', orderKey: other });
      assert.equal(result.body.code, 'NOT_BAC_ORDER', metodoPago);
    }
    const cancelled = await newOrder('cust-a', { estado: 'Cancelado' });
    assert.equal((await call('cust-a', { action: 'start', orderKey: cancelled })).body.code, 'ORDER_NOT_PAYABLE');
    const far = await newOrder('cust-a', { scheduledDeliveryDate: bac.managuaDate(Date.now() + 4 * 86_400_000) });
    assert.equal((await call('cust-a', { action: 'start', orderKey: far })).body.code, 'SCHEDULE_TOO_FAR');
    const inThree = await newOrder('cust-a', { scheduledDeliveryDate: bac.managuaDate(Date.now() + 3 * 86_400_000) });
    await start('cust-a', inThree);
  });

  await test('the margin comes from AdminTV settings', async () => {
    await adminDb.ref('storePaymentSettings/bac/marginPercent').set(15);
    const key = await newOrder('cust-a');
    assert.equal((await start('cust-a', key)).body.reservedAmount, 725);
    await adminDb.ref('storePaymentSettings/bac/marginPercent').set(10);
  });

  await test('approved 3DS (Y): authorized once, 4 days to capture, a repeated post does nothing', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    const { transactionId } = await paymentOf(key);
    const token = fake.tokenFor(transactionId);
    const page = await hpp(key);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /Tarjeta autorizada/);
    assert.match(page.body, /C\$700\.00/);
    assert.match(page.body, /"outcome":"authorized"/);
    assert.match(page.headers['Content-Security-Policy'], /frame-ancestors 'self' https:\/\/tienda\.sanmartinsr\.com capacitor:\/\/localhost https:\/\/localhost http:\/\/127\.0\.0\.1:\d+;/);
    assert.match(page.body, /window\.top\.postMessage/);
    const stored = await paymentOf(key);
    assert.equal(stored.status, 'authorized');
    assert.equal(stored.captureDeadline - stored.authorizedAt, 96 * 3_600_000);
    assert.equal(stored.authorizationCode, '123456');
    assert.equal(stored.cardBrand, 'Visa');
    assert.equal(stored.threeDs.status, 'Y');
    assert.equal(stored.spiTokenHash, undefined);
    assert.equal(fake.transactions.get(transactionId).paymentCalls, 1);
    const again = await hpp(key, { token });
    assert.match(again.body, /Tarjeta autorizada/);
    assert.equal(fake.transactions.get(transactionId).paymentCalls, 1);
  });

  await test('attempted 3DS (A) is authorized too', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    assert.match((await hpp(key, { status: 'A' })).body, /Tarjeta autorizada/);
    assert.equal((await paymentOf(key)).status, 'authorized');
  });

  await test('3DS N, R, U and cards without 3DS are not completed; the customer can try again', async () => {
    const cases = [
      [{ status: 'N' }, '3DS_FAILED', /Tu banco no confirmó la tarjeta/],
      [{ status: 'R' }, '3DS_FAILED', /Tu banco no confirmó la tarjeta/],
      [{ status: 'U' }, '3DS_UNAVAILABLE', /no pudo verificar la tarjeta/],
      [{ iso: '3D1', status: '' }, 'CARD_NOT_3DS', /no tiene la verificación de seguridad/],
      [{ iso: '3D3', status: '' }, '3DS_ERROR', /No se completó la verificación/],
    ];
    for (const [post, reason, copy] of cases) {
      const key = await newOrder('cust-a');
      await start('cust-a', key);
      const { transactionId } = await paymentOf(key);
      const page = await hpp(key, post);
      assert.match(page.body, copy, reason);
      const stored = await paymentOf(key);
      assert.equal(stored.status, 'declined');
      assert.equal(stored.declineReason, reason);
      assert.equal(fake.transactions.get(transactionId).paymentCalls, 0);
      // What Powertranz sent stays on the payment and in its history, to diagnose the rejection.
      const sent = {
        isoResponseCode: post.iso || '3D0', message: `Simulated ${post.iso || '3D0'}`, authenticationStatus: post.status, eci: '05',
        detail: {
          fields: ['IsoResponseCode', 'OrderIdentifier', 'ResponseMessage', 'RiskManagement', 'TransactionIdentifier'],
          threeDs: { AuthenticationStatus: post.status, Eci: '05' },
        },
      };
      assert.deepEqual(stored.bankResponse, sent, reason);
      const declinedEvent = Object.values(stored.history || {}).find((entry) => entry.event === 'declined');
      assert.deepEqual({ ...declinedEvent, at: 0 }, { at: 0, event: 'declined', by: 'powertranz', reason, ...sent }, reason);
      assert.ok(!JSON.stringify(stored).includes(fake.tokenFor(transactionId)), 'no token kept');
    }

    // A 3DS2 error keeps what Powertranz said about it, never card data.
    {
      const key = await newOrder('cust-a');
      await start('cust-a', key);
      const { transactionId } = await paymentOf(key);
      await hpp(key, {
        iso: '3D3', status: '',
        extra: {
          ResponseMessage: '3DS2 error',
          Errors: [{ Code: '58', Message: 'Invalid 3DS field: billAddrState' }, { Code: '99', Message: 'Card 4012000000020071 not enrolled' }],
          RiskManagement: { ThreeDSecure: {
            AuthenticationStatus: '', Eci: '', Cavv: 'AAABBJgJIwAAAAAAAAAAAAAAAAA=', Xid: 'XID-SECRET', ProtocolVersion: '2.2.0',
            TransStatusReason: '01', CardholderInfo: 'Llame a su banco', Nested: { DeviceChannel: '02' },
          } },
          PanToken: 'tok_4012000000020071', CardBrand: 'Visa', CardSuffix: '0071',
        },
      });
      const stored = await paymentOf(key);
      assert.equal(stored.declineReason, '3DS_ERROR');
      assert.deepEqual(stored.bankResponse.detail, {
        fields: ['Errors', 'IsoResponseCode', 'OrderIdentifier', 'ResponseMessage', 'RiskManagement', 'TransactionIdentifier'],
        errors: [{ code: '58', message: 'Invalid 3DS field: billAddrState' }, { code: '99', message: 'Card # not enrolled' }],
        threeDs: { AuthenticationStatus: '', Eci: '', ProtocolVersion: '2.2.0', TransStatusReason: '01' },
      });
      const declinedEvent = Object.values(stored.history || {}).find((entry) => entry.event === 'declined');
      assert.deepEqual(declinedEvent.detail, stored.bankResponse.detail);
      const dump = JSON.stringify(stored);
      for (const secret of ['4012000000020071', 'AAABBJgJ', 'XID-SECRET', 'tok_', 'PanToken', 'Cavv', 'Llame a su banco', fake.tokenFor(transactionId)]) {
        assert.ok(!dump.includes(secret), `kept ${secret}`);
      }
    }

    const key = await newOrder('cust-a');
    await start('cust-a', key);
    await hpp(key, { status: 'N' });
    await start('cust-a', key);
    const second = await paymentOf(key);
    assert.equal(second.starts, 2);
    assert.match((await hpp(key)).body, /Tarjeta autorizada/);
  });

  await test('forged, old or broken posts never complete a payment', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    const first = await paymentOf(key);
    assert.match((await hpp(key, { token: 'spi_forged' })).body, /ya no está activo/);
    await start('cust-a', key);
    const second = await paymentOf(key);
    assert.notEqual(second.transactionId, first.transactionId);
    assert.match((await hpp(key, { transactionId: first.transactionId })).body, /ya no está activo/);
    assert.equal(fake.transactions.get(first.transactionId).paymentCalls, 0);
    assert.match((await postResponse({ SpiToken: 'x', Response: '{"OrderIdentifier":"nope","TransactionIdentifier":"t"}' })).body, /ya no está activo/);
    assert.match((await postResponse({ SpiToken: 'x', Response: 'not json' })).body, /ya no está activo/);
    assert.match((await responseHandler({ httpMethod: 'GET', headers: {} })).body, /ya no está activo/);
    assert.equal((await paymentOf(key)).status, 'awaiting_card');
  });

  await test('a card the bank declines can be tried again; five tries per order at most', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    fake.once('spi/payment', 'decline');
    assert.match((await hpp(key)).body, /Tu banco no aprobó el pago/);
    const stored = await paymentOf(key);
    assert.equal(stored.status, 'declined');
    assert.equal(stored.declineReason, 'ISSUER_DECLINED');
    assert.equal(stored.lastError.code, '05');
    for (let attempt = 2; attempt <= 5; attempt++) await start('cust-a', key);
    const sixth = await call('cust-a', { action: 'start', orderKey: key });
    assert.equal(sixth.status, 429);
  });

  await test('eight card attempts a day per customer, across orders; the next day starts again', async () => {
    for (let index = 0; index < 8; index++) await start('cust-a', await newOrder('cust-a'));
    const ninthKey = await newOrder('cust-a');
    const ninth = await call('cust-a', { action: 'start', orderKey: ninthKey });
    assert.equal(ninth.status, 429);
    assert.equal(ninth.body.code, 'TOO_MANY_ATTEMPTS_TODAY');
    assert.equal(await paymentOf(ninthKey), null, 'the bank is not asked');
    assert.deepEqual(await val('storePaymentLimits/bac/cust-a'), { day: bacManaguaDate(), starts: 8 });
    await denied(get(ref(clientDb('cust-a'), 'storePaymentLimits/bac/cust-a')));
    await denied(set(ref(clientDb('cust-a'), 'storePaymentLimits/bac/cust-a'), { day: '2000-01-01', starts: 0 }));
    await adminDb.ref('storePaymentLimits/bac/cust-a/day').set('2000-01-01');
    await start('cust-a', ninthKey);
    assert.equal((await val('storePaymentLimits/bac/cust-a')).starts, 1);
  });

  await test('an approval for another amount goes to review instead of authorizing', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    fake.once('spi/payment', 'mismatch');
    assert.match((await hpp(key)).body, /Estamos confirmando tu pago/);
    assert.equal((await paymentOf(key)).status, 'needs_review');
    assert.equal((await call('cust-a', { action: 'start', orderKey: key })).body.code, 'PAYMENT_EXISTS');
  });

  await test('no answer from Powertranz: the payment waits for verification and an admin settles it', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    fake.once('spi/payment', 'hang');
    assert.match((await hpp(key)).body, /Estamos confirmando tu pago/);
    let stored = await paymentOf(key);
    assert.equal(stored.status, 'verifying');
    assert.equal(stored.pendingOperation, 'authorize');
    assert.equal(stored.attention.code, 'VERIFY_AUTHORIZATION');
    assert.equal((await call('cust-a', { action: 'start', orderKey: key })).body.code, 'PAYMENT_EXISTS');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const lookup = await call('gr-kitchen', { action: 'verify', orderKey: key });
    assert.equal(lookup.status, 200, JSON.stringify(lookup.body));
    assert.equal(lookup.body.lookup.approved, true);
    assert.equal((await call('gr-kitchen', { action: 'resolve', orderKey: key, status: 'authorized', note: 'Visto en portal' })).status, 403);
    assert.equal((await call('admin-1', { action: 'resolve', orderKey: key, status: 'authorized' })).status, 400);
    assert.equal((await call('admin-1', { action: 'resolve', orderKey: key, status: 'captured', note: 'Visto en portal' })).body.code, 'INVALID_STATUS');
    const resolved = await call('admin-1', { action: 'resolve', orderKey: key, status: 'authorized', note: 'Aprobada en el portal' });
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    stored = await paymentOf(key);
    assert.equal(stored.status, 'authorized');
    assert.ok(stored.captureDeadline > Date.now());
    assert.ok(Object.values(stored.history).some((entry) => entry.event === 'resolved' && entry.by === 'admin-1'));
  });

  await test('capture waits for the weighed total and SICAR, then charges only the final total', async () => {
    const key = await authorized();
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: key })).body.reason, 'NOT_PREPARED');
    await weigh(key, { total: 640, sicar: 'pending' });
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: key })).body.reason, 'SICAR_PENDING');
    await adminDb.ref(`orders/${key}/sicarQuote/status`).set('linked');
    const captured = await call('gr-kitchen', { action: 'capture', orderKey: key });
    assert.deepEqual(captured.body, { outcome: 'captured', capturedAmount: 640 });
    const stored = await paymentOf(key);
    assert.equal(stored.status, 'captured');
    assert.equal(stored.capturedAmount, 640);
    assert.equal(stored.releasedAmount, 60);
    assert.equal(stored.capturedBy, 'gr-kitchen');
    const tx = await fakeTx(key);
    assert.equal(tx.state, 'captured');
    assert.equal(tx.captured, 640);
    const before = fake.countCalls('/capture');
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: key })).body.outcome, 'captured');
    assert.equal(fake.countCalls('/capture'), before);
  });

  await test('a final total written by the customer before paying is not used to charge', async () => {
    const key = await authorized('cust-a', { totalAproximado: false, totalActualizadoAt: new Date(Date.now() - 60_000).toISOString() });
    await adminDb.ref(`orders/${key}/estado`).set('Preparado');
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: key })).body.reason, 'TOTAL_NOT_FINAL');
    await bac.sweepBacPayments({ database: adminDb, config: bac.getBacConfig() });
    assert.equal((await paymentOf(key)).status, 'authorized');
    assert.equal((await fakeTx(key)).state, 'authorized');
  });

  await test('a weighed total above the reserve is not charged and is flagged', async () => {
    const key = await authorized();
    await weigh(key, { total: 720 });
    const result = await call('gr-kitchen', { action: 'capture', orderKey: key });
    assert.equal(result.body.reason, 'OVER_LIMIT');
    const stored = await paymentOf(key);
    assert.equal(stored.status, 'authorized');
    assert.deepEqual([stored.attention.code, stored.attention.total], ['OVER_LIMIT', 720]);
    assert.equal((await fakeTx(key)).state, 'authorized');
  });

  await test('only staff of the order branch can capture; customers see a short view', async () => {
    const key = await authorized();
    await weigh(key);
    for (const uid of ['cust-a', 'driver-1', 'ma-admin']) {
      assert.equal((await call(uid, { action: 'capture', orderKey: key })).status, 403, uid);
    }
    const own = await call('cust-a', { action: 'status', orderKey: key });
    assert.equal(own.body.payment.status, 'authorized');
    assert.equal(own.body.payment.transactionId, undefined);
    assert.equal((await call('cust-b', { action: 'status', orderKey: key })).status, 404);
    const staffView = await call('gr-operator', { action: 'status', orderKey: key });
    assert.ok(staffView.body.payment.transactionId);
    assert.equal((await call('gr-admin', { action: 'capture', orderKey: key })).body.outcome, 'captured');
  });

  await test('three capture requests at once charge once', async () => {
    const key = await authorized();
    await weigh(key);
    const results = await Promise.all(['gr-kitchen', 'gr-operator', 'gr-admin'].map((uid) => call(uid, { action: 'capture', orderKey: key })));
    const { transactionId } = await paymentOf(key);
    assert.equal(fake.countCalls('/capture', (entry) => entry.body?.TransactionIdentifier === transactionId), 1);
    assert.ok(results.some((result) => result.body.outcome === 'captured'));
    assert.ok(results.every((result) => result.status === 200 || result.body.code === 'PAYMENT_BUSY'));
    assert.equal((await paymentOf(key)).status, 'captured');
  });

  await test('a capture without answer waits for an admin; a declined capture keeps the reserve', async () => {
    const key = await authorized();
    await weigh(key);
    fake.once('capture', 'hang');
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: key })).body.outcome, 'verifying');
    let stored = await paymentOf(key);
    assert.deepEqual([stored.status, stored.pendingOperation, stored.attention.code], ['verifying', 'capture', 'VERIFY_CAPTURE']);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await call('admin-1', { action: 'resolve', orderKey: key, status: 'captured', note: 'Captura de 640 en el portal' });
    stored = await paymentOf(key);
    assert.deepEqual([stored.status, stored.capturedAmount, stored.releasedAmount], ['captured', 640, 60]);

    const other = await authorized();
    await weigh(other);
    fake.once('capture', 'decline');
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: other })).body.reason, 'CAPTURE_DECLINED');
    stored = await paymentOf(other);
    assert.deepEqual([stored.status, stored.captureAttempts], ['authorized', 1]);
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: other })).body.outcome, 'captured');
  });

  await test('cancelled before the charge: staff release everything; admins can release with a reason', async () => {
    const key = await authorized();
    assert.equal((await call('gr-kitchen', { action: 'void', orderKey: key })).body.reason, 'ORDER_NOT_CANCELLED');
    await adminDb.ref(`orders/${key}/estado`).set('Cancelado');
    assert.equal((await call('gr-kitchen', { action: 'void', orderKey: key })).body.outcome, 'voided');
    const stored = await paymentOf(key);
    assert.deepEqual([stored.status, stored.releasedAmount, stored.voidedBy], ['voided', 700, 'gr-kitchen']);
    assert.equal((await fakeTx(key)).state, 'voided');

    const other = await authorized();
    assert.equal((await call('admin-1', { action: 'void', orderKey: other, force: true })).status, 400);
    const forced = await call('admin-1', { action: 'void', orderKey: other, force: true, reason: 'Cliente pagara en efectivo' });
    assert.equal(forced.body.outcome, 'voided');
    assert.equal((await call('gr-kitchen', { action: 'void', orderKey: await authorized(), force: true, reason: 'Intento de cocina' })).body.reason, 'ORDER_NOT_CANCELLED');
  });

  await test('refunds after the charge: admins only, with a reason, never more than charged', async () => {
    const key = await authorized();
    await weigh(key);
    await call('gr-kitchen', { action: 'capture', orderKey: key });
    assert.equal((await call('gr-kitchen', { action: 'refund', orderKey: key, reason: 'Faltó un producto' })).status, 403);
    assert.equal((await call('admin-1', { action: 'refund', orderKey: key })).body.code, 'REASON_REQUIRED');
    assert.equal((await call('admin-1', { action: 'refund', orderKey: key, reason: 'Faltó un producto', amount: 1000 })).body.code, 'INVALID_AMOUNT');
    const partial = await call('admin-1', { action: 'refund', orderKey: key, reason: 'Faltó un producto', amount: 100 });
    assert.deepEqual(partial.body, { outcome: 'partially_refunded', refundedAmount: 100 });
    assert.equal((await paymentOf(key)).status, 'captured');
    const rest = await call('admin-1', { action: 'refund', orderKey: key, reason: 'Pedido devuelto completo' });
    assert.deepEqual(rest.body, { outcome: 'refunded', refundedAmount: 640 });
    assert.equal((await paymentOf(key)).status, 'refunded');
    assert.equal((await fakeTx(key)).refunded, 640);
  });

  await test('the order waits for the card: no SICAR queue until authorized, then the kitchen and SICAR get it', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    assert.equal(await val(`sicarQuoteQueue/${key}`), null);
    fake.once('spi/payment', 'decline');
    await hpp(key);
    assert.equal(await val(`orders/${key}/paymentHold`), 'bac', 'a declined card keeps the order waiting');
    assert.equal(await val(`sicarQuoteQueue/${key}`), null);
    await start('cust-a', key);
    const before = Date.now();
    assert.match((await hpp(key)).body, /Tarjeta autorizada/);
    const order = await val(`orders/${key}`);
    assert.equal(order.paymentHold, undefined);
    assert.equal(order.paymentHoldReleaseReason, 'authorized');
    assert.equal(order.justAdded, true);
    assert.ok(order.timestamp >= before);
    const queued = await val(`sicarQuoteQueue/${key}`);
    assert.deepEqual(
      [queued.status, queued.orderKey, queued.appOrderCode, queued.storeBranchId, queued.attempts],
      ['pending', key, order.orderNumber, 'granada', 0],
    );
  });

  await test('the customer can pay another way: the order goes out with the new method and the card page stops', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    const { transactionId } = await paymentOf(key);
    assert.equal((await call('cust-b', { action: 'switch_method', orderKey: key, method: 'EFECTIVO' })).status, 404);
    assert.equal((await call('cust-a', { action: 'switch_method', orderKey: key, method: 'BITCOIN' })).body.code, 'INVALID_METHOD');
    assert.equal((await call('cust-a', { action: 'switch_method', orderKey: key, method: 'TARJETA EN LINEA BAC' })).body.code, 'INVALID_METHOD');
    const switched = await call('cust-a', { action: 'switch_method', orderKey: key, method: 'TARJETA' });
    assert.deepEqual(switched.body, { outcome: 'switched', metodoPago: 'TARJETA' });
    const order = await val(`orders/${key}`);
    assert.deepEqual([order.metodoPago, order.metodoPagoAnterior, order.paymentHold, order.paymentHoldReleaseReason], ['TARJETA', 'TARJETA EN LINEA BAC', undefined, 'method_switched']);
    assert.match(order.pedido, /Metodo de pago: POS \/ TARJETA/);
    assert.doesNotMatch(order.pedido, /EN LINEA BAC/);
    assert.equal((await val(`sicarQuoteQueue/${key}`)).status, 'pending');
    assert.equal((await paymentOf(key)).status, 'expired');
    // The hosted page was still open: its late post charges nothing.
    assert.match((await hpp(key, { transactionId })).body, /ya no está activo/);
    assert.equal(fake.transactions.get(transactionId).paymentCalls, 0);
    assert.equal((await call('cust-a', { action: 'start', orderKey: key })).body.code, 'NOT_BAC_ORDER');
    assert.equal((await call('cust-a', { action: 'switch_method', orderKey: key, method: 'EFECTIVO' })).body.code, 'NOT_WAITING');

    // Without having opened the card page, and while the bank answers: refused.
    const fresh = await newOrder('cust-a');
    assert.equal((await call('cust-a', { action: 'switch_method', orderKey: fresh, method: 'LINK DE PAGO' })).body.metodoPago, 'LINK DE PAGO');
    const busy = await newOrder('cust-a');
    await start('cust-a', busy);
    await adminDb.ref(`storePayments/bac/${busy}/status`).set('completing');
    assert.equal((await call('cust-a', { action: 'switch_method', orderKey: busy, method: 'EFECTIVO' })).body.code, 'PAYMENT_IN_PROGRESS');
    assert.equal(await val(`orders/${busy}/metodoPago`), 'TARJETA EN LINEA BAC');
  });

  await test('30 minutes without a card: the order is cancelled and the gift goes back; an open card page keeps its time', async () => {
    const minute = 60_000;
    await adminDb.ref('storeIncentives').set({
      config: { items: { camp1: { tier1: { gift1: { stockAvailable: 4, stockReserved: 0 } } } } },
      reservations: {
        res1: { id: 'res1', status: 'ordered', campaignId: 'camp1', tierId: 'tier1', itemId: 'gift1', customerId: 'cust-a', phoneKey: 'p1' },
      },
    });
    const late = await newOrder('cust-a', { timestampIngresoMs: Date.now() - 31 * minute, firstOrderReward: { reservationId: 'res1', status: 'reserved' } });
    assert.equal((await call('cust-a', { action: 'start', orderKey: late })).body.code, 'PAYMENT_WINDOW_CLOSED');
    const status = await call('cust-a', { action: 'status', orderKey: late });
    assert.deepEqual([status.body.estado, status.body.hold, status.body.deadline], ['Cancelado', 'bac_closed', null]);
    const order = await val(`orders/${late}`);
    assert.deepEqual([order.canceladoOrigen, order.canceladoPor], ['pago_bac', 'Pago con tarjeta']);
    assert.match(order.timestampCancelado, /^\d{2}:\d{2}/);
    assert.equal(await val('storeIncentives/reservations/res1/status'), 'cancelled');
    assert.equal(await val('storeIncentives/config/items/camp1/tier1/gift1/stockAvailable'), 5);
    assert.equal(await val(`sicarQuoteQueue/${late}`), null);

    const waiting = await newOrder('cust-a', { timestampIngresoMs: Date.now() - 20 * minute });
    const open = await call('cust-a', { action: 'status', orderKey: waiting });
    assert.deepEqual([open.body.estado, open.body.hold], ['Pendiente', 'bac']);
    assert.ok(Math.abs(open.body.deadline - (Date.now() + 10 * minute)) < 5000);

    const typing = await newOrder('cust-a', { timestampIngresoMs: Date.now() - 29 * minute });
    await start('cust-a', typing);
    const config = bac.getBacConfig();
    await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 2 * minute });
    assert.deepEqual([await val(`orders/${typing}/estado`), (await paymentOf(typing)).status], ['Pendiente', 'awaiting_card']);
    await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 31 * minute });
    assert.deepEqual([await val(`orders/${typing}/estado`), (await paymentOf(typing)).status], ['Cancelado', 'expired']);
  });

  await test('a customer cancels while the bank answers: the hold closes and the sweep releases the card', async () => {
    const key = await newOrder('cust-a');
    await start('cust-a', key);
    await adminDb.ref(`orders/${key}`).update({ estado: 'Cancelado', canceladoOrigen: 'cliente' });
    assert.match((await hpp(key)).body, /Tarjeta autorizada/);
    assert.equal(await val(`orders/${key}/paymentHold`), 'bac', 'a cancelled order is not sent to the kitchen');
    assert.equal(await val(`sicarQuoteQueue/${key}`), null);
    await bac.sweepBacPayments({ database: adminDb, config: bac.getBacConfig() });
    assert.equal(await val(`orders/${key}/paymentHold`), 'bac_closed');
    assert.equal((await paymentOf(key)).status, 'voided');
    assert.equal((await fakeTx(key)).state, 'voided');
  });

  await test('the sweep lifts a hold the response page could not lift', async () => {
    const key = await authorized();
    await adminDb.ref(`orders/${key}/paymentHold`).set('bac');
    await adminDb.ref(`sicarQuoteQueue/${key}`).remove();
    await bac.sweepBacPayments({ database: adminDb, config: bac.getBacConfig() });
    assert.equal(await val(`orders/${key}/paymentHold`), null);
    assert.equal((await val(`sicarQuoteQueue/${key}`)).status, 'pending');
  });

  await test('the sweep captures, releases, expires abandoned pages and flags what needs a person', async () => {
    const cancelled = await authorized();
    await adminDb.ref(`orders/${cancelled}/estado`).set('Cancelado');
    const ready = await authorized();
    await weigh(ready);
    const slow = await authorized();
    const abandoned = await newOrder('cust-b');
    await start('cust-b', abandoned);
    const stuck = await newOrder('cust-b');
    await start('cust-b', stuck);
    await adminDb.ref(`storePayments/bac/${stuck}`).update({ status: 'completing' });

    const config = bac.getBacConfig();
    await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 73 * 3_600_000 });
    assert.equal((await paymentOf(cancelled)).status, 'voided');
    assert.deepEqual([(await paymentOf(ready)).status, (await paymentOf(ready)).capturedAmount], ['captured', 640]);
    assert.deepEqual([(await paymentOf(slow)).status, (await paymentOf(slow)).attention.code], ['authorized', 'CAPTURE_DUE_SOON']);
    assert.equal((await paymentOf(abandoned)).status, 'expired');
    assert.deepEqual([(await paymentOf(stuck)).status, (await paymentOf(stuck)).pendingOperation], ['verifying', 'authorize']);
    // The abandoned page was the order's only chance: the order is cancelled.
    assert.deepEqual([await val(`orders/${abandoned}/estado`), await val(`orders/${abandoned}/paymentHold`)], ['Cancelado', 'bac_closed']);
    assert.equal((await call('cust-b', { action: 'start', orderKey: abandoned })).body.code, 'ORDER_NOT_PAYABLE');
    // A payment being completed is never cancelled under the customer's feet.
    assert.deepEqual([await val(`orders/${stuck}/estado`), await val(`orders/${stuck}/paymentHold`)], ['Pendiente', 'bac']);

    // Declined three times: flagged, and the sweep stops charging it.
    const declined = await authorized();
    await weigh(declined);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      fake.once('capture', 'decline');
      await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 60_000 });
    }
    const failed = await paymentOf(declined);
    assert.deepEqual([failed.status, failed.captureAttempts, failed.attention.code], ['authorized', 3, 'CAPTURE_FAILED']);
    const charges = fake.countCalls('/capture', (call) => call.body?.TransactionIdentifier === failed.transactionId);
    await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 60_000 });
    assert.equal(fake.countCalls('/capture', (call) => call.body?.TransactionIdentifier === failed.transactionId), charges, 'no fourth try');
    assert.equal((await call('gr-kitchen', { action: 'capture', orderKey: declined })).body.outcome, 'captured', 'a person can still charge it');

    const late = await authorized();
    await weigh(late);
    await bac.sweepBacPayments({ database: adminDb, config, now: Date.now() + 97 * 3_600_000 });
    const expired = await paymentOf(late);
    assert.deepEqual([expired.status, expired.attention.code], ['authorized', 'AUTHORIZATION_EXPIRED']);
    assert.equal((await fakeTx(late)).state, 'authorized');
  });

  await test('rules: payments are read-only, visible to the order owner and the branch staff', async () => {
    const key = await authorized();
    const own = clientDb('cust-a');
    assert.equal((await get(ref(own, `storePayments/bac/${key}/status`))).val(), 'authorized');
    await denied(get(ref(clientDb('cust-b'), `storePayments/bac/${key}`)));
    await denied(set(ref(own, `storePayments/bac/${key}/status`), 'captured'));
    await denied(set(ref(own, 'storePayments/bac/fake-order'), { status: 'captured' }));
    await denied(get(ref(own, 'storePayments/bac')));
    const kitchen = clientDb('gr-kitchen');
    assert.ok((await get(query(ref(kitchen, 'storePayments/bac'), orderByChild('storeBranchId'), equalTo('granada')))).exists());
    await denied(get(query(ref(kitchen, 'storePayments/bac'), orderByChild('storeBranchId'), equalTo('masaya'))));
    await denied(get(ref(clientDb('ma-admin'), `storePayments/bac/${key}`)));
    assert.equal((await get(ref(clientDb('gr-admin'), `storePayments/bac/${key}/status`))).val(), 'authorized');
    await denied(set(ref(kitchen, `storePayments/bac/${key}/status`), 'voided'));
  });

  await test('rules: only admins change the BAC settings, within limits', async () => {
    const adminClient = clientDb('admin-1');
    const valid = { enabled: false, marginPercent: 12, maxScheduleDays: 2, testers: { 'cust-tester': true }, updatedAt: Date.now(), updatedBy: 'admin-1' };
    await set(ref(adminClient, 'storePaymentSettings/bac'), valid);
    await denied(set(ref(adminClient, 'storePaymentSettings/bac'), { ...valid, marginPercent: 40 }));
    await denied(set(ref(adminClient, 'storePaymentSettings/bac'), { ...valid, maxScheduleDays: 5 }));
    await denied(set(ref(adminClient, 'storePaymentSettings/bac'), { ...valid, captureNow: true }));
    await denied(set(ref(adminClient, 'storePaymentSettings/bac'), { ...valid, updatedBy: 'gr-kitchen' }));
    await denied(set(ref(clientDb('cust-a'), 'storePaymentSettings/bac'), valid));
    await denied(set(ref(clientDb('gr-admin'), 'storePaymentSettings/bac'), valid));
    await denied(get(ref(clientDb('cust-a'), 'storePaymentSettings/bac')));
    await adminDb.ref('storePaymentSettings/bac').set(SETTINGS);
  });

  await test('Delivery Manager: what the Pagos con tarjeta screen saves passes the rules', async () => {
    const adminClient = clientDb('admin-1');
    const settingsRef = ref(adminClient, 'storePaymentSettings/bac');
    const write = async (changes) => {
      const raw = (await get(settingsRef)).val();
      await set(settingsRef, buildBacSettingsWrite(raw, changes, { uid: 'admin-1', now: serverTimestamp() }));
      return normalizeBacAdminSettings((await get(settingsRef)).val());
    };
    await adminDb.ref('storePaymentSettings/bac').remove();
    // First save on an empty node: the defaults, off.
    let saved = await write({ marginPercent: 10, maxScheduleDays: 3 });
    assert.deepEqual([saved.enabled, saved.marginPercent, saved.maxScheduleDays, saved.testers], [false, 10, 3, []]);
    assert.ok(saved.updatedAt > 0);
    saved = await write({ testers: { 'cust-tester': true } });
    assert.deepEqual(saved.testers, ['cust-tester']);
    saved = await write({ marginPercent: 12.5 });
    assert.deepEqual([saved.marginPercent, saved.testers], [12.5, ['cust-tester']], 'saving the form keeps the test accounts');
    saved = await write({ enabled: true });
    assert.deepEqual([saved.enabled, saved.marginPercent], [true, 12.5]);
    saved = await write({ enabled: false, testers: { 'cust-tester': false } });
    assert.deepEqual([saved.enabled, saved.testers], [false, []]);
    const stored = (await adminDb.ref('storePaymentSettings/bac').get()).val();
    assert.equal(stored.updatedBy, 'admin-1');
    assert.equal(stored.testers, undefined);
    // A branch admin cannot save it, even with the same write.
    await denied(set(ref(clientDb('gr-admin'), 'storePaymentSettings/bac'), buildBacSettingsWrite(stored, { enabled: true }, { uid: 'gr-admin', now: Date.now() })));
    // The review list and the customer search are bounded, indexed reads an admin can make.
    await adminDb.ref('storePayments/bac/order-review').set({ status: 'verifying', pendingOperation: 'capture', reservedAmount: 100, storeBranchId: 'granada', updatedAt: 5 });
    await adminDb.ref('storePayments/bac/order-flag').set({ status: 'authorized', reservedAmount: 80, attention: { code: 'OVER_LIMIT', at: 7 }, storeBranchId: 'granada' });
    await adminDb.ref('storePayments/bac/order-fine').set({ status: 'authorized', reservedAmount: 60, storeBranchId: 'granada' });
    const lists = await Promise.all(['verifying', 'needs_review', 'authorized'].map(async (status) =>
      (await get(query(ref(adminClient, 'storePayments/bac'), orderByChild('status'), equalTo(status), limitToFirst(20)))).val()));
    const mine = bacReviewRows(lists).map((row) => row.key).filter((key) => key.startsWith('order-'));
    assert.deepEqual(mine, ['order-review', 'order-flag'], 'stuck and flagged, oldest first; a fine reserve is not listed');
    await denied(get(query(ref(clientDb('gr-admin'), 'storePayments/bac'), orderByChild('status'), equalTo('verifying'))));
    await adminDb.ref('storeUsers/cust-tester').update({ email: 'prueba@sanmartin.test', codigo: 'SM-77', nombre: 'Cuenta de prueba', authUid: 'cust-tester' });
    const found = (await get(query(ref(adminClient, 'storeUsers'), orderByChild('email'), equalTo('prueba@sanmartin.test'), limitToFirst(3)))).val();
    assert.deepEqual(Object.entries(found).map(([key, value]) => customerFromRecord(key, value).uid), ['cust-tester']);
    await denied(get(query(ref(clientDb('cust-a'), 'storeUsers'), orderByChild('email'), equalTo('prueba@sanmartin.test'))));
    await adminDb.ref('storePaymentSettings/bac').set(SETTINGS);
  });

  await test('configuration: only the local simulator may replace the Powertranz address; missing keys stay private', async () => {
    assert.throws(() => bac.getBacConfig({ ...BAC_ENV, BAC_PTZ_BASE_URL: 'http://evil.example/api' }), /solo se permite para pruebas locales/);
    // The portal stores the page set as letters and digits ("SanMartin"); PTZ/<name> is also accepted.
    assert.equal(bac.getBacConfig({ ...BAC_ENV, BAC_HPP_PAGESET: 'SanMartin', BAC_HPP_PAGENAME: 'sanmartin1' }).pageSet, 'SanMartin');
    assert.equal(bac.getBacConfig({ ...BAC_ENV, BAC_HPP_PAGESET: 'PTZ/SanMartin' }).pageSet, 'PTZ/SanMartin');
    for (const pageSet of ['San Martin', 'PTZ/San/Martin', 'PTZ/', 'San-Martin', 'Sañ', '../x']) {
      assert.throws(() => bac.getBacConfig({ ...BAC_ENV, BAC_HPP_PAGESET: pageSet }), /solo letras y números/, pageSet);
    }
    for (const pageName of ['san martin', 'a/b', '<x>']) {
      assert.throws(() => bac.getBacConfig({ ...BAC_ENV, BAC_HPP_PAGENAME: pageName }), /BAC_HPP_PAGENAME/, pageName);
    }
    assert.throws(() => bac.getBacConfig({ ...BAC_ENV, BAC_PTZ_ENV: 'live' }), /staging o production/);
    const production = bac.getBacConfig({ ...BAC_ENV, BAC_PTZ_ENV: 'production', BAC_PTZ_BASE_URL: '' });
    assert.equal(production.baseUrl, 'https://gateway.ptranz.com/api');
    assert.equal(bac.getBacConfig({ ...BAC_ENV, BAC_PTZ_BASE_URL: '' }).baseUrl, 'https://staging.ptranz.com/api');
    delete process.env.BAC_PTZ_ID;
    try {
      const key = await newOrder('cust-a');
      const result = await call('cust-a', { action: 'start', orderKey: key });
      assert.equal(result.status, 503);
      assert.equal(result.body.error, 'El pago con tarjeta BAC no esta disponible.');
      assert.ok(!JSON.stringify(result.body).includes('BAC_PTZ_ID'));
      assert.equal((await call('cust-a', { action: 'config' })).body.available, false);
    } finally {
      process.env.BAC_PTZ_ID = PTZ_ID;
    }
  });

  await test('the response page lets Powertranz frame it, and only safe origins', async () => {
    const { frameAncestors } = await import('../netlify/functions/bac-payment-response.mjs');
    const store = ["'self'", 'https://tienda.sanmartinsr.com', 'capacitor://localhost', 'https://localhost'];
    assert.deepEqual(frameAncestors({ BAC_PTZ_ENV: 'production' }), [...store, 'https://gateway.ptranz.com']);
    assert.deepEqual(frameAncestors({ BAC_PTZ_ENV: 'staging' }), [...store, 'https://staging.ptranz.com']);
    assert.deepEqual(frameAncestors({ BAC_PTZ_ENV: 'staging', BAC_PTZ_BASE_URL: 'http://evil.example/api' }), store);
    assert.deepEqual(
      frameAncestors({ BAC_PTZ_ENV: 'production', BAC_FRAME_ANCESTORS: 'https://hpp.ptranz.com, javascript:alert(1), http://plain.example, *' }),
      [...store, 'https://gateway.ptranz.com', 'https://hpp.ptranz.com'],
    );
    // The same list of Powertranz origins, without the store.
    const { bacHostedPageOrigins } = await import('../netlify/functions/_shared/bacPayments.mjs');
    assert.deepEqual(bacHostedPageOrigins({ BAC_PTZ_ENV: 'production' }), ['https://gateway.ptranz.com']);
    assert.deepEqual(bacHostedPageOrigins({ BAC_PTZ_ENV: 'staging', BAC_PTZ_BASE_URL: 'http://evil.example/api' }), []);
    assert.deepEqual(
      bacHostedPageOrigins({ BAC_PTZ_ENV: 'staging', BAC_FRAME_ANCESTORS: 'https://hpp.ptranz.com,javascript:x' }),
      ['https://staging.ptranz.com', 'https://hpp.ptranz.com'],
    );
  });

  await test('bac-hosted-frame shows only what Powertranz answered, isolated, inside the store', async () => {
    const { handler: frameHandler, HOSTED_FRAME_POLICY } = await import('../netlify/functions/bac-hosted-frame.mjs');
    const { signHostedFrame, getBacConfig, HOSTED_FRAME_TTL_MS } = await import('../netlify/functions/_shared/bacPayments.mjs');
    const key = await newOrder('cust-a');
    const { body } = await start('cust-a', key);
    const post = (fields, { headers = {}, method = 'POST', now } = {}) => frameHandler({
      httpMethod: method,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-dest': 'iframe', ...headers },
      body: new URLSearchParams(fields).toString(),
    }, now ? { now } : undefined);
    const good = { orderKey: key, ticket: body.frameTicket, redirectData: body.redirectData };

    const shown = await post(good);
    assert.equal(shown.statusCode, 200);
    assert.equal(shown.body, body.redirectData, 'exactly what Powertranz answered');
    const policy = shown.headers['Content-Security-Policy'];
    assert.equal(policy, HOSTED_FRAME_POLICY);
    const sandbox = policy.split(';')[0].trim().split(/\s+/);
    assert.equal(sandbox[0], 'sandbox');
    assert.ok(sandbox.includes('allow-scripts') && sandbox.includes('allow-forms'), 'the bank page can run and post');
    assert.ok(!sandbox.includes('allow-same-origin'), 'an origin of its own, never the store\'s');
    assert.ok(!sandbox.some((flag) => flag.startsWith('allow-top-navigation')), 'it cannot take over the store window');
    assert.match(policy, /frame-ancestors 'self' https:\/\/tienda\.sanmartinsr\.com capacitor:\/\/localhost https:\/\/localhost(;|$)/);
    assert.match(policy, /object-src 'none'/);
    assert.equal(shown.headers['Cache-Control'], 'no-store');
    assert.equal(shown.headers['Referrer-Policy'], 'strict-origin', 'Powertranz sees our domain, not the address');
    // Browsers send the field with CRLF line breaks: the same answer, shown as Powertranz sent it.
    const crlf = await post({ ...good, redirectData: `${body.redirectData}\n<p>x</p>`.replace(/\n/g, '\r\n') }, {});
    assert.equal(crlf.statusCode, 403, 'other content is still refused');
    const multiLine = '<!doctype html>\n<html><body>\n<p>Linea 1</p>\n</body></html>';
    const signed = signHostedFrame(getBacConfig(), { orderKey: key, html: multiLine });
    const sentByBrowser = await post({ orderKey: key, ticket: signed, redirectData: multiLine.replace(/\n/g, '\r\n') });
    assert.equal(sentByBrowser.statusCode, 200, 'CRLF from the browser');
    assert.equal(sentByBrowser.body, multiLine);
    // A browser that does not say where the page goes (older ones) still gets it.
    assert.equal((await post(good, { headers: { 'sec-fetch-dest': '' } })).statusCode, 200);

    const refusedWith = async (label, response, status) => {
      assert.equal(response.statusCode, status, label);
      assert.ok(!response.body.includes(body.redirectData), `${label}: the answer is not shown`);
      assert.match(response.headers['Content-Security-Policy'], /^default-src 'none'/, label);
    };
    await refusedWith('other html', await post({ ...good, redirectData: `${body.redirectData}<script>alert(1)</script>` }), 403);
    await refusedWith('arbitrary html', await post({ ...good, redirectData: '<script>alert(1)</script>' }), 403);
    await refusedWith('another order', await post({ ...good, orderKey: await newOrder('cust-a') }), 403);
    await refusedWith('no ticket', await post({ ...good, ticket: '' }), 403);
    await refusedWith('changed ticket', await post({ ...good, ticket: body.frameTicket.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) }), 403);
    const [expires] = body.frameTicket.split('.');
    await refusedWith('expired', await post(good, { now: Number(expires) + 1 }), 403);
    await refusedWith('a later expiry', await post({ ...good, ticket: `${Number(expires) + 60_000}.${body.frameTicket.split('.')[1]}` }), 403);
    const otherKey = { ...getBacConfig(), powerTranzPassword: 'otra-clave' };
    await refusedWith('signed with another key', await post({ ...good, ticket: signHostedFrame(otherKey, { orderKey: key, html: body.redirectData }) }), 403);
    const tooFar = signHostedFrame(getBacConfig(), { orderKey: key, html: body.redirectData, now: Date.now() + HOSTED_FRAME_TTL_MS });
    await refusedWith('valid too long', await post({ ...good, ticket: tooFar }), 403);
    await refusedWith('opened as a page', await post(good, { headers: { 'sec-fetch-dest': 'document' } }), 403);
    await refusedWith('GET', await post(good, { method: 'GET' }), 405);
    await refusedWith('JSON', await frameHandler({ httpMethod: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-dest': 'iframe' }, body: JSON.stringify(good) }), 400);
  });

  await test('laboratorio: tarjeta guardada (solo se anota si Powertranz devolvió el token) y límites de intentos', async () => {
    const { bacTokenProbeText } = await import('../src/services/bacStaffPayment.js');
    const lastAuth = () => fake.calls.filter((entry) => entry.path === '/spi/auth').at(-1).body;
    const labConfig = { ...bac.getBacConfig(), lab: true };
    const labStart = (key, saveCard, uid = 'cust-a') => bac.startBacPayment({ database: adminDb, config: labConfig, uid, orderKey: key, saveCard });
    assert.equal(bac.canProbeCardToken(labConfig), true);
    assert.equal(bac.canProbeCardToken(bac.getBacConfig()), false, 'outside the lab');
    assert.equal(bac.canProbeCardToken({ lab: true, environment: 'production' }), false, 'never against production');

    // Outside the lab the box does nothing: no Tokenize, nothing noted.
    let key = await newOrder('cust-a');
    assert.equal((await call('cust-a', { action: 'start', orderKey: key, saveCard: true })).status, 200);
    assert.equal(lastAuth().Tokenize, undefined);
    assert.equal((await paymentOf(key)).tokenProbe ?? null, null);

    // Lab without the box: the same request as always.
    key = await newOrder('cust-a');
    await labStart(key, false);
    assert.equal(lastAuth().Tokenize, undefined);
    assert.equal((await paymentOf(key)).tokenProbe ?? null, null);

    // Lab with the box: Tokenize goes, the answer is noted as yes or no.
    key = await newOrder('cust-a');
    await labStart(key, true);
    assert.equal(lastAuth().Tokenize, true);
    assert.equal(lastAuth().ThreeDSecure, true, '3D Secure stays on');
    assert.equal((await paymentOf(key)).tokenProbe.requested, true);
    assert.match(bacTokenProbeText(await paymentOf(key)), /falta su respuesta/);
    assert.match((await hpp(key)).body, /Tarjeta autorizada/);
    let stored = await paymentOf(key);
    assert.equal(stored.status, 'authorized');
    assert.deepEqual({ ...stored.tokenProbe, at: 0 }, {
      requested: true, at: 0, returned: true, inPayment: true, inPagePost: false, tokenAsPan: true,
      withLast4: true, withExpiry: true, withBrand: true,
    });
    const token = (await fakeTx(key)).cardToken;
    assert.match(token, /^ptok_/);
    const dump = JSON.stringify(stored);
    for (const secret of [token, 'ptok_', '401200', 'PanToken', 'MaskedPan', '2812']) assert.ok(!dump.includes(secret), `kept ${secret}`);
    assert.equal(bacTokenProbeText(stored),
      'Laboratorio · tarjeta guardada: Powertranz devolvió el token en la respuesta del pago (no se guardó). Con marca: sí, últimos 4: sí, vencimiento: sí.');
    const view = await call('cust-a', { action: 'status', orderKey: key });
    assert.ok(!JSON.stringify(view.body).includes(token), 'the token never reaches the browser');

    // Approved without a token: noted as no.
    key = await newOrder('cust-a');
    await labStart(key, true);
    fake.once('spi/payment', 'notoken');
    assert.match((await hpp(key)).body, /Tarjeta autorizada/);
    stored = await paymentOf(key);
    assert.equal(stored.tokenProbe.returned, false);
    assert.equal(bacTokenProbeText(stored), 'Laboratorio · tarjeta guardada: Powertranz no devolvió el token.');

    // Declined by 3D Secure: no token, no reserve.
    key = await newOrder('cust-a');
    await labStart(key, true);
    await hpp(key, { status: 'N' });
    stored = await paymentOf(key);
    assert.equal(stored.status, 'declined');
    assert.equal(stored.tokenProbe.returned, false);

    // Lab limits: more than 8 starts a day and 5 per order, for the card checks.
    for (let index = 0; index < 9; index += 1) await labStart(await newOrder('cust-b'), false, 'cust-b');
    key = await newOrder('cust-c');
    for (let index = 0; index < 6; index += 1) await labStart(key, false, 'cust-c');
    assert.equal((await paymentOf(key)).starts, 6);
    // The real store keeps 8 a day (the limits scenario above) and 5 per order.
    assert.deepEqual(bac.BAC_LAB_LIMITS, { maxStartsPerOrder: 10, maxStartsPerCustomerPerDay: 80 });
  });

  await test('no card data, password or SPI token is ever stored', async () => {
    const dump = JSON.stringify((await adminDb.ref().get()).val());
    assert.ok(dump.includes('"cardBrand":"Visa"'), 'approvals happened');
    assert.ok(!dump.includes(PTZ_PASSWORD));
    assert.ok(!/spi_[0-9a-f]{24}/.test(dump));
    for (const value of Object.values(BANK_EXTRAS)) assert.ok(!dump.includes(value), value);
    assert.ok(!/"(PanToken|MaskedPan|CardholderName|Cavv)"/i.test(dump));
    assert.ok(!dump.includes('ptok_'), 'no saved-card token');
  });

  console.log(`BAC payments (emulator + simulated Powertranz, ${rulesFile}): ${checks} scenarios passed.`);
} catch (error) {
  console.error(`FAIL after ${checks} scenarios:`, error);
  process.exitCode = 1;
} finally {
  await Promise.all(clientApps.map((app) => deleteApp(app)));
  await fake.close();
  process.exit(process.exitCode || 0);
}
