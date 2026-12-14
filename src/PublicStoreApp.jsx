import React, { useEffect } from 'react';
import TiendaVirtualView from './components/TiendaVirtualView';
// The cart, checkout and order history use .store-order-line and
// .store-order-details. Until 5034f79 the rules in StoreOrderDetails.css reached
// the store through App's stylesheet; import them here so the store keeps the
// exact look it had.
import './components/StoreOrderDetails.css';
import { createOrder } from './services/orders';
import {
  DEFAULT_STORE_BRANCHES,
  getStoreBranchIdFromPathname,
} from './services/storeBranches';
import { captureGoldClaimFromLocation } from './services/goldClaimLink';

// Miembro Gold: keep the invoice token of a /gold/factura#t=... link before the
// store rewrites the address to the branch path.
captureGoldClaimFromLocation();

const STORE_CANONICAL_ORIGIN = 'https://tienda.sanmartinsr.com';
const CHUNK_RECOVERY_FLAG = 'sanmartin_chunk_recovery_once';

const createPublicStoreOrder = (payload, options = {}) => createOrder(payload, options);
const getPublicStoreUrl = () => {
  const isCanonicalHost = window.location.hostname === 'tienda.sanmartinsr.com';
  const origin = isCanonicalHost ? window.location.origin : STORE_CANONICAL_ORIGIN;
  return `${origin}${window.location.pathname}`;
};

export default function PublicStoreApp() {
  useEffect(() => {
    const branchId = getStoreBranchIdFromPathname(window.location.pathname) || 'granada';
    const branch = DEFAULT_STORE_BRANCHES[branchId] || DEFAULT_STORE_BRANCHES.granada;

    document.title = branch.brandTitle || `Delivery Carnes San Martin ${branch.shortName}`;
    window.sessionStorage.removeItem(CHUNK_RECOVERY_FLAG);
  }, []);

  return (
    <TiendaVirtualView
      onCreateOrder={createPublicStoreOrder}
      publicStoreUrl={getPublicStoreUrl()}
      mode="public"
    />
  );
}
