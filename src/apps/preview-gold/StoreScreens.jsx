import React, { useState } from 'react';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import Code128Barcode from './Code128Barcode.jsx';
import { GOLD_SETTINGS, INVOICE, MEMBER, MEMBERS, MOVEMENTS, REWARDS } from './fixtures.js';

/*
 * Miembro Gold customer screens (presentational, SIMULATED data).
 * Storefront visual language only; see goldPreview.css.
 */
const PLACEHOLDER = './tienda/branding/product-placeholder.svg';

const fmt = (value) => Number(value).toLocaleString('en-US');
// Signed points with a real minus sign.
const pts = (value) => (value < 0 ? `−${fmt(Math.abs(value))}` : fmt(value));
const signed = (value) => (value > 0 ? `+${fmt(value)}` : pts(value));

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
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6" /></>,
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

const nextRewardFor = (balance) => REWARDS.find((reward) => reward.pointsRequired > balance);
const pendingTotal = (member) => member.pending.reduce((sum, item) => sum + item.points, 0);

/* ---------- Membership home ---------- */
export function MembershipScreen({ variant = 'normal' }) {
  const member = MEMBERS[variant] || MEMBER;
  const balance = member.pointsBalance;
  const negative = balance < 0;
  const next = nextRewardFor(balance);
  const available = negative ? [] : REWARDS.filter((reward) => reward.pointsRequired <= balance);
  const pendingPoints = pendingTotal(member);

  return (
    <div className="gp-store">
      <Nav title="Miembro Gold" backLabel="Perfil" backHref="#membresia" />
      <main className="gp-content">
        <section className="gp-member" aria-label="Tu membresía">
          <div className="gp-member__id">
            <img src={goldLogo} alt="" />
            <div>
              <strong>{member.name}</strong>
              <small>Miembro Gold</small>
            </div>
          </div>
          <div className="gp-points">
            <b className={negative ? 'is-negative' : undefined}>{pts(balance)}</b>
            <span>{negative ? 'puntos · saldo negativo' : 'puntos disponibles'}</span>
          </div>
          {(member.reserved || pendingPoints > 0) && (
            <ul className="gp-member__extra">
              {member.reserved && (
                <li>
                  <span>Reservados para tu pedido {member.reserved.orderNumber}</span>
                  <b>{fmt(member.reserved.points)} pts</b>
                </li>
              )}
              {pendingPoints > 0 && (
                <li>
                  <a href="#movimientos">Pendientes · {member.pending.length} facturas</a>
                  <b>{fmt(pendingPoints)} pts</b>
                </li>
              )}
            </ul>
          )}
          {negative && (
            <p className="gp-member__notice" role="note">
              <GIcon name="alert" size={18} />
              <span>
                {member.negativeReason} Con saldo negativo no se canjean premios. <strong>Tus próximas compras lo compensan.</strong>
              </span>
            </p>
          )}
          {member.expiry && (
            <p className="gp-member__notice" role="note">
              <GIcon name="clock" size={18} />
              <span>
                <strong>El {member.expiry.date} vencen {fmt(member.expiry.points)} puntos</strong> por 3 meses sin sumar. Si comprás antes, en tienda o en línea, no vencen.{' '}
                <a href="#como-funciona">Cómo funciona</a>
              </span>
            </p>
          )}
          <a className="gp-btn" href="#escanear">
            <GIcon name="scan" />
            Escanear factura
          </a>
        </section>

        <section className="gp-code" aria-labelledby="gp-code-title">
          <h2 id="gp-code-title">Tu código de cliente</h2>
          <div className="gp-code__bars">
            <Code128Barcode value={member.code} label={`Código de barras de tu código de cliente ${member.code}`} />
            <p className="gp-code__text">{member.code}</p>
          </div>
          <p className="gp-muted">Dáselo al cajero antes de pagar para que la factura quede a tu nombre.</p>
        </section>

        {next && (
          <section className="gp-next" aria-label="Próximo premio">
            <div className="gp-next__row">
              <span>Próximo premio</span>
              <strong>{fmt(next.pointsRequired)} pts</strong>
            </div>
            <div className="gp-track" role="progressbar" aria-valuemin={0} aria-valuemax={next.pointsRequired} aria-valuenow={Math.max(0, balance)} aria-label={`Progreso hacia ${next.name}`}>
              <span style={{ width: `${Math.max(0, Math.min(100, (balance / next.pointsRequired) * 100))}%` }} />
            </div>
            <div className="gp-next__row">
              <span>{next.name}</span>
              <span>Te faltan {fmt(next.pointsRequired - balance)}</span>
            </div>
          </section>
        )}

        <section className="gp-section" aria-labelledby="gp-available">
          <div className="gp-section__head">
            <h2 id="gp-available">Podés canjear</h2>
            <a href={negative ? '#premios-negativo' : '#premios'}>Ver premios</a>
          </div>
          {negative ? (
            <p className="gp-note">Con saldo negativo no se pueden canjear premios. Tus próximas compras lo compensan.</p>
          ) : (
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
          )}
        </section>

        <nav aria-label="Más de Miembro Gold">
          <ul className="gp-list">
            {[
              { href: '#movimientos', icon: 'list', label: 'Mis movimientos', hint: 'Compras, canjes, ajustes y vencimientos' },
              { href: negative ? '#premios-negativo' : '#premios', icon: 'gift', label: 'Mis premios', hint: 'Todos los premios y tu progreso' },
              { href: '#como-funciona', icon: 'help', label: 'Cómo funciona', hint: 'Sumar en tienda y en línea' },
            ].map((item) => (
              <li key={item.label}>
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
            <p><strong>Apuntá al QR de la pantalla de caja</strong></p>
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
            <p>Conectate y volvé a escanear. El QR de tu factura vale 24 horas, hasta {INVOICE.validUntil}.</p>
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
            <li><div><strong>Apuntá al QR de la pantalla de caja</strong><p>Tocá el enlace que aparece. Abre esta misma pantalla.</p></div></li>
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
      <div>
        <dl className="gp-dl">
          <div><dt>Sucursal</dt><dd>{INVOICE.branch}, Caja {INVOICE.caja}</dd></div>
          <div><dt>Factura</dt><dd>{INVOICE.ref}</dd></div>
          <div><dt>Fecha</dt><dd>{INVOICE.date}</dd></div>
          <div><dt>Subtotal elegible</dt><dd>{INVOICE.eligibleAmount}</dd></div>
          <div><dt>El QR vale</dt><dd>24 horas, hasta {INVOICE.validUntil}</dd></div>
        </dl>
        <p className="gp-fineprint">
          Subtotal después de descuentos, sin IVA, servicios ni envío. Cada C${GOLD_SETTINGS.amountPerPoint} suman {GOLD_SETTINGS.pointsPerAmount} punto.
        </p>
      </div>
    </div>
  );
}

const CLAIM_ERRORS = {
  'ya-reclamada': { icon: 'check', title: 'Ya sumaste estos puntos', text: 'Esta factura ya está en tus movimientos. No se suma dos veces.', action: ['Ver mis movimientos', '#movimientos'] },
  'reclamada-otro': { icon: 'alert', title: 'Esta factura ya se usó', text: 'Otra cuenta sumó los puntos de este QR. Si fue tu compra, pedí ayuda en caja con tu factura impresa.', action: ['Volver a Miembro Gold', '#membresia'] },
  vencida: { icon: 'clock', title: 'Este QR venció (vale 24 horas)', text: 'Los QR valen 24 horas desde que se generan. Si fue tu compra, pedí ayuda en caja con tu factura.', action: ['Volver a Miembro Gold', '#membresia'] },
  'otro-cliente': { icon: 'user', title: 'Esta factura está a nombre de otro cliente', text: 'Solo la cuenta con ese código de cliente puede sumar estos puntos.', action: ['Volver a Miembro Gold', '#membresia'] },
  revision: { icon: 'clock', title: 'La factura quedó en revisión', text: 'Coincide con un pedido en línea de hoy. La revisamos para no sumar dos veces la misma compra; el resultado aparece en tus movimientos.', action: ['Ver mis movimientos', '#movimientos'] },
  anulada: { icon: 'alert', title: 'La factura se anuló en caja', text: 'Una factura anulada no suma puntos.', action: ['Volver a Miembro Gold', '#membresia'] },
  devuelta: { icon: 'receipt', title: 'Esta factura se devolvió completa', text: 'Una factura devuelta completa ya no suma puntos. Si la devolución es parcial, el QR suma solo lo que quedó.', action: ['Volver a Miembro Gold', '#membresia'] },
};

function KeptInvoice() {
  return (
    <p className="gp-note gp-note--gold gp-kept">
      <GIcon name="receipt" size={18} />
      <span>
        <strong>Factura {INVOICE.ref} · {INVOICE.points} puntos.</strong> La guardamos mientras iniciás sesión.
      </span>
    </p>
  );
}

function LoginForm() {
  const submit = (event) => {
    event.preventDefault();
    window.location.hash = 'factura-confirmar';
  };
  return (
    <form className="gp-form" onSubmit={submit}>
      <div>
        <h1 style={{ fontSize: 24 }}>Bienvenido</h1>
        <p className="gp-muted">Ingresá con tu correo o teléfono y contraseña.</p>
      </div>
      <label className="gp-field">
        <span>Correo o teléfono</span>
        <input className="gp-input" type="text" autoComplete="username" defaultValue="" />
      </label>
      <label className="gp-field">
        <span>Contraseña</span>
        <input className="gp-input" type="password" autoComplete="current-password" defaultValue="" />
      </label>
      <div className="gp-actions">
        <button type="submit" className="gp-btn gp-btn--blue">Entrar</button>
        <a className="gp-btn gp-btn--quiet" href="#factura-confirmar">Crear cuenta</a>
      </div>
    </form>
  );
}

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
          <p className="gp-note gp-kept">
            <GIcon name="check" size={18} />
            <span><strong>La factura {INVOICE.ref} quedó a tu nombre.</strong> Ya nadie más puede sumarla.</span>
          </p>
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

  if (state === 'iniciar-sesion') {
    return (
      <div className="gp-store">
        <Nav title="Iniciar sesión" backLabel="Factura" backHref="#factura" />
        <main className="gp-content">
          <KeptInvoice />
          <LoginForm />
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
            <strong>Factura a Público en general.</strong> La suma quien la reclame primero, y al sumarla queda a su nombre.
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
            <p className="gp-muted" style={{ textAlign: 'center' }}>
              Para sumar puntos necesitás tu cuenta de la tienda.
            </p>
            <a className="gp-btn gp-btn--blue" href="#factura-iniciar-sesion">Iniciar sesión</a>
            <a className="gp-btn gp-btn--quiet" href="#factura-iniciar-sesion">Crear cuenta</a>
            <p className="gp-muted" style={{ textAlign: 'center' }}>
              Guardamos esta factura mientras iniciás sesión.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

/* ---------- Prizes ---------- */
export function PrizesScreen({ variant = 'normal' }) {
  const member = MEMBERS[variant] || MEMBER;
  const balance = member.pointsBalance;
  const negative = balance < 0;
  return (
    <div className="gp-store">
      <Nav title="Mis premios" backLabel="Miembro Gold" backHref={negative ? '#membresia-negativo' : '#membresia'} />
      <main className="gp-content">
        <p className="gp-muted">
          Tenés <strong style={{ color: 'var(--gp-ink)' }}>{pts(balance)} puntos</strong>. Los premios se canjean al hacer tu pedido en la tienda.
        </p>
        {negative && (
          <p className="gp-note">
            <strong>Con saldo negativo no se pueden canjear premios.</strong> Tus próximas compras lo compensan.
          </p>
        )}
        {member.reserved && (
          <p className="gp-note gp-note--gold">
            <strong>{member.reserved.rewardName}</strong> está reservado en tu pedido {member.reserved.orderNumber} ({fmt(member.reserved.points)} pts).
          </p>
        )}
        <ul className="gp-list">
          {REWARDS.map((reward) => {
            const missing = reward.pointsRequired - balance;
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
                            <span style={{ width: `${Math.max(0, (balance / reward.pointsRequired) * 100)}%` }} />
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
            <h2 id="gp-pending" style={{ fontSize: 16 }}>Pendientes · {fmt(pendingTotal(MEMBER))} pts</h2>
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
                    <span className={`gp-row__value${item.points > 0 ? ' is-plus' : ''}`}>{signed(item.points)}</span>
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
              {signed(selected.points)} puntos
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
const FAQ = [
  ['¿Vencen los puntos?', 'Sí, si pasás 3 meses sin sumar. Desde ahí vencen 100 puntos por cada mes sin sumar, hasta que vuelvas a comprar. Te avisamos una semana antes. El vencimiento nunca deja tu saldo por debajo de 0 y no toca los puntos reservados para un premio.'],
  ['¿Qué pasa si devuelvo parte de una compra?', 'Se recalculan los puntos de esa factura con lo que quedó y se descuenta la diferencia. Lo ves como "Ajuste por devolución" en tus movimientos; el movimiento original no se borra.'],
  ['¿Puede quedar mi saldo en negativo?', 'Sí, si se anula o se devuelve una compra cuyos puntos ya canjeaste. Mientras esté en negativo no podés canjear premios, y tus próximas compras lo compensan.'],
  ['¿Qué pasa si alguien más escanea mi QR?', 'Si la factura es a Público en general, la suma quien la reclame primero y queda a su nombre. Para protegerla, dale tu código de cliente al cajero antes de pagar.'],
  ['¿Puedo escanear después?', 'Sí, durante 24 horas. Si ya no ves el QR en la pantalla, pedí en caja que lo vuelvan a abrir.'],
];

export function HowItWorksScreen() {
  return (
    <div className="gp-store">
      <Nav title="Cómo funciona" backLabel="Miembro Gold" />
      <main className="gp-content">
        <section className="gp-section" aria-labelledby="gp-how">
          <h1 id="gp-how" style={{ fontSize: 24 }}>Una cuenta, un saldo</h1>
          <p className="gp-muted">
            Tus puntos son los mismos en tienda y en línea, en la web, Android e iPhone, y en todas las sucursales.
          </p>
        </section>
        <section className="gp-section" aria-labelledby="gp-calc">
          <h2 id="gp-calc" style={{ fontSize: 18 }}>Cómo se calculan</h2>
          <p className="gp-muted">
            Cada C${GOLD_SETTINGS.amountPerPoint} de subtotal suman {GOLD_SETTINGS.pointsPerAmount} punto. El subtotal es lo que pagás después de descuentos, sin IVA, servicios ni envío. Es igual en tienda y en línea.
          </p>
        </section>
        <ol className="gp-steps">
          <li><div><strong>Usá tu cuenta de la tienda</strong><p>Sin cuenta no se suman puntos. Es la misma con la que pedís en línea.</p></div></li>
          <li><div><strong>En tienda, escaneá el QR de la pantalla de caja</strong><p>Desde Miembro Gold o con la cámara de tu teléfono. El QR vale 24 horas.</p></div></li>
          <li><div><strong>Revisá y confirmá</strong><p>Ves la factura y los puntos antes de sumarlos. Cada factura suma una sola vez.</p></div></li>
          <li><div><strong>En línea, los pedidos suman solos</strong><p>Su factura no muestra QR: ese pedido ya sumó.</p></div></li>
          <li><div><strong>Canjeá premios</strong><p>Elegís tu premio al hacer tu pedido en la tienda.</p></div></li>
        </ol>
        <section className="gp-faq" aria-labelledby="gp-faq">
          <h2 id="gp-faq" style={{ fontSize: 18, marginBottom: 4 }}>Preguntas</h2>
          {FAQ.map(([question, answer]) => (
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
