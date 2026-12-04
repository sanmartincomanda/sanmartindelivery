import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './goldPreview.css';
import AdminInvoices from './AdminInvoices.jsx';
import CashierDisplay from './CashierDisplay.jsx';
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
 */
const SCREENS = [
  { id: 'membresia', label: 'Membresía' },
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
      { id: 'factura-confirmar', label: 'Confirmar' },
      { id: 'factura-acreditados', label: 'Puntos acreditados' },
      { id: 'factura-ya-reclamada', label: 'Ya la sumaste' },
      { id: 'factura-reclamada-otro', label: 'Usada por otra cuenta' },
      { id: 'factura-vencida', label: 'Vencida' },
      { id: 'factura-otro-cliente', label: 'Otro cliente' },
      { id: 'factura-revision', label: 'En revisión' },
      { id: 'factura-anulada', label: 'Anulada' },
    ],
  },
  { id: 'premios', label: 'Mis premios' },
  {
    id: 'movimientos',
    label: 'Mis movimientos',
    states: [
      { id: 'movimientos', label: 'Lista' },
      { id: 'movimientos-detalle', label: 'Detalle de compra' },
    ],
  },
  { id: 'como-funciona', label: 'Cómo funciona' },
  {
    id: 'caja',
    label: 'Pantalla de caja',
    states: [
      { id: 'caja', label: 'Mostrando QR' },
      { id: 'caja-cola', label: 'Con cola' },
      { id: 'caja-acreditados', label: 'Puntos acreditados' },
      { id: 'caja-espera', label: 'En espera' },
      { id: 'caja-sin-conexion', label: 'Sin conexión' },
    ],
  },
  { id: 'admin', label: 'Delivery Manager' },
];

const ALL_IDS = SCREENS.flatMap((screen) => [screen.id, ...(screen.states || []).map((state) => state.id)]);
const readHash = () => {
  const value = window.location.hash.replace('#', '');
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

function PreviewBar({ current }) {
  const screen = screenOf(current);
  const barRef = useRef(null);
  useLayoutEffect(() => {
    const height = barRef.current?.offsetHeight || 0;
    document.documentElement.style.setProperty('--gp-bar', `${height}px`);
  }, [current]);
  return (
    <div ref={barRef} style={{ position: 'sticky', top: 0, zIndex: 80, background: '#fff7d6', borderBottom: '1px solid #e6cf7a', font: '600 13px/1.3 system-ui, sans-serif', color: '#5c4700' }}>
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
        </nav>
      )}
    </div>
  );
}

function renderScreen(id) {
  if (id === 'membresia') return <MembershipScreen />;
  if (id === 'escanear') return <ScanScreen state="camera" />;
  if (id === 'escanear-leyendo') return <ScanScreen state="reading" />;
  if (id === 'escanear-denegada') return <ScanScreen state="denied" />;
  if (id === 'escanear-sin-conexion') return <ScanScreen state="offline" />;
  if (id === 'factura') return <ClaimScreen state="guest" />;
  if (id === 'factura-confirmar') return <ClaimScreen state="confirm" />;
  if (id === 'factura-acreditados') return <ClaimScreen state="done" />;
  if (id.startsWith('factura-')) return <ClaimScreen state={id.replace('factura-', '')} />;
  if (id === 'premios') return <PrizesScreen />;
  if (id === 'movimientos') return <MovementsScreen />;
  if (id === 'movimientos-detalle') return <MovementsScreen openId="m1" />;
  if (id === 'como-funciona') return <HowItWorksScreen />;
  if (id === 'caja') return <CashierDisplay state="showing" />;
  if (id === 'caja-cola') return <CashierDisplay state="queue" />;
  if (id === 'caja-acreditados') return <CashierDisplay state="claimed" />;
  if (id === 'caja-espera') return <CashierDisplay state="waiting" />;
  if (id === 'caja-sin-conexion') return <CashierDisplay state="offline" />;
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
