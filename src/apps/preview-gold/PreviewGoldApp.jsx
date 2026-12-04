import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './goldPreview.css';
import AdminInvoices from './AdminInvoices.jsx';
import CashierDisplay, { CashierSetup } from './CashierDisplay.jsx';
import {
  ClaimScreen,
  HowItWorksScreen,
  MembershipScreen,
  MovementsScreen,
  PrizesScreen,
  ScanScreen,
} from './StoreScreens.jsx';

/*
 * Miembro Gold design preview with SIMULATED data. It imports no Firebase,
 * SICAR or service code. Navigation uses plain #hash names only.
 * The preview bar scrolls with the page (not sticky), so it never covers the
 * screens' own sticky headers, sheets or modals.
 */
const SCREENS = [
  {
    id: 'membresia',
    label: 'Membresía',
    states: [
      { id: 'membresia', label: 'Con puntos' },
      { id: 'membresia-vencimiento', label: 'Aviso de vencimiento' },
      { id: 'membresia-negativo', label: 'Saldo negativo' },
    ],
  },
  {
    id: 'escanear',
    label: 'Escanear',
    states: [
      { id: 'escanear', label: 'Cámara' },
      { id: 'escanear-leyendo', label: 'Revisando' },
      { id: 'escanear-denegada', label: 'Permiso negado' },
      { id: 'escanear-sin-conexion', label: 'Sin conexión' },
    ],
  },
  {
    id: 'factura',
    label: 'Factura',
    states: [
      { id: 'factura', label: 'Sin sesión' },
      { id: 'factura-iniciar-sesion', label: 'Iniciar sesión' },
      { id: 'factura-confirmar', label: 'Confirmar' },
      { id: 'factura-acreditados', label: 'Puntos acreditados' },
      { id: 'factura-ya-reclamada', label: 'Ya la sumaste' },
      { id: 'factura-reclamada-otro', label: 'Usada por otra cuenta' },
      { id: 'factura-vencida', label: 'Vencida' },
      { id: 'factura-otro-cliente', label: 'Otro cliente' },
      { id: 'factura-revision', label: 'En revisión' },
      { id: 'factura-anulada', label: 'Anulada' },
      { id: 'factura-devuelta', label: 'Devuelta' },
    ],
  },
  {
    id: 'premios',
    label: 'Mis premios',
    states: [
      { id: 'premios', label: 'Con puntos' },
      { id: 'premios-negativo', label: 'Saldo negativo' },
    ],
  },
  {
    id: 'movimientos',
    label: 'Mis movimientos',
    states: [
      { id: 'movimientos', label: 'Lista' },
      { id: 'movimientos-detalle', label: 'Compra en tienda' },
      { id: 'movimientos-devolucion', label: 'Ajuste por devolución' },
      { id: 'movimientos-online', label: 'Pedido online' },
      { id: 'movimientos-vencimiento', label: 'Vencimiento' },
      { id: 'movimientos-anulacion', label: 'Anulación' },
    ],
  },
  { id: 'como-funciona', label: 'Cómo funciona' },
  {
    id: 'caja',
    label: 'Pantalla de caja',
    states: [
      { id: 'caja', label: 'Mostrando QR' },
      { id: 'caja-cola', label: 'Con cola' },
      { id: 'caja-elegido', label: 'Elegido en caja' },
      { id: 'caja-elegido-nueva', label: 'Elegido y llega una nueva' },
      { id: 'caja-elegido-sin-qr', label: 'Elegido sin QR' },
      { id: 'caja-pedido-online', label: 'Pedido online' },
      { id: 'caja-acreditados', label: 'Puntos acreditados' },
      { id: 'caja-espera', label: 'En espera' },
      { id: 'caja-sin-conexion', label: 'Sin conexión' },
      { id: 'caja-reconectada', label: 'Al reconectar' },
      { id: 'caja-primera-vez', label: 'Primera vez (instalar)' },
    ],
  },
  { id: 'admin', label: 'Delivery Manager' },
];

const ALL_IDS = SCREENS.flatMap((screen) => [screen.id, ...(screen.states || []).map((state) => state.id)]);
// Links shared before the cashier app replaced the reopen modal.
const OLD_IDS = { 'caja-reabierto': 'caja-elegido' };
const readHash = () => {
  const raw = window.location.hash.replace('#', '');
  const value = OLD_IDS[raw] || raw;
  return ALL_IDS.includes(value) ? value : 'membresia';
};
const screenOf = (id) => SCREENS.find((screen) => id === screen.id || (screen.states || []).some((state) => state.id === id));

const chip = (active) => ({
  flex: 'none',
  padding: '6px 10px',
  borderRadius: 999,
  textDecoration: 'none',
  color: active ? '#fff' : '#142c3c',
  background: active ? '#142c3c' : '#fff',
  border: '1px solid #d8c69a',
});

const simChip = {
  ...chip(false),
  font: 'inherit',
  borderStyle: 'dashed',
  borderColor: '#a2833e',
  cursor: 'pointer',
};

// Preview-only: events the cashier display listens to.
const simulate = (what) => window.dispatchEvent(new CustomEvent('gp-caja-sim', { detail: what }));

function PreviewBar({ current }) {
  const screen = screenOf(current);
  const barRef = useRef(null);
  useLayoutEffect(() => {
    const height = barRef.current?.offsetHeight || 0;
    document.documentElement.style.setProperty('--gp-bar', `${height}px`);
  }, [current]);
  return (
    <div ref={barRef} style={{ position: 'relative', zIndex: 1, background: '#fff7d6', borderBottom: '1px solid #e6cf7a', font: '600 13px/1.3 system-ui, sans-serif', color: '#5c4700' }}>
      <nav aria-label="Pantallas de la vista previa" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', overflowX: 'auto', whiteSpace: 'nowrap' }}>
        <span style={{ marginRight: 6 }}>Vista previa Miembro Gold · datos simulados</span>
        {SCREENS.map((item) => (
          <a key={item.id} href={`#${item.id}`} aria-current={item.id === screen.id ? 'page' : undefined} style={chip(item.id === screen.id)}>
            {item.label}
          </a>
        ))}
      </nav>
      {screen.states && (
        <nav aria-label="Estados" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px 6px', overflowX: 'auto', whiteSpace: 'nowrap', fontWeight: 500 }}>
          <span style={{ marginRight: 6 }}>Estado:</span>
          {screen.states.map((state) => (
            <a key={state.id} href={`#${state.id}`} aria-current={state.id === current ? 'true' : undefined} style={chip(state.id === current)}>
              {state.label}
            </a>
          ))}
          {CASHIER_STATES[current] && !['offline', 'setup'].includes(CASHIER_STATES[current]) && (
            <>
              <span style={{ margin: '0 6px 0 10px' }}>Simular:</span>
              <button type="button" data-sim="invoice" style={simChip} onClick={() => simulate('invoice')}>Factura nueva</button>
              <button type="button" data-sim="claim" style={simChip} onClick={() => simulate('claim')}>Reclamo del QR en pantalla</button>
            </>
          )}
        </nav>
      )}
    </div>
  );
}

const MOVEMENT_STATES = {
  'movimientos-detalle': 'm1',
  'movimientos-devolucion': 'm2',
  'movimientos-online': 'm5',
  'movimientos-vencimiento': 'm6',
  'movimientos-anulacion': 'm8',
};

const CASHIER_STATES = {
  caja: 'showing',
  'caja-cola': 'queue',
  'caja-elegido': 'chosen',
  'caja-elegido-nueva': 'chosenNew',
  'caja-elegido-sin-qr': 'chosenDone',
  'caja-pedido-online': 'online',
  'caja-acreditados': 'claimed',
  'caja-espera': 'waiting',
  'caja-sin-conexion': 'offline',
  'caja-reconectada': 'reconnected',
  'caja-primera-vez': 'setup',
};

function renderScreen(id) {
  if (id === 'membresia') return <MembershipScreen />;
  if (id === 'membresia-vencimiento') return <MembershipScreen variant="expiring" />;
  if (id === 'membresia-negativo') return <MembershipScreen variant="negative" />;
  if (id === 'escanear') return <ScanScreen state="camera" />;
  if (id === 'escanear-leyendo') return <ScanScreen state="reading" />;
  if (id === 'escanear-denegada') return <ScanScreen state="denied" />;
  if (id === 'escanear-sin-conexion') return <ScanScreen state="offline" />;
  if (id === 'factura') return <ClaimScreen state="guest" />;
  if (id === 'factura-confirmar') return <ClaimScreen state="confirm" />;
  if (id === 'factura-acreditados') return <ClaimScreen state="done" />;
  if (id.startsWith('factura-')) return <ClaimScreen state={id.replace('factura-', '')} />;
  if (id === 'premios') return <PrizesScreen />;
  if (id === 'premios-negativo') return <PrizesScreen variant="negative" />;
  if (id === 'movimientos') return <MovementsScreen />;
  if (MOVEMENT_STATES[id]) return <MovementsScreen openId={MOVEMENT_STATES[id]} />;
  if (id === 'como-funciona') return <HowItWorksScreen />;
  if (id === 'caja-primera-vez') return <CashierSetup />;
  if (CASHIER_STATES[id]) return <CashierDisplay state={CASHIER_STATES[id]} />;
  return <AdminInvoices />;
}

export default function PreviewGoldApp() {
  const [current, setCurrent] = useState(readHash);

  useEffect(() => {
    const onHashChange = () => {
      setCurrent(readHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <>
      <PreviewBar current={current} />
      <div key={current}>{renderScreen(current)}</div>
    </>
  );
}
