/*
 * SIMULATED data for the Miembro Gold design preview. Nothing here comes from
 * Firebase or SICAR. Prize names and point values mirror the existing seed
 * (buildDefaultStoreRewardsSeed in src/services/storeRewards.js); balances,
 * invoices and movements are invented for the preview only.
 *
 * The preview is set on Tuesday 18 May 2027, after the pilot starts
 * (Granada, Caja 3, 1 January 2027), so expiry and returns can be shown.
 */

// Owner decisions of 4 December 2026 (docs/gold-sicar-qr-plan.md, 13b).
export const GOLD_SETTINGS = {
  programName: 'Miembro Gold',
  amountPerPoint: 10,
  pointsPerAmount: 1,
  formulaVersion: 'v2',
  formulaBase: 'Subtotal después de descuentos, sin IVA, servicios ni envío',
  qrValidity: '24 horas',
  pilot: 'Granada · Caja 3 · desde el 1 de enero de 2027',
  expiry: { monthsWithoutEarning: 3, pointsPerMonth: 100, noticeDays: 7 },
};

export const formulaLabel = `C$${GOLD_SETTINGS.amountPerPoint} = ${GOLD_SETTINGS.pointsPerAmount} punto · fórmula ${GOLD_SETTINGS.formulaVersion}`;

const PERSON = { name: 'María José Pérez', firstName: 'María José', code: 'TV-0001M-K3PX' };

export const MEMBERS = {
  normal: {
    ...PERSON,
    pointsBalance: 1240,
    reserved: { points: 400, orderNumber: 'GR-131', rewardName: 'Paquete Torta Casera, 2 unidades' },
    pending: [
      { id: 'p1', label: 'Factura 48230 · Granada, Caja 3', points: 31, reason: 'A tu nombre, sin reclamar. El QR vale hasta mañana 09:15.' },
      { id: 'p2', label: 'Factura 48232 · Granada, Caja 3', points: 58, reason: 'En revisión: coincide con tu pedido en línea GR-131 de hoy.' },
    ],
  },
  negative: {
    ...PERSON,
    pointsBalance: -85,
    reserved: null,
    pending: [],
    negativeReason: 'Se devolvió parte de una compra cuyos puntos ya habías canjeado.',
  },
  expiring: {
    ...PERSON,
    pointsBalance: 560,
    reserved: null,
    pending: [],
    expiry: { date: '25 de mayo', points: 100, lastEarned: '25 de febrero' },
  },
};

export const MEMBER = MEMBERS.normal;

// Same names, types and points as the existing seed.
export const REWARDS = [
  { id: 'torta_casera', name: 'Paquete Torta Casera, 2 unidades', pointsRequired: 400, type: 'Producto' },
  { id: 'torta_sabor', name: 'Torta Sabor Jalapeño o Torta Sabor Chimichurri', pointsRequired: 750, type: 'Elegí tu sabor' },
  { id: 'new_york', name: '1 New York Steak 12 oz gratis', pointsRequired: 1000, type: 'Producto' },
  { id: 't_bone', name: '1 T-Bone 18 oz gratis', pointsRequired: 1500, type: 'Producto' },
  { id: 'rib_eye', name: '1 Rib Eye Steak 12 oz gratis', pointsRequired: 1750, type: 'Producto' },
  { id: 'combo_premium', name: 'Combo Premium San Martín', pointsRequired: 2500, type: 'Combo' },
];

const FORMULA = ['Fórmula', formulaLabel];

// Balance check, oldest first: 1,279 +35 −35 +210 −100 +86 −400 +53 −12 +124 = 1,240.
export const MOVEMENTS = [
  {
    id: 'm1',
    month: 'Mayo 2027',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Factura 48213 · Granada · Caja 3',
    date: '17 may, 10:44',
    points: 124,
    detail: [
      ['Factura', '48213'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Fecha de compra', '17 may 2027, 10:42'],
      ['Subtotal elegible', 'C$1,240.00'],
      FORMULA,
      ['Puntos', '+124'],
      ['Saldo después', '1,240 puntos'],
    ],
  },
  {
    id: 'm2',
    month: 'Mayo 2027',
    kind: 'return',
    title: 'Ajuste por devolución',
    subtitle: 'Factura 48190 · devolución parcial',
    date: '14 may, 16:05',
    points: -12,
    detail: [
      ['Factura', '48190'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Devolución', 'Documento 1187, parcial'],
      ['Subtotal elegible', 'C$530.00 → C$410.00'],
      FORMULA,
      ['Puntos de la factura', '53 → 41'],
      ['Puntos', '−12'],
      ['Movimiento original', '+53 del 14 may, se conserva'],
      ['Saldo después', '1,116 puntos'],
    ],
  },
  {
    id: 'm3',
    month: 'Mayo 2027',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Factura 48190 · Granada · Caja 3',
    date: '14 may, 11:20',
    points: 53,
    detail: [
      ['Factura', '48190'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Fecha de compra', '14 may 2027, 11:18'],
      ['Subtotal elegible', 'C$530.00'],
      FORMULA,
      ['Puntos', '+53'],
      ['Saldo después', '1,128 puntos'],
    ],
  },
  {
    id: 'm4',
    month: 'Mayo 2027',
    kind: 'redeemed',
    title: 'Premio canjeado',
    subtitle: 'Paquete Torta Casera, 2 unidades',
    date: '10 may, 09:10',
    points: -400,
    detail: [
      ['Premio', 'Paquete Torta Casera, 2 unidades'],
      ['Pedido', 'GR-118'],
      ['Estado', 'Entregado'],
      ['Puntos', '−400'],
      ['Saldo después', '1,075 puntos'],
    ],
  },
  {
    id: 'm5',
    month: 'Mayo 2027',
    kind: 'online',
    title: 'Pedido online',
    subtitle: 'Pedido GR-112 · factura 48102',
    date: '3 may, 15:20',
    points: 86,
    detail: [
      ['Pedido', 'GR-112'],
      ['Factura', '48102, sin QR: el pedido ya sumó'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Subtotal elegible', 'C$865.00, sin envío'],
      FORMULA,
      ['Puntos', '+86'],
      ['Saldo después', '1,475 puntos'],
    ],
  },
  {
    id: 'm6',
    month: 'Abril 2027',
    kind: 'expiry',
    title: 'Vencimiento',
    subtitle: '3 meses sin sumar puntos',
    date: '15 abr, 02:00',
    points: -100,
    detail: [
      ['Motivo', '3 meses sin sumar puntos'],
      ['Última vez que sumaste', '15 ene 2027'],
      ['Regla', '100 puntos por cada mes sin sumar, nunca por debajo de 0'],
      ['Aviso', '8 abr 2027, una semana antes'],
      ['Puntos reservados', 'No se tocan'],
      ['Puntos', '−100'],
      ['Saldo después', '1,389 puntos'],
    ],
  },
  {
    id: 'm7',
    month: 'Enero 2027',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Factura 47910 · Granada · Caja 3',
    date: '15 ene, 17:05',
    points: 210,
    detail: [
      ['Factura', '47910'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Fecha de compra', '15 ene 2027, 17:03'],
      ['Subtotal elegible', 'C$2,105.50'],
      FORMULA,
      ['Puntos', '+210'],
      ['Saldo después', '1,489 puntos'],
    ],
  },
  {
    id: 'm8',
    month: 'Enero 2027',
    kind: 'voided',
    title: 'Anulación',
    subtitle: 'Factura 47790 · Granada · Caja 3',
    date: '10 ene, 18:30',
    points: -35,
    detail: [
      ['Factura', '47790, anulada en caja'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Subtotal elegible', 'C$356.00'],
      FORMULA,
      ['Puntos', '−35'],
      ['Movimiento original', '+35 del 10 ene, se conserva'],
      ['Saldo después', '1,279 puntos'],
    ],
  },
  {
    id: 'm9',
    month: 'Enero 2027',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Factura 47790 · Granada · Caja 3',
    date: '10 ene, 11:02',
    points: 35,
    detail: [
      ['Factura', '47790'],
      ['Sucursal y caja', 'Granada · Caja 3'],
      ['Fecha de compra', '10 ene 2027, 11:00'],
      ['Subtotal elegible', 'C$356.00'],
      FORMULA,
      ['Puntos', '+35'],
      ['Saldo después', '1,314 puntos'],
    ],
  },
];

// One invoice as the cashier display and the claim page see it: no customer
// name, phone, e-mail or balance.
export const INVOICE = {
  branch: 'Granada',
  caja: '3',
  ref: '48236',
  date: '18 may 2027, 10:47',
  eligibleAmount: 'C$1,186.50',
  points: 118,
  bearer: true,
  validUntil: 'mañana 10:47',
};

/*
 * Tickets of Granada · Caja 3. Status: available, claimed, expired, online
 * (the invoice of an online order: no QR) and review. `minute` is minutes
 * after midnight, to filter by the last reading. `recovered` marks invoices
 * read after a reconnection: they are listed, never shown on their own.
 */
export const DISPLAY_TICKETS = {
  today: [
    { ref: '48236', time: '10:47', minute: 647, amount: 'C$1,186.50', points: 118, status: 'available', validUntil: 'mañana 10:47' },
    { ref: '48235', time: '10:46', minute: 646, amount: 'C$356.00', points: 35, status: 'available', validUntil: 'mañana 10:46' },
    { ref: '48234', time: '10:45', minute: 645, amount: 'C$98.00', points: 9, status: 'available', validUntil: 'mañana 10:45' },
    { ref: '48233', time: '10:41', minute: 641, amount: 'C$865.00', points: 86, status: 'online', order: 'GR-131' },
    { ref: '48232', time: '10:31', minute: 631, amount: 'C$580.00', points: 58, status: 'review' },
    { ref: '48231', time: '10:12', minute: 612, amount: 'C$742.00', points: 74, status: 'claimed' },
    { ref: '48230', time: '09:15', minute: 555, amount: 'C$312.00', points: 31, status: 'available', validUntil: 'mañana 09:15' },
    { ref: '48229', time: '08:58', minute: 538, amount: 'C$1,310.00', points: 131, status: 'claimed' },
    { ref: '48228', time: '08:31', minute: 511, amount: 'C$215.00', points: 21, status: 'available', validUntil: 'mañana 08:31', recovered: true },
    { ref: '48227', time: '08:20', minute: 500, amount: 'C$1,020.00', points: 102, status: 'available', validUntil: 'mañana 08:20', recovered: true },
    { ref: '48226', time: '08:06', minute: 486, amount: 'C$410.00', points: 41, status: 'claimed', recovered: true },
  ],
  yesterday: [
    { ref: '48219', time: '17:52', amount: 'C$410.00', points: 41, status: 'available', validUntil: 'hoy 17:52' },
    { ref: '48218', time: '16:20', amount: 'C$1,020.00', points: 102, status: 'claimed' },
    { ref: '48217', time: '14:33', amount: 'C$640.00', points: 64, status: 'online', order: 'GR-127' },
    { ref: '48216', time: '12:05', amount: 'C$2,105.50', points: 210, status: 'available', validUntil: 'hoy 12:05' },
    { ref: '48215', time: '11:10', amount: 'C$98.00', points: 9, status: 'available', validUntil: 'hoy 11:10' },
    { ref: '48213', time: '10:42', amount: 'C$1,240.00', points: 124, status: 'claimed' },
    { ref: '48212', time: '10:05', amount: 'C$215.00', points: 21, status: 'expired' },
    { ref: '48211', time: '09:31', amount: 'C$742.00', points: 74, status: 'expired' },
    { ref: '48210', time: '08:12', amount: 'C$1,310.00', points: 131, status: 'expired' },
  ],
};

// Invoices the preview's "Simular factura nueva" adds, in order.
export const DISPLAY_NEW_TICKETS = [
  { ref: '48237', time: '10:52', minute: 652, amount: 'C$540.00', points: 54, status: 'available', validUntil: 'mañana 10:52' },
  { ref: '48238', time: '10:54', minute: 654, amount: 'C$1,045.00', points: 104, status: 'available', validUntil: 'mañana 10:54' },
  { ref: '48239', time: '10:55', minute: 655, amount: 'C$228.00', points: 22, status: 'available', validUntil: 'mañana 10:55' },
];

/*
 * Delivery Manager rows. origin: store or online. sicar: the customer written
 * on the SICAR sale after a claim of a Público en general invoice:
 * updated, pending or blocked (not allowed); empty when nothing is written.
 */
export const ADMIN_INVOICES = [
  { id: 'gr3_48236', ref: '48236', branch: 'Granada', caja: '3', time: '10:47', amount: 1186.5, points: 118, state: 'showing', origin: 'store', customer: 'Público en general', sicar: '' },
  { id: 'gr3_48235', ref: '48235', branch: 'Granada', caja: '3', time: '10:46', amount: 356, points: 35, state: 'available', origin: 'store', customer: 'Público en general', sicar: '' },
  { id: 'gr3_48233', ref: '48233', branch: 'Granada', caja: '3', time: '10:41', amount: 865, points: 86, state: 'online', origin: 'online', customer: 'TV-0001M-K3PX', sicar: '', note: 'Pedido en línea GR-131: sumó con el pedido' },
  { id: 'gr3_48232', ref: '48232', branch: 'Granada', caja: '3', time: '10:31', amount: 580, points: 58, state: 'review', origin: 'store', customer: 'TV-0001M-K3PX', sicar: '', note: 'Mismo cliente que el pedido en línea GR-131' },
  { id: 'gr3_48231', ref: '48231', branch: 'Granada', caja: '3', time: '10:12', amount: 742, points: 74, state: 'claimed', origin: 'store', customer: 'TV-0412R-8QWE', sicar: 'updated' },
  { id: 'gr3_48230', ref: '48230', branch: 'Granada', caja: '3', time: '09:15', amount: 312, points: 31, state: 'available', origin: 'store', customer: 'TV-0001M-K3PX', sicar: '' },
  { id: 'gr3_48229', ref: '48229', branch: 'Granada', caja: '3', time: '08:58', amount: 1310, points: 131, state: 'claimed', origin: 'store', customer: 'TV-7781C-P2LD', sicar: 'pending', note: 'SICAR sin conexión: se escribe al volver' },
  { id: 'gr3_48228', ref: '48228', branch: 'Granada', caja: '3', time: '08:31', amount: 215, points: 21, state: 'available', origin: 'store', customer: 'Público en general', sicar: '', note: 'Leída al reconectar: no se mostró sola, está en la lista de la caja' },
  { id: 'gr3_48226', ref: '48226', branch: 'Granada', caja: '3', time: '08:06', amount: 410, points: 41, state: 'claimed', origin: 'store', customer: 'TV-3390A-M7TZ', sicar: 'blocked', note: 'La venta ya tenía otro cliente: no se cambia' },
  { id: 'gr3_48212', ref: '48212', branch: 'Granada', caja: '3', time: 'Ayer 10:05', amount: 215, points: 21, state: 'expired', origin: 'store', customer: 'Público en general', sicar: '' },
  { id: 'gr3_48209', ref: '48209', branch: 'Granada', caja: '3', time: 'Ayer 08:02', amount: 530, points: 53, state: 'voided', origin: 'store', customer: 'Público en general', sicar: '' },
];

export const ADMIN_DISPLAYS = [
  { id: 'gr-caja-3', label: 'Granada · Caja 3', state: 'on', lastSync: 'hace 4 s', today: 11, pilot: true },
  { id: 'gr-caja-1', label: 'Granada · Caja 1', state: 'idle', lastSync: 'Sin activar', today: 0 },
  { id: 'my-caja-1', label: 'Masaya · Caja 1', state: 'idle', lastSync: 'Sin activar', today: 0 },
];

export const ADMIN_METRICS = {
  claimedInvoices: 41,
  inStorePoints: 3120,
  onlinePoints: 1885,
  available: 6,
  review: 1,
  expired: 3,
  negativeAccounts: 3,
  negativePoints: 215,
  expiryRun: { date: '18 may, 02:00', accounts: 2, points: 200, notices: 5 },
};
