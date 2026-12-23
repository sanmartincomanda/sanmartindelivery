import React, { useState } from 'react';
import {
  describeGoldMovement,
  formatGoldDay,
  formatGoldMoney,
  formatGoldPoints,
  formatGoldTimestamp,
  goldBranchTill,
  signedMovementPoints,
  sumHeldPoints,
  sumPendingPoints,
} from '../../services/goldMembership';
import { describePendingOrderTiming, sumPendingOrderPoints } from '../../services/storeRewardPending';
import GoldCode128 from './GoldCode128';
import { GoldIcon } from './GoldIcons';
import './goldInvoice.css';

// Miembro Gold sections for invoice points. StoreRewardsSheet renders them only
// while the program is on; with it off, the Gold screen stays as it was.

export function GoldInvoiceMemberPanel({ account, currentUser, pendingInvoices = [], pendingOrders = [], onScanInvoice, onOpenHowItWorks }) {
  const balance = Math.trunc(Number(account?.pointsBalance) || 0);
  const pendingPoints = sumPendingPoints(pendingInvoices) + sumPendingOrderPoints(pendingOrders);
  const heldPoints = sumHeldPoints(account);
  const expiry = account?.goldExpiryNotice && account.goldExpiryNotice.at > Date.now() ? account.goldExpiryNotice : null;
  const code = String(currentUser?.codigo || '').trim();

  return (
    <div className="gold-inv-member">
      {balance < 0 ? (
        <p className="gold-inv-note is-warn" role="note">
          <GoldIcon name="alert" size={18} />
          <span>
            <strong>Tu saldo está en {formatGoldPoints(balance)}.</strong> Mientras esté en negativo no podés canjear
            premios. Tus próximas compras lo compensan.
          </span>
        </p>
      ) : null}
      {expiry ? (
        <p className="gold-inv-note is-gold" role="note">
          <GoldIcon name="clock" size={18} />
          <span>
            <strong>
              El {formatGoldDay(expiry.at)} vencen {formatGoldPoints(expiry.points)}.
            </strong>{' '}
            Sumá puntos antes con una compra en tienda o en línea.
          </span>
        </p>
      ) : null}

      {pendingPoints > 0 || heldPoints > 0 ? (
        <ul className="gold-inv-chips" aria-label="Otros puntos">
          {pendingPoints > 0 ? (
            <li>
              <span>Pendientes</span>
              <strong>{formatGoldPoints(pendingPoints)}</strong>
            </li>
          ) : null}
          {heldPoints > 0 ? (
            <li>
              <span>Reservados para un premio</span>
              <strong>{formatGoldPoints(heldPoints)}</strong>
            </li>
          ) : null}
        </ul>
      ) : null}

      <button type="button" className="gold-inv-scan" onClick={onScanInvoice}>
        <span className="gold-inv-scan__icon">
          <GoldIcon name="qr" size={24} />
        </span>
        <span>
          <strong>Escanear factura</strong>
          <small>Sumá puntos con el QR de la pantalla de caja.</small>
        </span>
        <GoldIcon name="chevron" size={20} />
      </button>

      {code ? (
        <section className="gold-inv-card gold-inv-code" aria-labelledby="gold-inv-code-title">
          <h2 id="gold-inv-code-title">Tu código de cliente</h2>
          <GoldCode128 value={code} />
          <p className="gold-inv-code__text">{code}</p>
          <p className="gold-inv-muted">Dáselo al cajero antes de pagar para que la factura quede a tu nombre.</p>
        </section>
      ) : null}

      <button type="button" className="gold-inv-link" onClick={onOpenHowItWorks}>
        <GoldIcon name="info" size={18} />
        <span>Cómo funciona</span>
        <GoldIcon name="chevron" size={18} />
      </button>
    </div>
  );
}

function MovementDetail({ movement, onClose }) {
  const points = signedMovementPoints(movement);
  const fromInvoice = movement.source === 'gold_invoice';
  return (
    <div className="gold-inv-detail-overlay" role="dialog" aria-modal="true" aria-labelledby="gold-inv-detail-title" onClick={onClose}>
      <section className="gold-inv-detail" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2 id="gold-inv-detail-title">{describeGoldMovement(movement)}</h2>
          <button type="button" className="gold-inv-button is-quiet is-small" onClick={onClose}>
            Cerrar
          </button>
        </header>
        <strong className={`gold-inv-big${points < 0 ? ' is-negative' : ''}`}>
          {points > 0 ? `+${points}` : points} pts
        </strong>
        <dl className="gold-inv-facts">
          <div>
            <dt>Fecha</dt>
            <dd>{formatGoldTimestamp(movement.createdAt)}</dd>
          </div>
          {fromInvoice && movement.reference ? (
            <div>
              <dt>Factura</dt>
              <dd>{movement.reference}</dd>
            </div>
          ) : null}
          {fromInvoice && (movement.branchId || movement.tillId) ? (
            <div>
              <dt>Sucursal</dt>
              <dd>{goldBranchTill(movement.branchId, movement.tillId)}</dd>
            </div>
          ) : null}
          {!fromInvoice && movement.orderKey ? (
            <div>
              <dt>Pedido</dt>
              <dd>{movement.orderKey}</dd>
            </div>
          ) : null}
          {movement.rewardName ? (
            <div>
              <dt>Premio</dt>
              <dd>{movement.rewardName}</dd>
            </div>
          ) : null}
          {fromInvoice && Number(movement.eligibleAmount) > 0 ? (
            <div>
              <dt>Subtotal elegible</dt>
              <dd>{formatGoldMoney(movement.eligibleAmount)}</dd>
            </div>
          ) : null}
          {fromInvoice && Number(movement.formulaVersion) > 0 ? (
            <div>
              <dt>Cálculo</dt>
              <dd>Versión {Number(movement.formulaVersion)}</dd>
            </div>
          ) : null}
          {Number.isFinite(Number(movement.balanceAfter)) && movement.balanceAfter !== undefined ? (
            <div>
              <dt>Saldo después</dt>
              <dd>{formatGoldPoints(movement.balanceAfter)}</dd>
            </div>
          ) : null}
        </dl>
        {movement.note ? <p className="gold-inv-muted">{movement.note}</p> : null}
      </section>
    </div>
  );
}

// Points not in the balance yet: in-store invoices and online orders that
// have not left. Online order points are the store's estimate.
export function GoldPendingPoints({ pendingInvoices = [], pendingOrders = [] }) {
  if (pendingInvoices.length === 0 && pendingOrders.length === 0) return null;
  const total = sumPendingPoints(pendingInvoices) + sumPendingOrderPoints(pendingOrders);
  return (
    <section className="gold-inv-pending" aria-labelledby="gold-inv-pending-title">
      <h2 id="gold-inv-pending-title">Pendientes · {formatGoldPoints(total)}</h2>
      <ul>
        {pendingOrders.map((item) => (
          <li key={`order-${item.orderKey || item.code}`}>
            <span>
              <strong>Pedido {item.code}</strong>
              <small>{describePendingOrderTiming(item)}</small>
            </span>
            <strong>Unos {formatGoldPoints(item.points)}</strong>
          </li>
        ))}
        {pendingInvoices.map((item) => (
          <li key={item.id}>
            <span>
              <strong>{item.reference ? `Factura ${item.reference}` : 'Factura en tienda'}</strong>
              <small>
                {goldBranchTill(item.branchId, item.tillId)}
                {item.status === 'review' ? ' · En revisión' : ' · Por escanear'}
              </small>
            </span>
            <strong>{formatGoldPoints(item.points)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GoldMovementsList({ transactions = [], pendingInvoices = [], pendingOrders = [] }) {
  const [openId, setOpenId] = useState('');
  const selected = transactions.find((item) => item.id === openId) || null;
  return (
    <>
      <GoldPendingPoints pendingInvoices={pendingInvoices} pendingOrders={pendingOrders} />
      {transactions.length > 0 ? (
        <ul className="gold-inv-movements">
          {transactions.map((movement) => {
            const points = signedMovementPoints(movement);
            return (
              <li key={movement.id}>
                <button type="button" onClick={() => setOpenId(movement.id)}>
                  <span>
                    <strong>{describeGoldMovement(movement)}</strong>
                    <small>
                      {formatGoldTimestamp(movement.createdAt)}
                      {movement.reference ? ` · ${movement.reference}` : ''}
                    </small>
                  </span>
                  <strong className={points < 0 ? 'is-negative' : ''}>{points > 0 ? `+${points}` : points}</strong>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="sm-gold-empty-state">Todavia no tienes movimientos.</div>
      )}
      {selected ? <MovementDetail movement={selected} onClose={() => setOpenId('')} /> : null}
    </>
  );
}

const faq = (qrValidityHours) => [
  [
    '¿Vencen los puntos?',
    'Sí, si pasás 3 meses sin sumar. Desde ahí vencen 100 puntos por cada mes sin sumar, hasta que vuelvas a comprar. Te avisamos una semana antes. El vencimiento nunca deja tu saldo por debajo de 0 y no toca los puntos reservados para un premio.',
  ],
  [
    '¿Qué pasa si devuelvo parte de una compra?',
    'Se recalculan los puntos de esa factura con lo que quedó y se descuenta la diferencia. Lo ves como "Ajuste por devolución" en tus movimientos; el movimiento original no se borra.',
  ],
  [
    '¿Puede quedar mi saldo en negativo?',
    'Sí, si se anula o se devuelve una compra cuyos puntos ya canjeaste. Mientras esté en negativo no podés canjear premios, y tus próximas compras lo compensan.',
  ],
  [
    '¿Qué pasa si alguien más escanea mi QR?',
    'Si la factura es a Público en general, la suma la primera cuenta que la reclame. Para protegerla, dale tu código de cliente al cajero antes de pagar.',
  ],
  [
    '¿Cuándo se suman los puntos de un pedido en línea?',
    'Cuando el pedido sale a entrega, o cuando lo retirás, con su total final. Por eso no se usan en ese mismo pedido: los canjeás desde el próximo. Mientras tanto los ves en Pendientes.',
  ],
  [
    '¿Puedo escanear después?',
    `Sí, durante ${qrValidityHours} horas. Si ya no ves el QR en la pantalla, pedí en caja que lo vuelvan a abrir.`,
  ],
];

export function GoldHowItWorks({ qrValidityHours = 24 }) {
  return (
    <div className="gold-inv-how">
      <section>
        <h1>Una cuenta, un saldo</h1>
        <p className="gold-inv-muted">
          Tus puntos son los mismos en tienda y en línea, en la web, Android e iPhone, y en todas las sucursales.
        </p>
      </section>
      <section>
        <h2>Cómo se calculan</h2>
        <p className="gold-inv-muted">
          Se calculan sobre el subtotal: lo que pagás después de descuentos, sin IVA, servicios ni envío. Es igual en
          tienda y en línea.
        </p>
      </section>
      <ol className="gold-inv-steps">
        <li>
          <strong>Usá tu cuenta de la tienda</strong>
          <span>Sin cuenta no se suman puntos. Es la misma con la que pedís en línea.</span>
        </li>
        <li>
          <strong>En tienda, escaneá el QR de la pantalla de caja</strong>
          <span>Desde Miembro Gold o con la cámara de tu teléfono. El QR vale {qrValidityHours} horas.</span>
        </li>
        <li>
          <strong>Revisá y confirmá</strong>
          <span>Ves la factura y los puntos antes de sumarlos. Cada factura suma una sola vez.</span>
        </li>
        <li>
          <strong>En línea, los pedidos suman solos</strong>
          <span>Su factura no muestra QR: ese pedido ya sumó.</span>
        </li>
        <li>
          <strong>Canjeá premios</strong>
          <span>Elegís tu premio al hacer tu pedido en la tienda.</span>
        </li>
      </ol>
      <section className="gold-inv-faq">
        <h2>Preguntas</h2>
        {faq(qrValidityHours).map(([question, answer]) => (
          <details key={question}>
            <summary>
              {question}
              <GoldIcon name="chevron" size={18} />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
