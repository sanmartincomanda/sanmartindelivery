import React, { useState } from 'react';
import { Button, Field, Icon, Sheet } from '../../../shared/ui.jsx';
import PhoneNotification from './PhoneNotification.jsx';
import { AUDIENCE_LABELS } from './NotificationsScreen.jsx';

const TITLE_MAX = 50;
const BODY_MAX = 160;

const LINK_OPTIONS = {
  home: { label: 'Inicio de la tienda', items: [] },
  promotion: { label: 'Una promoción', items: ['Navidad 10% en lomo', 'Viernes de parrilla'] },
  category: { label: 'Una categoría', items: ['Res', 'Cerdo', 'Pollo', 'Embutidos', 'Mariscos'] },
  product: { label: 'Un producto', items: ['Lomo de res', 'Chorizo parrillero', 'Pierna de cerdo'] },
};

/*
 * New or scheduled campaign (presentational). Limits mirror what push-send
 * validates: title 50, message 160, links only to tienda.sanmartinsr.com,
 * images only from our Storage, quiet hours for promotions.
 */
export default function CampaignComposer({ campaign, quietHours, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    title: campaign?.title || '',
    body: campaign?.body || '',
    linkType: campaign?.link?.type || 'home',
    linkItem: campaign?.link?.label || '',
    image: Boolean(campaign?.image),
    audience: campaign?.audience || 'all',
    timing: campaign?.status === 'scheduled' ? 'later' : 'now',
    date: '2026-12-05',
    time: '09:00',
  }));
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const linkItems = LINK_OPTIONS[form.linkType].items;

  return (
    <Sheet
      title={campaign ? 'Editar notificación' : 'Nueva notificación'}
      onClose={onClose}
      onSave={() => onSave?.(form)}
      saveLabel={form.timing === 'now' ? 'Enviar ahora' : 'Programar'}
    >
      <div className="pn-composer">
        <div className="sm-form">
          <div className="sm-form-grid">
            <Field label="Título" wide hint={`${form.title.length}/${TITLE_MAX}`}>
              <input
                className="sm-input"
                maxLength={TITLE_MAX}
                value={form.title}
                onChange={(event) => update({ title: event.target.value })}
              />
            </Field>
            <Field label="Mensaje" wide hint={`${form.body.length}/${BODY_MAX}`}>
              <textarea
                className="sm-input pn-textarea"
                rows={3}
                maxLength={BODY_MAX}
                value={form.body}
                onChange={(event) => update({ body: event.target.value })}
              />
            </Field>
            <Field label="Al tocar, abre">
              <select className="sm-select" value={form.linkType} onChange={(event) => update({ linkType: event.target.value, linkItem: LINK_OPTIONS[event.target.value].items[0] || '' })}>
                {Object.entries(LINK_OPTIONS).map(([value, option]) => (
                  <option key={value} value={value}>{option.label}</option>
                ))}
              </select>
            </Field>
            {linkItems.length > 0 ? (
              <Field label={LINK_OPTIONS[form.linkType].label.replace(/^Una? /, '').replace(/^./, (letter) => letter.toUpperCase())}>
                <select className="sm-select" value={form.linkItem} onChange={(event) => update({ linkItem: event.target.value })}>
                  {linkItems.map((item) => <option key={item}>{item}</option>)}
                </select>
              </Field>
            ) : (
              <span aria-hidden="true" />
            )}
          </div>

          <fieldset className="pn-fieldset">
            <legend>Audiencia</legend>
            <div className="pn-choices">
              {Object.entries(AUDIENCE_LABELS).map(([value, label]) => (
                <label key={value} className={`pn-choice${form.audience === value ? ' is-checked' : ''}`}>
                  <input type="radio" name="audience" value={value} checked={form.audience === value} onChange={() => update({ audience: value })} />
                  {label}
                </label>
              ))}
            </div>
            <small className="dm-note">Solo clientes que aceptaron promociones. La sucursal es la que eligieron en la tienda.</small>
          </fieldset>

          <fieldset className="pn-fieldset">
            <legend>Cuándo</legend>
            <div className="pn-choices">
              <label className={`pn-choice${form.timing === 'now' ? ' is-checked' : ''}`}>
                <input type="radio" name="timing" checked={form.timing === 'now'} onChange={() => update({ timing: 'now' })} />
                Ahora
              </label>
              <label className={`pn-choice${form.timing === 'later' ? ' is-checked' : ''}`}>
                <input type="radio" name="timing" checked={form.timing === 'later'} onChange={() => update({ timing: 'later' })} />
                Programar
              </label>
            </div>
            {form.timing === 'later' && (
              <div className="sm-form-grid">
                <Field label="Fecha">
                  <input className="sm-input" type="date" value={form.date} onChange={(event) => update({ date: event.target.value })} />
                </Field>
                <Field label="Hora">
                  <input className="sm-input" type="time" value={form.time} onChange={(event) => update({ time: event.target.value })} />
                </Field>
              </div>
            )}
            <small className="dm-note">Las promociones no salen de {quietHours.from} a {quietHours.to}, y cada cliente recibe como máximo una por día.</small>
          </fieldset>

          <div className="dm-photo">
            <span className={`dm-thumb${form.image ? '' : ' is-missing'}`} aria-hidden="true">
              <Icon name="image" size={22} />
            </span>
            <div style={{ display: 'grid', gap: 6 }}>
              <Button icon="image" onClick={() => update({ image: !form.image })}>{form.image ? 'Quitar imagen' : 'Agregar imagen (opcional)'}</Button>
              <span className="dm-note">Se ve en Android y en computadoras. En iPhone puede verse solo al abrirla.</span>
            </div>
          </div>
        </div>

        <aside className="pn-preview" aria-label="Así se verá en el teléfono">
          <span className="pn-preview__label">Así se verá</span>
          <div className="pn-lock">
            <span className="pn-lock__time">9:41</span>
            <PhoneNotification title={form.title} body={form.body} image={form.image} />
          </div>
          <Button icon="phone">Enviarme una prueba</Button>
          <small className="dm-note">Llega a los teléfonos donde entraste como administrador y aceptaste avisos.</small>
        </aside>
      </div>
    </Sheet>
  );
}
