import React from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import QrPattern from './QrPattern.jsx';
import { GIcon } from './StoreScreens.jsx';
import { DISPLAY_QUEUE } from './fixtures.js';

/*
 * Cashier display (presentational, SIMULATED). Public monitor: it never shows
 * a customer's name, phone, e-mail or balance; only the invoice reference,
 * eligible amount and points.
 */
const LOGO = './tienda/branding/logo-mark.svg';

function Head() {
  return (
    <header className="gp-display__head">
      <div className="gp-display__brand">
        <img src={LOGO} alt="" />
        <span>Carnes San Martín</span>
        <img className="gold" src={goldLogo} alt="Miembro Gold" />
      </div>
      <span className="gp-display__place">Granada · Caja 1</span>
    </header>
  );
}

function Foot({ online = true, queue = 0 }) {
  return (
    <footer className="gp-display__foot">
      <span className={`gp-conn${online ? '' : ' is-off'}`}>
        {online ? 'Conectado · última lectura 10:47:05' : 'Sin conexión con la caja desde 10:40'}
      </span>
      {queue > 0 && <span>+{queue} en espera</span>}
    </footer>
  );
}

export default function CashierDisplay({ state = 'showing' }) {
  const current = DISPLAY_QUEUE[0];

  if (state === 'waiting' || state === 'offline') {
    const online = state === 'waiting';
    return (
      <div className="gp-display">
        <Head />
        <main className="gp-display__center">
          <img className="gp-display__waiting-logo" src={goldLogo} alt="" />
          <h1 style={{ fontSize: 'clamp(26px, 3.4vw, 48px)' }}>Escaneá y sumá tus puntos Miembro Gold</h1>
          {online ? (
            <p>Al terminar tu compra, tu QR aparece aquí.</p>
          ) : (
            <p className="gp-display__offline">
              No hay conexión con la caja. Las compras nuevas aparecen aquí cuando vuelva la conexión.
            </p>
          )}
        </main>
        <Foot online={online} />
      </div>
    );
  }

  if (state === 'claimed') {
    return (
      <div className="gp-display">
        <Head />
        <main className="gp-display__center" role="status">
          <span className="gp-display__check"><GIcon name="check" size={56} /></span>
          <h1 style={{ fontSize: 'clamp(30px, 4.4vw, 64px)' }}>Puntos acreditados</h1>
          <p>{current.points} puntos de la factura {current.ref}. ¡Gracias!</p>
        </main>
        <Foot queue={DISPLAY_QUEUE.length - 1} />
      </div>
    );
  }

  return (
    <div className="gp-display">
      <Head />
      <main className="gp-display__body">
        <div className="gp-display__qr">
          <QrPattern seed={current.ref} size={420} label={`QR de la factura ${current.ref}`} />
        </div>
        <div>
          <h1>Escaneá y sumá tus puntos Miembro Gold</h1>
          <div className="gp-display__facts">
            <div className="gp-display__points">
              <b>{current.points} puntos</b>
              <span>por esta compra</span>
            </div>
            <div className="gp-display__line">
              <span>Factura <b>{current.ref}</b></span>
              <span>Monto elegible <b>{current.amount}</b></span>
            </div>
            <div className="gp-display__line" style={{ fontSize: 'clamp(13px, 1.3vw, 18px)' }}>
              <span>Con la cámara de tu teléfono o en Miembro Gold › Escanear factura</span>
            </div>
          </div>
        </div>
      </main>
      <div className="gp-display__time" aria-hidden="true"><span /></div>
      <Foot queue={state === 'queue' ? DISPLAY_QUEUE.length - 1 : 0} />
    </div>
  );
}
