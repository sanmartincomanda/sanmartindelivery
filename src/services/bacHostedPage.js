// Powertranz answers /spi/auth with RedirectData: a small HTML page with a form
// that opens its hosted payment page, and a script (or an onload) that submits
// it. We never run that HTML in the store: it would need inline scripts, which
// the store's Content Security Policy forbids, and it would run the bank's
// markup on the store's own origin. We only read it (DOMParser never runs
// scripts), take the form, check that it goes to Powertranz, and the store
// submits its own copy into the card iframe (BacCardPayment.jsx).
//
// `allowedOrigins` comes from our server (bacHostedPageOrigins): Powertranz's
// gateway for the current environment, plus BAC_FRAME_ANCESTORS. A form that
// goes anywhere else, or an answer with no such form, opens nothing.

const MAX_HTML = 200_000;
const MAX_FIELDS = 60;
const MAX_VALUE = 20_000;
const SKIPPED_INPUTS = new Set(['submit', 'button', 'image', 'reset', 'file']);
const ENCODINGS = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);

const defaultParse = (html) => new DOMParser().parseFromString(html, 'text/html');

// Event handler attributes (onload, onerror...) never run in a parsed document,
// but Chromium still checks them against the store's policy when it reads them,
// and would report each one. So they are removed first: only attribute names
// inside tags; values and text stay as they are.
const TAG = /<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /(\s*)([^\s"'>/=]+)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]*))?/g;
export const withoutEventHandlers = (html) => String(html || '').replace(
  TAG,
  (tag, name, attributes) => `<${name}${attributes.replace(ATTRIBUTE, (attribute, space, attributeName) => (/^on[a-z]+$/i.test(attributeName) ? '' : attribute))}>`,
);

const cleanOrigins = (origins) => new Set(
  (Array.isArray(origins) ? origins : [])
    .map((origin) => String(origin || '').trim().replace(/\/+$/, ''))
    .filter((origin) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin))
);

const fieldValue = (element) => {
  const tag = element.tagName.toLowerCase();
  if (tag === 'textarea') return element.textContent || '';
  if (tag === 'select') {
    const option = element.querySelector('option[selected]') || element.querySelector('option');
    return option ? (option.getAttribute('value') ?? option.textContent ?? '') : '';
  }
  return element.getAttribute('value') ?? '';
};

// { action, method, enctype, fields: [[name, value], ...] } or null.
export const readBacHostedForm = (redirectData, allowedOrigins, parse = defaultParse) => {
  const html = String(redirectData || '');
  const allowed = cleanOrigins(allowedOrigins);
  if (!html.trim() || html.length > MAX_HTML || !allowed.size) return null;
  let doc;
  try {
    doc = parse(withoutEventHandlers(html));
  } catch {
    return null;
  }
  for (const form of Array.from(doc?.querySelectorAll?.('form') || [])) {
    let url;
    try {
      // Only absolute addresses: a relative one would point at the store.
      url = new URL(String(form.getAttribute('action') || '').trim());
    } catch {
      continue;
    }
    if (!['https:', 'http:'].includes(url.protocol) || !allowed.has(url.origin)) continue;
    const method = String(form.getAttribute('method') || '').trim().toLowerCase() === 'post' ? 'post' : 'get';
    const enctype = String(form.getAttribute('enctype') || '').trim().toLowerCase();
    const fields = [];
    for (const element of Array.from(form.querySelectorAll('input[name], textarea[name], select[name]'))) {
      const type = String(element.getAttribute('type') || '').trim().toLowerCase();
      if (element.tagName.toLowerCase() === 'input' && SKIPPED_INPUTS.has(type)) continue;
      if ((type === 'checkbox' || type === 'radio') && !element.hasAttribute('checked')) continue;
      if (element.hasAttribute('disabled')) continue;
      const name = String(element.getAttribute('name') || '');
      const value = String(fieldValue(element));
      if (!name || value.length > MAX_VALUE) return null;
      fields.push([name, value]);
      if (fields.length > MAX_FIELDS) return null;
    }
    return { action: url.href, method, enctype: ENCODINGS.has(enctype) ? enctype : '', fields };
  }
  return null;
};
