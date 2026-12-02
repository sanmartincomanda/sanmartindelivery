import React from 'react';
import { isChristmasDiscountBannerActive } from './retailChristmasBanner.js';
import './retailChristmas.css';

export default function RetailChristmasBanner({ onBrowse, now = Date.now() }) {
  if (!isChristmasDiscountBannerActive(now)) return null;

  return <section className="retail-christmas-discount-banner" aria-label="Descuentos de Navidad">
    <button type="button" onClick={onBrowse}
      aria-label="Ver promociones de Navidad: 8% de descuento en cortes seleccionados, hasta el 28 de diciembre">
      <img src="/tienda/editorial/descuentos-navidad-2026.webp"
        srcSet="/tienda/editorial/descuentos-navidad-2026-small.webp 960w, /tienda/editorial/descuentos-navidad-2026.webp 1920w"
        sizes="(max-width: 640px) calc(100vw - 32px), (max-width: 1240px) 94vw, 1200px"
        width="1920" height="640" loading="lazy" decoding="async" alt="" />
      <span className="retail-christmas-discount-mobile">
        <strong>8% en cortes seleccionados</strong>
        <small>Hasta el 28 de diciembre</small>
        <span className="retail-christmas-discount-action">Ver promociones <span aria-hidden="true">→</span></span>
      </span>
    </button>
  </section>;
}
