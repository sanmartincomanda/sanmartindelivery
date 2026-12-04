/* Simulated data for the push-notifications preview. No real customers,
   orders or campaigns. */

export const PREVIEW_QUIET_HOURS = { from: '8:00 p. m.', to: '7:00 a. m.', from24: '20:00', to24: '07:00' };

export const PREVIEW_CAMPAIGNS = [
  {
    id: 'c1',
    status: 'scheduled',
    title: 'Parrilla de fin de semana',
    body: 'Lomo de res, costilla y chorizo parrillero para el sábado. Pide hoy y recíbelo mañana.',
    audience: 'all',
    when: 'Sáb 5 dic, 9:00 a. m.',
    link: { type: 'category', kind: 'Categoría', label: 'Res' },
    image: true,
  },
  {
    id: 'c2',
    status: 'draft',
    title: 'Menú Navideño',
    body: 'Ya puedes reservar tu pierna de cerdo para Navidad.',
    audience: 'granada',
    when: 'Sin programar',
    link: { type: 'promotion', kind: 'Promoción', label: 'Navidad 10% en lomo' },
  },
  {
    id: 'c3',
    status: 'sent',
    title: 'Caja parrillera en Masaya',
    body: 'La caja parrillera ya está disponible en Masaya.',
    audience: 'masaya',
    when: 'Lun 1 dic, 10:00 a. m.',
    sentBy: 'admin',
    taps: 41,
    link: { type: 'product', kind: 'Producto', label: 'Caja parrillera' },
    image: true,
  },
  {
    id: 'c4',
    status: 'sent',
    title: 'Últimos días de noviembre',
    body: 'Cortes seleccionados con descuento hasta el domingo.',
    audience: 'all',
    when: 'Vie 28 nov, 11:00 a. m.',
    sentBy: 'admin',
    taps: 126,
    link: { type: 'promotion', kind: 'Promoción', label: 'Noviembre' },
  },
  {
    id: 'c5',
    status: 'canceled',
    title: 'Pollo entero',
    body: 'Pollo entero a precio especial este martes.',
    audience: 'nindiri',
    when: 'Mar 25 nov, 9:00 a. m.',
    sentBy: 'admin',
  },
];

/* Texts are exactly the ones the business asked for. */
export const PREVIEW_ORDER_ALERTS = [
  {
    id: 'cambio',
    text: 'Tu pedido ha cambiado (Acepta los nuevos pesos)',
    short: 'Cuando cambian pesos o total',
    when: 'Cuando Comanda o SICAR actualizan pesos o el total que el cliente ve. Al tocar, abre "Tu pedido ha sido actualizado" con ACEPTAR CAMBIO.',
    on: true,
  },
  {
    id: 'pago',
    text: 'Ya puedes realizar tu pago 💳',
    short: 'Link de pago disponible',
    when: 'Cuando un pedido con Link de pago tiene el total actualizado y está Preparado o Enviado, sin pago confirmado.',
    on: true,
  },
  {
    id: 'listo',
    text: 'Tu pedido está listo',
    short: 'Preparado, retiro en tienda',
    when: 'Al marcar Preparado en Cocina o Pedidos. Solo pedidos para retirar en tienda.',
    on: true,
  },
  {
    id: 'en_camino',
    text: 'Tu pedido está en camino',
    short: 'Enviado, Delivery y Ruta',
    when: 'Al marcar Enviado (Enviar con repartidor o salida de Ruta San Martín).',
    on: true,
  },
];

export const PREVIEW_LOCK_SCREEN = [
  { title: 'Pedido GR-046', body: 'Tu pedido ha cambiado (Acepta los nuevos pesos)', time: 'ahora' },
  { title: 'Pedido GR-045', body: 'Tu pedido está listo', time: 'hace 4 min' },
  { title: 'Pedido GR-044', body: 'Ya puedes realizar tu pago 💳', time: 'hace 12 min' },
  { title: 'Pedido GR-043', body: 'Tu pedido está en camino', time: 'hace 25 min' },
  { title: 'Parrilla de fin de semana', body: 'Lomo de res, costilla y chorizo parrillero para el sábado. Pide hoy y recíbelo mañana.', time: '9:00', image: true },
];
