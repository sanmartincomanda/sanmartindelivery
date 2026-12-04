import React, { useState } from 'react';
import PhoneNotification from '../manager/screens/notifications/PhoneNotification.jsx';
import { PREVIEW_LOCK_SCREEN } from './fixtures.js';
import './customer.css';

/*
 * Customer side, drawn with the storefront tokens (docs/storefront-design-system.md):
 * white surfaces, text #142c3c, red purchase button, Space Grotesk titles.
 * Permission is asked after placing an order, never on the first visit.
 */

function Phone({ label, children, dark = false }) {
  return (
    <figure className="cs-phone-wrap">
      <div className={`cs-phone${dark ? ' is-dark' : ''}`}>{children}</div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

function OptInScreen() {
  const [promos, setPromos] = useState(false);
  const [answer, setAnswer] = useState('');
  return (
    <div className="cs-screen">
      <div className="cs-confirm">
        <span className="cs-check" aria-hidden="true">✓</span>
        <h2>Pedido recibido</h2>
        <p>Pedido GR-046 · Granada</p>
      </div>

      {answer ? (
        <div className="cs-card cs-card--done" role="status">
          {answer === 'yes' ? 'Listo. Te avisaremos cómo va tu pedido.' : 'Puedes activar los avisos cuando quieras en Perfil › Notificaciones.'}
        </div>
      ) : (
        <section className="cs-card" aria-labelledby="optin-title">
          <h3 id="optin-title">¿Te avisamos cómo va tu pedido?</h3>
          <p>Te enviamos una notificación cuando esté listo, en camino, cuando puedas pagar o si cambian los pesos.</p>
          <label className="cs-checkbox">
            <input type="checkbox" checked={promos} onChange={(event) => setPromos(event.target.checked)} />
            <span>También quiero recibir promociones de mi sucursal</span>
          </label>
          <button type="button" className="cs-button" onClick={() => setAnswer('yes')}>Activar avisos</button>
          <button type="button" className="cs-link" onClick={() => setAnswer('no')}>Ahora no</button>
        </section>
      )}

      <p className="cs-hint">En iPhone, desde el navegador, primero hay que agregar la tienda a la pantalla de inicio. En la app no hace falta.</p>

      <div className="cs-row">
        <span>Seguimiento</span>
        <strong>Pendiente</strong>
      </div>
    </div>
  );
}

function LockScreen() {
  return (
    <div className="cs-lock">
      <div className="cs-lock__clock">
        <span>viernes, 4 de diciembre</span>
        <strong>10:58</strong>
      </div>
      <div className="cs-lock__list">
        {PREVIEW_LOCK_SCREEN.map((notice) => (
          <PhoneNotification key={notice.title} {...notice} />
        ))}
      </div>
    </div>
  );
}

function SettingsScreen({ blocked = false }) {
  const [orders, setOrders] = useState(!blocked);
  const [promos, setPromos] = useState(false);
  return (
    <div className="cs-screen">
      <header className="cs-header">
        <span className="cs-back" aria-hidden="true">‹</span>
        <h2>Notificaciones</h2>
      </header>

      {blocked && (
        <div className="cs-alert" role="status">
          <strong>Las notificaciones están bloqueadas en este teléfono</strong>
          <span>Actívalas en Ajustes › Notificaciones › Carnes San Martín. Mientras tanto, verás los cambios de tu pedido al abrir la tienda.</span>
        </div>
      )}

      <div className="cs-settings">
        <label className="cs-toggle">
          <span>
            <strong>Avisos de mis pedidos</strong>
            <small>Listo, en camino, pago y cambios de peso.</small>
          </span>
          <input type="checkbox" role="switch" disabled={blocked} checked={orders && !blocked} onChange={(event) => setOrders(event.target.checked)} />
        </label>
        <label className="cs-toggle">
          <span>
            <strong>Promociones y anuncios</strong>
            <small>Ofertas de tu sucursal. Como máximo una por día y nunca de noche.</small>
          </span>
          <input type="checkbox" role="switch" disabled={blocked} checked={promos && !blocked} onChange={(event) => setPromos(event.target.checked)} />
        </label>
      </div>

      <p className="cs-hint">Puedes cambiarlo cuando quieras. No usamos tus notificaciones para otra cosa.</p>
    </div>
  );
}

export default function CustomerScreens() {
  return (
    <div className="cs-stage">
      <header className="cs-stage__head">
        <h1>Lo que ve el cliente</h1>
        <p>Tienda virtual y apps, con datos simulados. El permiso se pide después del primer pedido.</p>
      </header>
      <div className="cs-phones">
        <Phone label="1. Permiso al confirmar el pedido">
          <OptInScreen />
        </Phone>
        <Phone label="2. Notificaciones en el teléfono" dark>
          <LockScreen />
        </Phone>
        <Phone label="3. Perfil › Notificaciones">
          <SettingsScreen />
        </Phone>
        <Phone label="4. Si el teléfono las bloqueó">
          <SettingsScreen blocked />
        </Phone>
      </div>
    </div>
  );
}
