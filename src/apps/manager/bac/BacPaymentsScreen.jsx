import React, { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Field, Sheet, StatusBadge } from '../../shared/ui.jsx';
import {
  BAC_ACTIVE_LIMIT,
  BAC_FORM_FIELDS,
  BAC_REVIEW_LIMIT,
  bacDisableConsequences,
  bacEnableConsequences,
  bacFormsEqual,
  bacReviewRows,
  bacSettingsToForm,
  customerLabel,
  normalizeBacAdminSettings,
  parseCustomerSearch,
  validateBacForm,
} from './bacAdminModel.js';
import {
  fetchTesterProfiles,
  findStoreCustomers,
  saveBacSettings,
  subscribeBacPaymentsByStatus,
  subscribeBacSettings,
} from './bacAdminData.js';
import './bacPayments.css';

/*
 * Delivery Manager › Operación › Pagos con tarjeta (admin only).
 * The BAC switch (off until the tests with the test accounts pass), the
 * reserve margin, how far ahead a card order can be scheduled, the test
 * accounts and the payments that need a person. Charging, releasing and
 * refunding happen on the order, in Comanda › Pedidos.
 */

const readError = (error) =>
  String(error?.code || '').includes('PERMISSION_DENIED') || /permission/i.test(String(error?.message || ''))
    ? 'No tenés permiso para ver esto.'
    : 'No se pudo leer. Revisá la conexión.';

const writeError = (error) =>
  /permission/i.test(String(error?.message || error?.code || ''))
    ? 'Firebase rechazó el cambio: solo un administrador puede guardarlo.'
    : error?.message || 'No se pudo guardar. Probá de nuevo.';

const formatWhen = (ms) =>
  new Date(ms).toLocaleString('es-NI', { timeZone: 'America/Managua', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Notice({ tone = 'info', children }) {
  if (!children) return null;
  return (
    <p className={`bp-notice bp-notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

function SwitchPanel({ settings, loaded, formDirty, notice, onAskSwitch }) {
  const testers = settings.testers.length;
  return (
    <section className="sm-panel" aria-labelledby="bp-switch">
      <div className="sm-panel__head">
        <h2 id="bp-switch">Tarjeta en línea BAC</h2>
        {loaded && <StatusBadge tone={settings.enabled ? 'on' : 'off'}>{settings.enabled ? 'Encendido' : 'Apagado'}</StatusBadge>}
      </div>
      <div className="bp-body">
        {!loaded ? (
          <p className="dm-note">Cargando…</p>
        ) : settings.enabled ? (
          <p>
            <strong>Encendido.</strong> Todos los clientes con cuenta pueden pagar con tarjeta en la tienda. La tarjeta se escribe
            en la página de Powertranz: nunca pasa por nuestros sistemas.
          </p>
        ) : (
          <p>
            <strong>Apagado.</strong>{' '}
            {testers
              ? `Solo ${testers === 1 ? 'la cuenta de prueba ve' : `las ${testers} cuentas de prueba ven`} la tarjeta BAC en la tienda.`
              : 'Nadie ve la tarjeta BAC en la tienda.'}{' '}
            Los demás clientes pagan como siempre.
          </p>
        )}
        {loaded && (
          <dl className="bp-facts">
            <div>
              <dt>Margen de la reserva</dt>
              <dd>{settings.marginPercent}% en productos que se pesan</dd>
            </div>
            <div>
              <dt>Pedidos programados</dt>
              <dd>De hoy a {settings.maxScheduleDays} {settings.maxScheduleDays === 1 ? 'día' : 'días'}</dd>
            </div>
            <div>
              <dt>Cuentas de prueba</dt>
              <dd>{testers || 'Ninguna'}</dd>
            </div>
            <div>
              <dt>Último cambio</dt>
              <dd>{settings.updatedAt ? formatWhen(settings.updatedAt) : 'Nunca'}</dd>
            </div>
          </dl>
        )}
        {loaded && formDirty && <p className="dm-note">Guardá o descartá los cambios de la configuración antes de encender o apagar.</p>}
        <Notice tone={notice?.tone}>{notice?.text}</Notice>
        {loaded && (
          <div className="bp-actions">
            {settings.enabled ? (
              <Button onClick={() => onAskSwitch(false)} disabled={formDirty}>Apagar para todos…</Button>
            ) : (
              <Button variant="primary" onClick={() => onAskSwitch(true)} disabled={formDirty}>Encender para todos…</Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function SwitchSheet({ enabling, settings, onClose, onConfirm }) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const items = enabling ? bacEnableConsequences(settings) : bacDisableConsequences(settings);
  const confirm = async () => {
    if (busy) return;
    if (enabling && !acknowledged) {
      setError('Marcá la casilla para confirmar.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (failure) {
      setError(writeError(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={enabling ? 'Encender la tarjeta BAC' : 'Apagar la tarjeta BAC'}
      onClose={onClose}
      onSave={confirm}
      saveLabel={enabling ? 'Encender para todos' : 'Apagar para todos'}
    >
      <div className="bp-sheet">
        <p>{enabling ? 'Esto cambia para los clientes en cuanto lo encendés:' : 'Al apagarlo:'}</p>
        <ul className="bp-list">
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
        {enabling && (
          <label className="bp-check">
            <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
            Ya probamos con las cuentas de prueba: reservar, cobrar, liberar y reembolsar
          </label>
        )}
        <Notice tone="error">{error}</Notice>
      </div>
    </Sheet>
  );
}

function SettingsPanel({ raw, loaded, form, setForm, onSaved }) {
  const stored = useMemo(() => bacSettingsToForm(raw), [raw]);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const dirty = loaded && !bacFormsEqual(form, stored);

  const setField = (key, value) => {
    setForm({ ...form, [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
    setNotice(null);
  };

  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    const result = validateBacForm(form);
    setErrors(result.errors);
    if (!result.valid) {
      setNotice({ tone: 'error', text: 'Revisá los campos marcados.' });
      return;
    }
    setSaving(true);
    try {
      await saveBacSettings(raw, result.values);
      setNotice({ tone: 'ok', text: 'Configuración guardada.' });
      onSaved?.();
    } catch (failure) {
      setNotice({ tone: 'error', text: writeError(failure) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="sm-panel" aria-labelledby="bp-settings">
      <div className="sm-panel__head">
        <h2 id="bp-settings">Configuración</h2>
        {dirty && <StatusBadge tone="warn">Cambios sin guardar</StatusBadge>}
      </div>
      {!loaded ? (
        <p className="bp-pad dm-note">Cargando…</p>
      ) : (
        <form className="bp-form" onSubmit={save} noValidate>
          <div className="sm-form-grid">
            {BAC_FORM_FIELDS.map((field) => (
              <Field key={field.key} label={`${field.label} (${field.unit})`} hint={`${field.hint} Entre ${field.limits.min} y ${field.limits.max}.`}>
                <input
                  className="sm-input"
                  type="text"
                  inputMode={field.decimals ? 'decimal' : 'numeric'}
                  name={field.key}
                  value={form[field.key]}
                  onChange={(event) => setField(field.key, event.target.value)}
                  aria-invalid={errors[field.key] ? 'true' : undefined}
                />
                {errors[field.key] && <em className="bp-error">{errors[field.key]}</em>}
              </Field>
            ))}
          </div>
          <p className="dm-note">Los pedidos que ya tienen la tarjeta reservada siguen con lo que se reservó.</p>
          <Notice tone={notice?.tone}>{notice?.text}</Notice>
          <div className="bp-actions bp-actions--end">
            <Button onClick={() => { setForm(stored); setErrors({}); setNotice(null); }} disabled={!dirty || saving}>
              Descartar
            </Button>
            <Button variant="primary" type="submit" disabled={!dirty || saving}>
              {saving ? 'Guardando…' : 'Guardar configuración'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function TestersPanel({ raw, settings, loaded }) {
  const [profiles, setProfiles] = useState({});
  const [term, setTerm] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const testerKey = settings.testers.join('|');

  useEffect(() => {
    const missing = settings.testers.filter((uid) => !profiles[uid]);
    if (!missing.length) return undefined;
    let active = true;
    fetchTesterProfiles(missing).then((found) => {
      if (active) setProfiles((current) => ({ ...current, ...found }));
    }).catch(() => {});
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testerKey]);

  const search = async (event) => {
    event.preventDefault();
    const parsed = parseCustomerSearch(term);
    setNotice(null);
    if (parsed.error) {
      setNotice({ tone: 'error', text: parsed.error });
      return;
    }
    setSearching(true);
    try {
      const found = await findStoreCustomers(parsed);
      setResults(found);
      setProfiles((current) => ({ ...current, ...Object.fromEntries(found.map((customer) => [customer.uid, customer])) }));
    } catch (failure) {
      setNotice({ tone: 'error', text: readError(failure) });
    } finally {
      setSearching(false);
    }
  };

  const toggle = async (uid, on) => {
    setBusy(uid);
    setNotice(null);
    try {
      await saveBacSettings(raw, { testers: { [uid]: on } });
      setNotice({ tone: 'ok', text: on ? 'Cuenta de prueba agregada.' : 'Cuenta de prueba quitada.' });
      if (on) {
        setResults(null);
        setTerm('');
      }
    } catch (failure) {
      setNotice({ tone: 'error', text: writeError(failure) });
    } finally {
      setBusy('');
    }
  };

  const describe = (customer) => [customer.email, customer.phone, customer.code && `Código ${customer.code}`].filter(Boolean).join(' · ');

  return (
    <section className="sm-panel" aria-labelledby="bp-testers">
      <div className="sm-panel__head">
        <h2 id="bp-testers">Cuentas de prueba</h2>
      </div>
      <div className="bp-body">
        <p className="dm-note">
          Estas cuentas ven la tarjeta BAC en la tienda aunque esté apagada. Usalas para probar con tarjetas de prueba antes de
          encenderla para todos.
        </p>
        {!loaded ? (
          <p className="dm-note">Cargando…</p>
        ) : settings.testers.length === 0 ? (
          <EmptyState title="Ninguna cuenta de prueba">Buscá una cuenta de la tienda para agregarla.</EmptyState>
        ) : (
          <ul className="bp-people">
            {settings.testers.map((uid) => {
              const customer = profiles[uid] || { uid };
              return (
                <li key={uid}>
                  <span>
                    <strong>{customerLabel(customer)}</strong>
                    <small>{describe(customer) || 'Cargando…'}</small>
                  </span>
                  <Button onClick={() => toggle(uid, false)} disabled={busy === uid}>Quitar</Button>
                </li>
              );
            })}
          </ul>
        )}
        <form className="bp-search" onSubmit={search} noValidate>
          <Field label="Agregar una cuenta" hint="Correo, teléfono o código del cliente, como aparece en su cuenta de la tienda.">
            <input
              className="sm-input"
              type="search"
              name="customer"
              value={term}
              onChange={(event) => { setTerm(event.target.value); setResults(null); }}
              placeholder="cliente@correo.com"
            />
          </Field>
          <Button type="submit" disabled={searching || !loaded}>{searching ? 'Buscando…' : 'Buscar'}</Button>
        </form>
        {results && results.length === 0 && <p className="dm-note">No encontramos una cuenta con ese dato.</p>}
        {results && results.length > 0 && (
          <ul className="bp-people">
            {results.map((customer) => {
              const already = settings.testers.includes(customer.uid);
              return (
                <li key={customer.uid}>
                  <span>
                    <strong>{customerLabel(customer)}</strong>
                    <small>{describe(customer)}</small>
                  </span>
                  <Button variant={already ? 'default' : 'primary'} onClick={() => toggle(customer.uid, true)} disabled={already || busy === customer.uid}>
                    {already ? 'Ya es de prueba' : 'Agregar'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <Notice tone={notice?.tone}>{notice?.text}</Notice>
      </div>
    </section>
  );
}

function ReviewPanel({ lists, error, now }) {
  const loaded = lists.every((list) => list !== undefined);
  const rows = useMemo(() => (loaded ? bacReviewRows(lists, now) : []), [loaded, lists, now]);
  const full = lists.some((list, index) => list && Object.keys(list).length >= (index === 2 ? BAC_ACTIVE_LIMIT : BAC_REVIEW_LIMIT));
  return (
    <section className="sm-panel" aria-labelledby="bp-review">
      <div className="sm-panel__head">
        <h2 id="bp-review">Pagos para revisar</h2>
        {loaded && rows.length > 0 && <StatusBadge tone="warn">{rows.length}</StatusBadge>}
      </div>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !loaded ? (
        <p className="bp-pad dm-note">Cargando…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="Ningún pago necesita revisión">Los cobros y las liberaciones van al día.</EmptyState>
      ) : (
        <>
          <p className="bp-pad dm-note">Abrí el pedido en Comanda › Pedidos para consultar Powertranz, cobrar, liberar o reembolsar.</p>
          <ul className="bp-review">
            {rows.map((row) => (
              <li key={row.key} data-overdue={row.overdue || undefined}>
                <span className="bp-review__main">
                  <strong>{row.statusText} · {row.amount}</strong>
                  <small>{row.problem}</small>
                </span>
                <span className="bp-review__meta">
                  <span className="bp-mono">{row.key}</span>
                  {row.branch && <span>{row.branch}</span>}
                  {row.since > 0 && <span>{formatWhen(row.since)}</span>}
                </span>
              </li>
            ))}
          </ul>
          {full && <p className="bp-pad dm-note">Hay más pagos en la lista: resolvé estos para ver los demás.</p>}
        </>
      )}
    </section>
  );
}

const REVIEW_STATUSES = ['verifying', 'needs_review', 'authorized'];

const useNow = (intervalMs = 60000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};

export default function BacPaymentsScreen() {
  const now = useNow();
  const [raw, setRaw] = useState(undefined);
  const [settingsError, setSettingsError] = useState('');
  const [form, setForm] = useState(() => bacSettingsToForm(null));
  const [editing, setEditing] = useState(false);
  const [switching, setSwitching] = useState(null);
  const [switchNotice, setSwitchNotice] = useState(null);
  const [lists, setLists] = useState(() => REVIEW_STATUSES.map(() => undefined));
  const [reviewError, setReviewError] = useState('');

  const loaded = raw !== undefined;
  const settings = useMemo(() => normalizeBacAdminSettings(raw), [raw]);
  const storedForm = useMemo(() => bacSettingsToForm(raw), [raw]);
  const formDirty = loaded && !bacFormsEqual(form, storedForm);

  useEffect(
    () => subscribeBacSettings(
      (value) => {
        setSettingsError('');
        setRaw(value || null);
      },
      (error) => setSettingsError(readError(error))
    ),
    []
  );

  // The form follows the stored settings until the administrator edits it.
  useEffect(() => {
    if (!editing) setForm(storedForm);
  }, [storedForm, editing]);
  useEffect(() => {
    if (editing && !formDirty) setEditing(false);
  }, [editing, formDirty]);

  useEffect(() => {
    const stops = REVIEW_STATUSES.map((status, index) => subscribeBacPaymentsByStatus(
      status,
      (value) => setLists((current) => current.map((list, at) => (at === index ? value || null : list))),
      (error) => setReviewError(readError(error))
    ));
    return () => stops.forEach((stop) => stop());
  }, []);

  const confirmSwitch = async () => {
    const enabling = switching === true;
    await saveBacSettings(raw, { enabled: enabling });
    setSwitching(null);
    setSwitchNotice({ tone: 'ok', text: enabling ? 'Tarjeta BAC encendida para todos.' : 'Tarjeta BAC apagada.' });
  };

  if (settingsError) {
    return (
      <div className="sm-page bp-page">
        <section className="sm-panel">
          <div className="sm-panel__head">
            <h2>Tarjeta en línea BAC</h2>
          </div>
          <Notice tone="error">{settingsError}</Notice>
        </section>
      </div>
    );
  }

  return (
    <div className="sm-page bp-page" data-screen="bac-payments">
      <SwitchPanel
        settings={settings}
        loaded={loaded}
        formDirty={formDirty}
        notice={switchNotice}
        onAskSwitch={(enabling) => {
          setSwitchNotice(null);
          setSwitching(enabling);
        }}
      />
      <SettingsPanel
        raw={raw}
        loaded={loaded}
        form={form}
        setForm={(next) => {
          setEditing(true);
          setForm(next);
        }}
        onSaved={() => setEditing(false)}
      />
      <TestersPanel raw={raw} settings={settings} loaded={loaded} />
      <ReviewPanel lists={lists} error={reviewError} now={now} />
      {switching !== null && (
        <SwitchSheet enabling={switching} settings={settings} onClose={() => setSwitching(null)} onConfirm={confirmSwitch} />
      )}
    </div>
  );
}
