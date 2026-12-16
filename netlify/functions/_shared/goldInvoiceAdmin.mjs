// Miembro Gold: exceptional actions of an administrator on one invoice, from
// Delivery Manager › Fidelización › Puntos por factura. Admin SDK only, through
// the gold-invoice function (actions adminRecover and adminResolve). Neither
// action credits or takes points: crediting stays in the claim (ledger), and a
// recovered or released invoice still has to be claimed by its customer.
//
//   adminRecover  an expired QR (claimable, past its validity) gets a new token
//                 and a new validity. The token goes only to the till display
//                 ticket (goldDisplays/{displayId}/tickets/{invoiceId}); the
//                 index keeps its hash. Only for invoices still listed on their
//                 display (today and yesterday): otherwise there is nowhere to
//                 show the QR, and nothing is written.
//   adminResolve  an invoice in review becomes claimable (release) or is
//                 marked as earned by an online order (linked_online). The
//                 connector issues no QR for an invoice in review, so release
//                 issues one, with a new validity, on the invoice's display
//                 ticket; like a recovery, it needs that ticket to exist.
//
// Both need userRoles/{uid}/role == 'admin' and a reason, and both are written
// to the invoice's statusHistory with the administrator's uid.
import {
  effectiveInvoiceStatus,
  GOLD_INVOICE_EXPIRED,
  GOLD_INVOICE_STATUS,
  GOLD_PATHS,
  isSafeInvoiceId,
  qrExpiresAt,
} from '../../../src/services/goldInvoiceCore.js';
import { loadGoldSettings, mintGoldToken } from './goldInvoiceLedger.mjs';

export const GOLD_ADMIN_ACTIONS = new Set(['adminRecover', 'adminResolve']);
const RESOLUTIONS = new Set(['release', 'linked_online']);

const fail = (message, statusCode, code) => {
  throw Object.assign(new Error(message), { statusCode, code });
};

const isSafeDisplayId = (value) => /^[a-z0-9_-]{1,64}$/.test(String(value || ''));

// Same pattern as the ledger: never abort on a value seen locally, write it
// back and let the server confirm it or rerun with its own value.
const confirmOnServer = (current) => current;

const cleanReason = (value) => {
  const reason = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (reason.length < 5 || reason.length > 200) fail('Escribí el motivo (entre 5 y 200 caracteres).', 400, 'INVALID_REASON');
  return reason;
};

export const assertGoldAdmin = async (database, uid) => {
  const role = uid ? (await database.ref(`${GOLD_PATHS.userRoles}/${uid}/role`).get()).val() : null;
  if (role !== 'admin') fail('Solo un administrador puede hacer esto.', 403, 'ADMIN_REQUIRED');
};

const readInvoice = async (database, invoiceId) => {
  if (!isSafeInvoiceId(invoiceId)) fail('Factura invalida.', 400, 'INVALID_INVOICE');
  const invoice = (await database.ref(`${GOLD_PATHS.invoices}/${invoiceId}`).get()).val();
  if (!invoice) fail('Factura no encontrada.', 404, 'NOT_FOUND');
  return invoice;
};

export const adminRecoverGoldQr = async (database, { uid, invoiceId, reason, now = Date.now() }) => {
  await assertGoldAdmin(database, uid);
  const note = cleanReason(reason);
  const settings = await loadGoldSettings(database);
  const invoice = await readInvoice(database, invoiceId);
  if (effectiveInvoiceStatus(invoice, now, settings) !== GOLD_INVOICE_EXPIRED) {
    fail('Solo se recupera el QR de una factura vencida que nadie reclamó.', 409, 'NOT_RECOVERABLE');
  }
  const displayId = String(invoice.displayId || '');
  const ticketRef = isSafeDisplayId(displayId)
    ? database.ref(`${GOLD_PATHS.displays}/${displayId}/tickets/${invoiceId}`)
    : null;
  if (!ticketRef || !(await ticketRef.get()).exists()) {
    fail('Esta factura ya no está en la lista de su pantalla de caja: no hay dónde mostrar un QR nuevo.', 409, 'NO_DISPLAY_TICKET');
  }

  const { token, tokenHash } = mintGoldToken();
  const tokenRef = database.ref(`${GOLD_PATHS.tokens}/${tokenHash}`);
  await tokenRef.set({ invoiceId, createdAt: now, recovered: true });

  const result = await database.ref(`${GOLD_PATHS.invoices}/${invoiceId}`).transaction((current) => {
    if (current == null) return null;
    if (effectiveInvoiceStatus(current, now, settings) !== GOLD_INVOICE_EXPIRED) return confirmOnServer(current);
    return {
      ...current,
      tokenHash,
      generatedAt: now,
      recoveredAt: now,
      recoveries: {
        ...(current.recoveries || {}),
        [String(now)]: { by: uid, at: now, reason: note, previousGeneratedAt: Number(current.generatedAt) || 0 },
      },
      statusHistory: {
        ...(current.statusHistory || {}),
        [`${now}_recovered`]: { status: GOLD_INVOICE_STATUS.CLAIMABLE, at: now, reason: 'recovered', by: uid, note },
      },
    };
  });
  const saved = result.snapshot.val();
  if (!saved || saved.tokenHash !== tokenHash) {
    await tokenRef.remove();
    fail('La factura cambió mientras tanto. Volvé a abrirla.', 409, 'NOT_RECOVERABLE');
  }
  // The previous QR already expired; its index entry no longer leads anywhere.
  if (invoice.tokenHash && invoice.tokenHash !== tokenHash) {
    await database.ref(`${GOLD_PATHS.tokens}/${invoice.tokenHash}`).remove();
  }

  // The display lists it again as available (double click to show it). It is
  // not put in `current` or `queue`: those belong to the connector.
  const expiresAt = qrExpiresAt(saved, settings);
  const ticket = await ticketRef.transaction((current) => {
    if (current == null) return null;
    return { ...current, status: 'available', token, generatedAt: now, expiresAt, claimedAt: null };
  });
  return {
    invoiceId,
    status: GOLD_INVOICE_STATUS.CLAIMABLE,
    expiresAt,
    displayUpdated: ticket.snapshot.val()?.token === token,
  };
};

export const adminResolveGoldReview = async (database, { uid, invoiceId, resolution, reason, now = Date.now() }) => {
  await assertGoldAdmin(database, uid);
  const note = cleanReason(reason);
  if (!RESOLUTIONS.has(resolution)) fail('Resolución inválida.', 400, 'INVALID_RESOLUTION');
  const invoice = await readInvoice(database, invoiceId);
  if (invoice.status !== GOLD_INVOICE_STATUS.REVIEW) fail('Esta factura ya no está en revisión.', 409, 'NOT_IN_REVIEW');

  const releasing = resolution === 'release';
  const nextStatus = releasing ? GOLD_INVOICE_STATUS.CLAIMABLE : GOLD_INVOICE_STATUS.LINKED_ONLINE;
  const historyKey = releasing ? `${now}_released` : `${now}_linked_online`;

  // Release: a new QR for the display ticket, written before the invoice so
  // the invoice never points at a missing index entry.
  let settings = null;
  let ticketRef = null;
  let minted = null;
  let tokenRef = null;
  if (releasing) {
    const displayId = String(invoice.displayId || '');
    ticketRef = isSafeDisplayId(displayId)
      ? database.ref(`${GOLD_PATHS.displays}/${displayId}/tickets/${invoiceId}`)
      : null;
    if (!ticketRef || !(await ticketRef.get()).exists()) {
      fail('Esta factura ya no está en la lista de su pantalla de caja: no hay dónde mostrar su QR.', 409, 'NO_DISPLAY_TICKET');
    }
    settings = await loadGoldSettings(database);
    minted = mintGoldToken();
    tokenRef = database.ref(`${GOLD_PATHS.tokens}/${minted.tokenHash}`);
    await tokenRef.set({ invoiceId, createdAt: now, released: true });
  }

  const result = await database.ref(`${GOLD_PATHS.invoices}/${invoiceId}`).transaction((current) => {
    if (current == null) return null;
    if (current.status !== GOLD_INVOICE_STATUS.REVIEW) return confirmOnServer(current);
    const next = {
      ...current,
      status: nextStatus,
      reviewReason: null,
      reviewResolution: { resolution, by: uid, at: now, reason: note, previousReason: current.reviewReason || '' },
      statusHistory: {
        ...(current.statusHistory || {}),
        [historyKey]: { status: nextStatus, at: now, reason: resolution === 'release' ? 'released' : 'review_resolved', by: uid, note },
      },
    };
    if (releasing) {
      next.failedAttempts = 0;
      next.tokenHash = minted.tokenHash;
      next.generatedAt = now;
    }
    return next;
  });
  const saved = result.snapshot.val();
  if (!saved || saved.reviewResolution?.at !== now || saved.reviewResolution?.by !== uid) {
    if (tokenRef) await tokenRef.remove();
    fail('Esta factura ya no está en revisión.', 409, 'NOT_IN_REVIEW');
  }

  if (releasing) {
    if (invoice.tokenHash && invoice.tokenHash !== minted.tokenHash) {
      await database.ref(`${GOLD_PATHS.tokens}/${invoice.tokenHash}`).remove();
    }
    const expiresAt = qrExpiresAt(saved, settings);
    const ticket = await ticketRef.transaction((current) => {
      if (current == null) return null;
      return { ...current, status: 'available', token: minted.token, generatedAt: now, expiresAt, claimedAt: null };
    });
    return { invoiceId, status: nextStatus, expiresAt, displayUpdated: ticket.snapshot.val()?.token === minted.token };
  }

  // An online invoice leaves the display's QR: same single write as a claim.
  let displayUpdated = false;
  if (resolution === 'linked_online' && isSafeDisplayId(saved.displayId)) {
    const ticket = await database
      .ref(`${GOLD_PATHS.displays}/${saved.displayId}/tickets/${invoiceId}`)
      .transaction((current) => {
        if (current == null) return null;
        const { token, ...rest } = current;
        return { ...rest, status: 'online' };
      });
    displayUpdated = ticket.snapshot.val()?.status === 'online';
  }
  return { invoiceId, status: nextStatus, displayUpdated };
};

// Entry point for the gold-invoice handler.
export const runGoldAdminAction = (database, { uid, body = {}, now = Date.now() }) => {
  const invoiceId = String(body.invoiceId || '');
  if (body.action === 'adminRecover') {
    return adminRecoverGoldQr(database, { uid, invoiceId, reason: body.reason, now });
  }
  return adminResolveGoldReview(database, { uid, invoiceId, resolution: String(body.resolution || ''), reason: body.reason, now });
};
