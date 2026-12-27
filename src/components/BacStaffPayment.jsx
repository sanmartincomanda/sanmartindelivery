// BAC card payments in Comanda › Pedidos: the payment's tag in the list, its
// panel in the order detail, and what Comanda does on its own (charge an order
// that is ready, release the reserve of a cancelled one). The server checks
// every action; see src/services/bacStaffPayment.js for the copy and rules.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { database } from '../firebase';
import { isBacOnlinePayment } from '../services/bacPaymentCore';
import { bacStaffAction } from '../services/bacPayments';
import { bacStaffPaymentView, bacTokenProbeText, formatBacMoney } from '../services/bacStaffPayment';
import './BacStaffPayment.css';

const TAG_CLASS = { info: 'lp-tag--blue', ok: 'lp-tag--ok', warn: 'lp-tag--warn', danger: 'lp-tag--danger' };

export const isBacStaffOrder = (pedido) => Boolean(pedido?.firebaseKey) && isBacOnlinePayment(pedido?.metodoPago);

// The payment record of each BAC order in the list: one listener per order,
// only for those orders. undefined while loading, null when there is none.
export function useBacOrderPayments(pedidos = []) {
  const keys = useMemo(
    () => pedidos.filter(isBacStaffOrder).map((pedido) => pedido.firebaseKey).sort().join('|'),
    [pedidos]
  );
  const [payments, setPayments] = useState({});
  useEffect(() => {
    const list = keys ? keys.split('|') : [];
    setPayments((current) => Object.fromEntries(Object.entries(current).filter(([key]) => list.includes(key))));
    const stops = list.map((key) => onValue(
      ref(database, `storePayments/bac/${key}`),
      (snapshot) => setPayments((current) => ({ ...current, [key]: snapshot.val() })),
      () => setPayments((current) => ({ ...current, [key]: null }))
    ));
    return () => stops.forEach((stop) => stop());
  }, [keys]);
  return payments;
}

// Charge what is ready and release what was cancelled, once per order state.
// Several Comanda screens may do it at once: the server charges only once.
export function useBacAutoActions(pedidos = [], payments = {}) {
  const tried = useRef(new Set());
  useEffect(() => {
    pedidos.filter(isBacStaffOrder).forEach((pedido) => {
      const payment = payments[pedido.firebaseKey];
      if (!payment) return;
      const { auto } = bacStaffPaymentView(payment, pedido);
      if (!auto) return;
      const mark = [pedido.firebaseKey, auto, pedido.estado, pedido.totalActualizadoAt, pedido.sicarQuote?.status].join('|');
      if (tried.current.has(mark)) return;
      tried.current.add(mark);
      bacStaffAction(auto, pedido.firebaseKey).catch((error) => {
        console.warn(`BAC: no se pudo ${auto === 'capture' ? 'cobrar' : 'liberar'} el pedido ${pedido.firebaseKey}:`, error?.code || error?.message);
      });
    });
  }, [pedidos, payments]);
}

export function BacPaymentTag({ pedido, payment }) {
  const view = bacStaffPaymentView(payment, pedido);
  return <span className={`lp-tag ${TAG_CLASS[view.tone] || ''}`.trim()}>Tarjeta · {view.tag}</span>;
}

const OUTCOME_TEXT = {
  captured: 'Cobrado.',
  voided: 'Reserva liberada.',
  refunded: 'Reembolso hecho.',
  partially_refunded: 'Reembolso parcial hecho.',
  verifying: 'Powertranz no respondió. Quedó para revisar.',
  declined: 'Powertranz rechazó la operación. Revisá el portal.',
};

const describeResult = (result = {}) => {
  if (result.lookup) {
    const { approved, isoResponseCode, responseMessage, totalAmount } = result.lookup;
    return `Powertranz: ${approved ? 'aprobada' : 'no aprobada'}${isoResponseCode ? ` (código ${isoResponseCode})` : ''}${totalAmount != null ? ` por ${formatBacMoney(totalAmount)}` : ''}${responseMessage ? `. ${responseMessage}` : ''}`;
  }
  if (result.outcome === 'not_ready') return 'Todavía no se puede: el pago o el pedido cambió. Revisá el estado.';
  return OUTCOME_TEXT[result.outcome] || 'Listo.';
};

export function BacPaymentPanel({ pedido, payment, isAdmin = false }) {
  const view = bacStaffPaymentView(payment, pedido, { isAdmin });
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [form, setForm] = useState(null);

  const run = async (action, payload = {}) => {
    setBusy(action.id);
    setMessage(null);
    try {
      const apiAction = action.id === 'void_force' ? 'void' : action.id;
      const result = await bacStaffAction(apiAction, pedido.firebaseKey, action.id === 'void_force' ? { ...payload, force: true } : payload);
      setMessage({ tone: 'ok', text: describeResult(result) });
      setForm(null);
    } catch (error) {
      setMessage({ tone: 'error', text: error?.message || 'No se pudo hacer la operación.' });
    } finally {
      setBusy('');
    }
  };

  const openForm = (action) => {
    setMessage(null);
    setForm({ action, reason: '', amount: action.maxAmount ? String(action.maxAmount) : '', status: action.choices?.[0]?.[0] || '' });
  };

  const submitForm = (event) => {
    event.preventDefault();
    const { action, reason, amount, status } = form;
    if (reason.trim().length < 5) {
      setMessage({ tone: 'error', text: 'Escribí el motivo (al menos 5 letras).' });
      return;
    }
    if (action.id === 'refund') run(action, { reason: reason.trim(), amount: Number(amount) });
    else if (action.id === 'resolve') run(action, { status, note: reason.trim() });
    else run(action, { reason: reason.trim() });
  };

  const lookup = payment?.lastLookup;
  const tokenProbeText = bacTokenProbeText(payment);
  return (
    <section className="lp-bac" data-tone={view.tone} aria-label="Pago con tarjeta en línea BAC">
      <div className="lp-bac__head">
        <span className="lp-bac__label">Tarjeta en línea BAC</span>
        <strong>{view.title}</strong>
        {view.detail && <span>{view.detail}</span>}
      </div>
      {view.notice && <p className="lp-bac__notice" role="alert">{view.notice}</p>}
      {lookup && view.actions.some((action) => action.id === 'verify') && (
        <p className="lp-bac__lookup">Última consulta: {describeResult({ lookup })}</p>
      )}
      {tokenProbeText && <p className="lp-bac__lookup">{tokenProbeText}</p>}
      {view.actions.length > 0 && !form && (
        <div className="lp-bac__actions">
          {view.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              className={`lp-btn${action.id === 'capture' ? ' lp-btn--primary' : action.needsReason ? ' lp-btn--danger-text' : ''}`}
              disabled={Boolean(busy)}
              onClick={() => (action.needsReason ? openForm(action) : run(action))}
            >
              {busy === action.id ? 'Procesando…' : action.label}
            </button>
          ))}
        </div>
      )}
      {form && (
        <form className="lp-bac__form" onSubmit={submitForm}>
          <strong>{form.action.label}</strong>
          {form.action.choices && (
            <fieldset>
              <legend>Qué dice el portal de Powertranz</legend>
              {form.action.choices.map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={`bac-resolve-${pedido.firebaseKey}`}
                    value={value}
                    checked={form.status === value}
                    onChange={() => setForm({ ...form, status: value })}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          {form.action.id === 'refund' && (
            <label>
              Monto (hasta {formatBacMoney(form.action.maxAmount)})
              <input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                max={form.action.maxAmount}
                value={form.amount}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
              />
            </label>
          )}
          <label>
            Motivo
            <textarea
              value={form.reason}
              rows={2}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
            />
          </label>
          <div className="lp-bac__actions">
            <button type="button" className="lp-btn" onClick={() => setForm(null)} disabled={Boolean(busy)}>Volver</button>
            <button type="submit" className="lp-btn lp-btn--primary" disabled={Boolean(busy)}>
              {busy ? 'Procesando…' : form.action.id === 'resolve' ? 'Anotar' : form.action.label}
            </button>
          </div>
        </form>
      )}
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={`lp-message lp-message--${message.tone === 'error' ? 'error' : 'ok'}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
