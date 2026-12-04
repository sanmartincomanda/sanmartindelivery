import React, { useMemo, useState } from 'react';
import { Button, Icon, RowMenu, SearchField, StatusBadge, Tag, formatCordobas, formatQuantity, getOrderStatusMeta } from '../shared/ui.jsx';
import {
  getOrderStage,
  getPrimaryAction,
  getSecondaryActions,
  getWaitingText,
  ORDER_STAGE,
  STAGE_QUEUE_ORDER,
  STATUS_FILTERS,
} from './orderFlow.js';

/*
 * Pedidos screen of Comanda (presentational).
 * Receives order view models and reports intents through `onAction`; the
 * container decides which existing service performs each intent.
 */

const SERVICES = [
  { id: 'delivery', label: 'Delivery' },
  { id: 'route', label: 'Ruta San Martín' },
];

const belongsToService = (order, service) =>
  service === 'route' ? order.channel === 'route' : order.channel !== 'route';

const lineTotal = (item) => Number(item.qty || 0) * Number(item.price || 0);

export function OrdersFilters({ service, onServiceChange, filter, onFilterChange, query, onQueryChange, counts }) {
  return (
    <div className="cm-filters" role="toolbar" aria-label="Filtros de pedidos">
      <div className="cm-service" role="group" aria-label="Servicio">
        {SERVICES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={service === item.id}
            onClick={() => onServiceChange(item.id)}
          >
            {item.label}
            <small>{counts.services[item.id] || 0}</small>
          </button>
        ))}
      </div>
      <div className="cm-status-filters" role="group" aria-label="Estado">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => onFilterChange(item.id)}
          >
            {item.label}
            <b>{counts.filters[item.id] || 0}</b>
          </button>
        ))}
      </div>
      <div style={{ flex: '1 0 220px', maxWidth: 320, marginLeft: 'auto' }}>
        <SearchField label="Buscar pedido" value={query} onChange={onQueryChange} placeholder="Número, cliente o teléfono" />
      </div>
    </div>
  );
}

export function useOrderFilters(orders = [], { initialService = 'delivery' } = {}) {
  const [service, setService] = useState(initialService);
  const [filter, setFilter] = useState('open');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const services = { delivery: 0, route: 0 };
    const filters = {};
    orders.forEach((order) => {
      const stage = getOrderStage(order.status);
      if (!STATUS_FILTERS[0].stages.includes(stage) && stage !== ORDER_STAGE.SENT) return;
      services[order.channel === 'route' ? 'route' : 'delivery'] += 1;
    });
    STATUS_FILTERS.forEach((item) => {
      filters[item.id] = orders.filter(
        (order) => belongsToService(order, service) && (!item.stages || item.stages.includes(getOrderStage(order.status)))
      ).length;
    });
    return { services, filters };
  }, [orders, service]);

  const visible = useMemo(() => {
    const activeFilter = STATUS_FILTERS.find((item) => item.id === filter) || STATUS_FILTERS[0];
    const text = query.trim().toLowerCase();
    return orders
      .filter((order) => belongsToService(order, service))
      .filter((order) => !activeFilter.stages || activeFilter.stages.includes(getOrderStage(order.status)))
      .filter((order) => !text || `${order.number} ${order.customer} ${order.phone}`.toLowerCase().includes(text))
      .sort((left, right) =>
        STAGE_QUEUE_ORDER.indexOf(getOrderStage(left.status)) - STAGE_QUEUE_ORDER.indexOf(getOrderStage(right.status))
      );
  }, [orders, service, filter, query]);

  return { service, setService, filter, setFilter, query, setQuery, counts, visible };
}

function OrderMetaTags({ order }) {
  return (
    <span className="cm-order__meta">
      {order.channel === 'pickup' && <Tag icon="bag">Retiro en tienda</Tag>}
      {order.carryover && <Tag tone="discount" icon="clock">Pendiente de día anterior</Tag>}
      <Tag>{order.source}</Tag>
      {order.reward && <Tag tone="gold" icon="loyalty">Premio Gold</Tag>}
      {order.gift && <Tag tone="gold" icon="gift">Regalo 1.ª compra</Tag>}
      {order.discount && <Tag tone="discount">Descuento</Tag>}
    </span>
  );
}

function QueueItem({ order, selected, routeSelected, onSelect, onAction, onToggleRoute }) {
  const action = getPrimaryAction(order);
  const meta = getOrderStatusMeta(order.status);
  const waiting = getWaitingText(order);
  const stage = getOrderStage(order.status);
  const totalItems = order.items.length;

  return (
    <article
      className="cm-order"
      data-tone={meta.tone}
      aria-selected={selected}
      onClick={() => onSelect(order.key)}
    >
      <span className="cm-order__number">
        <strong>{order.number}</strong>
        <small>{order.time}</small>
      </span>
      <span className="cm-order__customer">
        {order.customer} <small style={{ color: 'var(--sm-muted)', fontWeight: 500 }}>{totalItems} {totalItems === 1 ? 'artículo' : 'artículos'}</small>
      </span>

      {action?.id === 'select-route' ? (
        <label className="cm-order__select cm-order__action" onClick={(event) => event.stopPropagation()}>
          <input type="checkbox" checked={routeSelected} onChange={() => onToggleRoute(order.key)} />
          Incluir en salida
        </label>
      ) : action ? (
        <span className="cm-order__action">
          <Button
            icon={action.icon}
            onClick={(event) => {
              event.stopPropagation();
              onAction(action.id, order);
            }}
          >
            {action.label}
          </Button>
        </span>
      ) : (
        <span className="cm-order__hint">{waiting}</span>
      )}

      <OrderMetaTags order={order} />
    </article>
  );
}

function OrderDetail({ order, onAction, onBack }) {
  if (!order) {
    return (
      <section className="cm-detail" aria-label="Detalle del pedido">
        <div className="sm-empty" style={{ gridRow: '1 / -1', alignSelf: 'center' }}>
          <strong>Elegí un pedido</strong>
          <span>Su detalle y la acción siguiente aparecen aquí.</span>
        </div>
      </section>
    );
  }

  const action = getPrimaryAction(order);
  const stage = getOrderStage(order.status);
  const subtotal = order.items.reduce((sum, item) => sum + lineTotal(item), 0);
  const discount = order.discount?.amount || 0;
  const total = subtotal - discount + (order.deliveryFee || 0);
  const steps = [
    { label: 'Ingreso', value: order.channel === 'route' ? 'Programado' : order.time, done: true },
    { label: 'Preparación', value: order.preparer ? `${order.preparer}, ${order.startedAt || ''}` : 'Sin asignar', done: Boolean(order.preparer) },
    { label: 'Preparado', value: order.finishedAt || '—', done: [ORDER_STAGE.READY, ORDER_STAGE.SENT, ORDER_STAGE.DELIVERED].includes(stage) },
    {
      label: order.channel === 'pickup' ? 'Recogido' : 'Enviado',
      value: order.driver || '—',
      done: [ORDER_STAGE.SENT, ORDER_STAGE.DELIVERED].includes(stage),
    },
  ];

  return (
    <section className="cm-detail" aria-label={`Pedido ${order.number}`}>
      <header className="cm-detail__head">
        <Button variant="ghost" icon="back" aria-label="Volver a la lista" onClick={onBack} className="cm-detail__back" />
        <h2>{order.number}</h2>
        <StatusBadge status={order.status} />
        <Tag>{order.source}</Tag>
        <span className="cm-detail__time">{order.channel === 'route' ? order.time : `Ingresó ${order.time}`}</span>
      </header>

      <div className="cm-detail__body">
        <div className="cm-customer">
          <strong>{order.customer}</strong>
          <p>{order.phone}</p>
          <p>{order.zone}</p>
          <span className="cm-customer__contact">
            <Button icon="phone" aria-label="Llamar" onClick={() => onAction('call', order)} />
            <Button icon="pin" aria-label="Abrir ubicación" onClick={() => onAction('map', order)} />
          </span>
        </div>

        <dl className="cm-facts">
          <div>
            <dt>Modalidad</dt>
            <dd>{order.channel === 'pickup' ? 'Retiro en tienda' : order.channel === 'route' ? 'Ruta San Martín' : 'Delivery'}</dd>
          </div>
          <div>
            <dt>Pago</dt>
            <dd>{order.payment}</dd>
          </div>
          <div>
            <dt>Repartidor</dt>
            <dd>{order.driver || 'Sin asignar'}</dd>
          </div>
        </dl>

        <section className="cm-items" aria-label="Artículos">
          <h3>Artículos</h3>
          <div className="sm-table-wrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th>Artículo</th>
                  <th className="is-num">Cantidad</th>
                  <th className="is-num cm-hide-phone">Precio</th>
                  <th className="is-num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.code}>
                    <td>
                      <span className="cm-item-name">
                        <strong>{item.name}</strong>
                        <small>{item.box ? `Caja: ${item.box}` : item.code}</small>
                      </span>
                    </td>
                    <td className="is-num">{formatQuantity(item.qty, item.unit)}</td>
                    <td className="is-num cm-hide-phone">{formatCordobas(item.price)}</td>
                    <td className="is-num">{formatCordobas(lineTotal(item))}</td>
                  </tr>
                ))}
                {order.reward && (
                  <tr className="cm-item-extra">
                    <td>
                      <span className="cm-item-name">
                        <strong>{order.reward.label}</strong>
                        <span><Tag tone="gold" icon="loyalty">Premio Miembro Gold, {order.reward.points} pts</Tag></span>
                      </span>
                    </td>
                    <td className="is-num">1</td>
                    <td className="is-num cm-hide-phone">—</td>
                    <td className="is-num">{formatCordobas(0)}</td>
                  </tr>
                )}
                {order.gift && (
                  <tr className="cm-item-extra">
                    <td>
                      <span className="cm-item-name">
                        <strong>{order.gift.label}</strong>
                        <span><Tag tone="gold" icon="gift">Regalo de primera compra</Tag></span>
                      </span>
                    </td>
                    <td className="is-num">1</td>
                    <td className="is-num cm-hide-phone">—</td>
                    <td className="is-num">{formatCordobas(0)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="cm-totals">
            <div><span>Subtotal</span><strong>{formatCordobas(subtotal)}</strong></div>
            {order.discount && <div><span>{order.discount.label}</span><strong>−{formatCordobas(discount)}</strong></div>}
            <div><span>Envío</span><strong>{order.deliveryFee ? formatCordobas(order.deliveryFee) : 'Gratis'}</strong></div>
            <div className="is-total"><span>Total aproximado</span><strong>{formatCordobas(total)}</strong></div>
          </div>
        </section>

        <section className="cm-timeline" aria-label="Avance">
          <h3>Avance</h3>
          <ol>
            {steps.map((step) => (
              <li key={step.label} className={step.done ? 'is-done' : ''}>
                <strong>{step.label}</strong>
                <span>{step.value}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <footer className="cm-detail__foot">
        <span className="cm-next">
          {!action && <strong>{getWaitingText(order)}</strong>}
          {action?.id === 'select-route' && <strong>Marcalo en la lista para incluirlo en la salida de Ruta</strong>}
        </span>
        <RowMenu
          label={`Más acciones para ${order.number}`}
          items={getSecondaryActions({ ...order, hasLocation: true, isStoreOrder: order.source !== 'Manual' }).map((item) =>
            item === 'divider' ? item : { ...item, onSelect: () => onAction(item.id, order) }
          )}
        />
        {action && action.id !== 'select-route' && (
          <Button variant="primary" size="lg" icon={action.icon} onClick={() => onAction(action.id, order)}>
            {action.label}
          </Button>
        )}
      </footer>
    </section>
  );
}

export default function OrdersWorkspace({ orders, selectedKey, onSelect, onAction, filters, routeSelection = [], onToggleRoute, onDispatchRoute }) {
  const selected = orders.find((order) => order.key === selectedKey) || null;
  const groups = useMemo(() => {
    const result = [];
    filters.visible.forEach((order) => {
      const meta = getOrderStatusMeta(order.status);
      const last = result[result.length - 1];
      if (last && last.label === meta.label) last.orders.push(order);
      else result.push({ label: meta.label, orders: [order] });
    });
    return result;
  }, [filters.visible]);

  return (
    <div className="cm-workspace" data-detail-open={Boolean(selected)}>
      <section className="cm-queue" aria-label="Pedidos">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="cm-queue-group"><span>{group.label}</span><span>{group.orders.length}</span></div>
            {group.orders.map((order) => (
              <QueueItem
                key={order.key}
                order={order}
                selected={order.key === selectedKey}
                routeSelected={routeSelection.includes(order.key)}
                onSelect={onSelect}
                onAction={onAction}
                onToggleRoute={onToggleRoute}
              />
            ))}
          </div>
        ))}
        {groups.length === 0 && (
          <div className="sm-empty">
            <strong>No hay pedidos en este filtro</strong>
            <span>Cambiá el estado o el servicio para ver otros pedidos.</span>
          </div>
        )}
        {filters.service === 'route' && routeSelection.length > 0 && (
          <div className="cm-route-bar">
            <Icon name="route" />
            <span>{routeSelection.length} {routeSelection.length === 1 ? 'pedido listo' : 'pedidos listos'} para la salida de Ruta</span>
            <Button variant="primary" onClick={onDispatchRoute}>Enviar con Ruta</Button>
          </div>
        )}
      </section>
      <OrderDetail order={selected} onAction={onAction} onBack={() => onSelect(null)} />
    </div>
  );
}
