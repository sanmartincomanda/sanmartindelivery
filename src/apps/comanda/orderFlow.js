/*
 * Which action Comanda shows for an order, by state.
 *
 * Every action listed here already exists today in ListaPedidos or KitchenView;
 * this module only decides which one is primary and which ones go to the
 * "Más acciones" menu. It does not add transitions or business rules.
 *
 *   Pendiente       -> Asignar preparador         (KitchenView, writes cocinero* + En preparación)
 *   En preparación  -> Marcar preparado            (KitchenView, writes Preparado)
 *   Preparado       -> Enviar con repartidor       (ListaPedidos driver modal, Delivery)
 *                    -> Entregar al cliente         (ListaPedidos "Marcar como Recogido", pickup)
 *                    -> Incluir en salida de Ruta   (ListaPedidos batch, Ruta San Martín)
 *   Enviado         -> (waits for the Driver app to mark Entregado)
 *   Entregado / Cancelado -> no actions
 */

const normalize = (value = '') =>
  String(value || 'Pendiente')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export const ORDER_STAGE = {
  PENDING: 'pendiente',
  PREPARING: 'en preparacion',
  READY: 'preparado',
  SENT: 'enviado',
  DELIVERED: 'entregado',
  CANCELLED: 'cancelado',
};

export const getOrderStage = (status) => {
  const stage = normalize(status);
  return stage === 'listo' ? ORDER_STAGE.READY : stage;
};

export const isFinalStage = (stage) => stage === ORDER_STAGE.DELIVERED || stage === ORDER_STAGE.CANCELLED;

export function getPrimaryAction(order = {}) {
  const stage = getOrderStage(order.status);
  if (stage === ORDER_STAGE.PENDING) {
    return { id: 'assign-preparer', label: 'Asignar preparador', icon: 'kitchen' };
  }
  if (stage === ORDER_STAGE.PREPARING) {
    return { id: 'mark-ready', label: order.channel === 'pickup' ? 'Listo para recoger' : 'Marcar preparado', icon: 'check' };
  }
  if (stage === ORDER_STAGE.READY) {
    if (order.channel === 'pickup') return { id: 'mark-picked-up', label: 'Entregar al cliente', icon: 'bag' };
    if (order.channel === 'route') return { id: 'select-route', label: 'Incluir en salida', icon: 'route' };
    return { id: 'send', label: 'Enviar con repartidor', icon: 'truck' };
  }
  return null;
}

/* Short sentence shown where there is no button, so staff always know what
   happens next. */
export function getWaitingText(order = {}) {
  const stage = getOrderStage(order.status);
  if (stage === ORDER_STAGE.SENT) return order.driver ? `En camino con ${order.driver}` : 'En camino';
  if (stage === ORDER_STAGE.DELIVERED) return order.channel === 'pickup' ? 'Recogido' : 'Entregado';
  if (stage === ORDER_STAGE.CANCELLED) return 'Cancelado';
  return '';
}

export function getSecondaryActions(order = {}) {
  const stage = getOrderStage(order.status);
  const actions = [];

  if (order.phone) {
    actions.push({ id: 'call', label: 'Llamar al cliente', icon: 'phone' });
    actions.push({ id: 'whatsapp', label: 'Escribir por WhatsApp', icon: 'phone' });
  }
  if (order.hasLocation) actions.push({ id: 'map', label: 'Abrir ubicación', icon: 'pin' });

  if (!isFinalStage(stage) && stage !== ORDER_STAGE.SENT && order.channel !== 'route') {
    actions.push(order.isStoreOrder
      ? { id: 'adjust-quantities', label: 'Ajustar cantidades', icon: 'edit' }
      : { id: 'edit-text', label: 'Editar pedido', icon: 'edit' });
  }
  if (order.isStoreOrder && stage !== ORDER_STAGE.CANCELLED) {
    actions.push({ id: 'sicar-quote', label: 'Actualizar total (SICAR y WhatsApp)', icon: 'sync' });
  }
  if (stage === ORDER_STAGE.READY) {
    actions.push({ id: 'back-to-preparing', label: 'Volver a preparar', icon: 'kitchen' });
  }
  if (stage === ORDER_STAGE.SENT) {
    actions.push({ id: 'change-driver', label: 'Cambiar repartidor', icon: 'truck' });
    actions.push({ id: 'undo-send', label: 'Cancelar envío y volver a Preparado', icon: 'back' });
  }
  if (!isFinalStage(stage)) {
    actions.push('divider');
    actions.push({ id: 'cancel', label: 'Anular pedido', icon: 'close', danger: true });
  }
  return actions;
}

/* Queue order inside Comanda: what needs a person first. */
export const STAGE_QUEUE_ORDER = [
  ORDER_STAGE.PENDING,
  ORDER_STAGE.READY,
  ORDER_STAGE.PREPARING,
  ORDER_STAGE.SENT,
  ORDER_STAGE.DELIVERED,
  ORDER_STAGE.CANCELLED,
];

export const STATUS_FILTERS = [
  { id: 'open', label: 'Por atender', stages: [ORDER_STAGE.PENDING, ORDER_STAGE.PREPARING, ORDER_STAGE.READY] },
  { id: 'sent', label: 'Enviados', stages: [ORDER_STAGE.SENT] },
  { id: 'delivered', label: 'Entregados', stages: [ORDER_STAGE.DELIVERED] },
  { id: 'cancelled', label: 'Cancelados', stages: [ORDER_STAGE.CANCELLED] },
  { id: 'all', label: 'Todos', stages: null },
];
