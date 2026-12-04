import React, { useState } from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import { GOLD_SETTINGS, INVOICE, MEMBER, MOVEMENTS, REWARDS } from './fixtures.js';

/*
 * Miembro Gold customer screens (presentational, SIMULATED data).
 * Storefront visual language only; see goldPreview.css.
 */
const PLACEHOLDER = './tienda/branding/product-placeholder.svg';

const fmt = (value) => Number(value).toLocaleString('en-US');

const PATHS = {
  back: <path d="m15 18-6-6 6-6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M7 12h10" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></>,
  gift: <><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13" /><path d="M12 7H8.5a2 2 0 1 1 2-3.2L12 7Zm0 0h3.5a2 2 0 1 0-2-3.2L12 7Z" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  alert: <><path d="M12 4 2.5 20h19L12 4Z" /><path d="M12 10v4.5M12 17.5h.01" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  wifi: <><path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.3a5 5 0 0 1 7 0M12 20h.01" /></>,
};

export function GIcon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

function Nav({ title, backLabel = 'Perfil', backHref = '#membresia' }) {
  return (
    <header className="gp-nav">
      <a className="gp-back" href={backHref} aria-label={`Volver a ${backLabel}`}>
        <GIcon name="back" />
        <span>{backLabel}</span>
      </a>
      <strong>{title}</strong>
      <span className="gp-nav__spacer" aria-hidden="true" />
    </header>
  );
}

const nextReward = () => REWARDS.find((reward) => reward.pointsRequired > MEMBER.pointsBalance);

/* ---------- Membership home ---------- */
export function MembershipScreen() {
  const next = nextReward();
  const available = REWARDS.filter((reward) => reward.pointsRequired <= MEMBER.pointsBalance);
  const pendingPoints = MEMBER.pending.reduce((sum, item) => sum + item.points, 0);

  return (
    <div className="gp-store">
      <Nav title="Miembro Gold" backLabel="Perfil" backHref="#membresia" />
      <main className="gp-content">
        <section className="gp-member" aria-label="Tu membresía">
          <div className="gp-member__id">
            <img src={goldLogo} alt="" />
            <div>
              <strong>{MEMBER.name}</strong>
              <small>Código de cliente {MEMBER.code}</small>
            </div>
          </div>
          <div className="gp-points">
            <b>{fmt(MEMBER.pointsBalance)}</b>
            <span>puntos disponibles</span>
          </div>
          <ul className="gp-member__extra">
            {MEMBER.reserved && (
              <li>
                <span>Reservados para tu pedido {MEMBER.reserved.orderNumber}</span>
                <b>{fmt(MEMBER.reserved.points)} pts</b>
              </li>
            )}
            {pendingPoints > 0 && (
              <li>
                <span>Pendientes de revisión</span>
                <b>{fmt(pendingPoints)} pts</b>
              </li>
            )}
          </ul>
          <a className="gp-btn" href="#escanear">
            <GIcon name="scan" />
            Escanear factura
          </a>
        </section>

        {next && (
          <section className="gp-next" aria-label="Próximo premio">
            <div className="gp-next__row">
              <span>Próximo premio</span>
              <strong>{fmt(next.pointsRequired)} pts</strong>
            </div>
            <div className="gp-track" role="progressbar" aria-valuemin={0} aria-valuemax={next.pointsRequired} aria-valuenow={MEMBER.pointsBalance} aria-label={`Progreso hacia ${next.name}`}>
              <span style={{ width: `${Math.min(100, (MEMBER.pointsBalance / next.pointsRequired) * 100)}%` }} />
            </div>
            <div className="gp-next__row">
              <span>{next.name}</span>
              <span>Te faltan {fmt(next.pointsRequired - MEMBER.pointsBalance)}</span>
            </div>
          </section>
        )}

        <section className="gp-section" aria-labelledby="gp-available">
          <div className="gp-section__head">
            <h2 id="gp-available">Podés canjear</h2>
            <a href="#premios">Ver premios</a>
          </div>
          <ul className="gp-list">
            {available.map((reward) => (
              <li key={reward.id}>
                <div className="gp-prize">
                  <span className="gp-prize__img"><img src={PLACEHOLDER} alt="" /></span>
                  <div>
                    <strong>{reward.name}</strong>
                    <div className="gp-prize__meta">
                      <span>{fmt(reward.pointsRequired)} pts</span>
                      <span>Se canjea al hacer tu pedido</span>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <nav aria-label="Más de Miembro Gold">
          <ul className="gp-list">
            {[
              { href: '#movimientos', icon: 'list', label: 'Mis movimientos', hint: 'Compras, canjes y ajustes' },
              { href: '#premios', icon: 'gift', label: 'Mis premios', hint: 'Todos los premios y tu progreso' },
              { href: '#como-funciona', icon: 'help', label: 'Cómo funciona', hint: 'Sumar en tienda y en línea' },
            ].map((item) => (
              <li key={item.href}>
                <a className="gp-row gp-row--icon" href={item.href} style={{ textDecoration: 'none' }}>
                  <span className="gp-row__icon"><GIcon name={item.icon} /></span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.hint}</small>
                  </span>
                  <span className="gp-chevron"><GIcon name="chevron" /></span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </main>
    </div>
  );
}

/* ---------- Scan flow ---------- */
export function ScanScreen({ state = 'camera' }) {
  if (state === 'camera') {
    return (
      <div className="gp-store">
        <div className="gp-camera">
          <div className="gp-camera__top">
            <a className="gp-back" href="#membresia" style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}>
              <GIcon name="close" />
              <span>Cerrar</span>
            </a>
            <span aria-hidden="true" />
          </div>
          <div className="gp-viewfinder" aria-hidden="true">
            <span /><span /><span /><span />
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            <p><strong>Apuntá al QR del monitor de caja</strong></p>
            <p style={{ opacity: 0.8, fontSize: 14 }}>La cámara solo se usa mientras esta pantalla está abierta.</p>
            <a className="gp-btn--link gp-btn" href="#escanear-denegada" style={{ justifySelf: 'center' }}>¿No funciona la cámara?</a>
          </div>
        </div>
      </div>
    );
  }

  if (state === 'reading') {
    return (
      <div className="gp-store">
        <Nav title="Escanear factura" backLabel="Miembro Gold" />
        <main className="gp-content">
          <div className="gp-status" role="status">
            <span className="gp-status__icon"><GIcon name="clock" size={28} /></span>
            <h1>Revisando la factura</h1>
            <p>Esto tarda unos segundos. Todavía no se sumó nada.</p>
          </div>
        </main>
      </div>
    );
  }

  if (state === 'offline') {
    return (
      <div className="gp-store">
        <Nav title="Escanear factura" backLabel="Miembro Gold" />
        <main className="gp-content">
          <div className="gp-status">
            <span className="gp-status__icon is-warn"><GIcon name="wifi" size={28} /></span>
            <h1>Sin conexión a internet</h1>
            <p>Conectate y volvé a escanear. El QR de tu factura sirve hasta las {INVOICE.validUntil}.</p>
          </div>
          <div className="gp-actions">
            <a className="gp-btn gp-btn--blue" href="#escanear">Intentar de nuevo</a>
          </div>
        </main>
      </div>
    );
  }

  // Camera permission denied.
  return (
    <div className="gp-store">
      <Nav title="Escanear factura" backLabel="Miembro Gold" />
      <main className="gp-content">
        <div className="gp-status">
          <span className="gp-status__icon is-warn"><GIcon name="scan" size={28} /></span>
          <h1>No tenemos permiso para usar la cámara</h1>
          <p>Podés activarlo en los ajustes del navegador o de la app, o usar la cámara de tu teléfono.</p>
        </div>
        <section className="gp-section" aria-labelledby="gp-alt">
          <h2 id="gp-alt" style={{ fontSize: 18 }}>Con la cámara del teléfono</h2>
          <ol className="gp-steps">
            <li><div><strong>Abrí la cámara</strong><p>La app de cámara normal, sin instalar nada.</p></div></li>
            <li><div><strong>Apuntá al QR del monitor</strong><p>Tocá el enlace que aparece. Abre esta misma pantalla.</p></div></li>
          </ol>
        </section>
        <div className="gp-actions">
          <a className="gp-btn gp-btn--blue" href="#escanear">Intentar de nuevo</a>
        </div>
      </main>
    </div>
  );
}

/* ---------- Claim flow ---------- */
function InvoiceSummary() {
  return (
    <div className="gp-invoice">
      <div className="gp-invoice__points">
        <span>Vas a sumar</span>
        <b>{INVOICE.points} puntos</b>
      </div>
      <dl className="gp-dl">
        <div><dt>Sucursal</dt><dd>{INVOICE.branch}, Caja {INVOICE.caja}</dd></div>
        <div><dt>Factura</dt><dd>{INVOICE.ref}</dd></div>
        <div><dt>Fecha</dt><dd>{INVOICE.date}</dd></div>
        <div><dt>Monto elegible</dt><dd>{INVOICE.eligibleAmount}</dd></div>
      </dl>
    </div>
  );
}

const CLAIM_ERRORS = {
  'ya-reclamada': { icon: 'check', title: 'Ya sumaste estos puntos', text: 'Esta factura ya está en tus movimientos. No se suma dos veces.', action: ['Ver mis movimientos', '#movimientos'] },
  'reclamada-otro': { icon: 'alert', title: 'Esta factura ya se usó', text: 'Otra cuenta sumó los puntos de este QR. Si fue tu compra, pedí ayuda en caja con tu factura impresa.', action: ['Volver a Miembro Gold', '#membresia'] },
  vencida: { icon: 'clock', title: 'Este QR venció', text: `Los QR sirven por 2 horas después de la compra. Si fue tu compra, pedí ayuda en caja con tu factura.`, action: ['Volver a Miembro Gold', '#membresia'] },
  'otro-cliente': { icon: 'user', title: 'Esta factura está a nombre de otro cliente', text: 'Solo la cuenta con ese código de cliente puede sumar estos puntos.', action: ['Volver a Miembro Gold', '#membresia'] },
  revision: { icon: 'clock', title: 'La factura quedó en revisión', text: 'Coincide con un pedido en línea del mismo día. La revisamos para no sumar dos veces la misma compra; te avisamos el resultado en tus movimientos.', action: ['Ver mis movimientos', '#movimientos'] },
  anulada: { icon: 'alert', title: 'La factura se anuló en caja', text: 'Una factura anulada no suma puntos.', action: ['Volver a Miembro Gold', '#membresia'] },
};

export function ClaimScreen({ state = 'guest' }) {
  if (state === 'done') {
    return (
      <div className="gp-store">
        <Nav title="Factura" backLabel="Miembro Gold" />
        <main className="gp-content">
          <div className="gp-status" role="status">
            <span className="gp-status__icon"><GIcon name="check" size={30} /></span>
            <h1>Puntos acreditados</h1>
            <span className="gp-big">+{INVOICE.points}</span>
            <p>Tu saldo ahora es de <strong>{fmt(MEMBER.pointsBalance + INVOICE.points)} puntos</strong>.</p>
          </div>
          <div className="gp-actions">
            <a className="gp-btn" href="#membresia">Volver a Miembro Gold</a>
            <a className="gp-btn gp-btn--quiet" href="#movimientos">Ver mis movimientos</a>
          </div>
        </main>
      </div>
    );
  }

  if (CLAIM_ERRORS[state]) {
    const error = CLAIM_ERRORS[state];
    return (
      <div className="gp-store">
        <Nav title="Factura" backLabel="Miembro Gold" />
        <main className="gp-content">
          <div className="gp-status">
            <span className="gp-status__icon is-warn"><GIcon name={error.icon} size={28} /></span>
            <h1>{error.title}</h1>
            <p>{error.text}</p>
          </div>
          <div className="gp-actions">
            <a className="gp-btn gp-btn--blue" href={error.action[1]}>{error.action[0]}</a>
          </div>
        </main>
      </div>
    );
  }

  const signedIn = state === 'confirm';
  return (
    <div className="gp-store">
      <Nav title="Factura" backLabel="Tienda" />
      <main className="gp-content">
        <InvoiceSummary />
        {INVOICE.bearer && (
          <p className="gp-note">
            <strong>Este QR es al portador.</strong> Lo puede usar quien lo escanee primero. Si querés que tus facturas queden a tu nombre, dale tu código de cliente al cajero.
          </p>
        )}
        {signedIn ? (
          <div className="gp-actions">
            <a className="gp-btn" href="#factura-acreditados">Sumar {INVOICE.points} puntos</a>
            <p className="gp-muted" style={{ textAlign: 'center' }}>
              Se suman a la cuenta de {MEMBER.firstName}, código {MEMBER.code}.
            </p>
          </div>
        ) : (
          <div className="gp-actions">
            <a className="gp-btn gp-btn--blue" href="#factura-confirmar">Iniciá sesión para sumar</a>
            <a className="gp-btn gp-btn--quiet" href="#factura-confirmar">Crear cuenta</a>
            <p className="gp-muted" style={{ textAlign: 'center' }}>
              Guardamos esta factura mientras iniciás sesión. El QR sirve hasta las {INVOICE.validUntil}.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

/* ---------- Prizes ---------- */
export function PrizesScreen() {
  return (
    <div className="gp-store">
      <Nav title="Mis premios" backLabel="Miembro Gold" />
      <main className="gp-content">
        <p className="gp-muted">
          Tenés <strong style={{ color: 'var(--gp-ink)' }}>{fmt(MEMBER.pointsBalance)} puntos</strong>. Los premios se canjean al hacer tu pedido en la tienda.
        </p>
        {MEMBER.reserved && (
          <p className="gp-note gp-note--gold">
            <strong>{MEMBER.reserved.rewardName}</strong> está reservado en tu pedido {MEMBER.reserved.orderNumber} ({fmt(MEMBER.reserved.points)} pts).
          </p>
        )}
        <ul className="gp-list">
          {REWARDS.map((reward) => {
            const missing = reward.pointsRequired - MEMBER.pointsBalance;
            return (
              <li key={reward.id}>
                <div className="gp-prize">
                  <span className="gp-prize__img"><img src={PLACEHOLDER} alt="" /></span>
                  <div>
                    <strong>{reward.name}</strong>
                    <div className="gp-prize__meta">
                      <span>{fmt(reward.pointsRequired)} pts</span>
                      <span>{reward.type}</span>
                    </div>
                    <div className="gp-prize__state">
                      {missing <= 0 ? (
                        <span className="is-ready">Podés canjearlo</span>
                      ) : (
                        <>
                          <span>Te faltan {fmt(missing)} puntos</span>
                          <div className="gp-track" aria-hidden="true">
                            <span style={{ width: `${(MEMBER.pointsBalance / reward.pointsRequired) * 100}%` }} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}

/* ---------- Movements ---------- */
export function MovementsScreen({ openId = '' }) {
  const [selected, setSelected] = useState(() => MOVEMENTS.find((item) => item.id === openId) || null);
  let lastMonth = '';

  return (
    <div className="gp-store">
      <Nav title="Mis movimientos" backLabel="Miembro Gold" />
      <main className="gp-content" style={{ gap: 16 }}>
        <p className="gp-muted">Saldo actual: <strong style={{ color: 'var(--gp-ink)' }}>{fmt(MEMBER.pointsBalance)} puntos</strong></p>

        {MEMBER.pending.length > 0 && (
          <section className="gp-section" aria-labelledby="gp-pending">
            <h2 id="gp-pending" style={{ fontSize: 16 }}>Pendientes</h2>
            <ul className="gp-list">
              {MEMBER.pending.map((item) => (
                <li key={item.id}>
                  <div className="gp-row">
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.reason}</small>
                    </span>
                    <span className="gp-row__value" style={{ color: 'var(--gp-muted)' }}>{item.points} pts</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div>
          {MOVEMENTS.map((item) => {
            const header = item.month !== lastMonth ? item.month : '';
            lastMonth = item.month;
            return (
              <React.Fragment key={item.id}>
                {header && <h2 className="gp-month">{header}</h2>}
                <div style={{ borderBottom: '1px solid var(--gp-line)' }}>
                  <button type="button" className="gp-row" onClick={() => setSelected(item)}>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.subtitle} · {item.date}</small>
                    </span>
                    <span className={`gp-row__value${item.points > 0 ? ' is-plus' : ''}`}>
                      {item.points > 0 ? `+${fmt(item.points)}` : `−${fmt(Math.abs(item.points))}`}
                    </span>
                  </button>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </main>

      {selected && (
        <div className="gp-scrim" onClick={() => setSelected(null)}>
          <div className="gp-sheet" role="dialog" aria-modal="true" aria-labelledby="gp-mov-title" onClick={(event) => event.stopPropagation()}>
            <div className="gp-sheet__head">
              <h2 id="gp-mov-title">{selected.title}</h2>
              <button type="button" className="gp-icon-btn" aria-label="Cerrar" onClick={() => setSelected(null)}>
                <GIcon name="close" />
              </button>
            </div>
            <p className="gp-big" style={{ fontSize: 32, fontWeight: 700, color: selected.points > 0 ? 'var(--gp-gold-text)' : 'var(--gp-ink)', margin: '0 0 8px' }}>
              {selected.points > 0 ? `+${fmt(selected.points)}` : `−${fmt(Math.abs(selected.points))}`} puntos
            </p>
            <dl className="gp-dl">
              {selected.detail.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- How it works ---------- */
export function HowItWorksScreen() {
  return (
    <div className="gp-store">
      <Nav title="Cómo funciona" backLabel="Miembro Gold" />
      <main className="gp-content">
        <section className="gp-section" aria-labelledby="gp-how">
          <h1 id="gp-how" style={{ fontSize: 24 }}>Una cuenta, un saldo</h1>
          <p className="gp-muted">
            Tus puntos son los mismos en la web, Android e iPhone, y en todas las sucursales. Hoy, cada C${GOLD_SETTINGS.amountPerPoint} de compra elegible suman {GOLD_SETTINGS.pointsPerAmount} punto.
          </p>
        </section>
        <ol className="gp-steps">
          <li><div><strong>Comprá en tienda o en línea</strong><p>Los pedidos en línea suman solos cuando salen a entrega.</p></div></li>
          <li><div><strong>En tienda, escaneá el QR del monitor de caja</strong><p>Desde Miembro Gold o con la cámara de tu teléfono. No hace falta tener la app.</p></div></li>
          <li><div><strong>Revisá y confirmá</strong><p>Ves la factura y los puntos antes de sumarlos. Cada factura suma una sola vez.</p></div></li>
          <li><div><strong>Canjeá premios</strong><p>Elegís tu premio al hacer tu pedido en la tienda.</p></div></li>
        </ol>
        <section className="gp-faq" aria-labelledby="gp-faq">
          <h2 id="gp-faq" style={{ fontSize: 18, marginBottom: 4 }}>Preguntas</h2>
          {[
            ['¿Qué compras suman?', 'Los productos que pagás, después de descuentos. El envío y los premios no suman.'],
            ['¿Qué pasa si alguien más escanea mi QR?', 'Si la factura no está a tu nombre, el QR es al portador: suma quien lo use primero. Para protegerla, dale tu código de cliente al cajero antes de pagar.'],
            ['¿Puedo escanear después?', 'Sí, mientras el QR esté vigente, aunque el monitor ya muestre otra compra.'],
            ['¿Qué pasa si se anula una compra?', 'Los puntos de esa compra se descuentan con un ajuste que ves en tus movimientos. El movimiento original no se borra.'],
          ].map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <GIcon name="chevron" size={18} />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
    </div>
  );
}
