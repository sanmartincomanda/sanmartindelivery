// Security rules regression suite. Runs only against local emulators:
//   firebase emulators:exec --only database,storage --project demo-security \
//     --config firebase.security-test.json "npm run test:security-rules"
// No production data is read or written.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectDatabaseEmulator, get, getDatabase, ref, remove, serverTimestamp, set, update } from 'firebase/database';
import { connectStorageEmulator, getBytes, getStorage, ref as storageRef, uploadString } from 'firebase/storage';

const namespace = 'demo-security';
const databaseHost = '127.0.0.1';
const databasePort = 19000;
const storageHost = '127.0.0.1';
const storagePort = 19199;
const base = `http://${databaseHost}:${databasePort}`;
const day = '2026-12-03';

const ownerPut = async (path, body) => {
  const response = await fetch(`${base}/${path}.json?ns=${namespace}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, await response.text());
};

await ownerPut('.settings/rules', JSON.parse(await readFile('firebase.database.rules.json', 'utf8')));

const welcomeCampaign = {
  campaignId: 'welcome_coupon_200_granada_jun2026',
  limit: 55,
  amount: 200,
  minimumPurchase: 700,
  active: true,
  assignedCount: 1,
  createdAt: 1,
  updatedAt: 1,
  assignments: { c1: { slotNumber: 1, assignedAt: 1 } },
};

await ownerPut('', {
  userRoles: {
    admin1: { role: 'admin' },
    op: { role: 'operator', branchId: 'granada' },
    kit: { role: 'kitchen', branchId: 'granada' },
    bmy: { role: 'branch_admin', branchId: 'masaya' },
    bgr: { role: 'branch_admin', branchId: 'granada' },
    drv: { role: 'driver', driverCode: 'E-001' },
    svc: { role: 'service', branchId: 'granada' },
    c1: { role: 'client' },
    c2: { role: 'client' },
  },
  storeBranches: { granada: { routeSanMartinEnabled: true } },
  orders: {
    [`${day}-GR-001`]: { storeBranchId: 'granada', estado: 'Pendiente', canal: 'telefono', cliente: 'Cliente uno', repartidorCodigo: 'E-001' },
    [`${day}-MY-001`]: { storeBranchId: 'masaya', estado: 'Pendiente', canal: 'tienda_virtual', cliente: 'Cliente dos', storeUserKey: 'c1' },
  },
  clients: {
    cl1: { nombre: 'Uno', codigo: 'C1', direccion: 'Calle 1', storeUserKey: 'c1' },
    cl2: { nombre: 'Dos', codigo: 'C2', direccion: 'Calle 2', createdByRole: 'operator' },
  },
  clientDirectory: {
    cl1: { nombre: 'Uno', codigo: 'C1', direccion: 'Calle 1', storeUserKey: 'c1', createdByRole: 'client' },
    cl2: { nombre: 'Dos', codigo: 'C2', direccion: 'Calle 2', createdByRole: 'operator' },
  },
  storeCampaigns: { welcomeCoupon200: welcomeCampaign },
  storeCatalogMeta: { updatedAt: 1, version: 3 },
  rutaOrders: { r1: { fecha: day, estado: 'Pendiente' } },
});

const apps = [];
const database = (uid) => {
  const app = initializeApp({ projectId: namespace, databaseURL: `https://${namespace}.firebaseio.com` }, `db-${uid}`);
  apps.push(app);
  const value = getDatabase(app);
  connectDatabaseEmulator(value, databaseHost, databasePort, uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined);
  return value;
};
const storage = (token) => {
  const app = initializeApp(
    { projectId: namespace, storageBucket: `${namespace}.appspot.com` },
    `storage-${token?.sub || 'anonymous'}-${apps.length}`
  );
  apps.push(app);
  const value = getStorage(app);
  connectStorageEmulator(value, storageHost, storagePort, token ? { mockUserToken: token } : undefined);
  return value;
};

const [admin, op, kit, bmy, bgr, drv, svc, c1, c2] =
  ['admin1', 'op', 'kit', 'bmy', 'bgr', 'drv', 'svc', 'c1', 'c2'].map(database);

let checks = 0;
const allow = async (label, promise) => {
  try {
    await promise;
  } catch (error) {
    throw new Error(`Expected allow: ${label}\n${error.message}`);
  }
  checks += 1;
};
const deny = async (label, promise) => {
  await assert.rejects(promise, /permission[_ ]denied|unauthorized/i, `Expected deny: ${label}`);
  checks += 1;
};

const GR = `orders/${day}-GR-001`;
const MY = `orders/${day}-MY-001`;

try {
  // Orders: operator and kitchen stay inside Granada and never delete.
  await allow('operator updates a Granada order', update(ref(op, GR), { estado: 'En preparación' }));
  await deny('operator updates a Masaya order', update(ref(op, MY), { estado: 'En preparación' }));
  await deny('operator deletes a Granada order', remove(ref(op, GR)));
  await deny('operator moves a Granada order to Masaya', update(ref(op, GR), { storeBranchId: 'masaya' }));
  await allow('operator creates a Granada order', set(ref(op, `orders/${day}-GR-002`), { storeBranchId: 'granada', estado: 'Pendiente', canal: 'telefono', cliente: 'Nuevo' }));
  await deny('operator creates a Masaya order', set(ref(op, `orders/${day}-MY-009`), { storeBranchId: 'masaya', estado: 'Pendiente', canal: 'telefono', cliente: 'Nuevo' }));
  await allow('kitchen updates a Granada order', update(ref(kit, GR), { estado: 'Preparado' }));
  await deny('kitchen updates a Masaya order', update(ref(kit, MY), { estado: 'Preparado' }));
  await deny('kitchen deletes a Granada order', remove(ref(kit, `orders/${day}-GR-002`)));
  await allow('Masaya admin updates a Masaya order', update(ref(bmy, MY), { estado: 'En preparación' }));
  await deny('Masaya admin updates a Granada order', update(ref(bmy, GR), { estado: 'Enviado' }));
  await allow('driver updates an assigned order', update(ref(drv, GR), { estado: 'Enviado' }));
  await allow('customer cancels their own order', update(ref(c1, MY), { estado: 'Cancelado' }));
  await deny('customer edits an order that is not theirs', update(ref(c2, MY), { estado: 'Cancelado' }));
  await allow('admin deletes an order', remove(ref(admin, `orders/${day}-GR-002`)));

  // BAC card orders: created on hold with the server's clock, never queued for
  // SICAR by the customer, and a customer cancel keeps the hold for the server.
  const bacOrder = (extra = {}) => ({
    storeBranchId: 'granada', estado: 'Pendiente', canal: 'tienda_virtual', cliente: 'Cliente dos',
    storeUserKey: 'c2', metodoPago: 'TARJETA EN LINEA BAC', paymentHold: 'bac', paymentHoldSince: serverTimestamp(), ...extra,
  });
  const queueEntry = (key) => ({ orderKey: key, status: 'pending', storeBranchId: 'granada' });
  const BAC1 = `${day}-GR-051`;
  await deny('customer creates a BAC order without the hold', set(ref(c2, `orders/${BAC1}`), bacOrder({ paymentHold: null, paymentHoldSince: null })));
  await deny('customer creates a BAC order with their own hold time', set(ref(c2, `orders/${BAC1}`), bacOrder({ paymentHoldSince: Date.now() + 3_600_000 })));
  await deny('customer creates a BAC order with a closed hold', set(ref(c2, `orders/${BAC1}`), bacOrder({ paymentHold: 'bac_closed' })));
  await deny('customer creates a cash order on hold', set(ref(c2, `orders/${BAC1}`), bacOrder({ metodoPago: 'EFECTIVO' })));
  await deny('customer queues SICAR with a BAC order', update(ref(c2), {
    [`orders/${BAC1}`]: bacOrder(),
    [`sicarQuoteQueue/${BAC1}`]: queueEntry(BAC1),
  }));
  await allow('customer creates a BAC order on hold', set(ref(c2, `orders/${BAC1}`), bacOrder()));
  await deny('customer queues SICAR for a held order later', set(ref(c2, `sicarQuoteQueue/${BAC1}`), queueEntry(BAC1)));
  await deny('customer lifts the hold', update(ref(c2, `orders/${BAC1}`), { paymentHold: null }));
  await deny('customer cancels and lifts the hold', update(ref(c2, `orders/${BAC1}`), { estado: 'Cancelado', paymentHold: null }));
  await deny('customer cancels and moves the hold time', update(ref(c2, `orders/${BAC1}`), { estado: 'Cancelado', paymentHoldSince: Date.now() + 3_600_000 }));
  await deny('customer cancels and changes the payment method', update(ref(c2, `orders/${BAC1}`), { estado: 'Cancelado', metodoPago: 'EFECTIVO' }));
  await allow('customer cancels a held order', update(ref(c2, `orders/${BAC1}`), { estado: 'Cancelado', canceladoOrigen: 'cliente' }));
  const CASH1 = `${day}-GR-052`;
  await allow('customer creates a cash order and queues SICAR', update(ref(c2), {
    [`orders/${CASH1}`]: bacOrder({ metodoPago: 'EFECTIVO', paymentHold: null, paymentHoldSince: null }),
    [`sicarQuoteQueue/${CASH1}`]: queueEntry(CASH1),
  }));

  // Poket: only the server writes poketPayment. A customer can neither create
  // an order that already looks paid nor touch the payment when cancelling:
  // "Pagado" and the server's own reconciliation both read these fields.
  const POKET1 = `${day}-GR-061`;
  const POKET2 = `${day}-GR-062`;
  const storeCancel = {
    estado: 'Cancelado', canceladoPor: 'Cliente tienda virtual', canceladoOrigen: 'cliente',
    canceladoDetalle: 'Anulado por cliente desde la tienda virtual', timestampCancelado: new Date().toISOString(),
    timestampCanceladoMs: Date.now(), timestampFinalizado: Date.now(), timestamp: Date.now(),
  };
  const linkOrder = (extra = {}) => bacOrder({ metodoPago: 'LINK DE PAGO', paymentHold: null, paymentHoldSince: null, ...extra });
  await deny('customer creates an order marked paid by Poket', set(ref(c2, `orders/${POKET1}`), linkOrder({ poketPayment: { paid: true } })));
  await deny('customer creates an order with an authorized Poket status', set(ref(c2, `orders/${POKET1}`), linkOrder({ poketPayment: { status: 'Authorized' } })));
  await deny('customer creates an order pointing at another paylink', set(ref(c2, `orders/${POKET1}`), linkOrder({ poketPayment: { paylinkId: 'paid-link-of-someone-else' } })));
  await deny('customer creates an order with any other Poket field', set(ref(c2, `orders/${POKET1}`), linkOrder({ poketPayment: { note: 'x' } })));
  await allow('customer creates an order without Poket fields', set(ref(c2, `orders/${POKET1}`), linkOrder()));
  // Every field poket-paylink and poket-webhook write, so erasing any of them is checked.
  const serverPoketPayment = {
    provider: 'Poket', paylinkId: 'pl-own', externalLinkId: 'ext-own', permanentLink: 'https://poket.example/pl-own',
    amount: 500, currency: 'NIO', status: 'InProgress', paid: false, expiresAt: '2026-12-03T20:00:00.000Z',
    createdAt: '2026-12-03T19:00:00.000Z', updatedAt: '2026-12-03T19:05:00.000Z', providerStatus: 'Pending',
    reconciledAt: '2026-12-03T19:04:00.000Z', paidAt: '', lastEventType: 'paylink.startpayment', tryId: 't1',
    receivedAmount: 0, expectedAmount: 500, receivedCurrency: '', reference: '', authorizationCode: '',
    cardLast4: '', cardBrand: '', errorCode: '', errorReason: '',
  };
  await ownerPut(`orders/${POKET2}`, {
    storeBranchId: 'granada', estado: 'Pendiente', canal: 'tienda_virtual', cliente: 'Cliente dos', storeUserKey: 'c2', metodoPago: 'LINK DE PAGO',
    repartidorCodigo: 'E-001', poketPayment: serverPoketPayment,
  });
  await deny('customer cancels and marks the order paid', update(ref(c2, `orders/${POKET2}`), { ...storeCancel, 'poketPayment/paid': true }));
  await deny('customer cancels and sets an authorized status', update(ref(c2, `orders/${POKET2}`), { ...storeCancel, 'poketPayment/status': 'Authorized' }));
  await deny('customer cancels and swaps the paylink', update(ref(c2, `orders/${POKET2}`), { ...storeCancel, 'poketPayment/paylinkId': 'paid-link-of-someone-else' }));
  await deny('customer cancels and adds a Poket field', update(ref(c2, `orders/${POKET2}`), { ...storeCancel, 'poketPayment/note': 'x' }));
  for (const field of Object.keys(serverPoketPayment)) {
    await deny(`customer cancels and erases poketPayment/${field}`, update(ref(c2, `orders/${POKET2}`), { ...storeCancel, [`poketPayment/${field}`]: null }));
  }
  await deny('customer cancels and erases the Poket payment', update(ref(c2, `orders/${POKET2}`), { ...storeCancel, poketPayment: null }));
  await deny('customer cancels and replaces the Poket payment', update(ref(c2, `orders/${POKET2}`), {
    ...storeCancel,
    poketPayment: { provider: 'Poket', paylinkId: 'pl-own', status: 'Authorized', paid: true },
  }));
  await deny('customer cancels and adds a Poket payment', update(ref(c2, `orders/${POKET1}`), { ...storeCancel, poketPayment: { paid: true } }));
  await deny('customer writes Poket fields directly', set(ref(c2, `orders/${POKET2}/poketPayment/paid`), true));
  await allow('customer cancels a Poket order the way the store does', update(ref(c2, `orders/${POKET2}`), storeCancel));
  await allow('customer cancels an order without Poket the way the store does', update(ref(c2, `orders/${POKET1}`), storeCancel));
  // Staff who can edit the order still cannot touch the payment: only admins and the server.
  for (const [role, db] of [['operator', op], ['kitchen', kit], ['driver', drv], ['service', svc]]) {
    await deny(`${role} marks a Poket order paid`, update(ref(db, `orders/${POKET2}`), { 'poketPayment/paid': true }));
    await deny(`${role} swaps the paylink`, update(ref(db, `orders/${POKET2}/poketPayment`), { paylinkId: 'paid-link-of-someone-else' }));
    await deny(`${role} erases one Poket field`, update(ref(db, `orders/${POKET2}`), { 'poketPayment/status': null }));
    await deny(`${role} erases the Poket payment`, update(ref(db, `orders/${POKET2}`), { poketPayment: null }));
    await deny(`${role} removes the Poket payment`, remove(ref(db, `orders/${POKET2}/poketPayment`)));
    await deny(`${role} creates a Poket payment`, update(ref(db, GR), { poketPayment: { paid: true } }));
  }
  await allow('operator updates a Poket order without touching the payment', update(ref(op, `orders/${POKET2}`), { estado: 'En preparación' }));
  await allow('Granada admin writes the Poket payment', update(ref(bgr, `orders/${POKET2}/poketPayment`), { status: 'Authorized' }));
  await allow('admin writes the Poket payment', update(ref(admin, `orders/${POKET2}/poketPayment`), { status: 'Authorized', paid: true }));
  const afterPoket = (await get(ref(admin, `orders/${POKET2}`))).val();
  assert.equal(afterPoket.estado, 'En preparación');
  assert.equal(afterPoket.poketPayment.paid, true);
  const poketRule = JSON.parse(await readFile('firebase.database.rules.json', 'utf8')).rules.orders.$orderId.poketPayment?.['.validate'] || '';
  assert.deepEqual(
    [...poketRule.matchAll(/newData\.child\('([^']+)'\)/g)].map((match) => match[1]).sort(),
    Object.keys(serverPoketPayment).sort(),
    'the rule lists exactly the fields the server writes'
  );

  // Order counters: each role only advances the numbering it uses.
  await allow('operator starts the Granada counter', set(ref(op, `orderCounters/${day}`), 1));
  await allow('operator advances the Ruta counter', set(ref(op, 'orderCounters/rutaSanMartin'), 1));
  await deny('operator advances the Masaya counter', set(ref(op, `orderCounters/${day}-masaya`), 1));
  await deny('kitchen advances the Masaya counter', set(ref(kit, `orderCounters/${day}-masaya`), 1));
  await allow('Masaya admin starts the Masaya counter', set(ref(bmy, `orderCounters/${day}-masaya`), 1));
  await deny('Masaya admin advances the Granada counter', set(ref(bmy, `orderCounters/${day}`), 2));
  await deny('Masaya admin advances the Nindirí counter', set(ref(bmy, `orderCounters/${day}-nindiri`), 1));
  await allow('Granada admin advances the Granada counter', set(ref(bgr, `orderCounters/${day}`), 2));
  await allow('customer starts the Nindirí counter', set(ref(c1, `orderCounters/${day}-nindiri`), 1));
  await deny('customer creates an unrelated counter key', set(ref(c1, 'orderCounters/anything'), 1));
  await deny('customer skips numbers', set(ref(c1, `orderCounters/${day}`), 9));
  await allow('admin advances any counter', set(ref(admin, `orderCounters/${day}-masaya`), 2));

  // Clients: customers create or update their own record only.
  await deny('customer overwrites another customer', set(ref(c2, 'clients/cl1'), { nombre: 'X', codigo: 'X', direccion: 'X', storeUserKey: 'c2' }));
  await deny('customer claims another customer by update', update(ref(c2, 'clients/cl1'), { storeUserKey: 'c2', nombre: 'X' }));
  await deny('customer claims an operator-created client', update(ref(c2, 'clients/cl2'), { storeUserKey: 'c2' }));
  await allow('customer updates their own record', update(ref(c1, 'clients/cl1'), { nombre: 'Uno actualizado', storeUserKey: 'c1' }));
  await allow('customer creates their own record', set(ref(c2, 'clients/cl3'), { nombre: 'Tres', codigo: 'C3', direccion: 'Calle 3', storeUserKey: 'c2', origen: 'tienda_virtual' }));
  await allow('operator creates a client', set(ref(op, 'clients/cl4'), { nombre: 'Cuatro', codigo: 'C4', direccion: 'Calle 4', createdByRole: 'operator' }));
  await allow('admin edits any client', update(ref(admin, 'clients/cl2'), { nombre: 'Dos editado' }));
  await deny('customer overwrites another directory entry', set(ref(c2, 'clientDirectory/cl1'), { nombre: 'X', codigo: 'X', direccion: 'X', storeUserKey: 'c2', createdByRole: 'client' }));
  await allow('customer updates their own directory entry', set(ref(c1, 'clientDirectory/cl1'), { nombre: 'Uno', codigo: 'C1', direccion: 'Calle 1', storeUserKey: 'c1', createdByRole: 'client' }));
  await allow('customer creates their own directory entry', set(ref(c2, 'clientDirectory/cl3'), { nombre: 'Tres', codigo: 'C3', direccion: 'Calle 3', storeUserKey: 'c2', createdByRole: 'client' }));

  // Campaigns: customers keep only the welcome-coupon flow.
  await deny('customer reads every campaign', get(ref(c1, 'storeCampaigns')));
  await allow('customer reads the welcome campaign', get(ref(c1, 'storeCampaigns/welcomeCoupon200')));
  await deny('customer creates another campaign', set(ref(c2, 'storeCampaigns/fake'), { amount: 5000 }));
  await deny('customer deletes the welcome campaign', remove(ref(c2, 'storeCampaigns/welcomeCoupon200')));
  await deny('customer resets every campaign', set(ref(c2, 'storeCampaigns'), null));
  await allow('customer claims a welcome slot', update(ref(c2, 'storeCampaigns/welcomeCoupon200'), {
    assignedCount: 2,
    updatedAt: 2,
    'assignments/c2': { slotNumber: 2, assignedAt: 2 },
  }));
  await deny('customer changes the coupon amount', update(ref(c1, 'storeCampaigns/welcomeCoupon200'), { amount: 5000, updatedAt: 3 }));
  await allow('service reads every campaign', get(ref(svc, 'storeCampaigns')));
  await allow('admin creates a campaign', set(ref(admin, 'storeCampaigns/other'), { active: false }));

  // Catalog meta: branch admins only stamp the update time.
  await allow('branch admin stamps the catalog update', update(ref(bmy, 'storeCatalogMeta'), { updatedAt: Date.now(), updatedAtIso: new Date().toISOString() }));
  await deny('branch admin changes another meta field', update(ref(bmy, 'storeCatalogMeta'), { version: 4 }));
  await deny('branch admin replaces the meta node', set(ref(bmy, 'storeCatalogMeta'), { updatedAt: Date.now() }));
  await deny('branch admin stamps a far-future time', update(ref(bmy, 'storeCatalogMeta'), { updatedAt: Date.now() + 86_400_000 }));
  await deny('operator stamps the catalog update', update(ref(op, 'storeCatalogMeta'), { updatedAt: Date.now() }));
  await allow('admin changes any meta field', update(ref(admin, 'storeCatalogMeta'), { version: 4 }));

  // Legacy Ruta manual: kitchen only updates existing entries.
  await allow('kitchen updates a Ruta manual entry', update(ref(kit, 'rutaOrders/r1'), { estado: 'Preparado' }));
  await deny('kitchen creates a Ruta manual entry', set(ref(kit, 'rutaOrders/r2'), { fecha: day, estado: 'Pendiente' }));
  await deny('kitchen deletes a Ruta manual entry', remove(ref(kit, 'rutaOrders/r1')));
  await deny('kitchen wipes Ruta manual', set(ref(kit, 'rutaOrders'), null));
  await allow('admin deletes a Ruta manual entry', remove(ref(admin, 'rutaOrders/r1')));

  // Storage: only the staffRole claim set by the server grants uploads.
  const png = 'data:image/png;base64,iVBORw0KGRgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const text = 'data:text/plain;base64,aG9sYQ==';
  const anonymous = storage(null);
  const lookalike = storage({ sub: 'evil', user_id: 'evil', email: 'evil@admin.auth.sanmartinsr.local' });
  const operatorClaim = storage({ sub: 'op', user_id: 'op', staffRole: 'operator' });
  const adminClaim = storage({ sub: 'admin1', user_id: 'admin1', staffRole: 'admin' });
  await deny('anonymous uploads a catalog photo', uploadString(storageRef(anonymous, 'store/catalog/X/a.png'), png, 'data_url'));
  await deny('look-alike staff email uploads a catalog photo', uploadString(storageRef(lookalike, 'store/catalog/X/a.png'), png, 'data_url'));
  await deny('look-alike staff email uploads a promotion photo', uploadString(storageRef(lookalike, 'store/promotions/X/a.png'), png, 'data_url'));
  await deny('operator claim uploads a catalog photo', uploadString(storageRef(operatorClaim, 'store/catalog/X/a.png'), png, 'data_url'));
  await allow('admin claim uploads a catalog photo', uploadString(storageRef(adminClaim, 'store/catalog/X/a.png'), png, 'data_url'));
  await allow('admin claim uploads a promotion photo', uploadString(storageRef(adminClaim, 'store/promotions/X/a.png'), png, 'data_url'));
  await deny('admin claim uploads a non-image file', uploadString(storageRef(adminClaim, 'store/catalog/X/a.txt'), text, 'data_url'));
  await deny('anything outside the store folders', uploadString(storageRef(adminClaim, 'other/a.png'), png, 'data_url'));
  await allow('anyone reads a published catalog photo', getBytes(storageRef(anonymous, 'store/catalog/X/a.png')));

  console.log(`OK security rules: ${checks} checks`);
} finally {
  await Promise.all(apps.map((app) => deleteApp(app)));
}
