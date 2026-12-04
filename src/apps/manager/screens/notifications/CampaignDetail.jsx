import React, { useEffect } from 'react';
import { Button, StatusBadge } from '../../../shared/ui.jsx';
import PhoneNotification from './PhoneNotification.jsx';
import { AUDIENCE_LABELS, CAMPAIGN_STATUS } from './NotificationsScreen.jsx';

/* A sent campaign, read-only. Sent campaigns are history: they can be
   duplicated as a new draft but never edited. */
export default function CampaignDetail({ campaign, onClose, onDuplicate }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const status = CAMPAIGN_STATUS[campaign.status];
  const rows = [
    ['Estado', <StatusBadge key="s" tone={status.tone}>{status.label}</StatusBadge>],
    ['Audiencia', AUDIENCE_LABELS[campaign.audience]],
    campaign.status === 'canceled'
      ? ['Iba a salir', `${campaign.when}. La canceló ${campaign.sentBy}.`]
      : ['Enviada', `${campaign.when} por ${campaign.sentBy}`],
    ['Al tocar, abre', campaign.link?.label ? `${campaign.link.kind}: ${campaign.link.label}` : 'Inicio de la tienda'],
    ['Toques', campaign.taps ?? '—'],
  ];

  return (
    <div className="sm-sheet-scrim" role="presentation" onMouseDown={onClose}>
      <section className="sm-sheet" role="dialog" aria-modal="true" aria-label={campaign.title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="sm-sheet__head">
          <Button variant="ghost" icon="back" aria-label="Volver" onClick={onClose} />
          <h2>{campaign.title}</h2>
        </header>
        <div className="sm-sheet__body">
          <div className="pn-lock pn-lock--inline">
            <PhoneNotification title={campaign.title} body={campaign.body} image={campaign.image} time={campaign.status === 'canceled' ? 'no enviada' : campaign.when} />
          </div>
          <dl className="pn-facts">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="dm-note">
            FCM confirma que recibió el envío, pero no cuántos teléfonos lo mostraron: Android e iPhone no informan eso.
          </p>
        </div>
        <footer className="sm-sheet__foot">
          <span className="sm-foot-spacer" />
          <Button onClick={onClose}>Cerrar</Button>
          <Button variant="primary" icon="plus" onClick={onDuplicate}>Duplicar como borrador</Button>
        </footer>
      </section>
    </div>
  );
}
