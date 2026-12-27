// What Comanda shows for an order paid with BAC, and what each person can do.
// Pure module (no Firebase) so the copy and the rules are tested on their own
// (scripts/testBacCore.mjs). The server checks every action again: hiding a
// button is not a permission.
import { bacCaptureReadiness, isBacOrderCancelled, roundBacMoney } from './bacPaymentCore.js';

export const formatBacMoney = (value) =>
  `C$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Problems the server flags on a payment.
export const BAC_ATTENTION_TEXT = Object.freeze({
  VERIFY_AUTHORIZATION: 'Powertranz no confirmó la autorización. Consultá el estado antes de hacer otra cosa.',
  VERIFY_CAPTURE: 'Powertranz no confirmó el cobro. Consultá el estado antes de cobrar de nuevo.',
  VERIFY_VOID: 'Powertranz no confirmó la liberación. Consultá el estado antes de repetirla.',
  VERIFY_REFUND: 'Powertranz no confirmó el reembolso. Consultá el estado antes de repetirlo.',
  VERIFY_PAYMENT: 'Una operación quedó a medias. Consultá el estado en Powertranz.',
  AUTHORIZATION_MISMATCH: 'El banco aprobó otro monto. Revisalo en el portal de Powertranz.',
  CAPTURE_DUE_SOON: 'La reserva vence pronto: hay que cobrar o liberar antes de 4 días.',
  CAPTURE_FAILED: 'El cobro falló 3 veces. Revisalo en el portal de Powertranz.',
  VOID_FAILED: 'No se pudo liberar la reserva. Revisalo en el portal de Powertranz.',
  OVER_LIMIT: 'El total pesado pasa lo reservado: no se puede cobrar. Ajustá las cantidades.',
  AUTHORIZATION_EXPIRED: 'La reserva venció (4 días). Un administrador tiene que revisarlo.',
});

const WAITING_TEXT = Object.freeze({
  NOT_PREPARED: 'Se cobra solo cuando el pedido quede preparado con el total pesado.',
  TOTAL_NOT_FINAL: 'Falta guardar las cantidades reales para cobrar.',
  SICAR_PENDING: 'Esperando la cotización de SICAR para cobrar.',
  NOTHING_TO_CAPTURE: 'El total del pedido es C$0.00: no hay nada que cobrar.',
});

// What an admin can record after checking the Powertranz portal.
const RESOLVE_CHOICES = Object.freeze({
  authorize: [['authorized', 'Autorizado'], ['declined', 'No autorizado']],
  capture: [['captured', 'Cobrado'], ['authorized', 'No se cobró']],
  void: [['voided', 'Liberado'], ['authorized', 'No se liberó']],
  refund: [['refunded', 'Reembolsado'], ['captured', 'No se reembolsó']],
});

const refundable = (payment = {}) =>
  roundBacMoney(Number(payment.capturedAmount || 0) - Number(payment.refundedAmount || 0));

// `payment` is undefined while it loads and null when there is no record.
export const bacStaffPaymentView = (payment, order = {}, { now = Date.now(), isAdmin = false } = {}) => {
  const actions = [];
  if (payment === undefined) {
    return { tone: 'neutral', tag: 'Tarjeta BAC', title: 'Cargando el pago con tarjeta…', detail: '', notice: '', actions, auto: null };
  }
  if (!payment) {
    return {
      tone: 'warn', tag: 'Revisar pago', title: 'Sin datos del pago con tarjeta',
      detail: 'No encontramos el pago de este pedido. Revisalo antes de entregarlo.', notice: '', actions, auto: null,
    };
  }
  const status = String(payment.status || '');
  const reserved = Number(payment.reservedAmount || 0);
  const captured = Number(payment.capturedAmount || 0);
  const refunded = Number(payment.refundedAmount || 0);
  const cancelled = isBacOrderCancelled(order);
  const readiness = bacCaptureReadiness(payment, order, now);
  const notice = BAC_ATTENTION_TEXT[payment.attention?.code] || '';
  let view;

  switch (status) {
    case 'authorized': {
      const overLimit = readiness.reason === 'OVER_LIMIT';
      view = {
        tone: overLimit || readiness.reason === 'AUTHORIZATION_EXPIRED' ? 'danger' : 'info',
        tag: 'Reservado',
        title: `Fondos reservados ${formatBacMoney(reserved)}`,
        detail: cancelled
          ? 'El pedido está anulado: hay que liberar la reserva.'
          : readiness.ready
            ? `Listo para cobrar ${formatBacMoney(readiness.total)}. Lo que sobre se libera solo.`
            : overLimit
              ? `El total ${formatBacMoney(readiness.total)} pasa lo reservado. Ajustá las cantidades.`
              : WAITING_TEXT[readiness.reason] || '',
      };
      if (readiness.ready) actions.push({ id: 'capture', label: `Cobrar ${formatBacMoney(readiness.total)}` });
      if (cancelled) actions.push({ id: 'void', label: 'Liberar la reserva' });
      else if (isAdmin) actions.push({ id: 'void_force', label: 'Liberar sin cobrar', needsReason: true });
      break;
    }
    case 'capturing':
      view = { tone: 'info', tag: 'Cobrando', title: 'Cobrando la tarjeta…', detail: '' };
      break;
    case 'captured': {
      // Cancelled after the charge: the money is still charged until an admin refunds it.
      const owesRefund = cancelled && refundable(payment) > 0;
      view = {
        tone: owesRefund ? 'warn' : 'ok',
        tag: owesRefund ? 'Falta reembolso' : refunded > 0 ? 'Reembolso parcial' : 'Cobrado',
        title: `Cobrado ${formatBacMoney(captured)}`,
        detail: [
          owesRefund ? 'El pedido está anulado: un administrador tiene que reembolsar.' : '',
          Number(payment.releasedAmount || 0) > 0 ? `Liberado ${formatBacMoney(payment.releasedAmount)}` : '',
          refunded > 0 ? `Reembolsado ${formatBacMoney(refunded)}` : '',
          payment.cardBrand || '',
        ].filter(Boolean).join(' · '),
      };
      if (isAdmin && refundable(payment) > 0) {
        actions.push({ id: 'refund', label: 'Reembolsar', needsReason: true, maxAmount: refundable(payment) });
      }
      break;
    }
    case 'voiding':
      view = { tone: 'neutral', tag: 'Liberando', title: 'Liberando la reserva…', detail: '' };
      break;
    case 'voided':
      view = { tone: 'neutral', tag: 'Liberado', title: 'Reserva liberada', detail: 'No se cobró nada a la tarjeta.' };
      break;
    case 'refunding':
      view = { tone: 'info', tag: 'Reembolsando', title: 'Reembolsando…', detail: '' };
      break;
    case 'refunded':
      view = { tone: 'neutral', tag: 'Reembolsado', title: `Reembolsado ${formatBacMoney(refunded)}`, detail: `Se había cobrado ${formatBacMoney(captured)}.` };
      break;
    case 'verifying':
    case 'needs_review': {
      view = { tone: 'warn', tag: 'Revisar pago', title: 'Revisar el pago', detail: '' };
      actions.push({ id: 'verify', label: 'Consultar en Powertranz' });
      const operation = status === 'needs_review' ? 'authorize' : String(payment.pendingOperation || '');
      if (isAdmin && RESOLVE_CHOICES[operation]) {
        actions.push({ id: 'resolve', label: 'Anotar lo que dice el portal', needsReason: true, choices: RESOLVE_CHOICES[operation] });
      }
      break;
    }
    case 'declined':
      view = { tone: 'danger', tag: 'Tarjeta rechazada', title: 'Tarjeta rechazada', detail: 'El banco no autorizó la tarjeta.' };
      break;
    case 'expired':
      view = { tone: 'danger', tag: 'Sin autorizar', title: 'Tarjeta sin autorizar', detail: 'El cliente no terminó el pago.' };
      break;
    default:
      view = { tone: 'warn', tag: 'Esperando tarjeta', title: 'Esperando la tarjeta del cliente', detail: '' };
  }

  // What Comanda does on its own: charge an order that is ready, release the
  // reserve of a cancelled one. Never after a failed try or a flagged problem:
  // then a person decides (the sweep retries every 15 minutes).
  let auto = null;
  if (status === 'authorized' && !payment.attention && !Number(payment.captureAttempts || 0)) {
    if (cancelled) auto = 'void';
    else if (readiness.ready) auto = 'capture';
  }
  return { ...view, notice, actions, auto, readiness };
};

// Laboratorio: the saved-card check (docs/bac-powertranz-plan.md, "Billetera").
// Says whether Powertranz sent back a token for the card; the token itself is
// never stored, only yes or no.
export const bacTokenProbeText = (payment) => {
  const probe = payment?.tokenProbe;
  if (!probe || probe.requested !== true) return '';
  const label = 'Laboratorio · tarjeta guardada: ';
  if (typeof probe.returned !== 'boolean') return `${label}se le pidió el token a Powertranz; falta su respuesta.`;
  if (!probe.returned) return `${label}Powertranz no devolvió el token.`;
  const where = [probe.inPayment && 'en la respuesta del pago', probe.inPagePost && 'en el aviso de su página'].filter(Boolean).join(' y ');
  const yesNo = (value) => (value ? 'sí' : 'no');
  return `${label}Powertranz devolvió el token${where ? ` ${where}` : ''} (no se guardó). `
    + `Con marca: ${yesNo(probe.withBrand)}, últimos 4: ${yesNo(probe.withLast4)}, vencimiento: ${yesNo(probe.withExpiry)}.`;
};

// The brake: a weighed total above the reserve is not saved.
export const bacTotalBrakeMessage = (payment, total) => {
  if (payment === undefined) return 'Cargando el pago con tarjeta. Intentá de nuevo en unos segundos.';
  if (!payment) return 'No encontramos el pago con tarjeta de este pedido. Revisalo antes de guardar el total.';
  if (payment.status !== 'authorized') return '';
  const reserved = Number(payment.reservedAmount || 0);
  if (!(roundBacMoney(total) > reserved + 0.004)) return '';
  return `El total pesado (${formatBacMoney(total)}) pasa lo reservado en la tarjeta (${formatBacMoney(reserved)}). Ajustá las cantidades: no se puede cobrar más de lo reservado.`;
};
