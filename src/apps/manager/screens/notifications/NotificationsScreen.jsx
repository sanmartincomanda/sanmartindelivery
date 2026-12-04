import React from 'react';
import { Button, Icon, RowMenu, Select, StatusBadge, Switch } from '../../../shared/ui.jsx';
import './notifications.css';

export const CAMPAIGN_STATUS = {
  scheduled: { tone: 'sent', label: 'Programada' },
  draft: { tone: 'done', label: 'Borrador' },
  sent: { tone: 'ready', label: 'Enviada' },
  canceled: { tone: 'cancel', label: 'Cancelada' },
};

export const AUDIENCE_LABELS = {
  all: 'Todas las sucursales',
  granada: 'Granada',
  masaya: 'Masaya',
  nindiri: 'Nindirí',
};

/*
 * Delivery Manager · Marketing · Notificaciones (presentational).
 * Campaigns (scheduled, drafts and the sent history) plus a summary of the
 * automatic order alerts. Admin only, like the rest of Marketing; the
 * push-send function checks the role again on the server.
 */
export default function NotificationsScreen({
  campaigns,
  orderAlerts,
  enabled,
  onToggleEnabled,
  view,
  onViewChange,
  onCreate,
  onOpen,
  onConfigureAlerts,
}) {
  const visible = campaigns.filter((campaign) =>
    view === 'sent' ? campaign.status === 'sent' || campaign.status === 'canceled' : campaign.status === 'scheduled' || campaign.status === 'draft'
  );

  return (
    <div className="sm-page pn-page">
      {!enabled && (
        <div className="pn-banner" role="status">
          <Icon name="alert" />
          <div>
            <strong>Las notificaciones están apagadas</strong>
            <span>Nadie recibe campañas ni avisos de pedidos hasta que las actives. Podés preparar campañas y enviarte pruebas.</span>
          </div>
          <Switch label="Activar" checked={enabled} onChange={onToggleEnabled} />
        </div>
      )}

      <div className="pn-layout">
        <section className="sm-panel" aria-label="Campañas">
          <div className="sm-panel__head">
            <h2>Campañas</h2>
            <div className="sm-toolbar">
              <Select
                label="Mostrar"
                value={view}
                onChange={onViewChange}
                options={[
                  { value: 'pending', label: 'Programadas y borradores' },
                  { value: 'sent', label: 'Enviadas' },
                ]}
              />
              <Button variant="primary" icon="plus" onClick={onCreate}>Nueva notificación</Button>
            </div>
          </div>
          <div className="sm-table-wrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th>Notificación</th>
                  <th className="dm-hide-phone">Audiencia</th>
                  <th className="dm-hide-phone">{view === 'sent' ? 'Enviada' : 'Fecha'}</th>
                  {view === 'sent' && <th className="is-num dm-hide-phone">Toques</th>}
                  <th className="dm-hide-phone">Estado</th>
                  <th className="is-actions"><span className="sm-visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((campaign) => (
                  <tr key={campaign.id}>
                    <td>
                      <span className="pn-campaign">
                        <strong>{campaign.title}</strong>
                        <small>{campaign.body}</small>
                        <small className="pn-when-phone">{campaign.when} · {AUDIENCE_LABELS[campaign.audience]}</small>
                      </span>
                    </td>
                    <td className="dm-hide-phone">{AUDIENCE_LABELS[campaign.audience]}</td>
                    <td className="pn-when dm-hide-phone">{campaign.when}</td>
                    {view === 'sent' && <td className="is-num dm-hide-phone">{campaign.taps ?? '—'}</td>}
                    <td className="dm-hide-phone">
                      <StatusBadge tone={CAMPAIGN_STATUS[campaign.status].tone}>{CAMPAIGN_STATUS[campaign.status].label}</StatusBadge>
                    </td>
                    <td className="is-actions">
                      <Button variant="ghost" onClick={() => onOpen?.(campaign)}>{campaign.status === 'sent' ? 'Ver' : 'Editar'}</Button>
                      <RowMenu
                        label={`Más acciones para ${campaign.title}`}
                        items={
                          campaign.status === 'sent'
                            ? [{ label: 'Duplicar como borrador', icon: 'plus' }]
                            : [
                                { label: 'Enviarme una prueba', icon: 'phone' },
                                { label: 'Duplicar', icon: 'plus' },
                                'divider',
                                { label: campaign.status === 'scheduled' ? 'Cancelar envío' : 'Eliminar borrador', icon: 'close', danger: true },
                              ]
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view === 'sent' && (
            <p className="dm-note pn-footnote">
              Toques: cuántas personas abrieron la notificación. Solo si se aprueba medirlos.
            </p>
          )}
        </section>

        <section className="sm-panel pn-alerts" aria-label="Avisos de pedidos">
          <div className="sm-panel__head">
            <h2>Avisos de pedidos</h2>
            <Button onClick={onConfigureAlerts}>Configurar</Button>
          </div>
          <ul>
            {orderAlerts.map((alert) => (
              <li key={alert.id}>
                <span className={`pn-dot${alert.on ? ' is-on' : ''}`} aria-hidden="true" />
                <span>
                  <strong>{alert.text}</strong>
                  <small>{alert.short}</small>
                </span>
                <span className="pn-onoff">{alert.on ? 'Activo' : 'Apagado'}</span>
              </li>
            ))}
          </ul>
          <p className="dm-note pn-footnote">Se envían solos, una vez por pedido, a clientes de la tienda virtual que aceptaron avisos.</p>
        </section>
      </div>
    </div>
  );
}
