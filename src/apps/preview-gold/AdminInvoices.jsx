import React, { useState } from 'react';
import ManagerShell from '../manager/ManagerShell.jsx';
import { MANAGER_GROUPS } from '../manager/managerNavigation.js';
import { Button, Disclosure, Field, RowMenu, SearchField, Select, Sheet, StatusBadge, formatCordobas } from '../shared/ui.jsx';
import { ADMIN_DISPLAYS, ADMIN_INVOICES, ADMIN_METRICS, GOLD_SETTINGS } from './fixtures.js';

/*
 * Delivery Manager · Fidelización · Miembro Gold · Puntos por factura
 * (presentational, SIMULATED). Recovery actions are exceptional and admin-only.
 */
const STATE_META = {
  showing: { tone: 'sent', label: 'En pantalla' },
  queued: { tone: 'new', label: 'En espera' },
  claimed: { tone: 'done', label: 'Reclamada' },
  review: { tone: 'warn', label: 'En revisión' },
  expired: { tone: 'off', label: 'Vencida' },
  voided: { tone: 'cancel', label: 'Anulada' },
  missed: { tone: 'warn', label: 'No mostrada' },
};

const AUDIT = [
  ['10:42:03', 'Detectada en SICAR', 'venta 48213, status 1, Caja 1'],
  ['10:42:03', 'Calculada', 'C$1,240.00 elegibles, 124 pts, fórmula 2026-09'],
  ['10:42:05', 'En pantalla', 'Granada · Caja 1'],
  ['10:43:10', 'QR abierto', 'Vista previa, sin efecto'],
  ['10:44:02', 'Reclamada', 'Cuenta TV-0001M-K3PX, movimiento earned_inv_granada_gr1_48213'],
];

export default function AdminInvoices() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState('all');
  const [branch, setBranch] = useState('all');
  const [detail, setDetail] = useState(null);

  const rows = ADMIN_INVOICES.filter((item) => {
    if (state !== 'all' && item.state !== state) return false;
    if (branch !== 'all' && item.branch.toLowerCase() !== branch) return false;
    const text = query.trim().toLowerCase();
    return !text || `${item.ref} ${item.customer}`.toLowerCase().includes(text);
  });

  return (
    <ManagerShell groups={MANAGER_GROUPS} activeGroupId="fidelizacion" activeToolId="gold" username="admin" role="admin">
      <nav className="dm-tools" aria-label="Miembro Gold" style={{ padding: '0 24px', marginTop: -1 }}>
        <button type="button">Premios y saldos</button>
        <button type="button" aria-current="page">Puntos por factura</button>
      </nav>

      <div className="sm-page">
        <section className="sm-panel" aria-labelledby="gp-flag">
          <div className="sm-panel__head">
            <h2 id="gp-flag">Puntos por factura</h2>
            <StatusBadge tone="off">Desactivado</StatusBadge>
          </div>
          <p style={{ padding: '12px 16px 16px', margin: 0, color: 'var(--sm-muted)' }}>
            Mientras esté desactivado, ninguna caja muestra QR y nada se acredita. Se activa por sucursal y caja, empezando en modo sombra.
          </p>
        </section>

        <section className="sm-panel" aria-labelledby="gp-today">
          <div className="sm-panel__head">
            <h2 id="gp-today">Hoy</h2>
            <span className="dm-note">Granada leída 10:47:05 · Masaya sin conexión desde 10:12</span>
          </div>
          <dl className="dm-figures" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <div><dt>Facturas reclamadas</dt><dd>{ADMIN_METRICS.claimedInvoices}</dd><small>{ADMIN_METRICS.expired} vencidas sin reclamar</small></div>
            <div><dt>Puntos en tienda</dt><dd>{ADMIN_METRICS.inStorePoints.toLocaleString('en-US')}</dd><small>Por QR de factura</small></div>
            <div><dt>Puntos en línea</dt><dd>{ADMIN_METRICS.onlinePoints.toLocaleString('en-US')}</dd><small>Pedidos enviados o entregados</small></div>
            <div><dt>Por revisar</dt><dd>{ADMIN_METRICS.review + ADMIN_METRICS.pending}</dd><small>{ADMIN_METRICS.review} en revisión, {ADMIN_METRICS.pending} no mostradas</small></div>
          </dl>
        </section>

        <section className="sm-panel" aria-labelledby="gp-displays">
          <div className="sm-panel__head">
            <h2 id="gp-displays">Pantallas de caja</h2>
            <Button variant="ghost" icon="plus">Nueva pantalla</Button>
          </div>
          <div className="sm-table-wrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th>Pantalla</th>
                  <th>Estado</th>
                  <th className="dm-hide-phone">Última lectura</th>
                  <th className="is-num">En espera</th>
                  <th className="is-actions"><span className="sm-visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {ADMIN_DISPLAYS.map((display) => (
                  <tr key={display.id}>
                    <td><strong>{display.label}</strong><div className="dm-note">{display.id}</div></td>
                    <td><StatusBadge tone={display.state === 'on' ? 'on' : 'warn'}>{display.state === 'on' ? 'Conectada' : 'Sin conexión'}</StatusBadge></td>
                    <td className="dm-hide-phone">{display.lastSync}</td>
                    <td className="is-num">{display.queue}</td>
                    <td className="is-actions">
                      <Button variant="ghost">Editar</Button>
                      <RowMenu
                        label={`Más acciones para ${display.label}`}
                        items={[
                          { label: 'Abrir pantalla', icon: 'external' },
                          { label: 'Cambiar clave de la pantalla', icon: 'settings' },
                          { label: 'Desactivar', icon: 'close' },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="sm-panel" aria-labelledby="gp-invoices">
          <div className="sm-panel__head">
            <h2 id="gp-invoices">Facturas</h2>
          </div>
          <div className="sm-toolbar" style={{ padding: '0 16px 12px', flexWrap: 'wrap' }}>
            <SearchField label="Buscar factura" value={query} onChange={setQuery} placeholder="Factura o código de cliente" />
            <Select
              label="Estado"
              value={state}
              onChange={setState}
              options={[{ value: 'all', label: 'Todos los estados' }, ...Object.entries(STATE_META).map(([value, meta]) => ({ value, label: meta.label }))]}
            />
            <Select
              label="Sucursal"
              value={branch}
              onChange={setBranch}
              options={[
                { value: 'all', label: 'Todas las sucursales' },
                { value: 'granada', label: 'Granada' },
                { value: 'masaya', label: 'Masaya' },
                { value: 'nindiri', label: 'Nindirí' },
              ]}
            />
          </div>
          <div className="sm-table-wrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th>Factura</th>
                  <th className="dm-hide-phone">Hora</th>
                  <th className="is-num">Monto elegible</th>
                  <th className="is-num">Puntos</th>
                  <th className="dm-hide-phone">Cliente</th>
                  <th>Estado</th>
                  <th className="is-actions"><span className="sm-visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const meta = STATE_META[item.state];
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.ref}</strong>
                        <div className="dm-note">{item.branch} · Caja {item.caja}</div>
                        {item.note && <div className="dm-note">{item.note}</div>}
                      </td>
                      <td className="dm-hide-phone">{item.time}</td>
                      <td className="is-num">{formatCordobas(item.amount)}</td>
                      <td className="is-num">{item.points}</td>
                      <td className="dm-hide-phone">{item.customer}</td>
                      <td><StatusBadge tone={meta.tone}>{meta.label}</StatusBadge></td>
                      <td className="is-actions">
                        <Button variant="ghost" onClick={() => setDetail(item)}>Ver</Button>
                        <RowMenu
                          label={`Más acciones para la factura ${item.ref}`}
                          items={[
                            ...(item.state === 'review' ? [{ label: 'Resolver revisión', icon: 'check' }] : []),
                            ...(['missed', 'expired'].includes(item.state) ? [{ label: 'Recuperar QR (excepcional)', icon: 'sync' }] : []),
                            ...(item.state === 'claimed' ? [{ label: 'Ajuste manual con motivo', icon: 'edit' }] : []),
                            { label: 'Ver en SICAR (solo lectura)', icon: 'external' },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <Disclosure title="Configuración" summary="Vigencia, tiempos de pantalla y punto de inicio">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <Field label="Equivalencia" hint="Se cambia en Miembro Gold › Premios y saldos. No recalcula facturas anteriores.">
              <input className="sm-input" readOnly value={`C$${GOLD_SETTINGS.amountPerPoint} = ${GOLD_SETTINGS.pointsPerAmount} punto · versión ${GOLD_SETTINGS.formulaVersion}`} />
            </Field>
            <Field label="Vigencia del QR" hint="Desde la compra, aunque la pantalla ya muestre otra.">
              <input className="sm-input" defaultValue="2 horas" />
            </Field>
            <Field label="Tiempo mínimo en pantalla">
              <input className="sm-input" defaultValue="20 segundos" />
            </Field>
            <Field label="Máximo en pantalla sin cola">
              <input className="sm-input" defaultValue="3 minutos" />
            </Field>
            <Field label="Reconexión" hint="Más antiguas quedan como No mostradas.">
              <input className="sm-input" defaultValue="Mostrar compras de los últimos 30 minutos" />
            </Field>
            <Field label="Punto de inicio Granada" hint="Ninguna venta anterior genera puntos.">
              <input className="sm-input" readOnly value="Venta 48100 · 4 dic 2026, 08:00" />
            </Field>
          </div>
        </Disclosure>
      </div>

      {detail && (
        <Sheet title={`Factura ${detail.ref}`} onClose={() => setDetail(null)} onCancel={() => setDetail(null)} saveLabel="Cerrar" onSave={() => setDetail(null)}>
          <dl className="dm-services">
            <div><dt>Identificador</dt><dd>{`granada_${detail.id}`}</dd></div>
            <div><dt>Sucursal y caja</dt><dd>{detail.branch} · Caja {detail.caja}</dd></div>
            <div><dt>Monto elegible</dt><dd>{formatCordobas(detail.amount)}</dd></div>
            <div><dt>Puntos</dt><dd>{detail.points} (fórmula {GOLD_SETTINGS.formulaVersion})</dd></div>
            <div><dt>Cliente</dt><dd>{detail.customer}</dd></div>
            <div><dt>Estado</dt><dd><StatusBadge tone={STATE_META[detail.state].tone}>{STATE_META[detail.state].label}</StatusBadge></dd></div>
          </dl>
          <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Historial</h3>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 14 }}>
            {AUDIT.map(([time, title, info]) => (
              <li key={`${time}-${title}`}><strong>{time}</strong> {title}. <span style={{ color: 'var(--sm-muted)' }}>{info}</span></li>
            ))}
          </ol>
        </Sheet>
      )}
    </ManagerShell>
  );
}
