import React, { useEffect, useState } from 'react';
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
import { getOrderTraceChannelLabel } from '../services/orderTraceability.js';
import { getOrderPreparerName } from '../services/kitchenStaff';
import { isWrongPinError, verifyStaffPin } from '../services/staffSecurity.js';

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

export default function ListaPedidos({ pedidos = [] }) {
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

    const confirmCancel = window.confirm(`Quieres anular el pedido #${formatOrderNumber(pedido)}?`);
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

  const stats = {
    pendientes: scopedPedidos.filter(p => (p.estado || 'Pendiente') === 'Pendiente').length,
    preparando: scopedPedidos.filter(p => p.estado === 'En preparación').length,
    preparados: scopedPedidos.filter(p => p.estado === 'Preparado').length,
    enviados: enviadosCount,
    entregados: entregadosCount,
    cancelados: canceladosCount
  };

  // Función para obtener color según método de pago
  const getMetodoPagoColor = (metodo) => {
    const colores = {
      'Efectivo': '#10b981', // Verde
      'EFECTIVO': '#10b981',
      'TARJETA': '#3b82f6',
      'POS BAC': '#3b82f6',  // Azul
      'POS BANPRO': '#3b82f6',
      'POS LAFISE': '#3b82f6',
      'LINK DE PAGO': '#8b5cf6', // Púrpura
      'TRANSFERENCIA': '#f59e0b', // Naranja
      'CREDITO': '#ec4899'  // Rosa
    };
    return colores[metodo] || '#64748b'; // Gris por defecto
  };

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

      {/* Header */}
      <div className="admin-orders-header" style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '24px',
        flexWrap: 'wrap',
        gap: '16px',
        animation: 'slideIn 0.5s ease-out'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '16px',
            background: LIST_THEME.primaryGradient,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: `0 10px 25px -5px ${LIST_THEME.shadowStrong}`,
            color: 'white'
          }}>
            {Icons.truck}
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 800, letterSpacing: '-0.5px' }}>
              Lista de Pedidos
            </h1>
            <p style={{ margin: 0, opacity: 0.6, fontSize: '14px', fontWeight: 500 }}>
              {new Date().toLocaleDateString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </p>
          </div>
        </div>

        {/* El tipo de servicio se elige antes del estado para evitar mezclar pedidos. */}
        <div style={{
          display: 'flex',
          gap: '8px',
          background: 'rgba(255,255,255,0.05)',
          padding: '6px',
          borderRadius: '16px',
          border: '1px solid rgba(255,255,255,0.1)'
        }} role="group" aria-label="Tipo de servicio">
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
              }}
              aria-pressed={orderScope === tab.key}
              className="btn-hover"
              style={{
                padding: '12px 20px',
                borderRadius: '12px',
                border: 'none',
                background: orderScope === tab.key ? '#0044c5' : 'transparent',
                color: orderScope === tab.key ? 'white' : '#64748b',
                fontWeight: 700,
                fontSize: '14px',
                cursor: bulkSendingRoute ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.3s ease'
              }}
            >
              {tab.label}
              <span style={{
                background: orderScope === tab.key ? 'rgba(255,255,255,0.2)' : '#e8eef5',
                padding: '2px 8px',
                borderRadius: '10px',
                fontSize: '12px',
                minWidth: '20px',
                textAlign: 'center'
              }}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="admin-orders-status-tabs" role="group" aria-label="Estado de pedidos" style={{
        display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10, marginBottom: 12
      }}>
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
            }}
            style={{
              flex: '0 0 auto', minHeight: 44, padding: '9px 14px', borderRadius: 10,
              border: filtro === tab.key ? '1px solid #0044c5' : '1px solid #d4deea',
              background: filtro === tab.key ? '#eaf2ff' : '#fff',
              color: filtro === tab.key ? '#0044c5' : '#475569', fontWeight: 700,
              cursor: bulkSendingRoute ? 'wait' : 'pointer'
            }}>
            {tab.label} <span style={{ marginLeft: 4 }}>{tab.count}</span>
          </button>
        ))}
      </div>

      {orderScope === 'route' && (filtro === 'por_enviar' || filtro === 'todos') && (
        <section style={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
          gap: 12, padding: '16px 18px', marginBottom: 20, borderRadius: 16,
          background: '#eaf2ff', border: '1px solid #bfd4f6', color: '#082e65'
        }} aria-label="Envio de pedidos Ruta San Martin">
          <div>
            <strong style={{ display: 'block', fontSize: 17 }}>Salida Ruta San Martin</strong>
            <span style={{ fontSize: 14 }}>
              {selectedRouteOrders.length} seleccionados de {sendableRouteOrders.length} preparados. Los no seleccionados seguiran pendientes.
            </span>
            {!routeDriver && <div style={{ color: '#b91c1c', fontWeight: 700 }}>El repartidor Ruta San Martin no esta activo.</div>}
            {bulkRouteError && <div role="alert" style={{ color: '#b91c1c', fontWeight: 700 }}>{bulkRouteError}</div>}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" onClick={() => setSelectedRouteOrderKeys(new Set(sendableRouteOrders.map((order) => order.firebaseKey)))}
              disabled={bulkSendingRoute || sendableRouteOrders.length === 0}
              style={{ minHeight: 44, padding: '10px 14px', borderRadius: 10, border: '1px solid #a8c2e6', background: '#fff', color: '#0044c5', fontWeight: 800, cursor: 'pointer' }}>
              Seleccionar todos los listos
            </button>
            <button type="button" onClick={() => setSelectedRouteOrderKeys(new Set())}
              disabled={bulkSendingRoute || selectedRouteOrders.length === 0}
              style={{ minHeight: 44, padding: '10px 14px', borderRadius: 10, border: '1px solid #a8c2e6', background: '#fff', color: '#0044c5', fontWeight: 800, cursor: 'pointer' }}>
              Limpiar
            </button>
            <button type="button" onClick={sendSelectedRouteOrders}
              disabled={bulkSendingRoute || selectedRouteOrders.length === 0 || !routeDriver}
              style={{ minHeight: 44, padding: '10px 16px', borderRadius: 10, border: 0, background: '#0044c5', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>
              {bulkSendingRoute ? 'Enviando...' : `Enviar ${selectedRouteOrders.length} con Ruta`}
            </button>
          </div>
        </section>
      )}

      {/* Stats Bar */}
      <div className="admin-orders-stats" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: '16px',
        marginBottom: '24px',
        animation: 'slideIn 0.5s ease-out 0.1s both'
      }}>
        {[
          { label: 'Nuevos', value: stats.pendientes, color: '#3b82f6', icon: Icons.clock },
          { label: 'En Prep', value: stats.preparando, color: '#f59e0b', icon: Icons.fire },
          { label: 'Listos', value: stats.preparados, color: '#10b981', icon: Icons.check },
          { label: 'Enviados', value: stats.enviados, color: '#6366f1', icon: Icons.truck },
          { label: 'Entregados', value: stats.entregados, color: '#16a34a', icon: Icons.check },
          { label: 'Cancelados', value: stats.cancelados, color: '#ef4444', icon: Icons.cancel }
        ].map((stat, idx) => (
          <div
            key={stat.label}
            style={{
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '16px',
              padding: '20px',
              border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              animation: `slideIn 0.5s ease-out ${0.1 + idx * 0.05}s both`
            }}
          >
            <div style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: `${stat.color}20`,
              color: stat.color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              {stat.icon}
            </div>
            <div>
              <div style={{ fontSize: '32px', fontWeight: 800, color: stat.color, lineHeight: 1 }}>
                {stat.value}
              </div>
              <div style={{ fontSize: '13px', opacity: 0.6, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                {stat.label}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Orders Grid */}
      {pedidosOrdenados.length === 0 ? (
        <div className="admin-operation-empty" style={{
          textAlign: 'center',
          padding: '60px 20px',
          opacity: 0.5,
          animation: 'slideIn 0.5s ease-out'
        }}>
          <h3 style={{ fontSize: '24px', margin: 0 }}>No hay pedidos en este filtro</h3>
          <p>Los pedidos de {orderScope === 'route' ? 'Ruta San Martin' : 'Delivery'} aparecerán aquí automáticamente.</p>
        </div>
      ) : (
        <div className="admin-orders-grid" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(500px, 1fr))',
          gap: '24px'
        }}>
          {pedidosOrdenados.map((pedido, index) => {
            const status = pedido.estado || 'Pendiente';
            const config = getListStatusConfig(pedido);
            const isAnimating = animatingCards.has(pedido.firebaseKey);
            const metodoPagoColor = getMetodoPagoColor(pedido.metodoPago);
            const pickupOrder = isPickupOrder(pedido);
            const cancellationSource = status === 'Cancelado' ? getCancellationSource(pedido) : null;
            const storeProductItems = getStoreProductItems(pedido);
            const isStructuredStoreOrder = pedido.canal === 'tienda_virtual' &&
              (getStoreDisplayItems(pedido).length > 0 || getStoreRewardItems(pedido).length > 0);
            const canEditOrder = orderScope === 'delivery' && isPorEnviar(pedido);
            const storeSyncEntry = storeSyncState[pedido.firebaseKey] || {};
            
            return (
              <div
                key={pedido.firebaseKey}
                className={`admin-order-card card-enter card-transition ${isAnimating ? 'card-transition' : ''}`}
                style={{
                  background: config.bg,
                  borderRadius: '28px',
                  border: `4px solid ${config.border}`,
                  overflow: 'hidden',
                  position: 'relative',
                  boxShadow: config.shadow,
                  transform: isAnimating ? 'scale(0.98)' : 'scale(1)',
                  opacity: isAnimating ? 0.8 : 1,
                  animationDelay: `${index * 0.05}s`
                }}
              >
                {config.pulse && (
                  <div
                    className="pulse-bg"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: config.color,
                      opacity: 0.15,
                      pointerEvents: 'none'
                    }}
                  />
                )}

                <div style={{ padding: '0', position: 'relative' }}>
                  
                  {/* Header */}
                  <div style={{
                    background: 'rgba(255,255,255,0.95)',
                    padding: '24px 28px',
                    borderBottom: `3px solid ${config.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '20px',
                    flexWrap: 'wrap'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      <div 
                        className={config.pulse ? 'shake-icon' : ''}
                        style={{
                          width: '56px',
                          height: '56px',
                          borderRadius: '16px',
                          background: config.color,
                          color: 'white',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: `0 8px 20px ${config.color}50`,
                          fontSize: '28px',
                          fontWeight: 900
                        }}
                      >
                        #{formatOrderNumber(pedido)}
                      </div>
                      <div>
                        <div style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 16px',
                          borderRadius: '20px',
                          background: config.color,
                          color: 'white',
                          fontSize: '13px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.5px',
                          marginBottom: '6px'
                        }}>
                          {config.icon}
                          {config.label}
                        </div>
                        <div style={{ 
                          fontSize: '15px', 
                          color: '#475569', 
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px'
                        }}>
                          <span style={{ fontSize: '18px' }}>⏱️</span>
                          {getTimeElapsed(pedido.timestamp)} {status === 'Cancelado'
                            ? 'cancelado'
                            : status === 'Entregado'
                              ? (pickupOrder ? 'recogido' : 'entregado')
                              : status === 'Enviado'
                                ? 'enviado'
                                : 'en cola'}
                        </div>
                      </div>
                    </div>

                    {orderScope === 'route' && status === 'Preparado' && (
                      <label style={{
                        display: 'inline-flex', alignItems: 'center', gap: 10, minHeight: 44,
                        padding: '8px 12px', borderRadius: 10, background: '#eaf2ff',
                        color: '#0044c5', fontWeight: 800, cursor: 'pointer'
                      }}>
                        <input
                          type="checkbox"
                          checked={selectedRouteOrderKeys.has(pedido.firebaseKey)}
                          onChange={() => toggleRouteOrder(pedido.firebaseKey)}
                          disabled={bulkSendingRoute}
                          aria-label={`Seleccionar pedido ${formatOrderNumber(pedido)} para Ruta San Martin`}
                          style={{ width: 22, height: 22, accentColor: '#0044c5' }}
                        />
                        Incluir en salida
                      </label>
                    )}

                    {pedido.repartidor && (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        padding: '14px 20px',
                        background: 'white',
                        borderRadius: '16px',
                        border: `2px solid ${config.color}30`,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.05)'
                      }}>
                        <div style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '50%',
                          background: `linear-gradient(135deg, ${config.color}20, ${config.color}40)`,
                          color: config.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '20px'
                        }}>
                          🛵
                        </div>
                        <div>
                          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                            Repartidor
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 800, color: '#1e293b' }}>
                            {pedido.repartidor}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {isPoketPaymentConfirmed(pedido) && (
                    <div style={{ padding: '18px 28px 0' }}>
                      <PoketPaymentBadge order={pedido} />
                    </div>
                  )}

                  {/* Contenido */}
                  <div className="store-order-card-body" style={{ padding: '28px' }}>
                    {/* Info Cliente + Método de Pago */}
                    <div style={{ 
                      marginBottom: '24px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '16px',
                      flexWrap: 'wrap'
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '12px 18px',
                        background: 'rgba(255,255,255,0.8)',
                        borderRadius: '12px',
                        fontSize: '17px',
                        fontWeight: 800,
                        color: '#1e293b'
                      }}>
                        <span style={{ fontSize: '20px' }}>👤</span>
                        {pedido.cliente}
                      </div>
                      
                      {/* 🔥 MÉTODO DE PAGO AGREGADO */}
                      {pedido.canal === 'tienda_virtual' && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(249, 115, 22, 0.14)',
                          borderRadius: '10px',
                          border: '1px solid rgba(249, 115, 22, 0.28)',
                          color: '#f97316',
                          fontSize: '14px',
                          fontWeight: 800
                        }}>
                          {getOrderTraceChannelLabel(pedido)}
                        </div>
                      )}
                      {cancellationSource && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: cancellationSource.key === 'cliente'
                            ? 'rgba(239, 68, 68, 0.14)'
                            : 'rgba(185, 28, 28, 0.12)',
                          borderRadius: '10px',
                          border: '1px solid rgba(239, 68, 68, 0.3)',
                          color: '#b91c1c',
                          fontSize: '14px',
                          fontWeight: 900
                        }}>
                          {cancellationSource.label}
                        </div>
                      )}
                      {pedido.canal === 'tienda_virtual' && pedido.storeBranchName && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(12, 77, 136, 0.12)',
                          borderRadius: '10px',
                          border: '1px solid rgba(12, 77, 136, 0.22)',
                          color: '#0c4d88',
                          fontSize: '14px',
                          fontWeight: 900
                        }}>
                          SUCURSAL: {pedido.storeBranchShortName || pedido.storeBranchCity || pedido.storeBranchName}
                        </div>
                      )}
                      {isRouteSanMartinOrder(pedido) && (
                        <div style={{ padding: '10px 16px', background: '#e8f1ff', borderRadius: 10, color: '#0044c5', fontWeight: 900 }}>
                          RUTA SAN MARTIN · Entrega {pedido.scheduledDeliveryDate} · {pedido.scheduledWindowLabel || 'Franja pendiente'}
                        </div>
                      )}
                      {pickupOrder && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(34, 197, 94, 0.14)',
                          borderRadius: '10px',
                          border: '1px solid rgba(34, 197, 94, 0.24)',
                          color: '#16a34a',
                          fontSize: '14px',
                          fontWeight: 800
                        }}>
                          PEDIDO PICKUP
                        </div>
                      )}
                      {pedido.deliveryManualWithoutPin && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(245, 158, 11, 0.14)',
                          borderRadius: '10px',
                          border: '1px solid rgba(245, 158, 11, 0.32)',
                          color: '#b45309',
                          fontSize: '14px',
                          fontWeight: 900
                        }}>
                          ENTREGA MANUAL SIN PIN - TARIFA PENDIENTE
                        </div>
                      )}
                      {pedido.canal === 'tienda_virtual' && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(79, 70, 229, 0.12)',
                          borderRadius: '10px',
                          border: '1px solid rgba(79, 70, 229, 0.22)',
                          color: '#4f46e5',
                          fontSize: '14px',
                          fontWeight: 800
                        }}>
                          {pedido?.sicarQuote?.cotId
                            ? `Cotizacion SICAR #${pedido.sicarQuote.cotId}`
                            : pedido?.sicarQuote?.status === 'pending'
                              ? 'Cotizacion SICAR en cola'
                              : 'Pendiente cotizacion SICAR'}
                        </div>
                      )}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '10px 16px',
                        background: `${metodoPagoColor}15`,
                        borderRadius: '10px',
                        border: `2px solid ${metodoPagoColor}30`,
                        color: metodoPagoColor,
                        fontSize: '14px',
                        fontWeight: 800,
                        fontFamily: 'monospace'
                      }}>
                        <span style={{ fontSize: '16px' }}>{Icons.creditCard}</span>
                        {pedido.metodoPago || 'Efectivo'}
                      </div>

                      <div style={{
                        padding: '10px 16px',
                        background: 'rgba(255,255,255,0.6)',
                        borderRadius: '10px',
                        fontSize: '14px',
                        fontWeight: 700,
                        color: '#64748b',
                        fontFamily: 'monospace'
                      }}>
                        {pedido.clienteCodigo || 'Sin código'}
                      </div>
                      {pedido.telefono && (
                        <a
                          href={`tel:${String(pedido.telefono).replace(/[^\d+]/g, '')}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '10px 16px',
                            background: 'rgba(16, 185, 129, 0.12)',
                            borderRadius: '10px',
                            fontSize: '14px',
                            fontWeight: 700,
                            color: '#15803d',
                            textDecoration: 'none'
                          }}>
                          Llamar {pedido.telefono}
                        </a>
                      )}
                      {pedido.telefono && buildCustomerWhatsappPhone(pedido.telefono) && (
                        <a
                          href={`https://wa.me/${buildCustomerWhatsappPhone(pedido.telefono)}?text=${encodeURIComponent(
                            `Hola ${pedido.cliente || ''}, te contactamos de Carnes San Martin sobre tu pedido #${formatOrderNumber(pedido)}.`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '10px 16px',
                            background: 'rgba(34, 197, 94, 0.14)',
                            borderRadius: '10px',
                            border: '1px solid rgba(34, 197, 94, 0.26)',
                            fontSize: '14px',
                            fontWeight: 800,
                            color: '#15803d',
                            textDecoration: 'none'
                          }}
                        >
                          WhatsApp
                        </a>
                      )}
                      {pedido.total && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(245, 158, 11, 0.12)',
                          borderRadius: '10px',
                          fontSize: '14px',
                          fontWeight: 700,
                          color: '#fbbf24'
                        }}>
                          TOTAL C${Number(pedido.total).toFixed(2)}
                        </div>
                      )}
                      {pedido.direccion && pedido.direccion !== '-' && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '10px 16px',
                          background: 'rgba(59, 130, 246, 0.1)',
                          borderRadius: '10px',
                          fontSize: '14px',
                          fontWeight: 600,
                          color: '#3b82f6'
                        }}>
                          {Icons.mapPin}
                          {pedido.direccion}
                        </div>
                      )}
                      {hasLocation(pedido.ubicacion) && (
                        <a
                          href={buildGoogleMapsPlaceUrl(pedido.ubicacion)}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '10px 16px',
                            background: 'rgba(99, 102, 241, 0.14)',
                            borderRadius: '10px',
                            fontSize: '14px',
                            fontWeight: 800,
                            color: '#4f46e5',
                            textDecoration: 'none'
                          }}
                        >
                          Abrir mapa
                        </a>
                      )}
                    </div>

                    {pedido.cocinero && (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        marginBottom: '20px',
                        padding: '14px 18px',
                        background: 'rgba(245, 158, 11, 0.1)',
                        borderRadius: '14px',
                        border: '2px solid rgba(245, 158, 11, 0.2)'
                      }}>
                        <span style={{ fontSize: '24px' }}>👨‍🍳</span>
                        <div>
                          <div style={{ fontSize: '11px', color: '#d97706', fontWeight: 700, textTransform: 'uppercase' }}>
                            Preparado por
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 800, color: '#92400e' }}>
                            {getOrderPreparerName(pedido)}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="store-order-detail-panel" style={{
                      background: 'white',
                      borderRadius: '20px',
                      padding: '28px',
                      marginBottom: '24px',
                      boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
                      border: `3px solid ${config.border}60`
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        marginBottom: '16px',
                        fontSize: '12px',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        letterSpacing: '1px',
                        color: config.color
                      }}>
                        <span style={{ fontSize: '16px' }}>📝</span>
                        Detalle del Pedido
                      </div>
                      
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
                              className="btn-hover"
                              style={{
                                width: '100%', minHeight: '48px', marginTop: '16px', padding: '12px 16px',
                                borderRadius: '12px', border: 'none', background: '#0044c5', color: '#fff',
                                fontWeight: 800, fontSize: '15px', cursor: storeSyncEntry.busy ? 'wait' : 'pointer',
                                opacity: storeSyncEntry.busy ? 0.7 : 1,
                              }}
                            >
                              {storeSyncEntry.busy ? 'Sincronizando cotización...' : 'Guardar cantidades y sincronizar SICAR'}
                            </button>
                          )}
                          {storeSyncEntry.error && <p role="alert" style={{ color: '#b91c1c', fontWeight: 700 }}>{storeSyncEntry.error}</p>}
                          {storeSyncEntry.success && <p role="status" style={{ color: '#047857', fontWeight: 700 }}>{storeSyncEntry.success}</p>}
                        </>
                      ) : editingId === pedido.firebaseKey && canEditOrder ? (
                        <div>
                          <textarea
                            value={editText}
                            onChange={(event) => setEditText(event.target.value)}
                            aria-label="Editar detalle del pedido"
                            style={{
                              boxSizing: 'border-box', width: '100%', minHeight: '160px', resize: 'vertical',
                              border: '2px solid #a6bee2', borderRadius: '12px', padding: '14px',
                              color: '#0f172a', background: '#fff', fontSize: '16px', lineHeight: 1.5,
                            }}
                          />
                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px' }}>
                            <button type="button" onClick={() => {
                              updateCampo(pedido.firebaseKey, 'pedido', editText);
                              setEditingId(null);
                            }} style={{ minHeight: '44px', flex: '1 1 140px', border: 0, borderRadius: '10px', background: '#0044c5', color: '#fff', fontWeight: 800 }}>
                              Guardar cambios
                            </button>
                            <button type="button" onClick={() => setEditingId(null)} style={{ minHeight: '44px', flex: '1 1 100px', border: '1px solid #cbd5e1', borderRadius: '10px', background: '#fff', color: '#334155', fontWeight: 700 }}>
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <pre style={{
                            margin: 0,
                            fontFamily: "'Segoe UI', system-ui, sans-serif",
                            fontSize: '17px',
                            lineHeight: 1.55,
                            color: status === 'Cancelado' ? '#64748b' : '#0f172a',
                            fontWeight: 700,
                            whiteSpace: 'pre-wrap',
                            overflowWrap: 'anywhere',
                          }}>
                            {getPedidoDetalle(pedido) || 'Sin detalle'}
                          </pre>
                          {canEditOrder && pedido.canal !== 'tienda_virtual' && (
                            <button type="button" onClick={() => {
                              setEditingId(pedido.firebaseKey);
                              setEditText(String(pedido.pedido || '').trim());
                            }} style={{ minHeight: '44px', marginTop: '14px', padding: '10px 16px', border: '1px solid #a6bee2', borderRadius: '10px', background: '#f2f7ff', color: '#0044c5', fontWeight: 800, cursor: 'pointer' }}>
                              Editar pedido
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {pedido.canal === 'tienda_virtual' && status !== 'Cancelado' && (
                      <div style={{
                        marginBottom: '24px',
                        display: 'grid',
                        gap: '12px'
                      }}>
                        <div style={{
                          padding: '14px 16px',
                          borderRadius: '14px',
                          border: '1px solid rgba(37, 99, 235, 0.18)',
                          background: 'rgba(37, 99, 235, 0.08)',
                          color: '#1e3a8a',
                          fontWeight: 700,
                          fontSize: '13px',
                          lineHeight: 1.5
                        }}>
                          La app se actualiza automaticamente cuando guardas cambios en la cotizacion de SICAR.
                        </div>
                        <button
                          type="button"
                          onClick={() => handleActualizarTotalWhatsapp(pedido)}
                          className="btn-hover"
                          disabled={isQuoteActionBusy(pedido.firebaseKey, 'whatsapp')}
                          style={{
                            padding: '16px 18px',
                            borderRadius: '14px',
                            border: '2px solid rgba(22, 163, 74, 0.22)',
                            background: 'rgba(22, 163, 74, 0.1)',
                            color: '#15803d',
                            fontWeight: 800,
                            fontSize: '14px',
                            cursor: isQuoteActionBusy(pedido.firebaseKey, 'whatsapp') ? 'wait' : 'pointer',
                            opacity: isQuoteActionBusy(pedido.firebaseKey, 'whatsapp') ? 0.7 : 1
                          }}
                        >
                          {isQuoteActionBusy(pedido.firebaseKey, 'whatsapp')
                            ? 'Preparando WhatsApp desde SICAR...'
                            : 'Actualizar total por WhatsApp'}
                        </button>
                      </div>
                    )}

                    {status === 'Preparado' && pickupOrder && (
                      <div style={{ marginBottom: '20px' }}>
                        <button
                          onClick={() => handleMarcarRecogido(pedido)}
                          className="btn-hover"
                          style={{
                            width: '100%',
                            padding: '18px 24px',
                            borderRadius: '14px',
                            border: '2px dashed #16a34a',
                            background: 'rgba(22, 163, 74, 0.1)',
                            color: '#15803d',
                            fontWeight: 800,
                            fontSize: '16px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '12px'
                          }}
                        >
                          <span style={{ fontSize: '24px' }}>OK</span>
                          Marcar como Recogido
                        </button>
                      </div>
                    )}

                    {status === 'Preparado' && !pickupOrder && (
                      <div style={{ marginBottom: '20px' }}>
                        <button
                          onClick={() => {
                            setModalRepartidor(pedido.firebaseKey);
                            setRepartidorSeleccionado(null);
                          }}
                          className="btn-hover"
                          style={{
                            width: '100%',
                            padding: '18px 24px',
                            borderRadius: '14px',
                            border: '2px dashed #6366f1',
                            background: 'rgba(99, 102, 241, 0.1)',
                            color: '#4f46e5',
                            fontWeight: 800,
                            fontSize: '16px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '12px'
                          }}
                        >
                          <span style={{ fontSize: '24px' }}>🛵</span>
                          Enviar Pedido
                        </button>
                      </div>
                    )}

                    {status !== 'Entregado' && status !== 'Cancelado' && (
                      <div style={{ marginBottom: status === 'Enviado' ? '20px' : '24px' }}>
                        <button
                          onClick={() => handleCancelarPedido(pedido)}
                          className="btn-hover"
                          style={{
                            width: '100%',
                            padding: '14px 24px',
                            borderRadius: '14px',
                            border: '2px solid #fecaca',
                            background: 'rgba(255, 255, 255, 0.72)',
                            color: '#dc2626',
                            fontWeight: 800,
                            fontSize: '15px',
                            cursor: 'pointer'
                          }}
                        >
                          Anular Pedido
                        </button>
                      </div>
                    )}

                    {status === 'Enviado' && (
                      <div style={{ marginBottom: '20px' }}>
                        <button
                          onClick={() => {
                            setModalRepartidor(pedido.firebaseKey);
                            setRepartidorSeleccionado(null);
                          }}
                          className="btn-hover"
                          style={{
                            width: '100%',
                            padding: '18px 24px',
                            borderRadius: '14px',
                            border: '2px solid #6366f1',
                            background: 'white',
                            color: '#4f46e5',
                            fontWeight: 800,
                            fontSize: '16px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '12px'
                          }}
                        >
                          <span style={{ fontSize: '24px' }}>🔄</span>
                          Cambiar Repartidor
                        </button>
                        <button
                          onClick={() => handleCancelarEnvio(pedido.firebaseKey)}
                          className="btn-hover"
                          style={{
                            width: '100%',
                            marginTop: '10px',
                            padding: '14px 24px',
                            borderRadius: '14px',
                            border: '2px solid #fee2e2',
                            background: 'transparent',
                            color: '#ef4444',
                            fontWeight: 700,
                            fontSize: '14px',
                            cursor: 'pointer'
                          }}
                        >
                          Cancelar Envío - Volver a Preparado
                        </button>
                      </div>
                    )}

                    <div style={{
                      marginTop: '24px',
                      paddingTop: '20px',
                      borderTop: `2px dashed ${config.border}50`,
                      display: 'flex',
                      gap: '16px',
                      fontSize: '13px',
                      color: '#64748b',
                      fontWeight: 600,
                      flexWrap: 'wrap'
                    }}>
                      {pedido.timestampPreparacion && (
                        <div style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          gap: '6px',
                          padding: '8px 12px',
                          background: 'rgba(245, 158, 11, 0.1)',
                          borderRadius: '8px',
                          color: '#d97706'
                        }}>
                          <span>🕐</span>
                          <span>Prep: {pedido.timestampPreparacion}</span>
                        </div>
                      )}
                      {pedido.timestampPreparado && (
                        <div style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          gap: '6px',
                          padding: '8px 12px',
                          background: 'rgba(16, 185, 129, 0.1)',
                          borderRadius: '8px',
                          color: '#059669'
                        }}>
                          <span>✅</span>
                          <span>Listo: {pedido.timestampPreparado}</span>
                        </div>
                      )}
                      {pedido.timestampEnviado && (
                        <div style={{ 
                          display: 'flex', 
                          alignItems: 'center', 
                          gap: '6px',
                          padding: '8px 12px',
                          background: 'rgba(99, 102, 241, 0.1)',
                          borderRadius: '8px',
                          color: '#4f46e5'
                        }}>
                          <span>🚚</span>
                          <span>Envío: {pedido.timestampEnviado}</span>
                        </div>
                      )}
                      {pedido.timestampEntregado && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '8px 12px',
                          background: 'rgba(22, 163, 74, 0.1)',
                          borderRadius: '8px',
                          color: '#16a34a'
                        }}>
                          <span>OK</span>
                          <span>{pickupOrder ? 'Recogido' : 'Entregado'}: {pedido.timestampEntregado}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
