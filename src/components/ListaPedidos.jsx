import React, { useEffect, useRef, useState } from 'react';
import { get, onValue, ref, update } from 'firebase/database';
import { database } from '../firebase';
import { buildGoogleMapsPlaceUrl, hasLocation } from '../services/geo';
import { DRIVERS_PATH, getDriverPublicName, mergeDrivers } from '../services/drivers';
import { buildStoreKitchenOrderText, formatOrderNumber, isPickupOrder } from '../services/orders';
import { syncSicarQuoteForOrder } from '../services/sicarCatalog';
import { SAN_MARTIN_THEME } from '../styles/sanMartinTheme';
import PoketPaymentBadge from './PoketPaymentBadge';
import { isPoketPaymentConfirmed } from '../services/poketPaylinks';
import { reconcileFirstOrderRewards } from '../services/storeIncentives';
import { buildRouteSanMartinDispatchUpdates, getSendableRouteSanMartinOrders, isRouteSanMartinOrder, partitionRouteSanMartinOrders } from '../services/routeSanMartin';
import {
  buildStoreActualQuantitiesPatch,
  formatStoreQuantityInputValue,
  getActualStoreQuantity,
  getStoreDisplayItems,
  getStoreProductItems,
  getStoreRewardItems,
  parseStoreQuantityInputValue,
  roundStoreQuantity,
} from '../services/storeOrderEditor';
import StoreOrderDetails from './StoreOrderDetails';
import { BacPaymentPanel, BacPaymentTag, isBacStaffOrder, useBacAutoActions, useBacOrderPayments } from './BacStaffPayment';
import { bacStaffAction } from '../services/bacPayments';
import { bacTotalBrakeMessage } from '../services/bacStaffPayment';
import { getOrderTraceChannelLabel } from '../services/orderTraceability.js';
import { getOrderPreparerName } from '../services/kitchenStaff';
import { isWrongPinError, verifyStaffPin } from '../services/staffSecurity.js';
import './ListaPedidos.css';

const LIST_THEME = SAN_MARTIN_THEME;

// Iconos SVG (mismos que en KitchenView)
const Icons = {
  chef: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 4h12M6 4v16a2 2 0 002 2h8a2 2 0 002-2V4M6 4L4 2m16 2l2-2M12 14v6m-4-4l4 4 4-4"/></svg>,
  clock: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>,
  check: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5"/></svg>,
  fire: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8.5 14.5A2.5 2.5 0 0011 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 11-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 002.5 2.5z"/></svg>,
  user: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
  mapPin: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>,
  edit: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
  cancel: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6m0-6l6 6"/></svg>,
  undo: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13"/></svg>,
  delivery: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>,
  route: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s-8-4.5-8-11.8A8 8 0 0112 2a8 8 0 018 8.2c0 7.3-8 11.8-8 11.8z"/><circle cx="12" cy="10" r="3"/></svg>,
  close: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
  truck: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  creditCard: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
};

// Configuración de estados
const STATUS_CONFIG = {
  'Pendiente': {
    color: '#3b82f6',
    bg: 'linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)',
    border: '#60a5fa',
    icon: Icons.clock,
    label: 'Nuevo Pedido',
    pulse: true,
    shadow: '0 20px 40px -10px rgba(59, 130, 246, 0.3)'
  },
  'En preparación': {
    color: '#f59e0b',
    bg: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
    border: '#fbbf24',
    icon: Icons.fire,
    label: 'En Preparación',
    pulse: false,
    shadow: '0 20px 40px -10px rgba(245, 158, 11, 0.3)'
  },
  'Preparado': {
    color: '#10b981',
    bg: 'linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%)',
    border: '#34d399',
    icon: Icons.check,
    label: 'Listo para Entregar',
    pulse: false,
    shadow: '0 20px 40px -10px rgba(16, 185, 129, 0.3)'
  },
  'Enviado': {
    color: '#6366f1',
    bg: 'linear-gradient(135deg, #e0e7ff 0%, #c7d2fe 100%)',
    border: '#818cf8',
    icon: Icons.truck,
    label: 'Enviado',
    pulse: false,
    shadow: '0 20px 40px -10px rgba(99, 102, 241, 0.3)'
  },
  'Entregado': {
    color: '#16a34a',
    bg: 'linear-gradient(135deg, #dcfce7 0%, #bbf7d0 100%)',
    border: '#22c55e',
    icon: Icons.check,
    label: 'Entregado',
    pulse: false,
    shadow: '0 20px 40px -10px rgba(22, 163, 74, 0.3)'
  },
  'Cancelado': {
    color: '#ef4444',
    bg: 'linear-gradient(135deg, #fee2e2 0%, #fecaca 100%)',
    border: '#f87171',
    icon: Icons.cancel,
    label: 'Cancelado',
    pulse: false,
    shadow: '0 20px 40px -10px rgba(239, 68, 68, 0.3)'
  }
};

// Lista de repartidores
const REPARTIDORES = [
  { nombre: 'Carlos Mora', icono: '🛵' },
  { nombre: 'Noel Hernandez', icono: '🛵' },
  { nombre: 'Noel Bendaña', icono: '🛵' },
  { nombre: 'Jordin Gomez', icono: '🛵' },
  { nombre: 'Harvey Mora', icono: '🛵' },
  { nombre: 'Daniel Cruz', icono: '🛵' },
  { nombre: 'Local', icono: '🏪' },
  { nombre: 'Otros', icono: '📦' }
];

const cleanWhatsappPhone = (phone) => String(phone || '').replace(/\D/g, '');

const buildCustomerWhatsappPhone = (phone) => {
  const cleanPhone = cleanWhatsappPhone(phone);

  if (!cleanPhone) {
    return '';
  }

  if (cleanPhone.startsWith('505') && cleanPhone.length >= 11) {
    return cleanPhone;
  }

  return `505${cleanPhone.slice(-8)}`;
};

const getCancellationSource = (pedido = {}) => {
  const explicitSource = String(pedido.canceladoOrigen || '').trim().toLowerCase();
  const canceledBy = String(pedido.canceladoPor || '').trim().toLowerCase();

  if (explicitSource === 'cliente' || canceledBy.includes('cliente')) {
    return {
      key: 'cliente',
      label: 'Anulado por cliente',
      detail: pedido.canceladoPor || 'Cliente tienda virtual',
    };
  }

  if (
    explicitSource === 'tienda' ||
    canceledBy.includes('admin') ||
    canceledBy.includes('lista de pedidos') ||
    canceledBy.includes('cocina')
  ) {
    return {
      key: 'tienda',
      label: 'Anulado por tienda',
      detail: pedido.canceladoPor || 'Administracion',
    };
  }

  return {
    key: 'desconocido',
    label: 'Origen de anulacion no registrado',
    detail: pedido.canceladoPor || '',
  };
};

const formatCurrency = (value) => `C$${Number(value || 0).toFixed(2)}`;

const getListStatusConfig = (pedido = {}) => {
  const status = pedido.estado || 'Pendiente';
  const baseConfig = STATUS_CONFIG[status] || STATUS_CONFIG.Pendiente;

  if (status === 'Preparado') {
    return {
      ...baseConfig,
      label: isPickupOrder(pedido) ? 'Listo para Recoger' : 'Listo para Entregar',
    };
  }

  if (status === 'Entregado' && isPickupOrder(pedido)) {
    return {
      ...baseConfig,
      label: 'Recogido',
    };
  }

  return baseConfig;
};

// Lista y detalle: orden de los grupos, tono y textos de cada estado.
const STATUS_GROUP_ORDER = ['Pendiente', 'En preparación', 'Preparado', 'Enviado', 'Entregado', 'Cancelado'];
const STATUS_TONES = {
  Pendiente: 'new',
  'En preparación': 'prep',
  Preparado: 'ready',
  Enviado: 'sent',
  Entregado: 'done',
  Cancelado: 'cancel',
};
const PHONE_LAYOUT_QUERY = '(max-width: 760px)';
const DETAIL_HISTORY_KEY = 'listaPedidosDetail';

const getOrderStatusName = (pedido = {}) => pedido.estado || 'Pendiente';

const getOrderEntryTime = (pedido = {}) => {
  const explicit = String(pedido.timestampIngreso || pedido.hora || '').trim();
  if (explicit) return explicit;
  const ms = Number(pedido.timestampIngresoMs || 0);
  return ms > 0 ? new Date(ms).toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' }) : '';
};

const getModalityLabel = (pedido = {}) => {
  if (isRouteSanMartinOrder(pedido)) return 'Ruta San Martín';
  if (isPickupOrder(pedido)) return 'Retiro en tienda';
  return 'Delivery';
};

// Payment method as the order stores it ("Efectivo" when missing), with the
// colors of the previous card list: cash green, card blue, payment link
// purple, transfer orange and credit pink.
const getPaymentLabel = (pedido = {}) => String(pedido.metodoPago || '').trim() || 'Efectivo';

// Manual orders store "-" when the customer has no code.
const getCustomerCode = (pedido = {}) => {
  const code = String(pedido.clienteCodigo || '').trim();
  return code && code !== '-' ? code : '';
};

const getPaymentTone = (method = '') => {
  const value = String(method || '').trim().toUpperCase();
  if (!value || value.includes('EFECTIVO')) return 'cash';
  if (value.includes('LINK')) return 'link';
  if (value.includes('TRANSFER')) return 'transfer';
  if (value.includes('CREDITO') || value.includes('CRÉDITO')) return 'credit';
  if (value.includes('POS') || value.includes('TARJETA')) return 'card';
  return 'other';
};

const PaymentTag = ({ pedido }) => {
  const label = getPaymentLabel(pedido);
  return (
    <span className="lp-tag lp-tag--pay" data-pay={getPaymentTone(label)}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </svg>
      {label}
    </span>
  );
};

const hasOrderDiscount = (pedido = {}) =>
  Number(pedido.descuentoCupon || 0) > 0 || Boolean(pedido.discountBenefit);

const readPhoneLayout = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(PHONE_LAYOUT_QUERY).matches
    : false;

function usePhoneLayout() {
  const [isPhone, setIsPhone] = useState(readPhoneLayout);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(PHONE_LAYOUT_QUERY);
    const handleChange = () => setIsPhone(query.matches);
    handleChange();
    if (query.addEventListener) query.addEventListener('change', handleChange);
    else query.addListener(handleChange);
    return () => {
      if (query.removeEventListener) query.removeEventListener('change', handleChange);
      else query.removeListener(handleChange);
    };
  }, []);
  return isPhone;
}

const readDetailFromHistory = () =>
  typeof window !== 'undefined' ? window.history.state?.[DETAIL_HISTORY_KEY] || null : null;

export default function ListaPedidos({ pedidos = [], isAdmin = false }) {
  // BAC card payments: one listener per BAC order; Comanda charges what is
  // ready and releases what was cancelled (BacStaffPayment.jsx).
  const bacPayments = useBacOrderPayments(pedidos);
  useBacAutoActions(pedidos, bacPayments);
  const [orderScope, setOrderScope] = useState('delivery');
  const [filtro, setFiltro] = useState('por_enviar');
  const [modalRepartidor, setModalRepartidor] = useState(null);
  const [repartidorSeleccionado, setRepartidorSeleccionado] = useState(null);
  const [animatingCards, setAnimatingCards] = useState(new Set());
  const [repartidores, setRepartidores] = useState(() => mergeDrivers().filter((driver) => driver.active !== false));
  const [quoteActions, setQuoteActions] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [storeItemDrafts, setStoreItemDrafts] = useState({});
  const [storeSyncState, setStoreSyncState] = useState({});
  const [selectedRouteOrderKeys, setSelectedRouteOrderKeys] = useState(() => new Set());
  const [bulkSendingRoute, setBulkSendingRoute] = useState(false);
  const [bulkRouteError, setBulkRouteError] = useState('');
  const isPhoneLayout = usePhoneLayout();
  const [selectedOrderKey, setSelectedOrderKey] = useState(() => (readPhoneLayout() ? readDetailFromHistory() : null));
  const [searchQuery, setSearchQuery] = useState('');
  const detailHistoryRef = useRef(Boolean(readDetailFromHistory()));

  const orderGroups = partitionRouteSanMartinOrders(pedidos);
  const scopedPedidos = orderGroups[orderScope];
  const sendableRouteOrders = getSendableRouteSanMartinOrders(orderGroups.route);
  const selectedRouteOrders = sendableRouteOrders.filter((order) => selectedRouteOrderKeys.has(order.firebaseKey));
  const routeDriver = repartidores.find((driver) => driver.code === 'E-RUTA' && driver.serviceArea === 'all');

  useEffect(() => {
    const eligibleKeys = new Set(sendableRouteOrders.map((order) => order.firebaseKey));
    setSelectedRouteOrderKeys((current) => {
      const next = new Set([...current].filter((key) => eligibleKeys.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [pedidos]);

  const selectedOrder = pedidos.find((pedido) => pedido.firebaseKey === modalRepartidor) || null;
  const selectedOrderBranchId = String(
    selectedOrder?.storeBranchId || selectedOrder?.storeBranchCode || 'granada'
  ).trim().toLowerCase();
  const availableDrivers = repartidores.filter(
    (driver) => driver?.serviceArea === 'all'
      ? isRouteSanMartinOrder(selectedOrder)
      : String(driver?.branchId || 'granada').trim().toLowerCase() === selectedOrderBranchId
  );

  useEffect(() => {
    const unsubscribe = onValue(ref(database, DRIVERS_PATH), (snapshot) => {
      setRepartidores(mergeDrivers(snapshot.val()).filter((driver) => driver.active !== false));
    });

    return () => unsubscribe();
  }, []);

  const isPorEnviar = (p) => p.estado !== 'Enviado' && p.estado !== 'Entregado' && p.estado !== 'Cancelado';
  const isEnviado = (p) => p.estado === 'Enviado';
  const isEntregado = (p) => p.estado === 'Entregado';
  const isCancelado = (p) => p.estado === 'Cancelado';

  const porEnviarCount = scopedPedidos.filter(isPorEnviar).length;
  const enviadosCount = scopedPedidos.filter(isEnviado).length;
  const entregadosCount = scopedPedidos.filter(isEntregado).length;
  const canceladosCount = scopedPedidos.filter(isCancelado).length;

  const filtrar = () => {
    if (filtro === 'enviados') return scopedPedidos.filter(isEnviado);
    if (filtro === 'entregados') return scopedPedidos.filter(isEntregado);
    if (filtro === 'cancelados') return scopedPedidos.filter(isCancelado);
    if (filtro === 'por_enviar') return scopedPedidos.filter(isPorEnviar);
    return scopedPedidos;
  };

  const getBasePath = () => 'orders';

  const setQuoteActionBusy = (orderKey, action, busy) => {
    const stateKey = `${orderKey}:${action}`;
    setQuoteActions((current) => {
      if (busy) {
        return {
          ...current,
          [stateKey]: true,
        };
      }

      const next = { ...current };
      delete next[stateKey];
      return next;
    });
  };

  const isQuoteActionBusy = (orderKey, action) => Boolean(quoteActions[`${orderKey}:${action}`]);

  const updateCampo = (firebaseKey, campo, valor) => {
    update(ref(database, `${getBasePath()}/${firebaseKey}`), { [campo]: valor });
  };

  const setStoreSyncEntry = (orderKey, nextEntry) => {
    setStoreSyncState((current) => ({
      ...current,
      [orderKey]: { ...(current[orderKey] || {}), ...nextEntry },
    }));
  };

  const getStoreDraftValue = (pedido, item, index) => {
    const orderDraft = storeItemDrafts[pedido.firebaseKey];
    if (orderDraft && Object.prototype.hasOwnProperty.call(orderDraft, index)) {
      return orderDraft[index];
    }
    return formatStoreQuantityInputValue(getActualStoreQuantity(item));
  };

  const handleStoreDraftChange = (pedido, index, value) => {
    setStoreItemDrafts((current) => ({
      ...current,
      [pedido.firebaseKey]: { ...(current[pedido.firebaseKey] || {}), [index]: value },
    }));
  };

  const handleApplyStoreActualQuantities = async (pedido) => {
    if (!pedido?.firebaseKey || orderScope !== 'delivery') return;
    const productItems = getStoreProductItems(pedido);
    if (productItems.length === 0) return;

    const originalPatch = {
      items: Array.isArray(pedido.items) ? pedido.items : [],
      pedido: String(pedido.pedido || '').trim(),
      subtotalEstimado: Number(pedido.subtotalEstimado || 0),
      descuentoCupon: Number(pedido.descuentoCupon || 0),
      discountBenefit: pedido.discountBenefit || null,
      total: Number(pedido.total || 0),
      totalAproximado: pedido.totalAproximado !== false,
      totalActualizadoAt: pedido.totalActualizadoAt || null,
      sicarQuote: pedido.sicarQuote || null,
    };
    let wroteOrder = false;

    try {
      const nextItems = productItems.map((item, index) => {
        const parsedQuantity = parseStoreQuantityInputValue(getStoreDraftValue(pedido, item, index));
        if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
          throw new Error(`Ingresa una cantidad real valida para ${item?.nombre || 'este producto'}.`);
        }
        return { ...item, cantidadReal: roundStoreQuantity(parsedQuantity) };
      });
      const patch = buildStoreActualQuantitiesPatch(pedido, nextItems);
      // Paid by card: a total above what the bank reserved is not saved.
      const brake = isBacStaffOrder(pedido) ? bacTotalBrakeMessage(bacPayments[pedido.firebaseKey], patch.total) : '';
      if (brake) throw new Error(brake);
      setStoreSyncEntry(pedido.firebaseKey, { busy: true, error: '', success: '' });

      await update(ref(database, `orders/${pedido.firebaseKey}`), patch);
      wroteOrder = true;
      await syncSicarQuoteForOrder(pedido.firebaseKey, { applyToFirebase: true });

      setStoreItemDrafts((current) => {
        if (!Object.prototype.hasOwnProperty.call(current, pedido.firebaseKey)) return current;
        const next = { ...current };
        delete next[pedido.firebaseKey];
        return next;
      });
      setStoreSyncEntry(pedido.firebaseKey, {
        busy: false,
        error: '',
        success: 'Cantidades actualizadas y cotizacion sincronizada.',
      });
    } catch (error) {
      if (wroteOrder) {
        try {
          await update(ref(database, `orders/${pedido.firebaseKey}`), originalPatch);
        } catch (revertError) {
          console.error('No se pudo revertir el pedido tras fallar la cotizacion SICAR:', revertError);
        }
      }
      console.error('Error actualizando cantidades reales desde lista de pedidos:', error);
      const message = error?.message || 'No se pudieron actualizar las cantidades. Verifica que el puente local SICAR este activo.';
      setStoreSyncEntry(pedido.firebaseKey, { busy: false, error: message, success: '' });
      window.alert(message);
    }
  };

  const handleEnviarPedido = (firebaseKey, repartidor) => {
    if (!repartidor?.name) return;
    const now = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    
    setAnimatingCards(prev => new Set([...prev, firebaseKey]));
    setTimeout(() => setAnimatingCards(prev => {
      const next = new Set(prev);
      next.delete(firebaseKey);
      return next;
    }), 300);

    update(ref(database, `${getBasePath()}/${firebaseKey}`), {
      repartidor: repartidor.name,
      repartidorPublico: getDriverPublicName(repartidor) || repartidor.name,
      repartidorCodigo: repartidor.code,
      estado: 'Enviado',
      timestampEnviado: now,
      timestampAsignado: now,
      timestamp: Date.now()
    });
    
    setModalRepartidor(null);
    setRepartidorSeleccionado(null);
  };

  const toggleRouteOrder = (firebaseKey) => {
    if (bulkSendingRoute) return;
    setSelectedRouteOrderKeys((current) => {
      const next = new Set(current);
      if (next.has(firebaseKey)) next.delete(firebaseKey);
      else next.add(firebaseKey);
      return next;
    });
    setBulkRouteError('');
  };

  const sendSelectedRouteOrders = async () => {
    if (bulkSendingRoute || selectedRouteOrders.length === 0) return;
    if (!routeDriver) {
      setBulkRouteError('El repartidor Ruta San Martin no esta activo. Revisa Configuracion antes de enviar.');
      return;
    }
    if (!window.confirm(`Enviar ${selectedRouteOrders.length} pedido(s) preparados con Ruta San Martin? Los demas quedaran pendientes.`)) {
      return;
    }

    setBulkSendingRoute(true);
    setBulkRouteError('');
    try {
      const latestOrders = await Promise.all(selectedRouteOrders.map(async (order) => {
        const snapshot = await get(ref(database, `orders/${order.firebaseKey}`));
        return { firebaseKey: order.firebaseKey, ...snapshot.val() };
      }));
      if (getSendableRouteSanMartinOrders(latestOrders).length !== selectedRouteOrders.length) {
        setBulkRouteError('Algunos pedidos cambiaron de estado. Revisa la seleccion antes de enviarlos.');
        return;
      }
      const now = Date.now();
      const updates = buildRouteSanMartinDispatchUpdates(
        selectedRouteOrders, routeDriver, getDriverPublicName(routeDriver), now
      );
      await update(ref(database, 'orders'), updates);
      setSelectedRouteOrderKeys(new Set());
    } catch (error) {
      console.error('Error enviando pedidos Ruta San Martin:', error);
      setBulkRouteError('No se pudieron enviar los pedidos. No cambies de pantalla; revisa su estado e intenta nuevamente.');
    } finally {
      setBulkSendingRoute(false);
    }
  };

  const handleCancelarEnvio = (firebaseKey) => {
    setAnimatingCards(prev => new Set([...prev, firebaseKey]));
    setTimeout(() => setAnimatingCards(prev => {
      const next = new Set(prev);
      next.delete(firebaseKey);
      return next;
    }), 300);

    update(ref(database, `${getBasePath()}/${firebaseKey}`), {
      estado: 'Preparado',
      repartidor: null,
      repartidorPublico: null,
      repartidorCodigo: null,
      timestampEnviado: null,
      timestampAsignado: null,
      timestamp: Date.now()
    });
  };

  const handleMarcarRecogido = (pedido) => {
    if (!pedido?.firebaseKey) return;

    const nowMs = Date.now();
    const now = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

    setAnimatingCards(prev => new Set([...prev, pedido.firebaseKey]));
    setTimeout(() => setAnimatingCards(prev => {
      const next = new Set(prev);
      next.delete(pedido.firebaseKey);
      return next;
    }), 300);

    update(ref(database, `${getBasePath()}/${pedido.firebaseKey}`), {
      estado: 'Entregado',
      repartidor: null,
      repartidorPublico: null,
      repartidorCodigo: null,
      entregadoPor: 'Pickup en tienda',
      entregadoPorCodigo: 'pickup',
      timestampEntregado: now,
      timestampEntregadoMs: nowMs,
      timestampFinalizado: nowMs,
      timestamp: nowMs
    });
  };

  const handleCancelarPedido = async (pedido) => {
    if (!pedido?.firebaseKey) return;

    const cancellationPin = window.prompt('Ingresa el PIN para anular este pedido:');
    if (cancellationPin === null) return;
    try {
      await verifyStaffPin('order-cancel', cancellationPin);
    } catch (error) {
      alert(
        isWrongPinError(error)
          ? 'PIN incorrecto. El pedido no fue anulado.'
          : `${error?.message || 'No se pudo validar el PIN.'} El pedido no fue anulado.`
      );
      return;
    }

    const bacPayment = isBacStaffOrder(pedido) ? bacPayments[pedido.firebaseKey] : null;
    const bacNote = bacPayment?.status === 'authorized'
      ? '\nSe libera la reserva en la tarjeta del cliente.'
      : bacPayment?.status === 'captured'
        ? '\nLa tarjeta ya se cobró: un administrador tiene que hacer el reembolso.'
        : '';
    const confirmCancel = window.confirm(`Quieres anular el pedido #${formatOrderNumber(pedido)}?${bacNote}`);
    if (!confirmCancel) return;

    const nowMs = Date.now();
    const now = new Date().toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' });

    setAnimatingCards(prev => new Set([...prev, pedido.firebaseKey]));
    setTimeout(() => setAnimatingCards(prev => {
      const next = new Set(prev);
      next.delete(pedido.firebaseKey);
      return next;
    }), 300);

    await update(ref(database, `${getBasePath()}/${pedido.firebaseKey}`), {
      estado: 'Cancelado',
      canceladoPor: 'Administracion - lista de pedidos',
      canceladoOrigen: 'tienda',
      canceladoDetalle: 'Anulado por tienda desde Lista de pedidos',
      repartidor: null,
      repartidorPublico: null,
      repartidorCodigo: null,
      timestampAsignado: null,
      timestampCancelado: now,
      timestampCanceladoMs: nowMs,
      timestampFinalizado: nowMs,
      timestamp: nowMs
    });
    if (pedido?.firstOrderReward?.reservationId) {
      reconcileFirstOrderRewards().catch((error) => {
        console.warn('La devolución de la regalía quedó pendiente de conciliación:', error);
      });
    }
    if (bacPayment?.status === 'authorized') {
      // The sweep releases it too if this call fails.
      bacStaffAction('void', pedido.firebaseKey).catch((error) => {
        console.warn('La liberación de la tarjeta quedó para el repaso:', error?.code || error?.message);
      });
    }
  };

  const handleActualizarTotalWhatsapp = async (pedido) => {
    if (!pedido?.firebaseKey) {
      return;
    }

    const whatsappPhone = buildCustomerWhatsappPhone(pedido.telefono);
    if (!whatsappPhone) {
      alert('Este pedido no tiene telefono valido para WhatsApp.');
      return;
    }

    setQuoteActionBusy(pedido.firebaseKey, 'whatsapp', true);

    try {
      const payload = await syncSicarQuoteForOrder(pedido.firebaseKey, {
        applyToFirebase: true,
      });
      const message = String(payload?.whatsappMessage || '').trim();
      if (!message) {
        throw new Error('SICAR no devolvio el mensaje para WhatsApp.');
      }

      const whatsappLink = `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(message)}`;
      const popup = window.open(whatsappLink, '_blank', 'noopener,noreferrer');
      if (!popup) {
        window.location.href = whatsappLink;
      }
    } catch (error) {
      console.error('Error preparando WhatsApp con total SICAR:', error);
      alert(error?.message || 'No se pudo preparar el mensaje de WhatsApp desde SICAR.');
    } finally {
      setQuoteActionBusy(pedido.firebaseKey, 'whatsapp', false);
    }
  };

  const getTimeElapsed = (timestamp) => {
    if (!timestamp) return '';
    const diff = Math.floor((Date.now() - timestamp) / 60000);
    if (diff < 1) return 'Ahora';
    if (diff < 60) return `${diff}m`;
    return `${Math.floor(diff / 60)}h ${diff % 60}m`;
  };

  // Ordenar puramente por número de orden (ID) descendente (mayor a menor)
  const pedidosOrdenados = [...filtrar()].sort((a, b) => {
    return (parseInt(b.id) || 0) - (parseInt(a.id) || 0);
  });

  const getPedidoDetalle = (pedido = {}) => {
    const observaciones = String(pedido.observaciones || '').trim();

    if (Array.isArray(pedido.items) && pedido.items.length > 0) {
      return buildStoreKitchenOrderText(pedido.items, {
        subtotal: pedido.subtotalEstimado,
        discount: pedido.descuentoCupon,
        deliveryFee: pedido.deliveryFee,
        deliveryFeeOriginal: pedido.deliveryFeeOriginal,
        deliveryFree: pedido.deliveryFree,
        deliveryDistanceKm: pedido.deliveryDistanceKm,
        total: pedido.total,
        metodoPago: pedido.metodoPago,
        totalLabel:
          pedido?.totalAproximado === false
            ? 'Total actualizado de pedido'
            : 'Total aproximado de pedido',
        subtotalLabel:
          pedido?.totalAproximado === false ? 'Subtotal actualizado' : 'Subtotal estimado',
        observaciones,
        rewardRedemption: pedido.rewardRedemption,
        firstOrderReward: pedido.firstOrderReward,
      });
    }

    const detalle = String(pedido.pedido || '').trim();

    if (!observaciones || detalle.includes(observaciones)) {
      return detalle;
    }

    return [detalle, '', 'Notas del cliente:', observaciones].filter(Boolean).join('\n');
  };

  // ---- Lista y detalle (solo presentación: las acciones usan los mismos manejadores) ----
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const pedidosVisibles = normalizedSearch
    ? pedidosOrdenados.filter((pedido) =>
        `${formatOrderNumber(pedido)} ${pedido.cliente || ''} ${pedido.telefono || ''}`.toLowerCase().includes(normalizedSearch)
      )
    : pedidosOrdenados;

  const orderGroupsByStatus = (() => {
    const groups = new Map();
    pedidosVisibles.forEach((pedido) => {
      const status = getOrderStatusName(pedido);
      if (!groups.has(status)) groups.set(status, []);
      groups.get(status).push(pedido);
    });
    const rank = (status) => {
      const index = STATUS_GROUP_ORDER.indexOf(status);
      return index === -1 ? STATUS_GROUP_ORDER.length : index;
    };
    return [...groups.entries()]
      .sort(([left], [right]) => rank(left) - rank(right))
      .map(([status, orders]) => ({ status, orders }));
  })();
  const pedidosEnLista = orderGroupsByStatus.flatMap((group) => group.orders);

  const selectedPedido = pedidos.find((pedido) => pedido.firebaseKey === selectedOrderKey) || null;
  const detailPedido = selectedPedido || (isPhoneLayout ? null : pedidosEnLista[0] || null);

  useEffect(() => {
    const handlePopState = (event) => {
      const key = event.state?.[DETAIL_HISTORY_KEY] || null;
      detailHistoryRef.current = Boolean(key);
      setSelectedOrderKey(key);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openOrderDetail = (firebaseKey) => {
    if (!firebaseKey) return;
    if (isPhoneLayout) {
      const currentState = window.history.state || {};
      if (currentState[DETAIL_HISTORY_KEY]) {
        window.history.replaceState({ ...currentState, [DETAIL_HISTORY_KEY]: firebaseKey }, '');
      } else {
        window.history.pushState({ ...currentState, [DETAIL_HISTORY_KEY]: firebaseKey }, '');
      }
      detailHistoryRef.current = true;
      window.scrollTo(0, 0);
    }
    setSelectedOrderKey(firebaseKey);
  };

  const closeOrderDetail = () => {
    if (detailHistoryRef.current && window.history.state?.[DETAIL_HISTORY_KEY]) {
      window.history.back();
      return;
    }
    detailHistoryRef.current = false;
    setSelectedOrderKey(null);
  };

  const resetOrderSelection = () => {
    if (!isPhoneLayout) setSelectedOrderKey(null);
  };

  const getOrderView = (pedido) => {
    const status = getOrderStatusName(pedido);
    const storeProductItems = getStoreProductItems(pedido);
    return {
      status,
      tone: STATUS_TONES[status] || 'done',
      config: getListStatusConfig(pedido),
      pickupOrder: isPickupOrder(pedido),
      routeOrder: isRouteSanMartinOrder(pedido),
      cancellationSource: status === 'Cancelado' ? getCancellationSource(pedido) : null,
      storeProductItems,
      displayItemsCount: getStoreDisplayItems(pedido).length,
      isStructuredStoreOrder: pedido.canal === 'tienda_virtual' &&
        (getStoreDisplayItems(pedido).length > 0 || getStoreRewardItems(pedido).length > 0),
      canEditOrder: orderScope === 'delivery' && isPorEnviar(pedido),
      storeSyncEntry: storeSyncState[pedido.firebaseKey] || {},
      whatsappPhone: pedido.telefono ? buildCustomerWhatsappPhone(pedido.telefono) : '',
      elapsedText: `${getTimeElapsed(pedido.timestamp)} ${status === 'Cancelado'
        ? 'cancelado'
        : status === 'Entregado'
          ? (isPickupOrder(pedido) ? 'recogido' : 'entregado')
          : status === 'Enviado'
            ? 'enviado'
            : 'en cola'}`.trim(),
    };
  };

  const openDriverModal = (pedido) => {
    setModalRepartidor(pedido.firebaseKey);
    setRepartidorSeleccionado(null);
  };

  const renderRouteCheckbox = (pedido, extraClass = '') => (
    <label className={`lp-route-check ${extraClass}`.trim()} onClick={(event) => event.stopPropagation()}>
      <input
        type="checkbox"
        checked={selectedRouteOrderKeys.has(pedido.firebaseKey)}
        onChange={() => toggleRouteOrder(pedido.firebaseKey)}
        disabled={bulkSendingRoute}
        aria-label={`Seleccionar pedido ${formatOrderNumber(pedido)} para Ruta San Martin`}
      />
      Incluir en salida
    </label>
  );

  const renderOrderRow = (pedido) => {
    const view = getOrderView(pedido);
    const isSelected = detailPedido?.firebaseKey === pedido.firebaseKey;
    const entryTime = getOrderEntryTime(pedido);
    return (
      <div
        key={pedido.firebaseKey}
        className={`lp-row${isSelected ? ' is-selected' : ''}${animatingCards.has(pedido.firebaseKey) ? ' is-updating' : ''}`}
        data-tone={view.tone}
      >
        <button
          type="button"
          className="lp-row__open"
          onClick={() => openOrderDetail(pedido.firebaseKey)}
          aria-current={isSelected ? 'true' : undefined}
          aria-label={`Pedido ${formatOrderNumber(pedido)}, ${pedido.cliente || 'sin nombre'}, ${view.config.label}, pago ${getPaymentLabel(pedido)}`}
        >
          <span className="lp-row__top">
            <strong className="lp-row__number">#{formatOrderNumber(pedido)}</strong>
            {entryTime && <span className="lp-row__time">{entryTime}</span>}
            <span className="lp-row__status">{view.config.label}</span>
          </span>
          <span className="lp-row__customer">
            <strong>{pedido.cliente || 'Sin nombre'}</strong>
            {view.displayItemsCount > 0 && (
              <small>{view.displayItemsCount} {view.displayItemsCount === 1 ? 'artículo' : 'artículos'}</small>
            )}
          </span>
          <span className="lp-row__meta">
            <PaymentTag pedido={pedido} />
            {isBacStaffOrder(pedido) && <BacPaymentTag pedido={pedido} payment={bacPayments[pedido.firebaseKey]} />}
            <span className="lp-tag">{getOrderTraceChannelLabel(pedido)}</span>
            {view.pickupOrder && <span className="lp-tag">Retiro en tienda</span>}
            {view.routeOrder && (
              <span className="lp-tag lp-tag--blue">Ruta {pedido.scheduledDeliveryDate || ''} {pedido.scheduledWindowLabel || ''}</span>
            )}
            {pedido.canal === 'tienda_virtual' && pedido.storeBranchName && (
              <span className="lp-tag">{pedido.storeBranchShortName || pedido.storeBranchCity || pedido.storeBranchName}</span>
            )}
            {pedido.rewardRedemption && <span className="lp-tag lp-tag--gold">Premio Gold</span>}
            {pedido.firstOrderReward && <span className="lp-tag lp-tag--gold">Regalo 1.ª compra</span>}
            {hasOrderDiscount(pedido) && <span className="lp-tag lp-tag--blue">Descuento</span>}
            {isPoketPaymentConfirmed(pedido) && <span className="lp-tag lp-tag--ok">Pagado</span>}
            {pedido.deliveryManualWithoutPin && <span className="lp-tag lp-tag--warn">Tarifa pendiente</span>}
            {view.status === 'Enviado' && pedido.repartidor && <span className="lp-tag">🛵 {pedido.repartidor}</span>}
            {view.cancellationSource && <span className="lp-tag lp-tag--danger">{view.cancellationSource.label}</span>}
          </span>
          <span className="lp-row__elapsed">{view.elapsedText}</span>
        </button>
        {orderScope === 'route' && view.status === 'Preparado' && renderRouteCheckbox(pedido, 'lp-route-check--row')}
      </div>
    );
  };

  const renderOrderDetail = (pedido) => {
    if (!pedido) {
      return (
        <section className="lp-detail lp-detail--empty" aria-label="Detalle del pedido">
          <strong>Elegí un pedido</strong>
          <span>Su detalle y sus acciones aparecen aquí.</span>
        </section>
      );
    }

    const view = getOrderView(pedido);
    const { status, config, pickupOrder, cancellationSource, storeProductItems, isStructuredStoreOrder, canEditOrder, storeSyncEntry } = view;
    const entryTime = getOrderEntryTime(pedido);
    const isWhatsappBusy = isQuoteActionBusy(pedido.firebaseKey, 'whatsapp');
    const canCancelOrder = status !== 'Entregado' && status !== 'Cancelado';
    const waitingText = status === 'Pendiente'
      ? 'Esperando preparación en Cocina'
      : status === 'En preparación'
        ? `En preparación${pedido.cocinero ? ` con ${getOrderPreparerName(pedido)}` : ''}`
        : status === 'Enviado'
          ? `En camino${pedido.repartidor ? ` con ${pedido.repartidor}` : ''}`
          : status === 'Entregado'
            ? (pickupOrder ? 'Pedido recogido' : 'Pedido entregado')
            : status === 'Cancelado'
              ? 'Pedido anulado'
              : '';

    return (
      <section className="lp-detail" aria-label={`Pedido ${formatOrderNumber(pedido)}`} data-tone={view.tone}>
        <header className="lp-detail__head">
          {isPhoneLayout && (
            <button type="button" className="lp-back" onClick={closeOrderDetail} aria-label="Volver a la lista">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              Pedidos
            </button>
          )}
          <h2>#{formatOrderNumber(pedido)}</h2>
          <span className="lp-status">{config.label}</span>
          <span className="lp-tag">{getOrderTraceChannelLabel(pedido)}</span>
          <span className="lp-detail__time">
            {entryTime ? `Ingresó ${entryTime} · ` : ''}{view.elapsedText}
          </span>
        </header>

        {isPoketPaymentConfirmed(pedido) && (
          <div className="lp-detail__badge">
            <PoketPaymentBadge order={pedido} />
          </div>
        )}

        {isBacStaffOrder(pedido) && (
          <div className="lp-detail__badge">
            <BacPaymentPanel pedido={pedido} payment={bacPayments[pedido.firebaseKey]} isAdmin={isAdmin} />
          </div>
        )}

        <div className="lp-detail__body">
          {(pedido.deliveryManualWithoutPin || cancellationSource || view.routeOrder || pedido.canal === 'tienda_virtual') && (
            <div className="lp-notices">
              {pedido.deliveryManualWithoutPin && (
                <p className="lp-notice lp-notice--warn">ENTREGA MANUAL SIN PIN - TARIFA PENDIENTE</p>
              )}
              {cancellationSource && (
                <p className="lp-notice lp-notice--danger">
                  {cancellationSource.label}{cancellationSource.detail ? ` · ${cancellationSource.detail}` : ''}
                </p>
              )}
              {view.routeOrder && (
                <p className="lp-notice lp-notice--blue">
                  RUTA SAN MARTIN · Entrega {pedido.scheduledDeliveryDate} · {pedido.scheduledWindowLabel || 'Franja pendiente'}
                </p>
              )}
              {pedido.canal === 'tienda_virtual' && (
                <p className="lp-notice">
                  {pedido?.sicarQuote?.cotId
                    ? `Cotizacion SICAR #${pedido.sicarQuote.cotId}`
                    : pedido?.sicarQuote?.status === 'pending'
                      ? 'Cotizacion SICAR en cola'
                      : 'Pendiente cotizacion SICAR'}
                </p>
              )}
            </div>
          )}

          <div className="lp-customer">
            <div className="lp-customer__info">
              <strong>{pedido.cliente || 'Sin nombre'}</strong>
              {pedido.telefono && <span>{pedido.telefono}</span>}
              {pedido.direccion && pedido.direccion !== '-' && <span>{pedido.direccion}</span>}
              {getCustomerCode(pedido) ? (
                <span className="lp-customer__code">
                  <small>Código</small>
                  <b>{getCustomerCode(pedido)}</b>
                </span>
              ) : (
                <span className="lp-customer__code is-empty">Sin código</span>
              )}
            </div>
            <div className="lp-customer__contact">
              {pedido.telefono && (
                <a className="lp-btn" href={`tel:${String(pedido.telefono).replace(/[^\d+]/g, '')}`}>
                  Llamar
                </a>
              )}
              {pedido.telefono && view.whatsappPhone && (
                <a
                  className="lp-btn"
                  href={`https://wa.me/${view.whatsappPhone}?text=${encodeURIComponent(
                    `Hola ${pedido.cliente || ''}, te contactamos de Carnes San Martin sobre tu pedido #${formatOrderNumber(pedido)}.`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  WhatsApp
                </a>
              )}
              {hasLocation(pedido.ubicacion) && (
                <a className="lp-btn" href={buildGoogleMapsPlaceUrl(pedido.ubicacion)} target="_blank" rel="noreferrer">
                  Abrir mapa
                </a>
              )}
            </div>
          </div>

          <dl className="lp-facts">
            <div>
              <dt>Modalidad</dt>
              <dd>{getModalityLabel(pedido)}</dd>
            </div>
            <div>
              <dt>Pago</dt>
              <dd><PaymentTag pedido={pedido} /></dd>
            </div>
            <div>
              <dt>Repartidor</dt>
              <dd>{pedido.repartidor || 'Sin asignar'}</dd>
            </div>
            {pedido.cocinero && (
              <div>
                <dt>Preparado por</dt>
                <dd>{getOrderPreparerName(pedido)}</dd>
              </div>
            )}
          </dl>

          <section className="lp-items" aria-label="Detalle del pedido">
            <h3>Detalle del pedido</h3>
            {isStructuredStoreOrder ? (
              <>
                <StoreOrderDetails
                  pedido={pedido}
                  editable={canEditOrder && storeProductItems.length > 0}
                  busy={storeSyncEntry.busy}
                  getDraftValue={getStoreDraftValue}
                  onDraftChange={handleStoreDraftChange}
                />
                {canEditOrder && storeProductItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleApplyStoreActualQuantities(pedido)}
                    disabled={storeSyncEntry.busy}
                    className="lp-btn lp-btn--primary lp-btn--block"
                  >
                    {storeSyncEntry.busy ? 'Sincronizando cotización...' : 'Guardar cantidades y sincronizar SICAR'}
                  </button>
                )}
                {storeSyncEntry.error && <p role="alert" className="lp-message lp-message--error">{storeSyncEntry.error}</p>}
                {storeSyncEntry.success && <p role="status" className="lp-message lp-message--ok">{storeSyncEntry.success}</p>}
              </>
            ) : editingId === pedido.firebaseKey && canEditOrder ? (
              <div className="lp-edit">
                <textarea
                  value={editText}
                  onChange={(event) => setEditText(event.target.value)}
                  aria-label="Editar detalle del pedido"
                />
                <div className="lp-edit__actions">
                  <button type="button" className="lp-btn" onClick={() => setEditingId(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="lp-btn lp-btn--primary" onClick={() => {
                    updateCampo(pedido.firebaseKey, 'pedido', editText);
                    setEditingId(null);
                  }}>
                    Guardar cambios
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <pre className={`lp-text${status === 'Cancelado' ? ' is-muted' : ''}`}>
                  {getPedidoDetalle(pedido) || 'Sin detalle'}
                </pre>
                {pedido.total && (
                  <p className="lp-text-total">
                    <span>Total</span>
                    <strong>C${Number(pedido.total).toFixed(2)}</strong>
                  </p>
                )}
                {canEditOrder && pedido.canal !== 'tienda_virtual' && (
                  <button type="button" className="lp-btn" onClick={() => {
                    setEditingId(pedido.firebaseKey);
                    setEditText(String(pedido.pedido || '').trim());
                  }}>
                    Editar pedido
                  </button>
                )}
              </div>
            )}
          </section>

          {pedido.canal === 'tienda_virtual' && status !== 'Cancelado' && (
            <section className="lp-sicar" aria-label="Total con SICAR">
              <p>La app se actualiza automaticamente cuando guardas cambios en la cotizacion de SICAR.</p>
              <button
                type="button"
                onClick={() => handleActualizarTotalWhatsapp(pedido)}
                className="lp-btn lp-btn--whatsapp"
                disabled={isWhatsappBusy}
              >
                {isWhatsappBusy ? 'Preparando WhatsApp desde SICAR...' : 'Actualizar total por WhatsApp'}
              </button>
            </section>
          )}

          {(pedido.timestampPreparacion || pedido.timestampPreparado || pedido.timestampEnviado || pedido.timestampEntregado) && (
            <ol className="lp-timeline" aria-label="Avance">
              {pedido.timestampPreparacion && <li><strong>Prep</strong><span>{pedido.timestampPreparacion}</span></li>}
              {pedido.timestampPreparado && <li><strong>Listo</strong><span>{pedido.timestampPreparado}</span></li>}
              {pedido.timestampEnviado && <li><strong>Envío</strong><span>{pedido.timestampEnviado}</span></li>}
              {pedido.timestampEntregado && (
                <li><strong>{pickupOrder ? 'Recogido' : 'Entregado'}</strong><span>{pedido.timestampEntregado}</span></li>
              )}
            </ol>
          )}
        </div>

        <footer className="lp-detail__foot">
          {orderScope === 'route' && status === 'Preparado' && renderRouteCheckbox(pedido)}
          {waitingText && !(status === 'Preparado') && <span className="lp-next">{waitingText}</span>}
          {(canCancelOrder || status === 'Enviado') && (
            <details className="lp-more">
              <summary className="lp-btn">Más acciones</summary>
              <div className="lp-more__menu">
                {status === 'Enviado' && (
                  <button type="button" className="lp-btn lp-btn--danger-text" onClick={() => handleCancelarEnvio(pedido.firebaseKey)}>
                    Cancelar Envío - Volver a Preparado
                  </button>
                )}
                {canCancelOrder && (
                  <button type="button" className="lp-btn lp-btn--danger" onClick={() => handleCancelarPedido(pedido)}>
                    Anular Pedido
                  </button>
                )}
              </div>
            </details>
          )}
          {status === 'Enviado' && (
            <button type="button" className="lp-btn lp-btn--secondary" onClick={() => openDriverModal(pedido)}>
              Cambiar Repartidor
            </button>
          )}
          {status === 'Preparado' && pickupOrder && (
            <button type="button" className="lp-btn lp-btn--primary lp-btn--lg" onClick={() => handleMarcarRecogido(pedido)}>
              Marcar como Recogido
            </button>
          )}
          {status === 'Preparado' && !pickupOrder && (
            <button type="button" className="lp-btn lp-btn--primary lp-btn--lg" onClick={() => openDriverModal(pedido)}>
              Enviar Pedido
            </button>
          )}
        </footer>
      </section>
    );
  };

  return (
    <div className="admin-orders-page" style={{
      minHeight: '100vh',
      background: LIST_THEME.darkGradient,
      padding: '24px',
      fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      color: '#f8fafc'
    }}>
      <style>{`
        @keyframes pulse-ring {
          0% { transform: scale(1); opacity: 0.5; }
          50% { transform: scale(1.05); opacity: 0; }
          100% { transform: scale(1); opacity: 0.5; }
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes modalIn {
          from { opacity: 0; transform: scale(0.9); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes shake {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(-5deg); }
          75% { transform: rotate(5deg); }
        }
        .card-enter { animation: slideIn 0.4s ease-out forwards; }
        .pulse-bg { animation: pulse-ring 2s ease-in-out infinite; }
        .shake-icon { animation: shake 0.5s ease-in-out infinite; }
        .btn-hover { transition: all 0.2s ease; }
        .btn-hover:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(0,0,0,0.2); }
        .card-transition { transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); }
        .card-transition:hover { transform: translateY(-4px); }
        .repartidor-card { 
          transition: all 0.2s ease; 
          cursor: pointer;
        }
        .repartidor-card:hover { 
          transform: scale(1.05); 
          box-shadow: 0 8px 25px rgba(0,0,0,0.15); 
        }
        .repartidor-card.selected { 
          background: ${LIST_THEME.primaryGradient} !important; 
          color: white !important;
          border-color: ${LIST_THEME.blueDeep} !important;
        }
        .modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0,0,0,0.7);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          animation: fadeIn 0.2s ease;
        }
        .modal-content {
          animation: modalIn 0.3s ease;
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>

      {/* 🔥 MODAL PARA SELECCIONAR REPARTIDOR */}
      {modalRepartidor && (
        <div 
          className="modal-overlay admin-viewport-dialog"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setModalRepartidor(null);
              setRepartidorSeleccionado(null);
            }
          }}
        >
          <div
            className="modal-content admin-viewport-dialog__panel"
            role="dialog"
            aria-modal="true"
            aria-label="Seleccionar repartidor"
            style={{
            background: 'white',
            borderRadius: '24px',
            padding: '32px',
            width: '90%',
            maxWidth: '600px',
            maxHeight: '90vh',
            overflow: 'auto',
            boxShadow: '0 25px 50px rgba(0,0,0,0.3)'
          }}>
            <div className="admin-dialog-header" style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '24px'
            }}>
              <div>
                <h2 style={{ 
                  margin: '0 0 4px 0', 
                  fontSize: '24px', 
                  fontWeight: 800, 
                  color: '#1e293b' 
                }}>
                  {pedidos.find(p => p.firebaseKey === modalRepartidor)?.estado === 'Enviado' 
                    ? 'Cambiar Repartidor' 
                    : 'Enviar Pedido'}
                </h2>
                <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>
                  Pedido #{formatOrderNumber(pedidos.find(p => p.firebaseKey === modalRepartidor))}
                </p>
              </div>
              <button
                onClick={() => {
                  setModalRepartidor(null);
                  setRepartidorSeleccionado(null);
                }}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  border: 'none',
                  background: '#f1f5f9',
                  color: '#64748b',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.target.style.background = '#e2e8f0';
                  e.target.style.color = '#1e293b';
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = '#f1f5f9';
                  e.target.style.color = '#64748b';
                }}
              >
                {Icons.close}
              </button>
            </div>

            {pedidos.find(p => p.firebaseKey === modalRepartidor)?.repartidor && (
              <div style={{
                background: '#f1f5f9',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '20px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px'
              }}>
                <span style={{ fontSize: '24px' }}>🛵</span>
                <div>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>
                    Repartidor Actual
                  </div>
                  <div style={{ fontSize: '16px', fontWeight: 800, color: '#1e293b' }}>
                    {pedidos.find(p => p.firebaseKey === modalRepartidor)?.repartidor}
                  </div>
                </div>
              </div>
            )}

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
              gap: '12px',
              marginBottom: '24px'
            }}>
              {availableDrivers.map((repartidor) => (
                <button
                  key={repartidor.code}
                  type="button"
                  onClick={() => setRepartidorSeleccionado(repartidor)}
                  className={`repartidor-card ${repartidorSeleccionado?.code === repartidor.code ? 'selected' : ''}`}
                  style={{
                    padding: '20px 12px',
                    borderRadius: '16px',
                    border: '2px solid',
                    borderColor: repartidorSeleccionado?.code === repartidor.code ? '#6366f1' : '#e2e8f0',
                    background: repartidorSeleccionado?.code === repartidor.code
                      ? 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)' 
                      : '#f8fafc',
                    color: repartidorSeleccionado?.code === repartidor.code ? 'white' : '#475569',
                    fontWeight: repartidorSeleccionado?.code === repartidor.code ? 800 : 700,
                    fontSize: '14px',
                    cursor: 'pointer',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '8px',
                    minHeight: '100px',
                    justifyContent: 'center'
                  }}
                >
                  <span style={{ fontSize: '32px' }}>Moto</span>
                  <span style={{ lineHeight: '1.3' }}>{repartidor.name}</span>
                  <span style={{ fontSize: '11px', opacity: 0.75 }}>{repartidor.code}</span>
                </button>
              ))}
            </div>

            {availableDrivers.length === 0 && (
              <div style={{ margin: '-8px 0 24px', color: '#b45309', fontWeight: 800 }}>
                No hay entregadores activos asignados a esta sucursal.
              </div>
            )}

            <div className="admin-dialog-actions" style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => {
                  setModalRepartidor(null);
                  setRepartidorSeleccionado(null);
                }}
                style={{
                  flex: 1,
                  padding: '16px',
                  borderRadius: '12px',
                  border: '2px solid #e2e8f0',
                  background: 'white',
                  color: '#64748b',
                  fontWeight: 700,
                  fontSize: '15px',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  if (repartidorSeleccionado) {
                    handleEnviarPedido(modalRepartidor, repartidorSeleccionado);
                  }
                }}
                disabled={!repartidorSeleccionado}
                style={{
                  flex: 2,
                  padding: '16px',
                  borderRadius: '12px',
                  border: 'none',
                  background: repartidorSeleccionado 
                    ? 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)' 
                    : '#cbd5e1',
                  color: 'white',
                  fontWeight: 800,
                  fontSize: '16px',
                  cursor: repartidorSeleccionado ? 'pointer' : 'not-allowed',
                  transition: 'all 0.2s',
                  boxShadow: repartidorSeleccionado ? '0 8px 25px rgba(99, 102, 241, 0.4)' : 'none'
                }}
              >
                {repartidorSeleccionado 
                  ? (pedidos.find(p => p.firebaseKey === modalRepartidor)?.estado === 'Enviado' 
                      ? `Cambiar a ${repartidorSeleccionado.name}`
                      : `Enviar con ${repartidorSeleccionado.name}`)
                  : 'Selecciona un repartidor'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="lp-root">
        <div className="lp-toolbar" role="toolbar" aria-label="Filtros de pedidos">
          {/* El tipo de servicio se elige antes del estado para evitar mezclar pedidos. */}
          <div className="lp-service" role="group" aria-label="Tipo de servicio">
            {[
              { key: 'delivery', label: 'Delivery', count: orderGroups.delivery.length },
              { key: 'route', label: 'Ruta San Martin', count: orderGroups.route.length }
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                disabled={bulkSendingRoute}
                onClick={() => {
                  setOrderScope(tab.key);
                  setFiltro('por_enviar');
                  setSelectedRouteOrderKeys(new Set());
                  setBulkRouteError('');
                  resetOrderSelection();
                }}
                aria-pressed={orderScope === tab.key}
              >
                {tab.label}
                <small>{tab.count}</small>
              </button>
            ))}
          </div>

          <div className="lp-status-filters admin-orders-status-tabs" role="group" aria-label="Estado de pedidos">
            {[
              { key: 'por_enviar', label: 'Por enviar', count: porEnviarCount },
              { key: 'enviados', label: 'Enviados', count: enviadosCount },
              { key: 'entregados', label: 'Entregados', count: entregadosCount },
              { key: 'cancelados', label: 'Cancelados', count: canceladosCount },
              { key: 'todos', label: 'Todos', count: scopedPedidos.length }
            ].map((tab) => (
              <button key={tab.key} type="button" aria-pressed={filtro === tab.key} disabled={bulkSendingRoute}
                onClick={() => {
                  setFiltro(tab.key);
                  setSelectedRouteOrderKeys(new Set());
                  resetOrderSelection();
                }}>
                {tab.label} <b>{tab.count}</b>
              </button>
            ))}
          </div>

          <label className="lp-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Número, cliente o teléfono"
              aria-label="Buscar pedido"
            />
          </label>
        </div>

        {orderScope === 'route' && (filtro === 'por_enviar' || filtro === 'todos') && (
          <section className="lp-route-bar" aria-label="Envio de pedidos Ruta San Martin">
            <div>
              <strong>Salida Ruta San Martin</strong>
              <span>
                {selectedRouteOrders.length} seleccionados de {sendableRouteOrders.length} preparados. Los no seleccionados seguiran pendientes.
              </span>
              {!routeDriver && <div className="lp-route-bar__error">El repartidor Ruta San Martin no esta activo.</div>}
              {bulkRouteError && <div role="alert" className="lp-route-bar__error">{bulkRouteError}</div>}
            </div>
            <div className="lp-route-bar__actions">
              <button type="button" className="lp-btn" onClick={() => setSelectedRouteOrderKeys(new Set(sendableRouteOrders.map((order) => order.firebaseKey)))}
                disabled={bulkSendingRoute || sendableRouteOrders.length === 0}>
                Seleccionar todos los listos
              </button>
              <button type="button" className="lp-btn" onClick={() => setSelectedRouteOrderKeys(new Set())}
                disabled={bulkSendingRoute || selectedRouteOrders.length === 0}>
                Limpiar
              </button>
              <button type="button" className="lp-btn lp-btn--primary" onClick={sendSelectedRouteOrders}
                disabled={bulkSendingRoute || selectedRouteOrders.length === 0 || !routeDriver}>
                {bulkSendingRoute ? 'Enviando...' : `Enviar ${selectedRouteOrders.length} con Ruta`}
              </button>
            </div>
          </section>
        )}

        <div className="lp-workspace" data-detail-open={isPhoneLayout && detailPedido ? 'true' : 'false'}>
          <section className="lp-list" aria-label="Pedidos">
            {pedidosEnLista.length === 0 ? (
              <div className="lp-empty admin-operation-empty">
                <h3>{normalizedSearch ? 'Ningún pedido coincide con la búsqueda' : 'No hay pedidos en este filtro'}</h3>
                <p>
                  {normalizedSearch
                    ? 'Revisá el número, el nombre o el teléfono.'
                    : `Los pedidos de ${orderScope === 'route' ? 'Ruta San Martin' : 'Delivery'} aparecerán aquí automáticamente.`}
                </p>
              </div>
            ) : (
              orderGroupsByStatus.map((group) => (
                <div key={group.status} className="lp-group">
                  <div className="lp-group__head" data-tone={STATUS_TONES[group.status] || 'done'}>
                    <span>{getListStatusConfig({ estado: group.status }).label}</span>
                    <span>{group.orders.length}</span>
                  </div>
                  {group.orders.map((pedido) => renderOrderRow(pedido))}
                </div>
              ))
            )}
          </section>
          {renderOrderDetail(detailPedido)}
        </div>
      </div>
    </div>
  );
}
