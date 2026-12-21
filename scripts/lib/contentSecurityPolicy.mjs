// Content Security Policy (CSP) of the web: tienda, admintv, cocina, driver and
// crm share one build, so they share one policy. This file is its only source:
// scripts/testContentSecurityPolicy.mjs checks that netlify.toml and
// firebase.json carry exactly this text.
//
// It is published as Content-Security-Policy-Report-Only: the browser runs the
// page as today and only reports what the policy would block, to
// /.netlify/functions/csp-report. It is enforced before BAC is turned on for
// everyone (plan step 12), once the reports show nothing legitimate is blocked.
//
// Why each origin is here (keep this list short: every origin is code that can
// run next to the card iframe):
//   apis.google.com, *.firebaseapp.com frame   Google and Apple sign-in (Firebase Auth popup)
//   *.firebaseio.com (https, wss, script)      Realtime Database; its long-polling fallback loads scripts
//   *.googleapis.com                           Firebase Auth, Storage, Firestore and Google Maps calls
//   maps.googleapis.com, maps.gstatic.com      address search with Google Maps, when its key is set
//   fonts.googleapis.com, fonts.gstatic.com    fonts that Google Maps adds
//   tienda / admintv .sanmartinsr.com          our Netlify functions, called from every host
//   nominatim.openstreetmap.org                address search on the map (OpenStreetMap)
//   http://127.0.0.1:3077                      the SICAR bridge on the shop's own computer
//   www.google.com frame                       the map embedded in the store and settings
//   staging / gateway .ptranz.com              Powertranz's payment page (BAC), inside the card frame
//   tienda.sanmartinsr.com frame and form      bac-hosted-frame: the card frame first opens Powertranz's
//                                              answer there (also 'self' on the store and the lab)
//
// Images may come from any https address an administrator types, so img-src
// allows https:. Inline styles stay allowed (React and Leaflet set them);
// inline scripts and eval do not.

export const POWERTRANZ_ORIGINS = Object.freeze(['https://staging.ptranz.com', 'https://gateway.ptranz.com']);
export const CSP_REPORT_PATH = '/.netlify/functions/csp-report';
// Firebase Hosting has no functions: its pages report to the store's.
export const CSP_REPORT_URL = `https://tienda.sanmartinsr.com${CSP_REPORT_PATH}`;

export const CSP_DIRECTIVES = Object.freeze({
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    'https://apis.google.com',
    'https://maps.googleapis.com',
    'https://maps.gstatic.com',
    'https://*.firebaseio.com',
  ],
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
  'connect-src': [
    "'self'",
    'https://tienda.sanmartinsr.com',
    'https://admintv.sanmartinsr.com',
    'https://*.googleapis.com',
    'https://*.firebaseio.com',
    'wss://*.firebaseio.com',
    'https://nominatim.openstreetmap.org',
    'http://127.0.0.1:3077',
  ],
  'frame-src': [
    "'self'",
    'https://tienda.sanmartinsr.com',
    'https://comanda-digital-ac1ec.firebaseapp.com',
    'https://www.google.com',
    ...POWERTRANZ_ORIGINS,
  ],
  // The store posts only to itself: Powertranz's forms run in bac-hosted-frame.
  'form-action': ["'self'", 'https://tienda.sanmartinsr.com'],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"],
  'media-src': ["'self'", 'data:', 'blob:', 'https:'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'frame-ancestors': ["'none'"],
});

// `extra` adds sources to directives, for local tests only (emulators, the
// simulated Powertranz). Production text comes from the defaults.
export const buildContentSecurityPolicy = ({ reportUri = CSP_REPORT_PATH, extra = {} } = {}) => {
  const directives = Object.entries(CSP_DIRECTIVES).map(([name, sources]) => {
    const all = [...new Set([...sources, ...(extra[name] || [])])];
    return `${name} ${all.join(' ')}`;
  });
  if (reportUri) directives.push(`report-uri ${reportUri}`);
  return directives.join('; ');
};

// What each host sends: Netlify reports to its own function; Firebase Hosting
// to the store's.
export const NETLIFY_CSP = buildContentSecurityPolicy({ reportUri: CSP_REPORT_PATH });
export const FIREBASE_HOSTING_CSP = buildContentSecurityPolicy({ reportUri: CSP_REPORT_URL });

export const parseContentSecurityPolicy = (text = '') => Object.fromEntries(
  String(text).split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [name, ...sources] = part.split(/\s+/);
    return [name.toLowerCase(), sources];
  })
);
