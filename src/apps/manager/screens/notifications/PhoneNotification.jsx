import React from 'react';

const BRAND_LOGO_PATH = '/tienda/branding/logo-mark.svg';

/*
 * One notification as it appears on a phone's lock screen. Used by the
 * composer preview, the campaign detail and the customer preview. The look is
 * neutral on purpose: Android and iPhone draw their own frame around it.
 */
export default function PhoneNotification({ title, body, time = 'ahora', image = false, compact = false }) {
  return (
    <article className={`pn-notice${compact ? ' is-compact' : ''}`}>
      <img className="pn-notice__icon" src={BRAND_LOGO_PATH} alt="" width="22" height="22" />
      <div className="pn-notice__text">
        <div className="pn-notice__meta">
          <span>Carnes San Martín</span>
          <span>{time}</span>
        </div>
        <strong>{title || 'Título de la notificación'}</strong>
        <p>{body || 'El mensaje aparece aquí.'}</p>
      </div>
      {image && <span className="pn-notice__image" aria-label="Imagen de la notificación" role="img" />}
    </article>
  );
}
