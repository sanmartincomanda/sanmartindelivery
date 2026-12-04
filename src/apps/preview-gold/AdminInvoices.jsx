import React, { useState } from 'react';
import ManagerShell from '../manager/ManagerShell.jsx';
import { MANAGER_GROUPS } from '../manager/managerNavigation.js';
import { Button, Disclosure, Field, RowMenu, SearchField, Select, Sheet, StatusBadge, formatCordobas } from '../shared/ui.jsx';
import { ADMIN_DISPLAYS, ADMIN_INVOICES, ADMIN_METRICS, GOLD_SETTINGS, formulaLabel } from './fixtures.js';

/*
 * Delivery Manager · Fidelización · Miembro Gold · Puntos por factura
 * (presentational, SIMULATED). Recovery actions are exceptional and admin-only.
 */
const STATE_META = {
  showing: { tone: 'ready', label: 'En pantalla' },
  available: { tone: 'on', label: 'Disponible' },
  claimed: { tone: 'done', label: 'Reclamada' },
  online: { tone: 'sent', label: 'Ya sumó online' },
  review: { tone: 'warn', label: 'En revisión' },
  expired: { tone: 'off', label: 'Vencida' },
  voided: { tone: 'cancel', label: 'Anulada' },
};

// Customer written on the SICAR sale after a claim of a Público en general invoice.
const SICAR_META = {
  updated: { tone: 'on', label: 'Actualizado en SICAR' },
  pending: { tone: 'warn', label: 'Pendiente' },
  blocked: { tone: 'cancel', label: 'No permitido' },
};

const ORIGIN_LABEL = { store: 'En tienda', online: 'En línea' };

const AUDIT = [
  ['10:12:03', 'Detectada en SICAR', 'venta 48231, Caja 3'],
  ['10:12:03', 'Calculada', `C$742.00 elegibles, 74 pts, fórmula ${GOLD_SETTINGS.formulaVersion}`],
  ['10:12:05', 'En pantalla', 'Granada · Caja 3'],
  ['10:13:10', 'QR abierto', 'Vista previa, sin efecto'],
  ['10:14:02', 'Reclamada', 'Cuenta TV-0412R-8QWE, movimiento earned_inv_granada_gr3_48231'],
  ['10:14:04', 'Cliente cambiado en SICAR', 'Público en general → TV-0412R-8QWE. Se puede revertir.'],
];

function SicarCell({ value }) {
  const meta = SICAR_META[value];
  if (!meta) return <span className="dm-note">—</span>;
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

export default function AdminInvoices() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [branch, setBranch] = useState('all');
  const [detail, setDetail] = useState(null);

  const rows = ADMIN_INVOICES.filter((item) => {
    if (state !== 'all' && item.state !== state) return false;
    if (origin !== 'all' && item.origin !== origin) return false;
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
            <StatusBadge tone="on">Piloto activo</StatusBadge>
          </div>
          <p style={{ padding: '12px 16px 16px', margin: 0, color: 'var(--sm-muted)' }}>
            Piloto: <strong style={{ color: 'var(--sm-text)' }}>{GOLD_SETTINGS.pilot}</strong>. Las demás cajas no muestran QR hasta activarlas.
          </p>
        </section>

        <section className="sm-panel" aria-labelledby="gp-today">
          <div className="sm-panel__head">
            <h2 id="gp-today">Hoy</h2>
            <span className="dm-note">Granada · Caja 3 leída 10:47:05</span>
          </div>
          <dl className="dm-figures" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <div><dt>Facturas reclamadas</dt><dd>{ADMIN_METRICS.claimedInvoices}</dd><small>{ADMIN_METRICS.available} disponibles, {ADMIN_METRICS.expired} vencidas</small></div>
            <div><dt>Puntos en tienda</dt><dd>{ADMIN_METRICS.inStorePoints.toLocaleString('en-US')}</dd><small>Por QR de factura</small></div>
            <div><dt>Puntos en línea</dt><dd>{ADMIN_METRICS.onlinePoints.toLocaleString('en-US')}</dd><small>Pedidos enviados o entregados</small></div>
            <div><dt>En revisión</dt><dd>{ADMIN_METRICS.review}</dd><small>Coinciden con un pedido en línea</small></div>
            <div><dt>Saldos negativos</dt><dd>{ADMIN_METRICS.negativeAccounts}</dd><small>Cuentas, −{ADMIN_METRICS.negativePoints} pts en total</small></div>
            <div><dt>Vencimiento</dt><dd>−{ADMIN_METRICS.expiryRun.points}</dd><small>{ADMIN_METRICS.expiryRun.date}: {ADMIN_METRICS.expiryRun.accounts} cuentas, {ADMIN_METRICS.expiryRun.notices} avisos enviados</small></div>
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
                  <th className="is-num">Tickets hoy</th>
                  <th className="is-actions"><span className="sm-visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {ADMIN_DISPLAYS.map((display) => (
                  <tr key={display.id}>
                    <td>
                      <strong>{display.label}</strong>
                      <div className="dm-note">{display.pilot ? 'Piloto · app Puntos Gold en la laptop' : display.id}</div>
                    </td>
                    <td><StatusBadge tone={display.state === 'on' ? 'on' : 'off'}>{display.state === 'on' ? 'Conectada' : 'Sin activar'}</StatusBadge></td>
                    <td className="dm-hide-phone">{display.lastSync}</td>
                    <td className="is-num">{display.today}</td>
                    <td className="is-actions">
                      <Button variant="ghost">Editar</Button>
                      <RowMenu
                        label={`Más acciones para ${display.label}`}
                        items={[
                          { label: 'Abrir pantalla', icon: 'external' },
                          { label: 'Cambiar clave de la pantalla', icon: 'settings' },
                          { label: display.state === 'on' ? 'Desactivar' : 'Activar', icon: display.state === 'on' ? 'close' : 'check' },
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
              label="Origen"
              value={origin}
              onChange={setOrigin}
              options={[
                { value: 'all', label: 'En tienda y en línea' },
                { value: 'store', label: 'En tienda' },
                { value: 'online', label: 'En línea' },
              ]}
            />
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
                  <th className="is-num">Subtotal elegible</th>
                  <th className="is-num">Puntos</th>
                  <th className="dm-hide-phone">Cliente</th>
                  <th className="dm-hide-phone">Cliente en SICAR</th>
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
                        <div className="dm-note">{item.branch} · Caja {item.caja} · {ORIGIN_LABEL[item.origin]}</div>
                        {item.note && <div className="dm-note">{item.note}</div>}
                      </td>
                      <td className="dm-hide-phone">{item.time}</td>
                      <td className="is-num">{formatCordobas(item.amount)}</td>
                      <td className="is-num">{item.points}</td>
                      <td className="dm-hide-phone" style={item.customer.startsWith('TV-') ? { whiteSpace: 'nowrap' } : undefined}>{item.customer}</td>
                      <td className="dm-hide-phone"><SicarCell value={item.sicar} /></td>
                      <td><StatusBadge tone={meta.tone}>{meta.label}</StatusBadge></td>
                      <td className="is-actions">
                        <Button variant="ghost" onClick={() => setDetail(item)}>Ver</Button>
                        <RowMenu
                          label={`Más acciones para la factura ${item.ref}`}
                          items={[
                            ...(item.state === 'review' ? [{ label: 'Resolver revisión', icon: 'check' }] : []),
                            ...(item.state === 'expired' ? [{ label: 'Recuperar QR (excepcional)', icon: 'sync' }] : []),
                            ...(item.state === 'claimed' ? [{ label: 'Ajuste manual con motivo', icon: 'edit' }] : []),
                            ...(item.sicar === 'updated' ? [{ label: 'Revertir cliente en SICAR', icon: 'sync' }] : []),
                            ...(item.sicar === 'pending' ? [{ label: 'Reintentar en SICAR', icon: 'sync' }] : []),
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

        <Disclosure title="Configuración" summary="Piloto, fórmula, vigencia, reconexión, vencimiento y cliente en SICAR">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <Field label="Piloto" hint="Ninguna venta anterior genera puntos por QR.">
              <input className="sm-input" readOnly value={GOLD_SETTINGS.pilot} />
            </Field>
            <Field label="Fórmula" hint={`${GOLD_SETTINGS.formulaBase}. Igual en tienda y en línea. No recalcula movimientos anteriores.`}>
              <input className="sm-input" readOnly value={formulaLabel} />
            </Field>
            <Field label="Vigencia del QR" hint="Desde que se genera. En la caja se vuelve a poner en pantalla con doble clic o Mostrar.">
              <input className="sm-input" readOnly value={GOLD_SETTINGS.qrValidity} />
            </Field>
            <Field label="Tiempo mínimo en pantalla">
              <input className="sm-input" defaultValue="20 segundos" />
            </Field>
            <Field label="Máximo en pantalla sin cola">
              <input className="sm-input" defaultValue="3 minutos" />
            </Field>
            <Field label="Reconexión" hint="Se lee todo lo pendiente. Las atrasadas van a la lista de la caja y no se muestran solas.">
              <input className="sm-input" readOnly value="Leer todo desde la última venta" />
            </Field>
            <Field label="Vencimiento" hint="Desde la última vez que el cliente sumó, nunca antes del piloto. Aviso 7 días antes. No baja de 0 ni toca puntos reservados.">
              <input className="sm-input" readOnly value="3 meses sin sumar: −100 puntos por mes" />
            </Field>
            <Field label="Saldo negativo" hint="Por anulación o devolución con puntos ya canjeados, en tienda y en línea. Sin canjes hasta compensar.">
              <input className="sm-input" readOnly value="Permitido" />
            </Field>
            <Field label="Cliente en SICAR al reclamar" hint="Solo facturas a Público en general. Por confirmar con el diagnóstico de SICAR y el contador; si no se aprueba, el vínculo queda solo en la tienda.">
              <input className="sm-input" readOnly value="Por confirmar" />
            </Field>
          </div>
        </Disclosure>
      </div>

      {detail && (
        <Sheet title={`Factura ${detail.ref}`} onClose={() => setDetail(null)} onCancel={() => setDetail(null)} saveLabel="Cerrar" onSave={() => setDetail(null)}>
          <dl className="dm-services">
            <div><dt>Identificador</dt><dd>{`granada_${detail.id}`}</dd></div>
            <div><dt>Sucursal y caja</dt><dd>{detail.branch} · Caja {detail.caja}</dd></div>
            <div><dt>Origen</dt><dd>{ORIGIN_LABEL[detail.origin]}</dd></div>
            <div><dt>Subtotal elegible</dt><dd>{formatCordobas(detail.amount)}</dd></div>
            <div><dt>Puntos</dt><dd>{detail.points} ({formulaLabel})</dd></div>
            <div><dt>Cliente</dt><dd>{detail.customer}</dd></div>
            <div><dt>Cliente en SICAR</dt><dd><SicarCell value={detail.sicar} /></dd></div>
            <div><dt>Estado</dt><dd><StatusBadge tone={STATE_META[detail.state].tone}>{STATE_META[detail.state].label}</StatusBadge></dd></div>
          </dl>
          <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Historial (ejemplo)</h3>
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
