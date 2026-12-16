// Miembro Gold: what the SICAR connector asks of the gold-invoice function.
// The connector never credits or takes points itself (decision 17): an
// annulment, a partial return or a claim cut halfway reaches the customer's
// account only through these actions, with the Admin SDK.
//
// Caller: the integrator's own Firebase account. Its ID token must belong to
// a user whose userRoles record is role 'service' with a branchId, and every
// invoice it names must belong to that branch. These actions work with the
// program off too: points already given are still taken back.
import { GOLD_PATHS, isSafeInvoiceId } from '../../../src/services/goldInvoiceCore.js';
import { applyGoldInvoiceReturn, repairStaleGoldClaims, voidGoldInvoice } from './goldInvoiceLedger.mjs';

export const GOLD_CONNECTOR_ACTIONS = new Set(['connector_void', 'connector_return', 'connector_repair']);

const fail = (message, statusCode, code) => {
  throw Object.assign(new Error(message), { statusCode, code });
};

export const resolveConnectorBranch = async (database, uid) => {
  const role = (await database.ref(`${GOLD_PATHS.userRoles}/${uid}`).get()).val() || {};
  const branchId = String(role.branchId || '').trim().toLowerCase();
  if (role.role !== 'service' || !/^[a-z0-9_-]{1,32}$/.test(branchId)) {
    fail('Solo el integrador de SICAR puede usar esta acción.', 403, 'CONNECTOR_ONLY');
  }
  return branchId;
};

const assertBranchInvoice = async (database, branchId, invoiceId) => {
  if (!isSafeInvoiceId(invoiceId)) fail('Factura invalida.', 400, 'INVALID_INVOICE');
  if (!invoiceId.startsWith(`${branchId}_`)) fail('Factura de otra sucursal.', 403, 'OTHER_BRANCH');
  const invoiceBranch = (await database.ref(`${GOLD_PATHS.invoices}/${invoiceId}/branchId`).get()).val();
  if (invoiceBranch == null) fail('Factura no encontrada.', 404, 'NOT_FOUND');
  if (invoiceBranch !== branchId) fail('Factura de otra sucursal.', 403, 'OTHER_BRANCH');
};

// Only what the connector needs: never the customer behind the invoice.
export const runGoldConnectorAction = async (database, { uid, body = {}, now = Date.now() }) => {
  const branchId = await resolveConnectorBranch(database, uid);
  const invoiceId = String(body.invoiceId || '');
  switch (body.action) {
    case 'connector_void': {
      await assertBranchInvoice(database, branchId, invoiceId);
      const result = await voidGoldInvoice(database, { invoiceId, now, source: 'connector' });
      return { invoiceId, status: result.status, adjusted: result.adjustments.length > 0 };
    }
    case 'connector_return': {
      await assertBranchInvoice(database, branchId, invoiceId);
      const result = await applyGoldInvoiceReturn(database, {
        invoiceId,
        docId: String(body.docId || ''),
        eligibleAmount: Number(body.eligibleAmount),
        now,
      });
      return {
        invoiceId,
        status: result.status,
        points: result.points,
        remainingEligibleAmount: result.remainingEligibleAmount,
        alreadyRegistered: result.alreadyRegistered,
        adjusted: result.adjustments.length > 0,
      };
    }
    case 'connector_repair': {
      const repaired = await repairStaleGoldClaims(database, { now, branchId });
      return { repaired: repaired.length };
    }
    default:
      return fail('Accion invalida.', 400, 'INVALID_ACTION');
  }
};
