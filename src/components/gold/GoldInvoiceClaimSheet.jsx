import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RetailBackActions } from '../storefront/RetailHomeNavigation';
import { clearPendingGoldClaim } from '../../services/goldClaimLink';
import { claimGoldInvoice, fetchGoldProgramStatus, GOLD_PROGRAM_OFF, previewGoldInvoice } from '../../services/goldInvoiceApi';
import {
  formatGoldMoney,
  formatGoldPoints,
  formatGoldTimestamp,
  formatSicarDate,
  goldBranchTill,
} from '../../services/goldMembership';
import { GoldIcon } from './GoldIcons';
import './goldInvoice.css';

// Miembro Gold: the screen behind the QR of the till display
// (tienda.sanmartinsr.com/gold/factura#t=<token>). It shows what the invoice is
// worth, asks for the store account and credits the points once.

const STATUS_COPY = {
  claimed: {
    icon: 'check',
    title: 'Esta factura ya sumó sus puntos',
    text: 'Cada factura suma una sola vez. Si fue tu compra, sus puntos están en tus movimientos.',
  },
  expired: {
    icon: 'clock',
    title: 'Este QR venció',
    text: 'Los QR valen {horas} horas desde que se generan. Si fue tu compra, pedí ayuda en caja con tu factura.',
  },
  voided: { icon: 'alert', title: 'La factura se anuló en caja', text: 'Una factura anulada no suma puntos.' },
  returned: {
    icon: 'receipt',
    title: 'Esta factura se devolvió completa',
    text: 'Una factura devuelta completa ya no suma puntos.',
  },
  linked_online: {
    icon: 'check',
    title: 'Este pedido ya sumó sus puntos',
    text: 'Es la factura de un pedido en línea. Sus puntos se sumaron con el pedido.',
  },
  review: {
    icon: 'clock',
    title: 'La factura está en revisión',
    text: 'La revisamos para no sumar dos veces la misma compra. El resultado aparece en tus movimientos.',
  },
};

const ERROR_COPY = {
  PROGRAM_DISABLED: {
    icon: 'clock',
    title: 'Todavía no se suman puntos con QR',
    text: 'Pronto vas a poder sumar puntos con la factura de tu compra en tienda.',
  },
  INVALID_QR: {
    icon: 'alert',
    title: 'No reconocemos este QR',
    text: 'Escaneá el QR de la pantalla de caja de San Martín. Si el problema sigue, pedí ayuda en caja.',
  },
  PREVIEW_LIMIT: { icon: 'clock', title: 'Demasiados intentos', text: 'Esperá un rato y volvé a escanear el QR.' },
  EXPIRED: STATUS_COPY.expired,
  VOIDED: STATUS_COPY.voided,
  RETURNED: STATUS_COPY.returned,
  LINKED_ONLINE: STATUS_COPY.linked_online,
  IN_REVIEW: STATUS_COPY.review,
  ALREADY_CLAIMED: {
    icon: 'alert',
    title: 'Esta factura ya se usó',
    text: 'Otra cuenta sumó los puntos de este QR. Si fue tu compra, pedí ayuda en caja con tu factura impresa.',
  },
  WRONG_CUSTOMER: {
    icon: 'user',
    title: 'Esta factura está a nombre de otro cliente',
    text: 'Solo la cuenta con ese código de cliente puede sumar estos puntos.',
  },
  DAILY_LIMIT: { icon: 'clock', title: 'Llegaste al límite de hoy', text: '', retry: false },
  CONNECTOR_STALE: {
    icon: 'clock',
    title: 'No podemos confirmar la factura ahora',
    text: 'Probá de nuevo en unos minutos. El QR sigue valiendo.',
    retry: true,
  },
  OUT_OF_SCOPE: {
    icon: 'alert',
    title: 'Esta caja todavía no suma puntos con QR',
    text: 'Pronto vas a poder sumar puntos en todas las cajas.',
  },
  NO_POINTS: {
    icon: 'receipt',
    title: 'Esta factura no alcanza para sumar puntos',
    text: 'El subtotal no llega al mínimo de 1 punto.',
  },
  STORE_ACCOUNT_REQUIRED: {
    icon: 'user',
    title: 'Necesitás tu cuenta de la tienda',
    text: 'Los puntos se suman a una cuenta de la tienda. Completá tu cuenta y volvé a intentar.',
    login: true,
  },
  SESSION_REQUIRED: {
    icon: 'user',
    title: 'Iniciá sesión de nuevo',
    text: 'Tu sesión venció. Iniciá sesión y sumá tus puntos; guardamos la factura.',
    login: true,
  },
  NETWORK: {
    icon: 'alert',
    title: 'Sin conexión a internet',
    text: 'Conectate y probá de nuevo. El QR vale {horas} horas.',
    retry: true,
  },
};

const fallbackError = (error = {}) => ({
  icon: 'alert',
  title: 'No pudimos revisar la factura',
  text: error.message || 'Probá de nuevo en un momento.',
  retry: true,
});

// The invoice stays saved in the tab (goldClaimLink.js) only while the customer
// can still add it: to sign in, or to retry after a network or connector
// error. Any other answer forgets it, so it does not reopen on the next visit.
const keepsPendingInvoice = (code) => {
  const copy = ERROR_COPY[code];
  return !copy || copy.retry === true || copy.login === true;
};

// The QR validity comes from the program settings (status action).
const withHours = (copy, hours) => (copy?.text ? { ...copy, text: copy.text.replace('{horas}', String(hours)) } : copy);

const firstName = (name = '') => String(name || '').trim().split(/\s+/)[0] || '';

function StatusBlock({ copy, children, live = false }) {
  return (
    <div className="gold-inv-status" role={live ? 'status' : undefined}>
      <span className={`gold-inv-status__icon${copy.icon === 'check' ? ' is-ok' : ''}`}>
        <GoldIcon name={copy.icon} size={28} />
      </span>
      <h1>{copy.title}</h1>
      {copy.text ? <p>{copy.text}</p> : null}
      {children}
    </div>
  );
}

function InvoiceSummary({ invoice }) {
  return (
    <section className="gold-inv-card" aria-labelledby="gold-inv-points">
      <div className="gold-inv-hero">
        <span>Vas a sumar</span>
        <strong id="gold-inv-points">{formatGoldPoints(invoice.points)}</strong>
      </div>
      <dl className="gold-inv-facts">
        <div>
          <dt>Sucursal</dt>
          <dd>{goldBranchTill(invoice.branchId, invoice.tillId)}</dd>
        </div>
        {invoice.reference ? (
          <div>
            <dt>Factura</dt>
            <dd>{invoice.reference}</dd>
          </div>
        ) : null}
        {invoice.sicarDate ? (
          <div>
            <dt>Fecha</dt>
            <dd>{formatSicarDate(invoice.sicarDate)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Subtotal elegible</dt>
          <dd>{formatGoldMoney(invoice.eligibleAmount)}</dd>
        </div>
        {invoice.expiresAt ? (
          <div>
            <dt>El QR vale hasta</dt>
            <dd>{formatGoldTimestamp(invoice.expiresAt)}</dd>
          </div>
        ) : null}
      </dl>
      <p className="gold-inv-fineprint">Subtotal después de descuentos, sin IVA, servicios ni envío.</p>
    </section>
  );
}

export default function GoldInvoiceClaimSheet({
  token,
  currentUser,
  onRequestAuth,
  onClose,
  onOpenMembership,
}) {
  const [phase, setPhase] = useState('loading');
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [validityHours, setValidityHours] = useState(GOLD_PROGRAM_OFF.qrValidityHours);
  const claimingRef = useRef(false);
  const signedIn = Boolean(currentUser?.key);

  useEffect(() => {
    let active = true;
    fetchGoldProgramStatus().then((status) => {
      if (active) setValidityHours(status.qrValidityHours);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadPreview = useCallback(async () => {
    setPhase('loading');
    setError(null);
    try {
      const data = await previewGoldInvoice(token);
      if (data?.status !== 'claimable') clearPendingGoldClaim();
      setInvoice(data);
      setPhase('preview');
    } catch (previewError) {
      if (!keepsPendingInvoice(previewError?.code)) clearPendingGoldClaim();
      setError(previewError);
      setPhase('error');
    }
  }, [token]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  const claim = async () => {
    if (claimingRef.current) return;
    claimingRef.current = true;
    setPhase('claiming');
    setError(null);
    try {
      setResult(await claimGoldInvoice(token));
      // Credited: a reload must not offer the same invoice again.
      clearPendingGoldClaim();
      setPhase('done');
    } catch (claimError) {
      if (!keepsPendingInvoice(claimError?.code)) clearPendingGoldClaim();
      setError(claimError);
      setPhase('error');
    } finally {
      claimingRef.current = false;
    }
  };

  const errorCopy = error ? withHours(ERROR_COPY[error.code] || fallbackError(error), validityHours) : null;
  const statusCopy =
    invoice && invoice.status !== 'claimable' ? withHours(STATUS_COPY[invoice.status] || STATUS_COPY.review, validityHours) : null;

  let body;
  if (phase === 'loading') {
    body = (
      <StatusBlock copy={{ icon: 'receipt', title: 'Revisando la factura', text: 'Esto tarda unos segundos. Todavía no se sumó nada.' }} live />
    );
  } else if (phase === 'done' && result) {
    const balance = Math.trunc(Number(result.balance) || 0);
    body = (
      <>
        <StatusBlock
          copy={{ icon: 'check', title: result.resumed ? 'Ya sumaste estos puntos' : 'Puntos acreditados', text: '' }}
          live
        >
          <strong className="gold-inv-big">+{Math.trunc(Number(result.points) || 0)}</strong>
          <p>
            Tu saldo ahora es de <strong>{formatGoldPoints(balance)}</strong>.
          </p>
        </StatusBlock>
        {/*
          "La factura quedó a tu nombre" stays hidden: changing the customer of a
          Público en general invoice in SICAR is pending the SICAR diagnostic and
          the accountant's approval (plan §13b, decisions 3, 4 and 11).
        */}
        <div className="gold-inv-actions">
          <button type="button" className="gold-inv-button" onClick={onOpenMembership}>
            Ver Miembro Gold
          </button>
          <button type="button" className="gold-inv-button is-quiet" onClick={onClose}>
            Seguir comprando
          </button>
        </div>
      </>
    );
  } else if (phase === 'error' && errorCopy) {
    const text = error.code === 'DAILY_LIMIT' ? `${error.message} Mañana podés seguir sumando.` : errorCopy.text;
    body = (
      <>
        <StatusBlock copy={{ ...errorCopy, text }} live />
        <div className="gold-inv-actions">
          {errorCopy.login && (
            <button type="button" className="gold-inv-button" onClick={() => onRequestAuth('login')}>
              Iniciar sesión
            </button>
          )}
          {errorCopy.retry && (
            <button type="button" className="gold-inv-button" onClick={invoice ? claim : loadPreview}>
              Probar de nuevo
            </button>
          )}
          <button type="button" className="gold-inv-button is-quiet" onClick={signedIn ? onOpenMembership : onClose}>
            {signedIn ? 'Volver a Miembro Gold' : 'Ir a la tienda'}
          </button>
        </div>
      </>
    );
  } else if (invoice && statusCopy) {
    body = (
      <>
        <StatusBlock copy={statusCopy} />
        <div className="gold-inv-actions">
          <button type="button" className="gold-inv-button is-quiet" onClick={signedIn ? onOpenMembership : onClose}>
            {signedIn ? 'Ver Miembro Gold' : 'Ir a la tienda'}
          </button>
        </div>
      </>
    );
  } else if (invoice) {
    const busy = phase === 'claiming';
    body = (
      <>
        <InvoiceSummary invoice={invoice} />
        {invoice.bearer ? (
          <p className="gold-inv-note">
            <GoldIcon name="receipt" size={18} />
            <span>
              <strong>Factura a Público en general.</strong> La suma la primera cuenta que la reclame.
            </span>
          </p>
        ) : null}
        {signedIn ? (
          <div className="gold-inv-actions">
            <button type="button" className="gold-inv-button" onClick={claim} disabled={busy} aria-busy={busy}>
              {busy ? 'Sumando…' : `Sumar ${formatGoldPoints(invoice.points)}`}
            </button>
            <p className="gold-inv-muted">
              Se suman a la cuenta de {firstName(currentUser.nombre) || 'tu cuenta'}
              {currentUser.codigo ? `, código ${currentUser.codigo}` : ''}.
            </p>
          </div>
        ) : (
          <div className="gold-inv-actions">
            <p className="gold-inv-muted">Para sumar puntos necesitás tu cuenta de la tienda.</p>
            <button type="button" className="gold-inv-button" onClick={() => onRequestAuth('login')}>
              Iniciar sesión
            </button>
            <button type="button" className="gold-inv-button is-quiet" onClick={() => onRequestAuth('register')}>
              Crear cuenta
            </button>
            <p className="gold-inv-muted">Guardamos esta factura mientras iniciás sesión.</p>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="sm-gold-screen gold-inv-screen" aria-labelledby="gold-inv-title">
      <header className="sm-gold-screen-nav">
        <RetailBackActions>
          <button type="button" className="sm-gold-back-button" aria-label="Tienda" onClick={onClose}>
            <GoldIcon name="back" size={20} />
            <span>Tienda</span>
          </button>
        </RetailBackActions>
        <strong id="gold-inv-title">Factura</strong>
      </header>
      <div className="sm-gold-screen-scroll">
        <main className="sm-gold-screen-content gold-inv-content">{body}</main>
      </div>
    </div>
  );
}
