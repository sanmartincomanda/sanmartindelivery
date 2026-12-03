import React from 'react';
import { Icon } from '../shared/ui.jsx';
import { MANAGER_GROUPS } from '../manager/managerNavigation.js';
import '../shared/internalTheme.css';

const ROLE_SHORT = { admin: 'Maestro', branch_admin: 'Sucursal', operator: 'Operador', kitchen: 'Cocina' };

const COMANDA_MAP = [
  {
    id: 'pedidos',
    label: 'Pedidos',
    icon: 'orders',
    roles: ['admin', 'branch_admin', 'operator'],
    tools: [
      { label: 'Delivery (incluye retiro en tienda)', today: 'Pedidos › Delivery' },
      { label: 'Ruta San Martín, con salida por lote y pendientes de días anteriores', today: 'Pedidos › Ruta San Martín' },
      { label: 'Detalle: cantidades, SICAR, repartidor, envío, anulación', today: 'Tarjetas de Pedidos' },
    ],
  },
  {
    id: 'cocina',
    label: 'Cocina',
    icon: 'kitchen',
    roles: ['admin', 'branch_admin', 'operator', 'kitchen'],
    tools: [
      { label: 'Delivery', today: 'Cocina › Delivery' },
      { label: 'Ruta San Martín', today: 'Cocina › Ruta San Martín' },
      { label: 'Asignar preparador y marcar preparado', today: 'Cocina' },
    ],
  },
  {
    id: 'nuevo',
    label: 'Nuevo pedido (acción)',
    icon: 'plus',
    roles: ['admin', 'branch_admin', 'operator'],
    tools: [
      { label: 'Teléfono, WhatsApp y otros canales; Ruta programada', today: 'Botón Nuevo pedido' },
      { label: 'Vinculación de clientes de Whaticket', today: 'Nuevo pedido' },
    ],
  },
];

function RoleChips({ roles }) {
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
      {roles.map((role) => (
        <span key={role} className="sm-tag">{ROLE_SHORT[role] || role}</span>
      ))}
    </span>
  );
}

function AppColumn({ title, subtitle, host, dark, groups }) {
  return (
    <section className="sm-panel" style={{ overflow: 'hidden' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '16px 18px',
          background: dark ? 'var(--sm-navy)' : 'var(--sm-surface)',
          color: dark ? '#fff' : 'var(--sm-text)',
          borderBottom: '1px solid var(--sm-line)',
        }}
      >
        <img src="/tienda/branding/logo-mark.svg" alt="" width="30" height="30" />
        <div style={{ flex: 1 }}>
          <h2 style={{ fontFamily: 'var(--sm-font-display)', fontSize: 20, fontWeight: 700 }}>{title}</h2>
          <p style={{ fontSize: 13, color: dark ? '#a9bdd3' : 'var(--sm-muted)' }}>{subtitle}</p>
        </div>
        <code style={{ fontSize: 12, color: dark ? '#c9d7e6' : 'var(--sm-text-2)' }}>{host}</code>
      </header>
      <div>
        {groups.map((group) => (
          <div key={group.id} style={{ padding: '12px 18px', borderTop: '1px solid var(--sm-line)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Icon name={group.icon} />
              <strong style={{ fontFamily: 'var(--sm-font-display)', fontSize: 16 }}>{group.label}</strong>
              <span style={{ marginLeft: 'auto' }}><RoleChips roles={group.roles} /></span>
            </div>
            <ul style={{ margin: 0, paddingLeft: 26, display: 'grid', gap: 3 }}>
              {group.tools.map((tool) => (
                <li key={tool.label} style={{ fontSize: 13.5 }}>
                  {tool.label}
                  {tool.today && <span style={{ color: 'var(--sm-muted)' }}> · hoy en {tool.today}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function MapScreen() {
  return (
    <div className="sm-app" style={{ padding: 24 }}>
      <div style={{ maxWidth: 1240, margin: '0 auto', display: 'grid', gap: 16 }}>
        <header>
          <h1 style={{ fontFamily: 'var(--sm-font-display)', fontSize: 26, fontWeight: 600 }}>Mapa de Comanda y Delivery Manager</h1>
          <p style={{ color: 'var(--sm-muted)' }}>
            Mismo backend, mismos datos. Tienda virtual y Driver no cambian. Propuesta para aprobación.
          </p>
        </header>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 16 }}>
            <AppColumn
              title="Comanda"
              subtitle="Recibir, preparar y despachar pedidos"
              host="admintv…/comanda · cocina.sanmartinsr.com"
              dark
              groups={COMANDA_MAP}
            />
            <section className="sm-panel" style={{ padding: '14px 18px', display: 'grid', gap: 6 }}>
              <strong style={{ fontFamily: 'var(--sm-font-display)', fontSize: 16 }}>Sin cambios</strong>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 3, fontSize: 13.5 }}>
                <li>Tienda virtual web y apps Android/iPhone (tienda.sanmartinsr.com)</li>
                <li>App Driver de repartidores (driver.sanmartinsr.com)</li>
                <li>crm.sanmartinsr.com sigue abriendo Reportes durante la transición</li>
                <li>Firebase, SICAR, Whaticket, Poket, reglas y funciones de servidor</li>
              </ul>
            </section>
          </div>
          <AppColumn
            title="Delivery Manager"
            subtitle="Administrar el negocio"
            host="admintv.sanmartinsr.com"
            groups={MANAGER_GROUPS}
          />
        </div>
      </div>
    </div>
  );
}
