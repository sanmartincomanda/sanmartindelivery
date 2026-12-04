import React, { useCallback, useEffect, useRef, useState } from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import QrPattern from './QrPattern.jsx';
import { GIcon } from './StoreScreens.jsx';
import { DISPLAY_TICKETS } from './fixtures.js';

/*
 * Cashier display (presentational, SIMULATED). A laptop at full screen,
 * facing the customer. It never shows a customer's name, phone, e-mail,
 * code or balance: only invoice reference, time, eligible subtotal, points
 * and status. The day's list lets the cashier reopen a ticket's same QR with
 * a double click (or Enter).
 */
const LOGO = './tienda/branding/logo-mark.svg';

const STATUS = {
  available: 'Disponible',
  claimed: 'Reclamado',
  expired: 'Vencido',
  online: 'Ya sumó online',
  review: 'En revisión',
};

// What each preview state shows. `lastMinute` cuts the list at the last
// reading; `current` is the ticket on the stage.
const STATES = {
  showing: { stage: 'qr', current: '48236', lastMinute: 647, reading: 'Conectado · última lectura 10:47:05' },
  queue: { stage: 'qr', current: '48234', waiting: ['48235', '48236'], lastMinute: 647, reading: 'Conectado · última lectura 10:47:05' },
  reopened: { stage: 'qr', current: '48236', lastMinute: 647, reading: 'Conectado · última lectura 10:47:05', open: '48230' },
  online: { stage: 'online', current: '48233', lastMinute: 641, reading: 'Conectado · última lectura 10:41:30' },
  claimed: { stage: 'claimed', current: '48236', lastMinute: 647, reading: 'Conectado · última lectura 10:48:12', claimed: '48236' },
  waiting: { stage: 'waiting', lastMinute: 647, reading: 'Conectado · última lectura 10:51:40' },
  offline: { stage: 'offline', lastMinute: 640, reading: 'Sin conexión con la caja desde 10:40', offline: true },
  reconnected: { stage: 'waiting', lastMinute: 515, reading: 'Conectado de nuevo · última lectura 08:35:12', reconnected: true },
};

function Head() {
  return (
    <header className="gp-display__head">
      <div className="gp-display__brand">
        <img src={LOGO} alt="" />
        <span>Carnes San Martín</span>
        <img className="gold" src={goldLogo} alt="Miembro Gold" />
      </div>
      <span className="gp-display__place">Granada · Caja 3</span>
    </header>
  );
}

function Foot({ view }) {
  return (
    <footer className="gp-display__foot">
      <span className={`gp-conn${view.offline ? ' is-off' : ''}`}>{view.reading}</span>
      {view.waiting?.length > 0 && <span>+{view.waiting.length} en espera</span>}
    </footer>
  );
}

function QrFacts({ ticket }) {
  return (
    <div className="gp-display__facts">
      <div className="gp-display__points">
        <b>{ticket.points} puntos</b>
        <span>por esta compra</span>
      </div>
      <div className="gp-display__line">
        <span>Factura <b>{ticket.ref}</b></span>
        <span>Subtotal elegible <b>{ticket.amount}</b></span>
        <span className="gp-valid"><GIcon name="clock" size={18} />Vale 24 h</span>
      </div>
      <div className="gp-display__line gp-display__hint">
        <span>Con la cámara de tu teléfono o en Miembro Gold › Escanear factura</span>
      </div>
    </div>
  );
}

function Stage({ view, ticket }) {
  if (view.stage === 'waiting' || view.stage === 'offline') {
    return (
      <main className="gp-display__center">
        <img className="gp-display__waiting-logo" src={goldLogo} alt="" />
        <h1>Escaneá y sumá tus puntos Miembro Gold</h1>
        {view.offline ? (
          <p className="gp-display__offline">
            No hay conexión con la caja. Las compras nuevas aparecen cuando vuelva la conexión.
          </p>
        ) : (
          <p>Al terminar tu compra, tu QR aparece aquí.</p>
        )}
      </main>
    );
  }

  if (view.stage === 'claimed') {
    return (
      <main className="gp-display__center" role="status">
        <span className="gp-display__check"><GIcon name="check" size={56} /></span>
        <h1>Puntos acreditados</h1>
        <p>{ticket.points} puntos de la factura {ticket.ref}. ¡Gracias!</p>
      </main>
    );
  }

  if (view.stage === 'online') {
    return (
      <main className="gp-display__center">
        <span className="gp-display__check is-online"><GIcon name="check" size={56} /></span>
        <h1>Este pedido ya sumó sus puntos</h1>
        <p>Factura {ticket.ref} del pedido en línea {ticket.order}. Sus puntos se acreditaron con el pedido, así que no lleva QR.</p>
      </main>
    );
  }

  return (
    <main className="gp-display__body">
      <div className="gp-display__qr">
        <QrPattern seed={ticket.ref} size={420} label={`QR de la factura ${ticket.ref}`} />
      </div>
      <div>
        <h1>Escaneá y sumá tus puntos Miembro Gold</h1>
        <QrFacts ticket={ticket} />
      </div>
    </main>
  );
}

const MODAL_TEXT = {
  claimed: ['check', 'Los puntos de esta factura ya se acreditaron', 'Ya no tiene QR.'],
  online: ['check', 'Este pedido ya sumó sus puntos', 'Es la factura de un pedido en línea: no lleva QR.'],
  expired: ['clock', 'Este QR venció (vale 24 horas)', 'Si fue una compra del cliente, la puede revisar un administrador.'],
  review: ['clock', 'Esta factura está en revisión', 'Se resuelve en Delivery Manager antes de acreditar.'],
};

function TicketModal({ ticket, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const message = MODAL_TEXT[ticket.status];
  return (
    <div className="gp-dmodal" onClick={onClose}>
      <div className="gp-dmodal__panel" role="dialog" aria-modal="true" aria-labelledby="gp-dmodal-title" onClick={(event) => event.stopPropagation()}>
        <div className="gp-dmodal__head">
          <h2 id="gp-dmodal-title">Factura {ticket.ref} · {ticket.time}</h2>
          <button ref={closeRef} type="button" className="gp-dmodal__close" onClick={onClose}>
            <GIcon name="close" />
            <span>Cerrar</span>
          </button>
        </div>
        {message ? (
          <div className="gp-dmodal__message">
            <span className="gp-display__check"><GIcon name={message[0]} size={44} /></span>
            <h3>{message[1]}</h3>
            <p>{message[2]}</p>
            <p className="gp-dmodal__facts">{ticket.points} puntos · Subtotal elegible {ticket.amount}</p>
          </div>
        ) : (
          <div className="gp-dmodal__body">
            <div className="gp-display__qr">
              <QrPattern seed={ticket.ref} size={420} label={`QR de la factura ${ticket.ref}`} />
            </div>
            <div className="gp-display__facts">
              <div className="gp-display__points">
                <b>{ticket.points} puntos</b>
                <span>por esta compra</span>
              </div>
              <div className="gp-display__line">
                <span>Subtotal elegible <b>{ticket.amount}</b></span>
              </div>
              <div className="gp-display__line">
                <span className="gp-valid"><GIcon name="clock" size={18} />Vale 24 h</span>
                <span>hasta {ticket.validUntil}</span>
              </div>
              <div className="gp-display__line gp-display__hint">
                <span>Mismo QR de la factura. Escaneá con la cámara o en Miembro Gold › Escanear factura</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TicketList({ view, day, setDay, selected, setSelected, onOpen }) {
  const source = day === 'today'
    ? DISPLAY_TICKETS.today.filter((ticket) => ticket.minute <= view.lastMinute)
    : DISPLAY_TICKETS.yesterday;
  const rows = source.map((ticket) => (view.claimed === ticket.ref ? { ...ticket, status: 'claimed' } : ticket));
  const recovered = DISPLAY_TICKETS.today.filter((ticket) => ticket.recovered && ticket.minute <= view.lastMinute);

  return (
    <aside className="gp-tickets" aria-labelledby="gp-tickets-title">
      <div className="gp-tickets__head">
        <h2 id="gp-tickets-title">Tickets de la caja</h2>
        <div className="gp-seg" role="group" aria-label="Día">
          <button type="button" aria-pressed={day === 'today'} onClick={() => setDay('today')}>Hoy</button>
          <button type="button" aria-pressed={day === 'yesterday'} onClick={() => setDay('yesterday')}>Ayer</button>
        </div>
      </div>
      <p className="gp-tickets__hint" id="gp-tickets-hint">Doble clic o Enter abre el QR del ticket.</p>
      {view.reconnected && day === 'today' && (
        <p className="gp-tickets__notice" role="status">
          Volvió la conexión. Se leyeron {recovered.length} facturas de cuando no había: están en la lista y no se muestran solas.
        </p>
      )}
      <ul className="gp-tickets__list">
        {rows.map((ticket) => {
          const onStage = view.stage === 'qr' && ticket.ref === view.current && day === 'today';
          const queued = day === 'today' && view.waiting?.includes(ticket.ref);
          return (
            <li key={ticket.ref}>
              <button
                type="button"
                className="gp-ticket"
                data-ref={ticket.ref}
                aria-pressed={selected === ticket.ref}
                aria-describedby="gp-tickets-hint"
                onClick={() => setSelected(ticket.ref)}
                onDoubleClick={() => onOpen(ticket)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    setSelected(ticket.ref);
                    onOpen(ticket);
                  }
                }}
              >
                <span className="gp-ticket__ref">
                  <b>{ticket.ref}</b>
                  <small>{ticket.time}</small>
                </span>
                <span className="gp-ticket__amount">
                  {ticket.amount}
                  <small>{ticket.points} pts</small>
                </span>
                <span className="gp-ticket__state">
                  <span className={`gp-tstatus is-${ticket.status}`}>{STATUS[ticket.status]}</span>
                  {onStage && <small>En pantalla</small>}
                  {queued && <small>En espera</small>}
                  {ticket.recovered && day === 'today' && <small>Al reconectar</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

export default function CashierDisplay({ state = 'showing' }) {
  const view = STATES[state] || STATES.showing;
  const [day, setDay] = useState('today');
  const [selected, setSelected] = useState(view.open || '');
  const [opened, setOpened] = useState(() => DISPLAY_TICKETS.today.find((ticket) => ticket.ref === view.open) || null);
  const ticket = DISPLAY_TICKETS.today.find((item) => item.ref === view.current);

  const openedRef = opened?.ref;
  const close = useCallback(() => {
    setOpened(null);
    if (openedRef) window.requestAnimationFrame(() => document.querySelector(`.gp-ticket[data-ref="${openedRef}"]`)?.focus());
  }, [openedRef]);

  return (
    <div className="gp-display">
      <Head />
      <div className="gp-display__main">
        <div className="gp-display__stage">
          <Stage view={view} ticket={ticket} />
          {view.stage === 'qr' && <div className="gp-display__time" aria-hidden="true"><span /></div>}
        </div>
        <TicketList view={view} day={day} setDay={setDay} selected={selected} setSelected={setSelected} onOpen={setOpened} />
      </div>
      <Foot view={view} />
      {opened && <TicketModal ticket={opened} onClose={close} />}
    </div>
  );
}
