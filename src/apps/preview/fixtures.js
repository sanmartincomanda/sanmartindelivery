/*
 * SIMULATED DATA for the design preview only.
 * Names, phones, codes and amounts are invented. Nothing here is read from or
 * written to Firebase, SICAR or any production service.
 */

export const PREVIEW_BRANCH = { id: 'granada', shortName: 'Granada', name: 'Carnes San Martin Granada' };

export const PREVIEW_ORDERS = [
  {
    key: 'o1', number: 'GR-046', channel: 'delivery', status: 'Pendiente', source: 'APP iPhone', time: '10:42',
    customer: 'María José Pérez', phone: '8888-0001', zone: 'Calle Real Xalteva', payment: 'Efectivo',
    items: [
      { code: 'SIM-101', name: 'Lomo de res', qty: 2, unit: 'lb', price: 245 },
      { code: 'SIM-205', name: 'Chuleta de cerdo', qty: 1.5, unit: 'lb', price: 118 },
      { code: 'SIM-330', name: 'Chorizo parrillero', qty: 1, unit: 'lb', price: 135 },
    ],
    reward: { kind: 'gold', label: '1 lb de carne molida', points: 600 },
    discount: { label: 'Navidad 10% en lomo', amount: 49 },
    deliveryFee: 60,
  },
  {
    key: 'o2', number: 'GR-045', channel: 'delivery', status: 'Pendiente', source: 'WEB', time: '10:35',
    customer: 'Carlos Mendoza', phone: '8888-0002', zone: 'Residencial Los Pinos', payment: 'Transferencia',
    items: [
      { code: 'SIM-118', name: 'Posta de res', qty: 3, unit: 'lb', price: 198 },
      { code: 'SIM-402', name: 'Pechuga de pollo', qty: 2, unit: 'lb', price: 92 },
    ],
    gift: { label: 'Delantal San Martín' },
    deliveryFee: 60,
  },
  {
    key: 'o3', number: 'GR-044', channel: 'delivery', status: 'En preparación', source: 'Manual', time: '10:21',
    customer: 'Ana Lucía Gómez', phone: '8888-0003', zone: 'Barrio Santa Lucía', payment: 'Efectivo',
    preparer: 'Don Julio', startedAt: '10:28',
    items: [
      { code: 'SIM-101', name: 'Lomo de res', qty: 1, unit: 'lb', price: 245 },
      { code: 'SIM-777', name: 'Caja parrillera 10 lb', qty: 1, unit: 'caja', price: 1850, box: 'Lomo, posta y chorizo' },
    ],
    deliveryFee: 60,
  },
  {
    key: 'o4', number: 'GR-043', channel: 'delivery', status: 'Preparado', source: 'APP Android', time: '10:05',
    customer: 'Roberto Castillo', phone: '8888-0004', zone: 'Villa Sandino', payment: 'Pago con enlace',
    preparer: 'Kevin', startedAt: '10:09', finishedAt: '10:24',
    items: [
      { code: 'SIM-520', name: 'Costilla de cerdo', qty: 4, unit: 'lb', price: 128 },
    ],
    deliveryFee: 80,
  },
  {
    key: 'o5', number: 'GR-042', channel: 'delivery', status: 'Enviado', source: 'WEB', time: '09:48',
    customer: 'Lucía Hernández', phone: '8888-0005', zone: 'Calle La Calzada', payment: 'Efectivo',
    preparer: 'Don Julio', driver: 'Moto 2 · Luis',
    items: [{ code: 'SIM-118', name: 'Posta de res', qty: 2, unit: 'lb', price: 198 }],
    deliveryFee: 60,
  },
  {
    key: 'o6', number: 'GR-041', channel: 'pickup', status: 'Preparado', source: 'Manual', time: '09:40',
    customer: 'Jorge Ruiz', phone: '8888-0006', zone: 'Retira en tienda', payment: 'Paga en caja',
    preparer: 'Kevin',
    items: [{ code: 'SIM-402', name: 'Pechuga de pollo', qty: 5, unit: 'lb', price: 92 }],
    deliveryFee: 0,
  },
  {
    key: 'o7', number: 'GR-038', channel: 'delivery', status: 'Entregado', source: 'WEB', time: '08:55',
    customer: 'Sofía Morales', phone: '8888-0009', zone: 'Barrio Cuiscoma', payment: 'Efectivo',
    preparer: 'Kevin', startedAt: '09:00', finishedAt: '09:12', driver: 'Moto 1 · Pedro',
    items: [{ code: 'SIM-702', name: 'Hueso corriente', qty: 3, unit: 'lb', price: 45 }],
    deliveryFee: 60,
  },
  {
    key: 'o8', number: 'GR-037', channel: 'pickup', status: 'Entregado', source: 'APP Android', time: '08:40',
    customer: 'Daniel Vargas', phone: '8888-0010', zone: 'Retira en tienda', payment: 'Pago con enlace',
    preparer: 'Don Julio', startedAt: '08:44', finishedAt: '08:58',
    items: [{ code: 'SIM-101', name: 'Lomo de res', qty: 1, unit: 'lb', price: 245 }],
    deliveryFee: 0,
  },
  {
    key: 'o9', number: 'GR-036', channel: 'delivery', status: 'Cancelado', source: 'Manual', time: '08:31',
    customer: 'Pedro Chávez', phone: '8888-0011', zone: 'Calle El Caimito', payment: 'Efectivo',
    items: [{ code: 'SIM-205', name: 'Chuleta de cerdo', qty: 2, unit: 'lb', price: 118 }],
    deliveryFee: 60,
  },
  {
    key: 'r1', number: 'RS-0012', channel: 'route', status: 'Pendiente', source: 'WEB', time: 'Mañana 13:00–17:00',
    customer: 'Karla Ortega', phone: '8888-0007', zone: 'Zona Diriomo', payment: 'Efectivo', carryover: false,
    items: [
      { code: 'SIM-101', name: 'Lomo de res', qty: 3, unit: 'lb', price: 245 },
      { code: 'SIM-520', name: 'Costilla de cerdo', qty: 2, unit: 'lb', price: 128 },
    ],
    deliveryFee: 0,
  },
  {
    key: 'r3', number: 'RS-0010', channel: 'route', status: 'Preparado', source: 'APP Android', time: 'Hoy 09:00–12:00',
    customer: 'Martha Lacayo', phone: '8888-0012', zone: 'Zona Catarina', payment: 'Efectivo', carryover: false,
    preparer: 'Don Julio', startedAt: '08:20', finishedAt: '08:41',
    items: [{ code: 'SIM-777', name: 'Caja parrillera 10 lb', qty: 1, unit: 'caja', price: 1850, box: 'Lomo, posta y chorizo' }],
    deliveryFee: 0,
  },
  {
    key: 'r4', number: 'RS-0009', channel: 'route', status: 'Preparado', source: 'WEB', time: 'Hoy 09:00–12:00',
    customer: 'Luis Arana', phone: '8888-0013', zone: 'Zona Diriomo', payment: 'Transferencia', carryover: false,
    preparer: 'Kevin', startedAt: '08:15', finishedAt: '08:35',
    items: [{ code: 'SIM-520', name: 'Costilla de cerdo', qty: 8, unit: 'lb', price: 128 }],
    deliveryFee: 0,
  },
  {
    key: 'r2', number: 'RS-0011', channel: 'route', status: 'Pendiente', source: 'Manual', time: 'Hoy 09:00–12:00',
    customer: 'Ernesto Blandón', phone: '8888-0008', zone: 'Zona Nandaime', payment: 'Efectivo', carryover: true,
    items: [{ code: 'SIM-118', name: 'Posta de res', qty: 6, unit: 'lb', price: 198 }],
    deliveryFee: 0,
  },
];

export const PREVIEW_DELIVERED_TODAY = 14;
export const PREVIEW_CANCELLED_TODAY = 1;

export const PREVIEW_PRODUCTS = [
  { code: 'SIM-101', name: 'Lomo de res', category: 'Res', subcategory: 'Cortes finos', unit: 'lb', prices: { granada: 245, masaya: 250 }, active: { granada: true, masaya: true, nindiri: true }, sicar: 'Sincronizado', image: true, protectedFields: ['Foto'] },
  { code: 'SIM-118', name: 'Posta de res', category: 'Res', subcategory: 'Cortes de uso diario', unit: 'lb', prices: { granada: 198, masaya: 198 }, active: { granada: true, masaya: true, nindiri: true }, sicar: 'Sincronizado', image: true, protectedFields: [] },
  { code: 'SIM-205', name: 'Chuleta de cerdo', category: 'Cerdo', subcategory: 'Chuletas', unit: 'lb', prices: { granada: 118, masaya: 122 }, active: { granada: true, masaya: false, nindiri: true }, sicar: 'Sincronizado', image: true, protectedFields: [] },
  { code: 'SIM-330', name: 'Chorizo parrillero', category: 'Embutidos', subcategory: 'Chorizos', unit: 'lb', prices: { granada: 135, masaya: 135 }, active: { granada: true, masaya: true, nindiri: true }, sicar: 'Precio manual', image: true, protectedFields: ['Precio'] },
  { code: 'SIM-402', name: 'Pechuga de pollo', category: 'Pollo', subcategory: 'Piezas', unit: 'lb', prices: { granada: 92, masaya: 95 }, active: { granada: true, masaya: true, nindiri: true }, sicar: 'Sincronizado', image: false, protectedFields: [] },
  { code: 'SIM-520', name: 'Costilla de cerdo', category: 'Cerdo', subcategory: 'Costillas', unit: 'lb', prices: { granada: 128, masaya: 130 }, active: { granada: true, masaya: true, nindiri: false }, sicar: 'Sincronizado', image: true, protectedFields: [] },
  { code: 'SIM-611', name: 'Carne molida especial', category: 'Res', subcategory: 'Molida', unit: 'lb', prices: { granada: 150, masaya: 150 }, active: { granada: false, masaya: true, nindiri: false }, sicar: 'Sin existencia', image: true, protectedFields: [] },
  { code: 'SIM-702', name: 'Hueso corriente', category: 'Res', subcategory: 'Huesos', unit: 'lb', prices: { granada: 45, masaya: 45 }, active: { granada: true, masaya: true, nindiri: true }, sicar: 'Sincronizado', image: true, protectedFields: ['Nombre'] },
];

export const PREVIEW_HOME = {
  ordersToday: 22,
  ordersYesterdaySameHour: 19,
  onlineSalesToday: 18640,
  pendingNow: 3,
  routeServiceEnabled: false,
  alerts: [
    { id: 'a1', tone: 'warn', title: 'Integrador SICAR sin sincronizar desde las 08:10', detail: 'Masaya', action: 'Ver estado' },
    { id: 'a2', tone: 'warn', title: '2 productos activos sin foto', detail: 'Catálogo', action: 'Revisar' },
    { id: 'a3', tone: 'info', title: 'Promoción “Navidad en lomo” termina el 28 dic', detail: 'Marketing', action: 'Abrir' },
    { id: 'a4', tone: 'info', title: 'Regalo de primera compra: quedan 6 delantales', detail: 'Fidelización', action: 'Ajustar stock' },
  ],
  services: [
    { label: 'Tienda virtual', value: 'Abierta', tone: 'on' },
    { label: 'Ruta San Martín', value: 'Deshabilitada', tone: 'off' },
    { label: 'Regalo de primera compra', value: 'Activo', tone: 'on' },
    { label: 'Pagos con enlace', value: 'Por verificar', tone: 'warn' },
  ],
  branches: [
    { id: 'granada', name: 'Granada', orders: 14, sales: 11240 },
    { id: 'masaya', name: 'Masaya', orders: 5, sales: 4310 },
    { id: 'nindiri', name: 'Nindirí', orders: 3, sales: 3090 },
  ],
};
