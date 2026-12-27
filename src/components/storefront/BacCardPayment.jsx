import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BAC_PAYMENT_HOLD,
  BAC_PAYMENT_HOLD_CLOSED,
  bacOrderDeadline,
  isBacOnlinePayment,
} from '../../services/bacPaymentCore';
import {
  BAC_FRAME_URL,
  BAC_RESPONSE_ORIGIN,
  readBacPaymentStatus,
  startBacCardPayment,
  subscribeBacPayment,
  switchBacPaymentMethod,
} from '../../services/bacPayments';
import { bacHostedFrameForm } from '../../services/bacHostedPage';
import { IS_LAB } from '../../services/labEnvironment';
import './bacCardPayment.css';

// The card payment of a BAC order (see src/services/bacPaymentCore.js): the
// bank's secure page inside the store, the result, a new try or another
// payment method. Card data is typed on the bank's page only.
//
// The bank's page opens in an empty, named iframe: the store posts Powertranz's
// answer into it, to our bac-hosted-frame page (bacHostedPage.js), which shows
// it as is in a sandbox. The bank's HTML never runs on the store's origin, and
// the store needs no inline script.

const DECLINE_COPY = {
  '3DS_FAILED': ['Tu banco no confirmó la tarjeta', 'Intenta de nuevo o elige otro método de pago.'],
  '3DS_UNAVAILABLE': ['Tu banco no pudo verificar la tarjeta en este momento', 'Intenta de nuevo en unos minutos o elige otro método de pago.'],
  CARD_NOT_3DS: ['Esta tarjeta no tiene la verificación de seguridad que pedimos', 'Usa otra tarjeta o elige otro método de pago.'],
  '3DS_ERROR': ['No se completó la verificación de tu banco', 'Intenta de nuevo o elige otro método de pago.'],
  ISSUER_DECLINED: ['Tu banco no aprobó el pago', 'Usa otra tarjeta o elige otro método de pago.'],
};

const AUTHORIZED_STATUSES = new Set(['authorized', 'capturing', 'captured', 'voiding', 'voided', 'refunding', 'refunded']);
const CHECKING_STATUSES = new Set(['completing', 'verifying', 'needs_review']);

export const formatBacTime = (ms) =>
  ms ? new Intl.DateTimeFormat('es-NI', { hour: 'numeric', minute: '2-digit' }).format(new Date(ms)) : '';

const phaseOf = (payment) => {
  const status = payment?.status || '';
  if (AUTHORIZED_STATUSES.has(status)) return 'authorized';
  if (CHECKING_STATUSES.has(status)) return 'verifying';
  if (status === 'declined') return 'declined';
  return '';
};

const isUnpaidCancel = (order) => order?.paymentHold === BAC_PAYMENT_HOLD_CLOSED && order?.canceladoOrigen === 'pago_bac';

function Mark({ tone }) {
  return (
    <div className={`bac-mark bac-mark-${tone}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        {tone === 'ok' ? <path d="m5 12 4 4 10-10" /> : tone === 'error' ? <path d="M7 7l10 10M17 7 7 17" /> : <path d="M12 7v5l3 2" />}
      </svg>
    </div>
  );
}

// mode 'pay' opens the bank's page; mode 'switch' goes straight to the methods.
// tokenProbe: the laboratorio's saved-card check, "Guardar esta tarjeta". The
// server only acts on it in the lab, against staging; nothing is saved yet.
export function BacCardSheet({ order, mode = 'pay', switchChoices = [], onClose, onFinished, Back, money, tokenProbe = IS_LAB }) {
  const orderKey = String(order?.firebaseKey || '').trim();
  const [phase, setPhase] = useState(mode === 'switch' ? 'switch' : 'starting');
  const [hostedForm, setHostedForm] = useState(null);
  const [reserved, setReserved] = useState(0);
  const [declineReason, setDeclineReason] = useState('');
  const [errorText, setErrorText] = useState('');
  const [deadline, setDeadline] = useState(() => bacOrderDeadline(order));
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [closedByTime, setClosedByTime] = useState(true);
  const [saveCard, setSaveCard] = useState(false);
  const saveCardRef = useRef(false);
  const attempt = useRef(0);
  const formRef = useRef(null);
  const submittedFrame = useRef('');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const applyStatus = useCallback((status) => {
    if (status?.payment?.reservedAmount) setReserved(Number(status.payment.reservedAmount));
    if (status?.deadline) setDeadline(Number(status.deadline));
    if (status?.hold === BAC_PAYMENT_HOLD_CLOSED || /cancel/i.test(String(status?.estado || ''))) {
      setClosedByTime(status?.cancelledBy === 'pago_bac');
      setPhase('closed');
      return;
    }
    const next = phaseOf(status?.payment);
    if (next === 'declined') setDeclineReason(status.payment.declineReason || '');
    if (next) setPhase(next);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applyStatus(await readBacPaymentStatus(orderKey));
    } catch {
      // The subscription and the next try still tell us.
    }
  }, [applyStatus, orderKey]);

  const start = useCallback(async () => {
    const current = ++attempt.current;
    setPhase('starting');
    setHostedForm(null);
    setErrorText('');
    try {
      const result = await startBacCardPayment(orderKey, { saveCard: tokenProbe && saveCardRef.current });
      if (current !== attempt.current) return;
      setReserved(Number(result.reservedAmount || 0));
      const form = bacHostedFrameForm({ orderKey, redirectData: result.redirectData, frameTicket: result.frameTicket }, BAC_FRAME_URL);
      if (!form) {
        // Nothing we can show: open nothing.
        console.warn('BAC: la respuesta del banco no se puede mostrar.');
        setErrorText('No pudimos abrir la página de pago de BAC. Intenta de nuevo o elige otro método de pago.');
        setPhase('error');
        return;
      }
      setHostedForm({ ...form, frame: `bac-frame-${current}` });
      setPhase('card');
    } catch (error) {
      if (current !== attempt.current) return;
      if (['PAYMENT_EXISTS', 'NOT_WAITING', 'ORDER_NOT_PAYABLE', 'PAYMENT_WINDOW_CLOSED'].includes(error.code)) {
        const status = await readBacPaymentStatus(orderKey).catch(() => null);
        if (status) {
          applyStatus(status);
          if (phaseOf(status.payment) || status.hold !== BAC_PAYMENT_HOLD) return;
        }
        if (error.code === 'PAYMENT_WINDOW_CLOSED') {
          setPhase('closed');
          return;
        }
      }
      const limitText = {
        TOO_MANY_ATTEMPTS: 'Llegaste al límite de intentos con tarjeta para este pedido. Elige otro método de pago.',
        TOO_MANY_ATTEMPTS_TODAY: 'Llegaste al límite de intentos con tarjeta por hoy. Elige otro método de pago.',
      }[error.code];
      setErrorText(limitText || 'No pudimos abrir la página de pago. Revisa tu conexión e intenta de nuevo.');
      setPhase(limitText ? 'limit' : 'error');
    }
  }, [applyStatus, orderKey, tokenProbe]);

  useEffect(() => {
    if (mode === 'pay') start();
    return () => { attempt.current += 1; };
  }, [mode, start]);

  // Once the empty frame is on the page, open the bank's page in it, once.
  useEffect(() => {
    if (phase !== 'card' || !hostedForm || submittedFrame.current === hostedForm.frame || !formRef.current) return;
    submittedFrame.current = hostedForm.frame;
    formRef.current.submit();
  }, [phase, hostedForm]);

  // The payment record changes when the bank answers, wherever the answer came
  // from. While a page is opening, start() decides. 'completing' lasts a few
  // seconds and the bank's page shows it, so the page stays until the result.
  useEffect(() => subscribeBacPayment(orderKey, (payment) => {
    if (!payment || !['card', 'verifying'].includes(phaseRef.current)) return;
    if (payment.status === 'completing') return;
    const next = phaseOf(payment);
    if (!next || next === phaseRef.current) return;
    if (payment.reservedAmount) setReserved(Number(payment.reservedAmount));
    if (next === 'declined') setDeclineReason(payment.declineReason || '');
    setPhase(next);
  }), [orderKey]);

  // The bank's result page (bac-payment-response) tells us it is done.
  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== BAC_RESPONSE_ORIGIN) return;
      const data = event.data || {};
      if (data.source !== 'sanmartin-bac' || data.orderKey !== orderKey) return;
      refresh();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [orderKey, refresh]);

  const switchMethod = async () => {
    if (!method || busy) return;
    setBusy(true);
    setErrorText('');
    try {
      await switchBacPaymentMethod(orderKey, method);
      setPhase('switched');
    } catch (error) {
      if (['PAYMENT_IN_PROGRESS', 'NOT_WAITING'].includes(error.code)) {
        await refresh();
        if (phaseRef.current !== 'switch') return;
      }
      setErrorText(error.message || 'No pudimos cambiar el método de pago. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const orderLabel = order?.orderNumber ? `#${order.orderNumber}` : '';
  const methodTitle = switchChoices.find((choice) => choice.value === method)?.title || '';
  const deadlineNote = deadline ? `Tienes hasta las ${formatBacTime(deadline)} para pagar. Si no, anulamos el pedido y te devolvemos puntos, cupón y regalo.` : '';
  const [declineTitle, declineText] = DECLINE_COPY[declineReason] || DECLINE_COPY.ISSUER_DECLINED;
  const finishButton = <button type="button" className="store-button" onClick={onFinished}>Ver estado del pedido</button>;
  const switchButton = <button type="button" className="store-button secondary" onClick={() => { attempt.current += 1; setMethod(''); setErrorText(''); setPhase('switch'); }}>Cambiar método de pago</button>;

  return (
    <div className="store-sheet-overlay retail-screen-overlay bac-sheet-overlay">
      <section className="store-sheet retail-checkout-screen bac-sheet" role="dialog" aria-modal="true" aria-label="Pago con tarjeta">
        <header className="retail-screen-header">
          <Back onClick={() => onClose()} label="Cerrar" local withHome={false} />
          <strong>Pago con tarjeta</strong>
          <span>{orderLabel}</span>
        </header>
        <div className="retail-checkout-scroll">
          <div className="retail-checkout-content bac-content" aria-live="polite">
            {phase === 'starting' && <p className="bac-loading">Abriendo la página segura de BAC…</p>}

            {phase === 'card' && <>
              <div className="bac-summary">
                <div><span>Reserva en tu tarjeta</span><strong>{money(reserved)}</strong></div>
                <p>Te cobraremos solo el total final de tu pedido. Lo que no se use se libera según los tiempos de tu banco.</p>
              </div>
              {tokenProbe && (
                <label className="bac-save-card">
                  <input
                    type="checkbox"
                    checked={saveCard}
                    onChange={(event) => {
                      saveCardRef.current = event.target.checked;
                      setSaveCard(event.target.checked);
                      // The request to Powertranz changes: open the page again.
                      start();
                    }}
                  />
                  <span>
                    <strong>Guardar esta tarjeta para mis próximas compras</strong>
                    <small>Laboratorio: le pedimos a Powertranz que la guarde. Todavía no guardamos nada; Comanda muestra si devolvió el token.</small>
                  </span>
                </label>
              )}
              <iframe
                key={hostedForm?.frame}
                name={hostedForm?.frame}
                className="bac-frame"
                title="Página segura de pago de BAC"
                sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
              />
              {hostedForm && (
                <form
                  key={`${hostedForm.frame}-form`}
                  ref={formRef}
                  className="bac-hosted-form"
                  action={hostedForm.action}
                  method={hostedForm.method}
                  target={hostedForm.frame}
                  rel="noreferrer"
                  hidden
                >
                  {hostedForm.fields.map(([name, value]) => (
                    <input key={name} type="hidden" name={name} value={value} readOnly />
                  ))}
                </form>
              )}
              {deadlineNote && <p className="bac-note">{deadlineNote}</p>}
              <div className="bac-actions">{switchButton}</div>
            </>}

            {phase === 'authorized' && <div className="bac-result">
              <Mark tone="ok" />
              <h1 tabIndex={-1}>Tarjeta autorizada</h1>
              <p>{reserved ? `Reservamos ${money(reserved)}. ` : ''}Te cobraremos solo el total final. Tu pedido ya está en la tienda.</p>
              {finishButton}
            </div>}

            {phase === 'declined' && <div className="bac-result">
              <Mark tone="error" />
              <h1 tabIndex={-1}>{declineTitle}</h1>
              <p>{declineText}</p>
              <button type="button" className="store-button" onClick={start}>Intentar de nuevo</button>
              {switchButton}
            </div>}

            {phase === 'verifying' && <div className="bac-result">
              <Mark tone="wait" />
              <h1 tabIndex={-1}>Estamos confirmando tu pago</h1>
              <p>No vuelvas a pagar. Verás el resultado en el estado de tu pedido en unos minutos.</p>
              {finishButton}
            </div>}

            {phase === 'closed' && <div className="bac-result">
              <Mark tone="error" />
              <h1 tabIndex={-1}>{closedByTime ? 'El tiempo para pagar terminó' : 'Este pedido fue anulado'}</h1>
              <p>{closedByTime ? 'Anulamos el pedido porque la tarjeta no se autorizó a tiempo. ' : 'No se cobró nada a tu tarjeta. '}Si usaste puntos, cupón o regalo, vuelven a tu cuenta.</p>
              <button type="button" className="store-button" onClick={() => onClose('home')}>Volver a la tienda</button>
            </div>}

            {(phase === 'error' || phase === 'limit') && <div className="bac-result">
              <Mark tone="error" />
              <h1 tabIndex={-1}>No pudimos abrir el pago con tarjeta</h1>
              <p>{errorText}</p>
              {phase === 'error' && <button type="button" className="store-button" onClick={start}>Intentar de nuevo</button>}
              {switchButton}
            </div>}

            {phase === 'switch' && <>
              <h1 tabIndex={-1}>¿Cómo quieres pagar?</h1>
              <p className="bac-note">Tu pedido pasa a la tienda con el método que elijas. No se cobra nada a tu tarjeta.</p>
              <div className="retail-option-list">
                {switchChoices.map((choice) => (
                  <button type="button" key={choice.value} className="retail-option" aria-pressed={method === choice.value} onClick={() => setMethod(choice.value)}>
                    {choice.iconNode}
                    <span><strong>{choice.title}</strong><small>{choice.detail}</small></span>
                    <span className="retail-radio" aria-hidden="true" />
                  </button>
                ))}
              </div>
              {errorText && <p className="retail-notice" role="alert">{errorText}</p>}
              <div className="bac-actions">
                <button type="button" className="store-button" disabled={!method || busy} onClick={switchMethod}>{busy ? 'Guardando…' : 'Usar este método'}</button>
                {mode === 'pay' && <button type="button" className="retail-text-button" onClick={start}>Volver a pagar con tarjeta</button>}
              </div>
            </>}

            {phase === 'switched' && <div className="bac-result">
              <Mark tone="ok" />
              <h1 tabIndex={-1}>Tu pedido ya está en la tienda</h1>
              <p>{methodTitle ? `Pagarás con ${methodTitle}. ` : ''}No se cobró nada a tu tarjeta.</p>
              {finishButton}
            </div>}
          </div>
        </div>
      </section>
    </div>
  );
}

// The card payment inside the customer's order card.
export function BacOrderPayment({ order, money, onPay }) {
  const orderKey = String(order?.firebaseKey || '').trim();
  const isBacOrder = isBacOnlinePayment(order?.metodoPago);
  const waiting = isBacOrder && order?.paymentHold === BAC_PAYMENT_HOLD && !/cancel/i.test(String(order?.estado || ''));
  const [payment, setPayment] = useState(null);

  useEffect(() => (isBacOrder && orderKey ? subscribeBacPayment(orderKey, setPayment) : undefined), [isBacOrder, orderKey]);

  if (!isBacOrder) return null;
  if (isUnpaidCancel(order)) {
    return <div className="bac-order-note"><strong>Tarjeta no autorizada</strong><p>Anulamos el pedido porque la tarjeta no se autorizó a tiempo. Si usaste puntos, cupón o regalo, vuelven a tu cuenta.</p></div>;
  }
  const status = payment?.status || '';
  if (status === 'captured' || status === 'refunding') {
    const released = Number(payment.releasedAmount || 0);
    return <div className="bac-order-note"><strong>Cobramos {money(payment.capturedAmount)} a tu tarjeta</strong><p>{released > 0 ? `Liberamos ${money(released)} de la reserva; tu banco lo devuelve según sus tiempos.` : 'Es el total final de tu pedido.'}</p></div>;
  }
  if (status === 'refunded') return <div className="bac-order-note"><strong>Te devolvimos {money(payment.refundedAmount)}</strong><p>Tu banco lo acredita según sus tiempos.</p></div>;
  if (status === 'voided' || status === 'voiding') return <div className="bac-order-note"><strong>Liberamos la reserva de tu tarjeta</strong><p>No se cobró nada. Tu banco libera {money(payment.reservedAmount)} según sus tiempos.</p></div>;
  if (status === 'authorized' || status === 'capturing') {
    return <div className="bac-order-note"><strong>Tarjeta autorizada</strong><p>Reservamos {money(payment.reservedAmount)}. Te cobraremos solo el total final cuando pesemos tu pedido.</p></div>;
  }
  if (CHECKING_STATUSES.has(status)) return <div className="bac-order-note"><strong>Estamos confirmando tu pago</strong><p>No vuelvas a pagar. Te mostramos el resultado aquí.</p></div>;
  if (waiting) {
    const deadline = bacOrderDeadline(order);
    return (
      <div className="bac-order-note bac-order-waiting">
        <strong>Falta autorizar tu tarjeta</strong>
        <p>{deadline ? `Tienes hasta las ${formatBacTime(deadline)} ` : 'Tienes 30 minutos '}para pagar o elegir otro método. Si no, anulamos el pedido y te devolvemos puntos, cupón y regalo.</p>
        <div className="bac-actions">
          <button type="button" className="store-button" onClick={() => onPay?.(order, 'pay')}>Pagar con tarjeta</button>
          <button type="button" className="store-button secondary" onClick={() => onPay?.(order, 'switch')}>Cambiar método de pago</button>
        </div>
      </div>
    );
  }
  return null;
}
