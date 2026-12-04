/*
 * SIMULATED data for the Miembro Gold design preview. Nothing here comes from
 * Firebase or SICAR. Prize names and point values mirror the existing seed
 * (buildDefaultStoreRewardsSeed in src/services/storeRewards.js); balances,
 * invoices and movements are invented for the preview only.
 */

// Reads like storeRewardSettings. The equivalence is whatever the admin saved;
// the preview uses the default values of DEFAULT_STORE_REWARD_SETTINGS.
export const GOLD_SETTINGS = {
  programName: 'Miembro Gold',
  amountPerPoint: 10,
  pointsPerAmount: 1,
  formulaVersion: '2026-09',
};

export const MEMBER = {
  name: 'María José Pérez',
  firstName: 'María José',
  code: 'TV-0001M-K3PX',
  pointsBalance: 1240,
  reserved: { points: 400, orderNumber: 'GR-046', rewardName: 'Paquete Torta Casera, 2 unidades' },
  pending: [{ id: 'p1', label: 'Compra en tienda · Granada, Caja 2', points: 58, reason: 'En revisión: coincide con un pedido en línea del mismo día' }],
};

// Same names, types and points as the existing seed.
export const REWARDS = [
  { id: 'torta_casera', name: 'Paquete Torta Casera, 2 unidades', pointsRequired: 400, type: 'Producto' },
  { id: 'torta_sabor', name: 'Torta Sabor Jalapeño o Torta Sabor Chimichurri', pointsRequired: 750, type: 'Elegí tu sabor' },
  { id: 'new_york', name: '1 New York Steak 12 oz gratis', pointsRequired: 1000, type: 'Producto' },
  { id: 't_bone', name: '1 T-Bone 18 oz gratis', pointsRequired: 1500, type: 'Producto' },
  { id: 'rib_eye', name: '1 Rib Eye Steak 12 oz gratis', pointsRequired: 1750, type: 'Producto' },
  { id: 'combo_premium', name: 'Combo Premium San Martín', pointsRequired: 2500, type: 'Combo' },
];

export const MOVEMENTS = [
  {
    id: 'm1',
    month: 'Diciembre 2026',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Granada · Caja 1',
    date: '4 dic, 10:44',
    points: 124,
    detail: [
      ['Origen', 'Compra en tienda'],
      ['Sucursal', 'Granada'],
      ['Caja', '1'],
      ['Factura', '48213'],
      ['Fecha de compra', '4 dic 2026, 10:42'],
      ['Acreditado', '4 dic 2026, 10:44'],
      ['Monto elegible', 'C$1,240.00'],
      ['Equivalencia', 'C$10 = 1 punto (versión 2026-09)'],
      ['Saldo después', '1,240 puntos'],
    ],
  },
  {
    id: 'm2',
    month: 'Diciembre 2026',
    kind: 'online',
    title: 'Pedido en línea GR-031',
    subtitle: 'Acreditado al enviar el pedido',
    date: '1 dic, 15:20',
    points: 86,
    detail: [
      ['Origen', 'Pedido en línea'],
      ['Pedido', 'GR-031'],
      ['Monto elegible', 'C$865.00, sin envío'],
      ['Equivalencia', 'C$10 = 1 punto (versión 2026-09)'],
      ['Saldo después', '1,116 puntos'],
    ],
  },
  {
    id: 'm3',
    month: 'Noviembre 2026',
    kind: 'redeemed',
    title: 'Canje',
    subtitle: 'Paquete Torta Casera, 2 unidades',
    date: '28 nov, 09:10',
    points: -400,
    detail: [
      ['Origen', 'Canje en pedido GR-019'],
      ['Premio', 'Paquete Torta Casera, 2 unidades'],
      ['Estado', 'Entregado'],
      ['Saldo después', '1,030 puntos'],
    ],
  },
  {
    id: 'm4',
    month: 'Noviembre 2026',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Masaya · Caja 2',
    date: '20 nov, 17:05',
    points: 210,
    detail: [
      ['Origen', 'Compra en tienda'],
      ['Sucursal', 'Masaya'],
      ['Caja', '2'],
      ['Factura', '31877'],
      ['Monto elegible', 'C$2,105.50'],
      ['Equivalencia', 'C$10 = 1 punto (versión 2026-09)'],
      ['Saldo después', '1,430 puntos'],
    ],
  },
  {
    id: 'm5',
    month: 'Noviembre 2026',
    kind: 'reversed',
    title: 'Ajuste por anulación',
    subtitle: 'Factura 47790 · Granada · Caja 1',
    date: '12 nov, 18:30',
    points: -35,
    detail: [
      ['Origen', 'La factura se anuló en caja'],
      ['Movimiento original', '+35 puntos, 12 nov 11:02 (se conserva)'],
      ['Saldo después', '1,220 puntos'],
    ],
  },
  {
    id: 'm6',
    month: 'Noviembre 2026',
    kind: 'store',
    title: 'Compra en tienda',
    subtitle: 'Granada · Caja 1',
    date: '12 nov, 11:02',
    points: 35,
    detail: [
      ['Origen', 'Compra en tienda'],
      ['Sucursal', 'Granada'],
      ['Caja', '1'],
      ['Factura', '47790'],
      ['Monto elegible', 'C$356.00'],
      ['Saldo después', '1,255 puntos'],
    ],
  },
];

// One invoice as the cashier display and the claim page see it: no customer
// name, phone, e-mail or balance.
export const INVOICE = {
  branch: 'Granada',
  caja: '1',
  ref: '48213',
  date: '4 dic 2026, 10:42',
  eligibleAmount: 'C$1,240.00',
  points: 124,
  bearer: true,
  validUntil: '12:42',
};

export const DISPLAY_QUEUE = [
  { ref: '48213', amount: 'C$1,240.00', points: 124 },
  { ref: '48214', amount: 'C$356.00', points: 35 },
  { ref: '48215', amount: 'C$98.00', points: 9 },
];

export const ADMIN_INVOICES = [
  { id: 'gr1_48215', ref: '48215', branch: 'Granada', caja: '1', time: '10:47', amount: 98, points: 9, state: 'showing', customer: 'Público en general' },
  { id: 'gr1_48214', ref: '48214', branch: 'Granada', caja: '1', time: '10:45', amount: 356, points: 35, state: 'queued', customer: 'Público en general' },
  { id: 'gr1_48213', ref: '48213', branch: 'Granada', caja: '1', time: '10:42', amount: 1240, points: 124, state: 'claimed', customer: 'TV-0001M-K3PX' },
  { id: 'gr2_22051', ref: '22051', branch: 'Granada', caja: '2', time: '10:31', amount: 580, points: 58, state: 'review', customer: 'TV-0001M-K3PX', note: 'Mismo cliente que el pedido en línea GR-046' },
  { id: 'gr1_48207', ref: '48207', branch: 'Granada', caja: '1', time: '09:58', amount: 742, points: 74, state: 'expired', customer: 'Público en general' },
  { id: 'gr1_48201', ref: '48201', branch: 'Granada', caja: '1', time: '09:31', amount: 215, points: 21, state: 'voided', customer: 'Público en general' },
  { id: 'gr1_48188', ref: '48188', branch: 'Granada', caja: '1', time: '08:12', amount: 1310, points: 131, state: 'missed', customer: 'Público en general', note: 'Detectada al reconectar, fuera de la ventana de 30 min' },
];

export const ADMIN_DISPLAYS = [
  { id: 'gr-caja-1', label: 'Granada · Caja 1', state: 'on', lastSync: 'hace 4 s', queue: 2 },
  { id: 'gr-caja-2', label: 'Granada · Caja 2', state: 'on', lastSync: 'hace 6 s', queue: 0 },
  { id: 'my-caja-1', label: 'Masaya · Caja 1', state: 'off', lastSync: 'Sin conexión desde 10:12', queue: 0 },
];

export const ADMIN_METRICS = {
  claimedInvoices: 41,
  inStorePoints: 3120,
  onlinePoints: 1885,
  pending: 3,
  review: 1,
  expired: 12,
  reversed: 1,
};
