// What AdminTV says about the automatic SICAR prices (scripts/sicarPriceSync.mjs),
// from storeCatalogMeta/sicarPriceSync. Pure, for the notice and its tests.
export const SICAR_PRICE_SYNC_STATUS_PATH = 'storeCatalogMeta/sicarPriceSync';
export const SICAR_PRICE_SYNC_EVERY_MINUTES = 30;
// Two missed checks and a margin: the integrator is probably off.
export const SICAR_PRICE_SYNC_STALE_MS = 75 * 60 * 1000;

const TIME_ZONE = 'America/Managua';
const dayKey = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(ms));
const timeText = (ms) => new Intl.DateTimeFormat('es-NI', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
export const formatSyncMoment = (ms, now = Date.now()) => {
  if (!(ms > 0)) return '';
  if (dayKey(ms) === dayKey(now)) return `hoy ${timeText(ms)}`;
  if (dayKey(ms) === dayKey(now - 24 * 60 * 60 * 1000)) return `ayer ${timeText(ms)}`;
  const date = new Intl.DateTimeFormat('es-NI', { timeZone: TIME_ZONE, day: 'numeric', month: 'numeric' }).format(new Date(ms));
  return `${date} ${timeText(ms)}`;
};

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
// Times end in "a. m."/"p. m.": no second period after them.
const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);
const FAILED_AT = {
  sicar: 'no pudo leer los precios de SICAR',
  firebase: 'no pudo guardar en la tienda',
};

// → { tone: 'ok' | 'warning' | 'error' | 'idle', title, lines: [] }
export const describeSicarPriceSync = (status, now = Date.now()) => {
  const title = 'Precios automáticos desde SICAR';
  const checkedAt = Number(status?.checkedAt || 0);
  if (!(checkedAt > 0)) {
    return {
      tone: 'idle',
      title,
      lines: ['Todavía no hay revisiones. Empiezan cuando el integrador de Granada tenga la versión nueva.'],
    };
  }

  const lines = [];
  const stale = now - checkedAt > SICAR_PRICE_SYNC_STALE_MS;
  const checked = formatSyncMoment(checkedAt, now);
  const changedAt = Number(status.changedAt || 0);
  const failed = status.ok === false ? (FAILED_AT[status.failedAt] || 'no terminó') : '';
  if (stale) {
    lines.push(`${sentence(`No hay revisiones desde ${checked}`)} Revisá que la computadora de SICAR y el integrador estén encendidos.`);
    if (failed) lines.push(`Esa última revisión ${failed}.`);
  } else if (failed) {
    lines.push(`La última revisión (${checked}) ${failed}. Se reintenta cada ${SICAR_PRICE_SYNC_EVERY_MINUTES} minutos.`);
  } else {
    const changed = Number(status.changed || 0);
    lines.push(`Revisa SICAR cada ${SICAR_PRICE_SYNC_EVERY_MINUTES} minutos. Última revisión: ${checked}, ${changed ? `${plural(changed, 'precio actualizado', 'precios actualizados')}` : 'sin cambios'}.`);
  }
  if (changedAt > 0) lines.push(sentence(`Último cambio de precios: ${formatSyncMoment(changedAt, now)}`));
  const manual = Number(status.manual || 0);
  if (manual > 0) lines.push(`${plural(manual, 'producto con precio manual no se toca', 'productos con precio manual no se tocan')}.`);
  const review = Array.isArray(status.review) ? status.review.filter(Boolean) : [];
  const reviewCount = Math.max(Number(status.reviewCount || 0), review.length);
  if (reviewCount > 0) {
    const more = reviewCount > review.length ? ` y ${reviewCount - review.length} más` : '';
    lines.push(`Para revisar: ${review.join(', ')}${more}. Su precio en SICAR cambió a menos de la mitad o a más del doble, y no se aplicó solo. Si es correcto, usá "Actualizar precios SICAR".`);
  }
  return { tone: status.ok === false || stale ? 'error' : reviewCount > 0 ? 'warning' : 'ok', title, lines };
};
