import React, { useCallback, useEffect, useRef, useState } from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import QrPattern from './QrPattern.jsx';
import { GIcon } from './StoreScreens.jsx';
import { DISPLAY_NEW_TICKETS, DISPLAY_TICKETS } from './fixtures.js';

/*
 * Cashier display (presentational, SIMULATED): the "Puntos Gold" app installed
 * on the till laptop, facing the customer. It never shows a customer's name,
 * phone, e-mail, code or balance: only invoice reference, time, eligible
 * subtotal, points and status.
 *
 * Automatic: the newest invoice appears on the stage by itself.
 * Chosen in the till: double click, Enter or "Mostrar" on a ticket puts THAT
 * ticket on the stage. A new invoice does not replace it: a notice offers to
 * show it. It goes back to automatic after the chosen ticket is claimed (after
 * the 4 s "Puntos acreditados"), with "Volver a la factura nueva", or after
 * 3 minutes without use (proposal).
 *
 * The preview bar's "Simular" buttons send `gp-caja-sim` events: 'invoice'
 * (a new sale) and 'claim' (someone claims the QR on the stage).
 */
const LOGO = './tienda/branding/logo-mark.svg';
export const IDLE_MS = 3 * 60 * 1000;
export const CLAIMED_MS = 4000;

const STATUS = {
  available: 'Disponible',
  claimed: 'Reclamado',
  expired: 'Vencido',
  online: 'Ya sumó online',
  review: 'En revisión',
};

const LIVE = 'Conectado · última lectura 10:47:05';

// What each preview state starts with. `lastMinute` cuts today's list at the
// last reading; `current` is the automatic stage; `manual` a ticket chosen in
// the till; `arrived` how many simulated new invoices already came in.
const STATES = {
  showing: { stage: 'qr', current: '48236', lastMinute: 647, reading: LIVE },
  queue: { stage: 'qr', current: '48234', waiting: ['48235', '48236'], lastMinute: 647, reading: LIVE },
  chosen: { stage: 'qr', current: '48236', lastMinute: 647, reading: LIVE, manual: '48230' },
  chosenNew: { stage: 'qr', current: '48236', lastMinute: 647, reading: 'Conectado · última lectura 10:52:04', manual: '48230', arrived: 1 },
  chosenDone: { stage: 'qr', current: '48236', lastMinute: 647, reading: LIVE, manual: '48231' },
  online: { stage: 'online', current: '48233', lastMinute: 641, reading: 'Conectado · última lectura 10:41:30' },
  claimed: { stage: 'claimed', current: '48236', lastMinute: 647, reading: 'Conectado · última lectura 10:48:12', claimed: '48236' },
  waiting: { stage: 'waiting', lastMinute: 647, reading: 'Conectado · última lectura 10:51:40' },
  offline: { stage: 'offline', lastMinute: 640, reading: 'Sin conexión con la caja desde 10:40', offline: true },
  reconnected: { stage: 'waiting', lastMinute: 515, reading: 'Conectado de nuevo · última lectura 08:35:12', reconnected: true },
};

const STAGE_TEXT = {
  claimed: { icon: 'check', title: 'Los puntos de esta factura ya se acreditaron', body: () => 'Ya no tiene QR.' },
  online: {
    icon: 'check',
    online: true,
    title: 'Este pedido ya sumó sus puntos',
    body: (ticket) => `Factura ${ticket.ref} del pedido en línea ${ticket.order}. Sus puntos se acreditaron con el pedido, así que no lleva QR.`,
  },
  expired: { icon: 'clock', title: 'Este QR venció (vale 24 horas)', body: () => 'Si fue tu compra, un administrador la puede revisar.' },
  review: { icon: 'clock', title: 'Esta factura está en revisión', body: () => 'Un administrador la revisa antes de acreditar los puntos.' },
};

/* ---------- Installed-app window ---------- */
function WindowControls() {
  return (
    <span className="gp-appwin__controls" aria-hidden="true">
      <svg viewBox="0 0 10 10"><path d="M1 5h8" /></svg>
      <svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" rx="1" /></svg>
      <svg viewBox="0 0 10 10"><path d="m1.5 1.5 7 7M8.5 1.5l-7 7" /></svg>
    </span>
  );
}

export function AppWindow({ children }) {
  return (
    <div className="gp-appwin">
      <div className="gp-appwin__bar">
        <img src={goldLogo} alt="" />
        <span className="gp-appwin__name">Puntos Gold</span>
        <span className="gp-appwin__place">Granada · Caja 3</span>
        <WindowControls />
      </div>
      {children}
    </div>
  );
}

function BrowserWindow({ children }) {
  return (
    <div className="gp-appwin">
      <div className="gp-appwin__bar is-browser">
        <span className="gp-browser__tab">
          <img src={LOGO} alt="" />
          Puntos Gold
        </span>
        <WindowControls />
      </div>
      <div className="gp-browser__toolbar">
        <span className="gp-browser__url">
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" /></svg>
          admintv.sanmartinsr.com/caja
        </span>
        <span className="gp-browser__install">
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><path d="M11.5 9v5M9 11.5h5" /></svg>
          Instalar
        </span>
      </div>
      {children}
    </div>
  );
}

/* ---------- First time: install on the till laptop ---------- */
const SETUP_STEPS = [
  ['Abrí admintv.sanmartinsr.com/caja en Edge.', 'En la laptop de la caja, con la pantalla mirando al cliente.'],
  ['Instalá la app.', 'Tocá Instalar en la barra de dirección. Queda como Puntos Gold, con su ícono y su propia ventana.'],
  ['Iniciá sesión con la cuenta de la caja.', 'Esa cuenta solo ve los tickets de Granada · Caja 3. La sesión queda abierta.'],
  ['Activá que inicie con Windows.', 'En edge://apps, abrí Puntos Gold y activá que se inicie al iniciar sesión. Si no aparece, poné un acceso directo en la carpeta Inicio.'],
];

export function CashierSetup() {
  return (
    <BrowserWindow>
      <main className="gp-setup">
        <div className="gp-setup__intro">
          <img src={goldLogo} alt="" />
          <h1>Instalá Puntos Gold en esta caja</h1>
          <p>Se hace una vez por laptop. Después abre sola, ocupa toda la pantalla y se actualiza con cada publicación.</p>
        </div>
        <ol className="gp-setup__steps">
          {SETUP_STEPS.map(([title, detail]) => (
            <li key={title}>
              <b>{title}</b>
              <span>{detail}</span>
            </li>
          ))}
        </ol>
        <ul className="gp-setup__notes">
          <li>La pantalla no se apaga mientras la app está abierta.</li>
          <li>La app no guarda QR ni facturas en la laptop. Si se corta internet, muestra "Sin conexión" y la última lista.</li>
        </ul>
      </main>
    </BrowserWindow>
  );
}

/* ---------- Display ---------- */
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

function Foot({ reading, offline, waiting }) {
  return (
    <footer className="gp-display__foot">
      <span className={`gp-conn${offline ? ' is-off' : ''}`}>{reading}</span>
      {waiting > 0 && <span>+{waiting} en espera</span>}
    </footer>
  );
}

function QrStage({ ticket }) {
  return (
    <main className="gp-display__body">
      <div className="gp-display__qr">
        <QrPattern seed={ticket.ref} size={420} label={`QR de la factura ${ticket.ref}`} />
      </div>
      <div>
        <h1>Escaneá y sumá tus puntos Miembro Gold</h1>
        <div className="gp-display__facts">
          <div className="gp-display__points">
            <b>{ticket.points} puntos</b>
            <span>por esta compra</span>
          </div>
          <div className="gp-display__line">
            <span>Factura <b>{ticket.ref}</b></span>
            <span>Subtotal elegible <b>{ticket.amount}</b></span>
          </div>
          <div className="gp-display__line">
            <span className="gp-valid"><GIcon name="clock" size={18} />Vale 24 h</span>
            {ticket.validUntil && <span>hasta {ticket.validUntil}</span>}
          </div>
          <div className="gp-display__line gp-display__hint">
            <span>Con la cámara de tu teléfono o en Miembro Gold › Escanear factura</span>
          </div>
        </div>
      </div>
    </main>
  );
}

function MessageStage({ ticket, withFacts }) {
  const text = STAGE_TEXT[ticket.status];
  return (
    <main className="gp-display__center">
      <span className={`gp-display__check${text.online ? ' is-online' : ''}`}><GIcon name={text.icon} size={56} /></span>
      <h1>{text.title}</h1>
      <p>{text.body(ticket)}</p>
      {withFacts && (
        <p className="gp-display__facts-line">
          Factura {ticket.ref} de las {ticket.time} · {ticket.points} puntos · Subtotal elegible {ticket.amount}
        </p>
      )}
    </main>
  );
}

function ClaimedStage({ ticket }) {
  return (
    <main className="gp-display__center" role="status">
      <span className="gp-display__check"><GIcon name="check" size={56} /></span>
      <h1>Puntos acreditados</h1>
      <p>{ticket.points} puntos de la factura {ticket.ref}. ¡Gracias!</p>
    </main>
  );
}

function WaitingStage({ offline }) {
  return (
    <main className="gp-display__center">
      <img className="gp-display__waiting-logo" src={goldLogo} alt="" />
      <h1>Escaneá y sumá tus puntos Miembro Gold</h1>
      {offline ? (
        <p className="gp-display__offline">
          No hay conexión con la caja. Las compras nuevas aparecen cuando vuelva la conexión.
        </p>
      ) : (
        <p>Al terminar tu compra, tu QR aparece aquí.</p>
      )}
    </main>
  );
}

// The cashier's bar on top of the stage while a ticket is chosen in the till.
function ChosenBar({ ticket, day, notice, onBack, onShowNew, actionRef }) {
  return (
    <div className="gp-chosen">
      <div className="gp-chosen__row">
        <p>
          <span className="gp-chosen__tag">Elegido en caja</span>
          <span>Factura <b>{ticket.ref}</b> {day === 'yesterday' ? 'de ayer a las' : 'de las'} {ticket.time}</span>
        </p>
        <button ref={actionRef} type="button" className="gp-chosen__back" onClick={onBack}>
          <GIcon name="back" size={18} />
          Volver a la factura nueva
        </button>
      </div>
      <div className="gp-chosen__live" role="status">
        {notice ? (
          <div className="gp-chosen__notice">
            <span>Llegó una factura nueva: <b>{notice.ref}</b>, {notice.points} puntos.</span>
            <button type="button" onClick={onShowNew}>Mostrar</button>
          </div>
        ) : (
          <p className="gp-chosen__hint">Vuelve sola a la factura nueva después de 3 minutos sin uso.</p>
        )}
      </div>
    </div>
  );
}

function TicketList({ rows, day, setDay, selected, setSelected, stageRef, waiting, recoveredCount, reconnected, newRefs, onShow }) {
  const move = (event, direction) => {
    const item = event.currentTarget.closest('li');
    const next = direction > 0 ? item?.nextElementSibling : item?.previousElementSibling;
    const target = next?.querySelector('.gp-ticket');
    if (target) {
      event.preventDefault();
      target.focus();
    }
  };

  return (
    <aside className="gp-tickets" aria-labelledby="gp-tickets-title">
      <div className="gp-tickets__head">
        <h2 id="gp-tickets-title">Tickets de la caja</h2>
        <div className="gp-seg" role="group" aria-label="Día">
          <button type="button" aria-pressed={day === 'today'} onClick={() => setDay('today')}>Hoy</button>
          <button type="button" aria-pressed={day === 'yesterday'} onClick={() => setDay('yesterday')}>Ayer</button>
        </div>
      </div>
      <p className="gp-tickets__hint" id="gp-tickets-hint">Doble clic, Enter o Mostrar pone el ticket en pantalla.</p>
      {reconnected && day === 'today' && (
        <p className="gp-tickets__notice" role="status">
          Volvió la conexión. Se leyeron {recoveredCount} facturas de cuando no había: están en la lista y no se muestran solas.
        </p>
      )}
      <ul className="gp-tickets__list">
        {rows.map((ticket) => {
          const tags = [];
          if (ticket.ref === stageRef) tags.push('En pantalla');
          else if (day === 'today' && waiting.includes(ticket.ref)) tags.push('En espera');
          if (day === 'today' && newRefs.includes(ticket.ref)) tags.push('Nueva');
          if (day === 'today' && ticket.recovered) tags.push('Al reconectar');
          return (
            <li key={ticket.ref} className="gp-trow">
              <button
                type="button"
                className="gp-ticket"
                data-ref={ticket.ref}
                aria-pressed={selected === ticket.ref}
                aria-describedby="gp-tickets-hint"
                onClick={() => setSelected(ticket.ref)}
                onDoubleClick={() => onShow(ticket, day)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onShow(ticket, day);
                  } else if (event.key === 'ArrowDown') {
                    move(event, 1);
                  } else if (event.key === 'ArrowUp') {
                    move(event, -1);
                  }
                }}
              >
                <span className="gp-ticket__ref">
                  <b>{ticket.ref}</b>
                  <small>{[ticket.time, ...tags].join(' · ')}</small>
                </span>
                <span className="gp-ticket__amount">
                  {ticket.amount}
                  <small>{ticket.points} pts</small>
                </span>
                <span className={`gp-tstatus is-${ticket.status}`}>{STATUS[ticket.status]}</span>
              </button>
              <button
                type="button"
                className="gp-ticket__show"
                tabIndex={-1}
                aria-label={`Mostrar factura ${ticket.ref}`}
                onClick={() => onShow(ticket, day)}
              >
                Mostrar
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
  const rootRef = useRef(null);
  const actionRef = useRef(null);
  const focusRef = useRef(null); // 'stage' or a ticket ref, focused after the next render

  const [day, setDay] = useState('today');
  const [arrived, setArrived] = useState(() => DISPLAY_NEW_TICKETS.slice(0, view.arrived || 0));
  const [claimedRefs, setClaimedRefs] = useState(() => (view.claimed ? [view.claimed] : []));
  const [auto, setAuto] = useState(() => {
    const last = view.arrived ? DISPLAY_NEW_TICKETS[view.arrived - 1].ref : view.current;
    return { stage: view.stage, ref: last, waiting: view.waiting || [] };
  });
  const [manual, setManual] = useState(() => (view.manual ? { ref: view.manual, day: 'today' } : null));
  const [notice, setNotice] = useState(() => (view.arrived ? DISPLAY_NEW_TICKETS[view.arrived - 1].ref : ''));
  const [flash, setFlash] = useState(''); // ticket in the 4 s "Puntos acreditados" moment
  const [selected, setSelected] = useState(view.manual || '');
  const [activity, setActivity] = useState(0);
  const [reading, setReading] = useState(view.reading);

  const withClaims = (ticket) => (claimedRefs.includes(ticket.ref) ? { ...ticket, status: 'claimed' } : ticket);
  const today = [...arrived].reverse().concat(DISPLAY_TICKETS.today.filter((ticket) => ticket.minute <= view.lastMinute)).map(withClaims);
  const yesterday = DISPLAY_TICKETS.yesterday.map(withClaims);
  const find = (ref) => today.find((ticket) => ticket.ref === ref) || yesterday.find((ticket) => ticket.ref === ref);

  const manualTicket = manual ? find(manual.ref) : null;
  const autoTicket = auto.ref ? find(auto.ref) : null;
  const noticeTicket = notice ? find(notice) : null;
  const onStage = flash ? find(flash) : manualTicket || (['qr', 'online', 'claimed'].includes(auto.stage) ? autoTicket : null);
  const stageDay = flash || !manual ? 'today' : manual.day;

  // Focus after the render that mounts the target.
  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    focusRef.current = null;
    if (target === 'stage') actionRef.current?.focus();
    else rootRef.current?.querySelector(`.gp-ticket[data-ref="${target}"]`)?.focus();
  });

  const backToAuto = useCallback((focusTicket) => {
    setManual(null);
    setNotice('');
    if (focusTicket) focusRef.current = focusTicket;
  }, []);

  const show = (ticket, ticketDay) => {
    setSelected(ticket.ref);
    setManual({ ref: ticket.ref, day: ticketDay });
    setActivity((count) => count + 1);
    focusRef.current = 'stage';
  };

  const goBack = () => {
    const ref = manual?.ref;
    if (manual && manual.day !== day) setDay(manual.day);
    backToAuto(ref);
  };

  const showNew = () => {
    const ref = notice;
    if (day !== 'today') setDay('today');
    backToAuto(ref);
  };

  // 3 minutes without use in the till: back to automatic.
  useEffect(() => {
    if (!manual || flash) return undefined;
    const timer = window.setTimeout(() => {
      const hadFocus = rootRef.current?.querySelector('.gp-chosen')?.contains(document.activeElement);
      backToAuto(hadFocus ? manual.ref : '');
    }, IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [manual, flash, activity, backToAuto]);

  // After "Puntos acreditados", the stage moves on by itself.
  useEffect(() => {
    if (!flash) return undefined;
    const timer = window.setTimeout(() => {
      if (manual && manual.ref === flash) {
        // "Volver" left with the chosen bar: give focus back to the ticket's row.
        const lost = !document.activeElement || document.activeElement === document.body;
        backToAuto(lost ? flash : '');
      } else {
        setAuto((current) => {
          if (current.ref !== flash) return current;
          if (current.waiting.length) return { stage: 'qr', ref: current.waiting[0], waiting: current.waiting.slice(1) };
          return { ...current, stage: 'waiting' };
        });
      }
      setFlash('');
    }, CLAIMED_MS);
    return () => window.clearTimeout(timer);
  }, [flash, manual, backToAuto]);

  // Preview-only simulation from the preview bar.
  useEffect(() => {
    const onSim = (event) => {
      if (view.offline) return;
      if (event.detail === 'invoice') {
        const next = DISPLAY_NEW_TICKETS[arrived.length];
        if (!next) return;
        setArrived((list) => [...list, next]);
        setReading(`Conectado · última lectura ${next.time}:04`);
        setAuto((current) => (current.waiting.length
          ? { ...current, waiting: [...current.waiting, next.ref] }
          : { stage: 'qr', ref: next.ref, waiting: [] }));
        if (manual) setNotice(next.ref);
      } else if (event.detail === 'claim') {
        if (flash || !onStage || onStage.status !== 'available') return;
        setClaimedRefs((list) => [...list, onStage.ref]);
        setFlash(onStage.ref);
      }
    };
    window.addEventListener('gp-caja-sim', onSim);
    return () => window.removeEventListener('gp-caja-sim', onSim);
  });

  let stage;
  if (flash) stage = <ClaimedStage ticket={find(flash)} />;
  else if (manualTicket) stage = manualTicket.status === 'available' ? <QrStage ticket={manualTicket} /> : <MessageStage ticket={manualTicket} withFacts />;
  else if (auto.stage === 'qr' && autoTicket) stage = <QrStage ticket={autoTicket} />;
  else if (auto.stage === 'online' && autoTicket) stage = <MessageStage ticket={autoTicket} />;
  else if (auto.stage === 'claimed' && autoTicket) stage = <ClaimedStage ticket={autoTicket} />;
  else stage = <WaitingStage offline={view.offline} />;

  const rows = day === 'today' ? today : yesterday;
  const recoveredCount = DISPLAY_TICKETS.today.filter((ticket) => ticket.recovered && ticket.minute <= view.lastMinute).length;

  return (
    <AppWindow>
      <div
        ref={rootRef}
        className="gp-display"
        onPointerDown={() => manual && setActivity((count) => count + 1)}
        onKeyDown={() => manual && setActivity((count) => count + 1)}
      >
        <Head />
        <div className="gp-display__main">
          <div className={`gp-display__stage${manual && !flash ? ' is-chosen' : ''}`}>
            {manual && manualTicket && !flash && (
              <ChosenBar
                ticket={manualTicket}
                day={manual.day}
                notice={noticeTicket}
                onBack={goBack}
                onShowNew={showNew}
                actionRef={actionRef}
              />
            )}
            {stage}
            {!manual && !flash && auto.stage === 'qr' && <div className="gp-display__time" aria-hidden="true"><span /></div>}
          </div>
          <TicketList
            rows={rows}
            day={day}
            setDay={setDay}
            selected={selected}
            setSelected={setSelected}
            stageRef={day === stageDay ? onStage?.ref : ''}
            waiting={auto.waiting}
            recoveredCount={recoveredCount}
            reconnected={view.reconnected}
            newRefs={arrived.map((ticket) => ticket.ref)}
            onShow={show}
          />
        </div>
        <Foot reading={reading} offline={view.offline} waiting={auto.waiting.length} />
      </div>
    </AppWindow>
  );
}
