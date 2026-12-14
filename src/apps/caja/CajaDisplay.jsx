import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import QrCode from './QrCode.jsx';
import {
  CLAIMED_MS,
  IDLE_MS,
  STATUS_LABELS,
  buildClaimUrl,
  connectorReading,
  formatValidUntil,
  pickAutomatic,
  recentlyRecovered,
  remainingShare,
  waitingCount,
} from './cajaModel.js';

/*
 * The screen facing the customer, as approved in the preview
 * (src/apps/preview-gold/CashierDisplay.jsx), on the live display node.
 *
 * Automatic: the connector's newest invoice is on the stage by itself.
 * Chosen in the till: double click, Enter or "Mostrar" on a ticket puts THAT
 * ticket on the stage. A new invoice does not replace it: a notice offers to
 * show it. It goes back to automatic after the chosen ticket is claimed (after
 * the 4 s "Puntos acreditados"), with "Volver a la factura nueva", or after 3
 * minutes without use. Nothing is written to Firebase.
 */
const LOGO = '/tienda/branding/logo-mark.svg';

const ICONS = {
  back: <path d="m15 18-6-6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  wifi: <><path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.3a5 5 0 0 1 7 0M12 20h.01" /></>,
};

function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

const STAGE_TEXT = {
  claimed: { icon: 'check', title: 'Los puntos de esta factura ya se acreditaron', body: () => 'Ya no tiene QR.' },
  online: {
    icon: 'check',
    online: true,
    title: 'Este pedido ya sumó sus puntos',
    body: (ticket) => `Factura ${ticket.ref}${ticket.orderRef ? ` del pedido en línea ${ticket.orderRef}` : ' de un pedido en línea'}. Sus puntos se acreditaron con el pedido, así que no lleva QR.`,
  },
  expired: { icon: 'clock', title: 'Este QR venció (vale 24 horas)', body: () => 'Si fue tu compra, un administrador la puede revisar.' },
  review: { icon: 'clock', title: 'Esta factura está en revisión', body: () => 'Un administrador la revisa antes de acreditar los puntos.' },
};

function Head({ label }) {
  return (
    <header className="gp-display__head">
      <div className="gp-display__brand">
        <img src={LOGO} alt="" />
        <span>Carnes San Martín</span>
        <img className="gold" src={goldLogo} alt="Miembro Gold" />
      </div>
      {label && <span className="gp-display__place">{label}</span>}
    </header>
  );
}

function QrStage({ ticket, now }) {
  const until = formatValidUntil(ticket.expiresAt, now);
  return (
    <main className="gp-display__body">
      <div className="gp-display__qr">
        <QrCode value={buildClaimUrl(ticket.token)} label={`QR de la factura ${ticket.ref}`} />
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
            <span className="gp-valid"><Icon name="clock" size={18} />Vale 24 h</span>
            {until && <span>{until}</span>}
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
  const text = STAGE_TEXT[ticket.status] || STAGE_TEXT.review;
  return (
    <main className="gp-display__center">
      <span className={`gp-display__check${text.online ? ' is-online' : ''}`}><Icon name={text.icon} size={56} /></span>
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
      <span className="gp-display__check"><Icon name="check" size={56} /></span>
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
          No hay conexión. Las compras nuevas aparecen cuando vuelva la conexión.
        </p>
      ) : (
        <p>Al terminar tu compra, tu QR aparece aquí.</p>
      )}
    </main>
  );
}

function ChosenBar({ ticket, day, notice, onBack, onShowNew, actionRef }) {
  return (
    <div className="gp-chosen">
      <div className="gp-chosen__row">
        <p>
          <span className="gp-chosen__tag">Elegido en caja</span>
          <span>Factura <b>{ticket.ref}</b> {day === 'yesterday' ? 'de ayer a las' : 'de las'} {ticket.time}</span>
        </p>
        <button ref={actionRef} type="button" className="gp-chosen__back" onClick={onBack}>
          <Icon name="back" size={18} />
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

function TicketList({ rows, day, setDay, selected, setSelected, stageId, queue, recoveredCount, newIds, onShow }) {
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
      {recoveredCount > 0 && day === 'today' && (
        <p className="gp-tickets__notice" role="status">
          {recoveredCount === 1
            ? 'Volvió la conexión. Se leyó 1 factura de cuando no había: está en la lista y no se muestra sola.'
            : `Volvió la conexión. Se leyeron ${recoveredCount} facturas de cuando no había: están en la lista y no se muestran solas.`}
        </p>
      )}
      {rows.length === 0 && (
        <p className="gp-tickets__empty">{day === 'today' ? 'Todavía no hay tickets hoy.' : 'No hubo tickets ayer.'}</p>
      )}
      <ul className="gp-tickets__list">
        {rows.map((ticket) => {
          const tags = [];
          if (ticket.id === stageId) tags.push('En pantalla');
          else if (day === 'today' && queue.includes(ticket.id) && ticket.status === 'available') tags.push('En espera');
          if (day === 'today' && newIds.includes(ticket.id)) tags.push('Nueva');
          if (day === 'today' && ticket.recovered) tags.push('Al reconectar');
          return (
            <li key={ticket.id} className="gp-trow">
              <button
                type="button"
                className="gp-ticket"
                data-id={ticket.id}
                aria-pressed={selected === ticket.id}
                aria-describedby="gp-tickets-hint"
                onClick={() => setSelected(ticket.id)}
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
                <span className={`gp-tstatus is-${ticket.status}`}>{STATUS_LABELS[ticket.status]}</span>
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

/*
 * node: normalizeDisplayNode(...) of goldDisplays/{displayId}, or null.
 * online: Firebase .info/connected. now: server time in ms.
 */
export default function CajaDisplay({ node, online, now }) {
  const rootRef = useRef(null);
  const actionRef = useRef(null);
  const focusRef = useRef(null); // 'stage' or a ticket id, focused after the next render
  const statusRef = useRef(new Map()); // last status seen per ticket, to notice claims
  const currentRef = useRef(node?.current || '');
  const stageBeforeRef = useRef(''); // ticket on the stage in the previous render

  const [day, setDay] = useState('today');
  const [manual, setManual] = useState(null); // { id, day }
  const [notice, setNotice] = useState('');
  const [newIds, setNewIds] = useState([]);
  const [flash, setFlash] = useState(''); // ticket in the 4 s "Puntos acreditados" moment
  const [selected, setSelected] = useState('');
  const [activity, setActivity] = useState(0);

  const find = useCallback((id) => (id ? node?.byId.get(id) || null : null), [node]);
  const autoId = pickAutomatic(node);
  const manualTicket = manual ? find(manual.id) : null;
  const onStageId = flash || (manualTicket ? manualTicket.id : autoId);
  const stageDay = flash || !manual ? 'today' : manual.day;

  const backToAuto = useCallback((focusTicket) => {
    setManual(null);
    setNotice('');
    setNewIds([]);
    if (focusTicket) focusRef.current = focusTicket;
  }, []);

  // A chosen ticket that disappears (annulled) leaves the stage.
  useEffect(() => {
    if (manual && !manualTicket && !flash) backToAuto('');
  }, [manual, manualTicket, flash, backToAuto]);

  // New invoices and claims, from what the connector and the claim function write.
  useEffect(() => {
    if (!node) return;
    const previous = statusRef.current;
    const next = new Map();
    node.byId.forEach((ticket, id) => next.set(id, ticket.status));
    // Claimed while on the stage: thank the customer for 4 s. The stage of the
    // previous render is used, because a claimed ticket leaves the automatic pick.
    const stageId = stageBeforeRef.current;
    if (previous.size && !flash && stageId && previous.get(stageId) === 'available' && next.get(stageId) === 'claimed') {
      setFlash(stageId);
    }
    statusRef.current = next;

    const current = node.current || '';
    if (current && current !== currentRef.current) {
      const ticket = node.byId.get(current);
      if (manual && ticket && !ticket.recovered) {
        setNotice(current);
        setNewIds((ids) => (ids.includes(current) ? ids : [...ids, current]));
      }
    }
    currentRef.current = current;
  }, [node, manual, flash]);

  useEffect(() => {
    stageBeforeRef.current = onStageId;
  });

  // Focus after the render that mounts the target.
  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    focusRef.current = null;
    if (target === 'stage') actionRef.current?.focus();
    else rootRef.current?.querySelector(`.gp-ticket[data-id="${CSS.escape(target)}"]`)?.focus();
  });

  const show = (ticket, ticketDay) => {
    setSelected(ticket.id);
    setManual({ id: ticket.id, day: ticketDay });
    setActivity((count) => count + 1);
    focusRef.current = 'stage';
  };

  const goBack = () => {
    const id = manual?.id;
    if (manual && manual.day !== day) setDay(manual.day);
    backToAuto(id);
  };

  const showNew = () => {
    const id = notice;
    if (day !== 'today') setDay('today');
    backToAuto(id);
  };

  // 3 minutes without use in the till: back to automatic.
  useEffect(() => {
    if (!manual || flash) return undefined;
    const timer = window.setTimeout(() => {
      const hadFocus = rootRef.current?.querySelector('.gp-chosen')?.contains(document.activeElement);
      backToAuto(hadFocus ? manual.id : '');
    }, IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [manual, flash, activity, backToAuto]);

  // After "Puntos acreditados", the stage moves on by itself.
  useEffect(() => {
    if (!flash) return undefined;
    const timer = window.setTimeout(() => {
      if (manual && manual.id === flash) {
        const lost = !document.activeElement || document.activeElement === document.body;
        backToAuto(lost ? flash : '');
      }
      setFlash('');
    }, CLAIMED_MS);
    return () => window.clearTimeout(timer);
  }, [flash, manual, backToAuto]);

  const reading = connectorReading({ online, lastConnectorSyncAt: node?.lastConnectorSyncAt || 0 }, now);
  const recovered = useMemo(() => recentlyRecovered(node, now), [node, now]);
  const autoTicket = find(autoId);

  let stage;
  if (flash && find(flash)) stage = <ClaimedStage ticket={find(flash)} />;
  else if (manualTicket) {
    stage = manualTicket.status === 'available'
      ? <QrStage ticket={manualTicket} now={now} />
      : <MessageStage ticket={manualTicket} withFacts />;
  } else if (autoTicket?.status === 'available') stage = <QrStage ticket={autoTicket} now={now} />;
  else if (autoTicket?.status === 'online') stage = <MessageStage ticket={autoTicket} />;
  else stage = <WaitingStage offline={!online} />;

  const rows = (day === 'today' ? node?.today : node?.yesterday) || [];
  const waiting = waitingCount(node, onStageId);
  const showTimeBar = !manual && !flash && autoTicket?.status === 'available';

  return (
    <div
      ref={rootRef}
      className="gp-display"
      onPointerDown={() => manual && setActivity((count) => count + 1)}
      onKeyDown={() => manual && setActivity((count) => count + 1)}
    >
      <Head label={node?.label} />
      {!online && (
        <p className="gp-caja-banner" role="status">
          <Icon name="wifi" size={18} />
          Sin conexión. Se muestra la última lista; las compras nuevas aparecen cuando vuelva la conexión.
        </p>
      )}
      <div className="gp-display__main">
        <div className={`gp-display__stage${manual && !flash ? ' is-chosen' : ''}`}>
          {manual && manualTicket && !flash && (
            <ChosenBar
              ticket={manualTicket}
              day={manual.day}
              notice={find(notice)}
              onBack={goBack}
              onShowNew={showNew}
              actionRef={actionRef}
            />
          )}
          {stage}
          {showTimeBar && (
            <div className="gp-display__time" aria-hidden="true">
              <span style={{ width: `${Math.round(remainingShare(autoTicket, now) * 100)}%` }} />
            </div>
          )}
        </div>
        <TicketList
          rows={rows}
          day={day}
          setDay={setDay}
          selected={selected}
          setSelected={setSelected}
          stageId={day === stageDay ? onStageId : ''}
          queue={node?.queue || []}
          recoveredCount={recovered.length}
          newIds={newIds}
          onShow={show}
        />
      </div>
      <footer className="gp-display__foot">
        <span className={`gp-conn${reading.off ? ' is-off' : ''}`}>{reading.text}</span>
        {waiting > 0 && <span>+{waiting} en espera</span>}
      </footer>
    </div>
  );
}
