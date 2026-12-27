// QA only (scripts/testBacTokenProbeUi.mjs): the store's card sheet alone, with
// the store's styles and a stand-in payment service (bacPaymentsStub.js).
// ?lab=1 shows it as the laboratorio does; without it the sheet keeps its own
// default (IS_LAB, false here).
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BacCardSheet } from '../../src/components/storefront/BacCardPayment';
import { SAN_MARTIN_STORE_CSS_VARS } from '../../src/styles/sanMartinTheme';
import '../../src/index.css';
import '../../src/styles/storefrontPublic.css';
import '../../src/styles/storefrontCustomerApp.css';
import '../../src/styles/storefrontBrand2026.css';
import '../../src/styles/storefrontRefinement2026.css';
import '../../src/styles/storefrontRetail.css';
import '../../src/styles/storefrontEditorial.css';
import '../../src/styles/storefrontInteractions.css';

const lab = new URLSearchParams(window.location.search).get('lab') === '1';
const money = (value) => `C$${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const order = {
  firebaseKey: '2026-12-27-GR-0007', orderNumber: 'GR-007', metodoPago: 'TARJETA EN LINEA BAC',
  paymentHold: 'bac', paymentHoldSince: Date.now(), total: 650,
};
const Back = ({ onClick, label }) => (
  <button type="button" className="store-back" onClick={onClick} aria-label={label} data-retail-back>
    <span className="store-back-icon" aria-hidden="true">←</span>
    <span className="store-back-label">{label}</span>
  </button>
);

createRoot(document.getElementById('root')).render(
  <div className="store-shell storefront-public-v2 storefront-brand-v3 storefront-retail">
    <style>{`.store-shell { ${SAN_MARTIN_STORE_CSS_VARS} }`}</style>
    <BacCardSheet order={order} mode="pay" {...(lab ? { tokenProbe: true } : {})} Back={Back} money={money} onClose={() => {}} onFinished={() => {}} />
  </div>,
);
