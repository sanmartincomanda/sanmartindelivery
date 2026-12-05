import React from 'react';
import { Button, Icon, StatusBadge, formatCordobas } from '../../shared/ui.jsx';

/*
 * Delivery Manager · Inicio (presentational).
 * Every figure and alert must come from data the app already reads; when a
 * source is not available the item is hidden, never estimated.
 */
export default function HomeScreen({ data, onNavigate, comandaHref = '/comanda' }) {
  const shortcuts = [
    { label: 'Nuevo producto', icon: 'catalog', target: ['catalogo', 'productos'] },
    { label: 'Promociones', icon: 'marketing', target: ['marketing', 'promociones'] },
    { label: 'Clientes', icon: 'customers', target: ['clientes', 'tienda'] },
    { label: 'Historial de pedidos', icon: 'reports', target: ['reportes', 'historial'] },
    { label: 'Repartidores', icon: 'truck', target: ['operacion', 'repartidores'] },
    { label: 'Horarios y entrega', icon: 'clock', target: ['operacion', 'horarios'] },
  ];

  return (
    <div className="sm-page">
      <div className="dm-home">
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <section className="sm-panel" aria-labelledby="dm-today">
            <div className="sm-panel__head">
              <h2 id="dm-today">Hoy</h2>
              <a className="sm-btn sm-btn--ghost" href={comandaHref}>
                <Icon name="orders" />
                Ver pedidos en Comanda
              </a>
            </div>
            <dl className="dm-figures">
              <div>
                <dt>Pedidos</dt>
                <dd>{data.ordersToday}</dd>
                <small>{data.ordersYesterdaySameHour} ayer a esta hora</small>
              </div>
              <div>
                <dt>Ventas en línea</dt>
                <dd>{formatCordobas(data.onlineSalesToday)}</dd>
                <small>Tienda virtual y apps</small>
              </div>
              <div>
                <dt>Pendientes ahora</dt>
                <dd>{data.pendingNow}</dd>
                <small>Sin preparador asignado</small>
              </div>
            </dl>
            <p className="dm-figures-note">Los pedidos manuales cuentan en Pedidos, no en Ventas en línea, igual que en Reportes.</p>
          </section>

          <section className="sm-panel" aria-labelledby="dm-alerts">
            <div className="sm-panel__head">
              <h2 id="dm-alerts">Requiere atención</h2>
              <span className="dm-note">{data.alerts.length} avisos</span>
            </div>
            <ul className="dm-alerts">
              {data.alerts.map((alert) => (
                <li key={alert.id} data-tone={alert.tone}>
                  <Icon name={alert.tone === 'warn' ? 'alert' : 'clock'} />
                  <div>
                    <strong>{alert.title}</strong>
                    <small>{alert.detail}</small>
                  </div>
                  <Button>{alert.action}</Button>
                </li>
              ))}
            </ul>
          </section>

          <section className="sm-panel" aria-labelledby="dm-branches">
            <div className="sm-panel__head">
              <h2 id="dm-branches">Sucursales hoy</h2>
              <Button variant="ghost" onClick={() => onNavigate?.('reportes', 'rendimiento')}>Ver rendimiento</Button>
            </div>
            <div className="sm-table-wrap">
              <table className="sm-table dm-branch-table">
                <thead>
                  <tr>
                    <th>Sucursal</th>
                    <th className="is-num">Pedidos</th>
                    <th className="is-num">Ventas en línea</th>
                  </tr>
                </thead>
                <tbody>
                  {data.branches.map((branch) => (
                    <tr key={branch.id}>
                      <td>{branch.name}</td>
                      <td className="is-num">{branch.orders}</td>
                      <td className="is-num">{formatCordobas(branch.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <section className="sm-panel" aria-labelledby="dm-services">
            <div className="sm-panel__head">
              <h2 id="dm-services">Servicios</h2>
            </div>
            <dl className="dm-services">
              {data.services.map((service) => (
                <div key={service.label}>
                  <dt>{service.label}</dt>
                  <dd><StatusBadge tone={service.tone}>{service.value}</StatusBadge></dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="sm-panel" aria-labelledby="dm-shortcuts">
            <div className="sm-panel__head">
              <h2 id="dm-shortcuts">Accesos frecuentes</h2>
            </div>
            <div className="dm-shortcuts">
              {shortcuts.map((item) => (
                <button key={item.label} type="button" onClick={() => onNavigate?.(...item.target)}>
                  <Icon name={item.icon} />
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
