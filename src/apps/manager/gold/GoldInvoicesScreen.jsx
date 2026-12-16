import React, { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Field, SearchField, Select, Sheet, StatusBadge, formatCordobas } from '../../shared/ui.jsx';
import { normalizeGoldInvoiceSettings } from '../../../services/goldInvoiceCore.js';
import {
  BRANCH_OPTIONS,
  connectorRows,
  countByStatus,
  disableConsequences,
  enableBlockers,
  enableConsequences,
  filterInvoiceRows,
  formatAgo,
  formatWhen,
  formsEqual,
  formulaLabel,
  INVOICE_DAY_LIMIT,
  invoiceDayRange,
  invoiceDetail,
  invoiceRows,
  placeLabel,
  RESOLUTIONS,
  REVIEW_QUEUE_LIMIT,
  reviewReasonLabel,
  scopeKey,
  scopeSummary,
  settingsToForm,
  SETTINGS_NUMBER_FIELDS,
  shortDateLong,
  SICAR_UPDATE_LABELS,
  STATUS_FILTER_OPTIONS,
  statusMeta,
  validateReason,
  validateSettingsForm,
  validateTillEntry,
} from './goldAdminModel.js';
import {
  fetchStoreCustomerCode,
  recoverInvoiceQr,
  resolveInvoiceReview,
  saveGoldSettings,
  setGoldProgramEnabled,
  subscribeConnectorStates,
  subscribeGoldSettings,
  subscribeInvoice,
  subscribeInvoicesOfDay,
  subscribeReviewQueue,
} from './goldAdminData.js';
import './goldInvoices.css';

/*
 * Delivery Manager › Fidelización › Puntos por factura (admin only).
 * Program switch (decision 18), settings, SICAR connectors, review queue and
 * the invoices of today or yesterday. Off by default. Nothing here shows a QR
 * token: the admin never needs it, and the invoices only keep its hash.
 */

const useNow = (intervalMs = 30000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};

const readError = (error) =>
  String(error?.code || '').includes('PERMISSION_DENIED') || /permission/i.test(String(error?.message || ''))
    ? 'No tenés permiso para ver esto.'
    : 'No se pudo leer. Revisá la conexión.';

function Notice({ tone = 'info', children }) {
  if (!children) return null;
  return (
    <p className={`gi-notice gi-notice--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

function InvoiceStatus({ status }) {
  const meta = statusMeta(status);
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

// ---------------------------------------------------------------------------
// Program switch
// ---------------------------------------------------------------------------
function ProgramPanel({ settingsRaw, loaded, formDirty, onAskSwitch, notice }) {
  const settings = normalizeGoldInvoiceSettings(settingsRaw || {});
  const blockers = enableBlockers(settingsRaw);
  const places = scopeSummary(settings.scope);
  return (
    <section className="sm-panel" aria-labelledby="gi-program">
      <div className="sm-panel__head">
        <h2 id="gi-program">Puntos por factura</h2>
        {loaded && (
          <StatusBadge tone={settings.enabled ? 'on' : 'off'}>{settings.enabled ? 'Encendido' : 'Apagado'}</StatusBadge>
        )}
      </div>
      <div className="gi-program">
        {!loaded ? (
          <p className="dm-note">Cargando…</p>
        ) : settings.enabled ? (
          <p>
            <strong>Encendido.</strong> {places ? `Las facturas de ${places} muestran su QR` : 'Ninguna caja está activa'} y los
            clientes con cuenta de la tienda suman puntos al escanearlo.
          </p>
        ) : (
          <p>
            <strong>Apagado.</strong> Ninguna caja muestra QR, la tienda no ofrece escanear facturas y Miembro Gold se ve como
            siempre. Los conectores pueden correr en modo sombra.
          </p>
        )}
        {loaded && (
          <dl className="gi-facts">
            <div>
              <dt>Cajas activas</dt>
              <dd>{places || 'Ninguna'}</dd>
            </div>
            <div>
              <dt>Fecha de inicio</dt>
              <dd>{settings.activationAt > 0 ? shortDateLong(settings.activationAt) : 'Sin elegir'}</dd>
            </div>
            <div>
              <dt>Último cambio</dt>
              <dd>{Number(settingsRaw?.updatedAt) > 0 ? formatWhen(Number(settingsRaw.updatedAt)) : 'Nunca'}</dd>
            </div>
          </dl>
        )}
        {loaded && !settings.enabled && blockers.length > 0 && (
          <div className="gi-blockers">
            <strong>Para encenderlo:</strong>
            <ul>
              {blockers.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}
        {loaded && formDirty && <p className="dm-note">Guardá o descartá los cambios de la configuración antes de encender o apagar.</p>}
        <Notice tone={notice?.tone}>{notice?.text}</Notice>
        {loaded && (
          <div className="gi-actions">
            {settings.enabled ? (
              <Button onClick={() => onAskSwitch(false)} disabled={formDirty}>
                Apagar programa…
              </Button>
            ) : (
              <Button variant="primary" onClick={() => onAskSwitch(true)} disabled={formDirty || blockers.length > 0}>
                Encender programa…
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function SwitchSheet({ enabling, settingsRaw, onClose, onConfirm }) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const items = enabling ? enableConsequences(settingsRaw) : disableConsequences();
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
      setError(failure?.message || 'No se pudo guardar. Probá de nuevo.');
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={enabling ? 'Encender Puntos por factura' : 'Apagar Puntos por factura'}
      onClose={onClose}
      onSave={confirm}
      saveLabel={enabling ? 'Encender programa' : 'Apagar programa'}
    >
      <div className="gi-sheet">
        <p>{enabling ? 'Esto cambia para los clientes en cuanto lo encendés:' : 'Al apagarlo:'}</p>
        <ul className="gi-list">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {enabling && (
          <label className="gi-check">
            <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />
            Entiendo lo que cambia para los clientes
          </label>
        )}
        <Notice tone="error">{error}</Notice>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function SettingsPanel({ settingsRaw, loaded, form, setForm, onSaved }) {
  const stored = useMemo(() => settingsToForm(settingsRaw), [settingsRaw]);
  const settings = normalizeGoldInvoiceSettings(settingsRaw || {});
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [newTill, setNewTill] = useState({ branchId: 'granada', tillId: '' });
  const [tillError, setTillError] = useState('');
  const dirty = loaded && !formsEqual(form, stored);

  const setField = (key, value) => {
    setForm({ ...form, [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
    setNotice(null);
  };

  const addTill = () => {
    const result = validateTillEntry(newTill, form.scope);
    if (result.error) {
      setTillError(result.error);
      return;
    }
    setTillError('');
    setNewTill({ ...newTill, tillId: '' });
    setField('scope', [...form.scope, result.entry]);
  };

  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    const result = validateSettingsForm(form);
    setErrors(result.errors);
    if (!result.valid) {
      setNotice({ tone: 'error', text: 'Revisá los campos marcados.' });
      return;
    }
    setSaving(true);
    try {
      await saveGoldSettings(result.values, settingsRaw);
      setNotice({ tone: 'ok', text: 'Configuración guardada.' });
      onSaved?.();
    } catch (failure) {
      setNotice({ tone: 'error', text: /permission/i.test(String(failure?.message || failure?.code || '')) ? 'Firebase rechazó el cambio: solo un administrador puede guardarlo.' : 'No se pudo guardar. Probá de nuevo.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="sm-panel" aria-labelledby="gi-settings">
      <div className="sm-panel__head">
        <h2 id="gi-settings">Configuración</h2>
        {dirty && <StatusBadge tone="warn">Cambios sin guardar</StatusBadge>}
      </div>
      {!loaded ? (
        <p className="gi-pad dm-note">Cargando…</p>
      ) : (
        <form className="gi-settings" onSubmit={save} noValidate>
          <div className="sm-form-grid">
            <Field label="Fecha de inicio" hint="Primer día que suma puntos por QR y desde el que rige la fórmula 2. Nada anterior se recalcula.">
              <input
                className="sm-input"
                type="date"
                name="activationDate"
                value={form.activationDate}
                onChange={(event) => setField('activationDate', event.target.value)}
                aria-invalid={errors.activationDate ? 'true' : undefined}
              />
              {errors.activationDate && <em className="gi-error">{errors.activationDate}</em>}
            </Field>
            {SETTINGS_NUMBER_FIELDS.map((field) => (
              <Field key={field.key} label={field.label} hint={`${field.hint} Entre ${field.min} y ${field.max} ${field.unit}.`}>
                <input
                  className="sm-input"
                  type="text"
                  inputMode="numeric"
                  name={field.key}
                  value={form[field.key]}
                  onChange={(event) => setField(field.key, event.target.value)}
                  aria-invalid={errors[field.key] ? 'true' : undefined}
                />
                {errors[field.key] && <em className="gi-error">{errors[field.key]}</em>}
              </Field>
            ))}
          </div>

          <fieldset className="gi-scope">
            <legend>Cajas activas</legend>
            <p className="dm-note">Solo estas cajas muestran QR cuando el programa está encendido. Piloto aprobado: Granada · Caja 3.</p>
            {form.scope.length === 0 ? (
              <p className="gi-scope__empty">Ninguna caja activa.</p>
            ) : (
              <ul className="gi-scope__list">
                {form.scope.map((entry) => (
                  <li key={scopeKey(entry)}>
                    <span>{placeLabel(entry.branchId, entry.tillId)}</span>
                    <Button
                      variant="danger"
                      aria-label={`Quitar ${placeLabel(entry.branchId, entry.tillId)}`}
                      onClick={() => setField('scope', form.scope.filter((item) => scopeKey(item) !== scopeKey(entry)))}
                    >
                      Quitar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="gi-scope__add">
              <Select
                label="Sucursal de la caja"
                value={newTill.branchId}
                onChange={(branchId) => setNewTill({ ...newTill, branchId })}
                options={BRANCH_OPTIONS}
              />
              <label className="gi-scope__till">
                <span className="sm-visually-hidden">Número de caja</span>
                <input
                  className="sm-input"
                  type="text"
                  name="tillId"
                  placeholder="Número de caja"
                  value={newTill.tillId}
                  onChange={(event) => {
                    setNewTill({ ...newTill, tillId: event.target.value });
                    setTillError('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addTill();
                    }
                  }}
                />
              </label>
              <Button icon="plus" onClick={addTill}>
                Agregar caja
              </Button>
            </div>
            {tillError && <em className="gi-error">{tillError}</em>}
            {errors.scope && <em className="gi-error">{errors.scope}</em>}
          </fieldset>

          <dl className="gi-facts gi-facts--fixed">
            <div>
              <dt>Fórmula</dt>
              <dd>Fórmula 2: subtotal después de descuentos, sin IVA, servicios ni envío. Igual en tienda y en línea.</dd>
            </div>
            <div>
              <dt>Vencimiento de puntos</dt>
              <dd>
                {settings.expiry.enabled ? 'Encendido' : 'Apagado'}. Después de {settings.expiry.inactivityMonths} meses sin sumar,
                −{settings.expiry.monthlyPoints} puntos por mes, con aviso {settings.expiry.warningDays} días antes.
                {settings.expiry.enabled ? '' : ' Tiene su propio interruptor: este formulario no lo cambia.'}
              </dd>
            </div>
          </dl>

          <Notice tone={notice?.tone}>{notice?.text}</Notice>
          <div className="gi-actions">
            <Button
              onClick={() => {
                setForm(stored);
                setErrors({});
                setNotice(null);
                setTillError('');
              }}
              disabled={!dirty || saving}
            >
              Descartar cambios
            </Button>
            <Button variant="primary" type="submit" disabled={!dirty || saving}>
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Connectors
// ---------------------------------------------------------------------------
function ConnectorsPanel({ state, error, staleMinutes, now }) {
  const rows = connectorRows(state || {}, { now, staleMinutes });
  return (
    <section className="sm-panel" aria-labelledby="gi-connectors">
      <div className="sm-panel__head">
        <h2 id="gi-connectors">Conectores de SICAR</h2>
        <span className="dm-note">Revisan cada sucursal desde su PC de SICAR</span>
      </div>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : state === undefined ? (
        <p className="gi-pad dm-note">Cargando…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="Ningún conector se reportó todavía">
          El conector se instala en la PC de SICAR de cada sucursal y empieza en modo sombra.
        </EmptyState>
      ) : (
        <div className="sm-table-wrap">
          <table className="sm-table">
            <thead>
              <tr>
                <th>Sucursal</th>
                <th>Modo</th>
                <th>Revisión de anulaciones</th>
                <th className="dm-hide-phone">Señal del conector</th>
                <th className="dm-hide-phone">Última venta leída</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.branchId} data-branch={row.branchId}>
                  <td>
                    <strong>{row.label}</strong>
                    {row.lastError && (
                      <div className="dm-note">
                        Último error {formatWhen(row.lastError.at, now)}: {row.lastError.message}
                      </div>
                    )}
                  </td>
                  <td>
                    <StatusBadge tone={row.mode === 'live' ? 'on' : 'off'}>{row.modeLabel}</StatusBadge>
                  </td>
                  <td>{formatAgo(row.lastStatusCheckAt, now)}</td>
                  <td className="dm-hide-phone">{formatAgo(row.lastHeartbeatAt, now)}</td>
                  <td className="dm-hide-phone">
                    {row.cursor ? `Venta ${row.cursor}` : '—'}
                    {row.startVenId && <div className="dm-note">Desde la venta {row.startVenId}</div>}
                  </td>
                  <td>
                    {row.health === 'ok' && <StatusBadge tone="on">Al día</StatusBadge>}
                    {row.health === 'never' && <StatusBadge tone="off">Sin revisiones</StatusBadge>}
                    {row.health === 'stale' && (
                      <>
                        <StatusBadge tone="warn">Atrasado</StatusBadge>
                        <div className="dm-note gi-stale">
                          Más de {staleMinutes} min sin revisar: la tienda no acepta reclamos de {row.label}.
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
function InvoiceTable({ rows, now, onOpen, label, showReason = false }) {
  return (
    <div className="sm-table-wrap">
      <table className="sm-table" aria-label={label}>
        <thead>
          <tr>
            <th>Factura</th>
            <th className="dm-hide-phone">Detectada</th>
            <th className="is-num dm-hide-phone">Subtotal elegible</th>
            <th className="is-num">Puntos</th>
            <th className="dm-hide-phone">Cliente en SICAR</th>
            <th>Estado</th>
            <th className="is-actions">
              <span className="sm-visually-hidden">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-invoice={row.id}>
              <td className="gi-ref">
                <strong>{row.reference}</strong>
                <div className="dm-note">{row.place}</div>
                {showReason && <div className="dm-note">{reviewReasonLabel(row.reviewReason)}</div>}
              </td>
              <td className="dm-hide-phone">{formatWhen(row.detectedAt, now)}</td>
              <td className="is-num dm-hide-phone">{formatCordobas(row.eligibleAmount)}</td>
              <td className="is-num">{row.points}</td>
              <td className="dm-hide-phone">{row.customer}</td>
              <td>
                <InvoiceStatus status={row.status} />
              </td>
              <td className="is-actions">
                <Button variant="ghost" aria-label={`Ver la factura ${row.reference}`} onClick={() => onOpen(row.id)}>
                  {showReason ? 'Resolver' : 'Ver'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewPanel({ invoices, error, settings, now, onOpen }) {
  const rows = invoices === undefined ? [] : invoiceRows(invoices || {}, { now, settings }).filter((row) => row.rawStatus === 'review');
  return (
    <section className="sm-panel" aria-labelledby="gi-review">
      <div className="sm-panel__head">
        <h2 id="gi-review">En revisión</h2>
        {rows.length > 0 && <StatusBadge tone="warn">{rows.length}</StatusBadge>}
      </div>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : invoices === undefined ? (
        <p className="gi-pad dm-note">Cargando…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No hay facturas en revisión" />
      ) : (
        <>
          <InvoiceTable rows={rows} now={now} onOpen={onOpen} label="Facturas en revisión" showReason />
          {rows.length >= REVIEW_QUEUE_LIMIT && (
            <p className="gi-pad dm-note">Se muestran las primeras {REVIEW_QUEUE_LIMIT}. Resolvé estas para ver las demás.</p>
          )}
        </>
      )}
    </section>
  );
}

function InvoicesPanel({ day, setDay, invoices, error, settings, now, onOpen }) {
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const allRows = invoices === undefined ? [] : invoiceRows(invoices || {}, { now, settings });
  const rows = filterInvoiceRows(allRows, { status, query: search });
  const counts = countByStatus(allRows);
  const totalPoints = allRows.filter((row) => row.status === 'claimed').reduce((sum, row) => sum + row.points, 0);
  return (
    <section className="sm-panel" aria-labelledby="gi-invoices">
      <div className="sm-panel__head">
        <h2 id="gi-invoices">Facturas</h2>
        <div className="gi-days" role="group" aria-label="Día">
          {[
            ['today', 'Hoy'],
            ['yesterday', 'Ayer'],
          ].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={day === value} onClick={() => setDay(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="sm-toolbar gi-toolbar">
        <SearchField label="Buscar factura" value={search} onChange={setSearch} placeholder="Factura o código de cliente" />
        <Select label="Estado" value={status} onChange={setStatus} options={STATUS_FILTER_OPTIONS} />
      </div>
      {invoices !== undefined && !error && allRows.length > 0 && (
        <p className="gi-summary dm-note">
          {allRows.length} {allRows.length === 1 ? 'factura' : 'facturas'} · Reclamadas: {counts.claimed || 0} ({totalPoints} puntos) ·
          Disponibles: {counts.claimable || 0} · Vencidas: {counts.expired || 0} · En revisión: {counts.review || 0}
        </p>
      )}
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : invoices === undefined ? (
        <p className="gi-pad dm-note">Cargando…</p>
      ) : rows.length === 0 ? (
        <EmptyState title={allRows.length ? 'Ninguna factura con ese filtro' : day === 'today' ? 'Todavía no hay facturas hoy' : 'No hubo facturas ayer'} />
      ) : (
        <InvoiceTable rows={rows} now={now} onOpen={onOpen} label={day === 'today' ? 'Facturas de hoy' : 'Facturas de ayer'} />
      )}
      {allRows.length >= INVOICE_DAY_LIMIT && (
        <p className="gi-pad dm-note">Se muestran las últimas {INVOICE_DAY_LIMIT} facturas del día.</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Detail and actions
// ---------------------------------------------------------------------------
function DetailSheet({ invoiceId, raw, settings, now, onClose }) {
  const detail = invoiceDetail(invoiceId, raw || {}, { now, settings });
  const [mode, setMode] = useState('view'); // view | recover | resolve
  const [reason, setReason] = useState('');
  const [resolution, setResolution] = useState('release');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [accountCode, setAccountCode] = useState('');
  const claimUid = detail.claim?.uid || '';

  useEffect(() => {
    let active = true;
    setAccountCode('');
    if (claimUid) {
      fetchStoreCustomerCode(claimUid)
        .then((code) => active && setAccountCode(code))
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [claimUid]);

  const back = () => {
    setMode('view');
    setReason('');
    setError('');
  };

  const submit = async () => {
    if (mode === 'view') {
      onClose();
      return;
    }
    if (busy) return;
    const checked = validateReason(reason);
    if (checked.error) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (mode === 'recover') {
        const result = await recoverInvoiceQr(invoiceId, checked.reason);
        setDone(
          `QR recuperado. Vale hasta ${formatWhen(result.expiresAt, now)}. En la pantalla de caja aparece en la lista: se muestra con doble clic.`
        );
      } else {
        const result = await resolveInvoiceReview(invoiceId, resolution, checked.reason);
        setDone(result.status === 'claimable' ? 'Listo: la factura puede reclamarse.' : 'Listo: quedó como pedido en línea.');
      }
      back();
    } catch (failure) {
      setError(failure?.message || 'No se pudo completar. Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'recover' ? 'Recuperar QR' : mode === 'resolve' ? 'Resolver revisión' : `Factura ${detail.reference}`;
  const saveLabel = mode === 'recover' ? (busy ? 'Recuperando…' : 'Recuperar QR') : mode === 'resolve' ? (busy ? 'Guardando…' : 'Guardar resolución') : 'Cerrar';

  return (
    <Sheet title={title} onClose={onClose} onCancel={mode === 'view' ? onClose : back} onSave={submit} saveLabel={saveLabel}>
      <div className="gi-sheet gi-detail">
        <Notice tone="ok">{done}</Notice>
        {mode === 'view' && (
          <>
            <dl className="dm-services gi-detail__facts">
              <div>
                <dt>Estado</dt>
                <dd>
                  <InvoiceStatus status={detail.status} />
                </dd>
              </div>
              {detail.rawStatus === 'review' && (
                <div>
                  <dt>Motivo</dt>
                  <dd>{reviewReasonLabel(detail.reviewReason)}</dd>
                </div>
              )}
              <div>
                <dt>Factura</dt>
                <dd>{detail.reference}</dd>
              </div>
              <div>
                <dt>Sucursal y caja</dt>
                <dd>{detail.place}</dd>
              </div>
              <div>
                <dt>Venta en SICAR</dt>
                <dd>
                  {detail.venId || '—'}
                  {detail.sicarDate ? ` · ${detail.sicarDate.replace('T', ' ')}` : ''}
                </dd>
              </div>
              <div>
                <dt>Identificador</dt>
                <dd className="gi-mono">{detail.id}</dd>
              </div>
              <div>
                <dt>Cliente en SICAR</dt>
                <dd>{detail.customer}</dd>
              </div>
              <div>
                <dt>Subtotal elegible</dt>
                <dd>{formatCordobas(detail.eligibleAmount)}</dd>
              </div>
              {detail.remainingEligibleAmount != null && (
                <div>
                  <dt>Después de devoluciones</dt>
                  <dd>{formatCordobas(detail.remainingEligibleAmount)}</dd>
                </div>
              )}
              <div>
                <dt>Puntos</dt>
                <dd>
                  {detail.points} <span className="dm-note">({formulaLabel(detail)})</span>
                </dd>
              </div>
              {detail.generatedAt > 0 && detail.rawStatus === 'claimable' && (
                <div>
                  <dt>{detail.status === 'expired' ? 'QR venció' : 'QR válido hasta'}</dt>
                  <dd>{formatWhen(detail.expiresAt, now)}</dd>
                </div>
              )}
              {detail.failedAttempts > 0 && (
                <div>
                  <dt>Intentos fallidos</dt>
                  <dd>{detail.failedAttempts}</dd>
                </div>
              )}
            </dl>

            {(detail.basisLines.length > 0 || detail.ignoredLines > 0) && (
              <>
                <h3 className="gi-subhead">Cálculo del subtotal elegible</h3>
                <dl className="dm-services gi-detail__facts">
                  {detail.basisLines.map((line) => (
                    <div key={line.key}>
                      <dt>{line.label}</dt>
                      <dd>{formatCordobas(line.amount)}</dd>
                    </div>
                  ))}
                  {detail.ignoredLines > 0 && (
                    <div>
                      <dt>Líneas sin monto (no cuentan)</dt>
                      <dd>{detail.ignoredLines}</dd>
                    </div>
                  )}
                </dl>
              </>
            )}

            {detail.claim && (
              <>
                <h3 className="gi-subhead">Reclamo</h3>
                <dl className="dm-services gi-detail__facts">
                  <div>
                    <dt>Cuenta de la tienda</dt>
                    <dd>{accountCode || 'Cuenta de la tienda'}</dd>
                  </div>
                  <div>
                    <dt>Reclamada</dt>
                    <dd>{formatWhen(detail.claim.claimedAt, now)}</dd>
                  </div>
                  <div>
                    <dt>Puntos acreditados</dt>
                    <dd>{detail.claim.points}</dd>
                  </div>
                  <div>
                    <dt>Cliente en SICAR</dt>
                    <dd>{SICAR_UPDATE_LABELS[detail.claim.sicarCustomerUpdate] || '—'}</dd>
                  </div>
                </dl>
              </>
            )}

            <h3 className="gi-subhead">Historial</h3>
            {detail.events.length === 0 ? (
              <p className="dm-note">Sin movimientos registrados.</p>
            ) : (
              <ol className="gi-history">
                {detail.events.map((event) => (
                  <li key={`${event.at}-${event.title}`}>
                    <strong>{formatWhen(event.at, now)}</strong> {event.title}
                    {event.info && <span className="dm-note"> · {event.info}</span>}
                  </li>
                ))}
              </ol>
            )}

            {(detail.canRecover || detail.canResolve) && (
              <div className="gi-detail__actions">
                <h3 className="gi-subhead">Acciones del administrador</h3>
                {detail.canResolve && (
                  <Button variant="primary" icon="check" onClick={() => { setDone(''); setMode('resolve'); }}>
                    Resolver revisión
                  </Button>
                )}
                {detail.canRecover && (
                  <Button icon="sync" onClick={() => { setDone(''); setMode('recover'); }}>
                    Recuperar QR (excepcional)
                  </Button>
                )}
              </div>
            )}
          </>
        )}

        {mode === 'recover' && (
          <>
            <p>
              Factura <strong>{detail.reference}</strong> · {detail.place} · {detail.points} puntos.
            </p>
            <ul className="gi-list">
              <li>Se genera un QR nuevo, válido por {settings.qrValidityHours} horas desde ahora. El anterior deja de servir.</li>
              <li>La pantalla de caja lo pone en su lista como disponible; el cajero lo muestra con doble clic. No pasa sola a la pantalla.</li>
              <li>No suma puntos por sí sola: el cliente tiene que escanearla. Queda registrado quién la recuperó y por qué.</li>
            </ul>
            <Field label="Motivo" hint="Por ejemplo: el cliente estuvo en caja y no pudo escanear a tiempo.">
              <textarea className="sm-input" name="reason" value={reason} onChange={(event) => {
                    setReason(event.target.value);
                    setError('');
                  }}
                  maxLength={200}
                />
            </Field>
          </>
        )}

        {mode === 'resolve' && (
          <>
            <p>
              Factura <strong>{detail.reference}</strong> · {reviewReasonLabel(detail.reviewReason)}.
            </p>
            <fieldset className="gi-options">
              <legend className="sm-visually-hidden">Resolución</legend>
              {RESOLUTIONS.map((option) => (
                <label key={option.value} className="gi-option">
                  <input
                    type="radio"
                    name="resolution"
                    value={option.value}
                    checked={resolution === option.value}
                    onChange={() => setResolution(option.value)}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <Field label="Motivo" hint="Queda en el historial de la factura.">
              <textarea className="sm-input" name="reason" value={reason} onChange={(event) => {
                    setReason(event.target.value);
                    setError('');
                  }}
                  maxLength={200}
                />
            </Field>
          </>
        )}
        <Notice tone="error">{error}</Notice>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export default function GoldInvoicesScreen() {
  const now = useNow();
  const [settingsRaw, setSettingsRaw] = useState(undefined);
  const [settingsError, setSettingsError] = useState('');
  const [form, setForm] = useState(() => settingsToForm(null));
  const [connectors, setConnectors] = useState(undefined);
  const [connectorsError, setConnectorsError] = useState('');
  const [review, setReview] = useState(undefined);
  const [reviewError, setReviewError] = useState('');
  const [day, setDay] = useState('today');
  const [dayInvoices, setDayInvoices] = useState(undefined);
  const [dayError, setDayError] = useState('');
  const [switching, setSwitching] = useState(null); // true: turning on, false: off
  const [programNotice, setProgramNotice] = useState(null);
  const [openId, setOpenId] = useState('');
  const [openRaw, setOpenRaw] = useState(null);

  const loaded = settingsRaw !== undefined;
  const settings = useMemo(() => normalizeGoldInvoiceSettings(settingsRaw || {}), [settingsRaw]);
  const storedForm = useMemo(() => settingsToForm(settingsRaw), [settingsRaw]);
  const formDirty = loaded && !formsEqual(form, storedForm);
  const dayKey = invoiceDayRange(day, now).key;

  useEffect(
    () =>
      subscribeGoldSettings(
        (value) => {
          setSettingsError('');
          setSettingsRaw(value || null);
        },
        (error) => setSettingsError(readError(error))
      ),
    []
  );

  // The form follows the stored settings until the administrator edits it.
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setForm(storedForm);
  }, [storedForm, editing]);
  useEffect(() => {
    if (editing && !formDirty) setEditing(false);
  }, [editing, formDirty]);
  const editForm = (next) => {
    setEditing(true);
    setForm(next);
  };

  useEffect(
    () =>
      subscribeConnectorStates(
        (value) => {
          setConnectorsError('');
          setConnectors(value || null);
        },
        (error) => setConnectorsError(readError(error))
      ),
    []
  );

  useEffect(
    () =>
      subscribeReviewQueue(
        (value) => {
          setReviewError('');
          setReview(value || null);
        },
        (error) => setReviewError(readError(error))
      ),
    []
  );

  // One Managua day at a time; it follows midnight on its own.
  useEffect(() => {
    setDayInvoices(undefined);
    setDayError('');
    return subscribeInvoicesOfDay(
      invoiceDayRange(day, Date.now()),
      (value) => setDayInvoices(value || null),
      (error) => setDayError(readError(error))
    );
  }, [day, dayKey]);

  // The open invoice: shown at once from the lists, then followed on its own
  // node, so it stays current after it leaves them (a resolved review).
  const openInvoice = (id) => {
    setOpenId(id);
    setOpenRaw(dayInvoices?.[id] || review?.[id] || null);
  };
  useEffect(() => {
    if (!openId) return undefined;
    return subscribeInvoice(openId, (value) => {
      if (value) setOpenRaw(value);
    });
  }, [openId]);

  const confirmSwitch = async () => {
    const enabling = switching === true;
    await setGoldProgramEnabled(enabling);
    setSwitching(null);
    setProgramNotice({ tone: 'ok', text: enabling ? 'Programa encendido.' : 'Programa apagado.' });
  };

  if (settingsError) {
    return (
      <div className="sm-page gi-page">
        <section className="sm-panel">
          <div className="sm-panel__head">
            <h2>Puntos por factura</h2>
          </div>
          <Notice tone="error">{settingsError}</Notice>
        </section>
      </div>
    );
  }

  return (
    <div className="sm-page gi-page" data-screen="gold-invoices">
      <ProgramPanel
        settingsRaw={settingsRaw}
        loaded={loaded}
        formDirty={formDirty}
        notice={programNotice}
        onAskSwitch={(enabling) => {
          setProgramNotice(null);
          setSwitching(enabling);
        }}
      />
      <SettingsPanel settingsRaw={settingsRaw} loaded={loaded} form={form} setForm={editForm} onSaved={() => setEditing(false)} />
      <ConnectorsPanel state={connectors} error={connectorsError} staleMinutes={settings.maxConnectorStalenessMinutes} now={now} />
      <ReviewPanel invoices={review} error={reviewError} settings={settings} now={now} onOpen={openInvoice} />
      <InvoicesPanel
        day={day}
        setDay={setDay}
        invoices={dayInvoices}
        error={dayError}
        settings={settings}
        now={now}
        onOpen={openInvoice}
      />
      {switching !== null && (
        <SwitchSheet enabling={switching} settingsRaw={settingsRaw} onClose={() => setSwitching(null)} onConfirm={confirmSwitch} />
      )}
      {openId && (
        <DetailSheet
          key={openId}
          invoiceId={openId}
          raw={openRaw}
          settings={settings}
          now={now}
          onClose={() => {
            setOpenId('');
            setOpenRaw(null);
          }}
        />
      )}
    </div>
  );
}
