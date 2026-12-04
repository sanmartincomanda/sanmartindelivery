import React, { useState } from 'react';
import { Disclosure, Field, Sheet, Switch } from '../../../shared/ui.jsx';
import PhoneNotification from './PhoneNotification.jsx';

/*
 * Automatic order alerts (presentational). Texts are fixed in the first stage
 * (decision 2 in docs/push-notifications-plan.md); only on/off, quiet hours and
 * the daily limit for promotions are configurable. These settings live in
 * pushConfig; push-order-event re-checks the order on the server before sending.
 */
export default function OrderAlertsSettings({ alerts, quietHours, onClose, onSave }) {
  const [state, setState] = useState(() => ({
    alerts: Object.fromEntries(alerts.map((alert) => [alert.id, alert.on])),
    from: quietHours.from24,
    to: quietHours.to24,
    maxPerDay: '1',
  }));

  return (
    <Sheet title="Avisos de pedidos" onClose={onClose} onSave={() => onSave?.(state)}>
      <div className="sm-form">
        <p className="dm-note pn-intro">
          Llegan solos cuando el pedido cambia en Comanda, Cocina o SICAR. Solo a clientes de la tienda virtual que aceptaron avisos; los pedidos manuales siguen por WhatsApp.
        </p>

        <ul className="pn-alert-list">
          {alerts.map((alert) => (
            <li key={alert.id}>
              <div className="pn-alert-list__head">
                <Switch
                  label={alert.text}
                  checked={state.alerts[alert.id]}
                  onChange={(checked) => setState((current) => ({ ...current, alerts: { ...current.alerts, [alert.id]: checked } }))}
                />
              </div>
              <p>{alert.when}</p>
              <PhoneNotification compact title="Pedido GR-046" body={alert.text} />
            </li>
          ))}
        </ul>

        <Disclosure title="Reglas que se cumplen siempre" summary="Un aviso por pedido y evento">
          <ul className="pn-rules">
            <li>Cada aviso sale una sola vez por pedido. El de cambio, una vez por cada actualización.</li>
            <li>Si cambian los pesos y el pedido ya se puede pagar, sale solo el aviso de cambio: esa pantalla ya trae el botón para pagar.</li>
            <li>Antes de enviar se revisa el pedido: nunca se avisa a un pedido cancelado o entregado.</li>
            <li>El texto lo arma el servidor. Nadie puede enviar un aviso de un evento que no ocurrió.</li>
          </ul>
        </Disclosure>

        <Disclosure title="Promociones" summary={`Silencio de ${quietHours.from} a ${quietHours.to}`}>
          <div className="sm-form-grid">
            <Field label="Sin promociones desde">
              <input className="sm-input" type="time" value={state.from} onChange={(event) => setState((current) => ({ ...current, from: event.target.value }))} />
            </Field>
            <Field label="Hasta">
              <input className="sm-input" type="time" value={state.to} onChange={(event) => setState((current) => ({ ...current, to: event.target.value }))} />
            </Field>
            <Field label="Máximo de promociones por cliente" hint="Los avisos de pedidos no cuentan.">
              <select className="sm-select" value={state.maxPerDay} onChange={(event) => setState((current) => ({ ...current, maxPerDay: event.target.value }))}>
                <option value="1">1 por día</option>
                <option value="2">2 por día</option>
                <option value="3w">3 por semana</option>
              </select>
            </Field>
          </div>
        </Disclosure>
      </div>
    </Sheet>
  );
}
