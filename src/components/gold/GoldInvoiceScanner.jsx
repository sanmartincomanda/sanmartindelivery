import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RetailBackActions } from '../storefront/RetailHomeNavigation';
import { GOLD_CLAIM_ORIGIN, parseGoldClaimUrl } from '../../services/goldClaimLink';
import { GoldIcon } from './GoldIcons';
import './goldInvoice.css';

// "Escanear factura": reads the QR of the till display.
// - Web store: the browser's own BarcodeDetector. The camera is requested only
//   after the customer taps the button that opens this screen, and stops when
//   it closes. Where the browser has no detector (for example Safari) or no
//   camera permission, the screen explains how to scan with the phone's normal
//   camera: the QR is a link.
// - Android and iPhone apps: the app's own scanner (goldAppScanner.js, loaded
//   only there), opened right away, like the web camera. A cancel or another
//   QR leaves a button to scan again. An app version without the scanner (an
//   older binary) shows how to scan with the phone's camera instead; that QR
//   link opens the invoice in the web store.

// Must match goldAppScanner.js. Not imported from there, so that file stays
// out of the store's main bundle.
const APP_SCANNER_PLUGIN = 'CapacitorBarcodeScanner';
const APP_SCAN_INSTRUCTIONS = 'Apuntá al QR de la pantalla de caja';
const FOREIGN_QR_HINT = 'Ese QR no es de una factura de San Martín.';
const SCAN_INTERVAL_MS = 250;

const isNativeApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

const hasDetector = () =>
  typeof window !== 'undefined' &&
  'BarcodeDetector' in window &&
  Boolean(navigator.mediaDevices?.getUserMedia);

const hasAppScanner = () => {
  try {
    return Capacitor.isPluginAvailable(APP_SCANNER_PLUGIN);
  } catch {
    return false;
  }
};

const startMode = () => {
  if (isNativeApp()) return hasAppScanner() ? 'app-scanning' : 'native';
  return hasDetector() ? 'starting' : 'unsupported';
};

const STATUS_COPY = {
  denied: {
    title: 'No tenemos permiso para usar la cámara',
    body: 'Podés activarlo en los ajustes del navegador, o usar la cámara normal de tu teléfono.',
  },
  native: {
    title: 'Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja',
    body: 'Esta versión de la app no puede escanear. La factura se abre en la tienda web: iniciá sesión ahí con la misma cuenta de la app.',
  },
  unsupported: {
    title: 'Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja',
    body: 'Este navegador no puede leer el QR desde la tienda, pero la cámara de tu teléfono sí.',
  },
  'app-denied': {
    title: 'No tenemos permiso para usar la cámara',
    body: 'Permití la cámara para esta app en los ajustes del teléfono. También podés usar la cámara normal: la factura se abre en la tienda web, con la misma cuenta.',
  },
  'app-failed': {
    title: 'No pudimos abrir el escáner',
    body: 'Probá de nuevo. Si sigue sin abrir, usá la cámara normal de tu teléfono: la factura se abre en la tienda web, con la misma cuenta.',
  },
};

function PhoneCameraSteps() {
  return (
    <ol className="gold-inv-steps">
      <li>
        <strong>Abrí la cámara de tu teléfono</strong>
        <span>La app de cámara normal, sin instalar nada.</span>
      </li>
      <li>
        <strong>Apuntá al QR de la pantalla de caja</strong>
        <span>Tocá el enlace que aparece. Abre la factura en la tienda.</span>
      </li>
    </ol>
  );
}

export default function GoldInvoiceScanner({ onToken, onClose }) {
  const videoRef = useRef(null);
  const [mode, setMode] = useState(startMode);
  const [hint, setHint] = useState('');
  const mountedRef = useRef(true);
  const appScanRef = useRef(false);
  const appAutoOpenedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const scanWithApp = useCallback(async () => {
    if (appScanRef.current) return;
    appScanRef.current = true;
    setMode('app-scanning');
    setHint('');
    let result = { status: 'failed' };
    try {
      const { scanQrWithApp } = await import('./goldAppScanner');
      result = await scanQrWithApp({ instructions: APP_SCAN_INSTRUCTIONS });
    } catch {
      // The scanner file did not load: same as a scanner that did not open.
    }
    appScanRef.current = false;
    if (!mountedRef.current) return;
    if (result.status === 'scanned') {
      const token = parseGoldClaimUrl(result.text, { allowedOrigins: [GOLD_CLAIM_ORIGIN] });
      if (token) {
        onToken(token);
        return;
      }
      if (result.text) setHint(FOREIGN_QR_HINT);
    }
    if (result.status === 'denied') setMode('app-denied');
    else if (result.status === 'failed') setMode('app-failed');
    else setMode('app');
  }, [onToken]);

  // The app opens its scanner as soon as this screen opens, like the web camera.
  useEffect(() => {
    if (appAutoOpenedRef.current || startMode() !== 'app-scanning') return;
    appAutoOpenedRef.current = true;
    scanWithApp();
  }, [scanWithApp]);

  useEffect(() => {
    if (startMode() !== 'starting') return undefined;
    let stream = null;
    let timer = 0;
    let stopped = false;
    const allowedOrigins = [GOLD_CLAIM_ORIGIN, window.location.origin];

    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };

    (async () => {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats?.();
        if (Array.isArray(formats) && !formats.includes('qr_code')) {
          setMode('unsupported');
          return;
        }
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stop();
          return;
        }
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setMode('camera');

        const scan = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            for (const code of codes) {
              const token = parseGoldClaimUrl(code.rawValue, { allowedOrigins });
              if (token) {
                stop();
                onToken(token);
                return;
              }
              if (code.rawValue) setHint(FOREIGN_QR_HINT);
            }
          } catch {
            // A frame that cannot be read: try the next one.
          }
          timer = window.setTimeout(scan, SCAN_INTERVAL_MS);
        };
        scan();
      } catch (error) {
        stop();
        setMode(['NotAllowedError', 'SecurityError', 'PermissionDeniedError'].includes(error?.name) ? 'denied' : 'unsupported');
      }
    })();

    return stop;
  }, [onToken]);

  return (
    <div className="sm-gold-screen gold-inv-screen" aria-labelledby="gold-inv-scan-title">
      <header className="sm-gold-screen-nav">
        <RetailBackActions>
          <button type="button" className="sm-gold-back-button" aria-label="Miembro Gold" onClick={onClose}>
            <GoldIcon name="back" size={20} />
            <span>Miembro Gold</span>
          </button>
        </RetailBackActions>
        <strong id="gold-inv-scan-title">Escanear factura</strong>
      </header>
      <div className="sm-gold-screen-scroll">
        <main className="sm-gold-screen-content gold-inv-content">
          {mode === 'starting' || mode === 'camera' ? (
            <>
              <div className="gold-inv-camera">
                <video ref={videoRef} muted playsInline aria-label="Vista de la cámara" />
                <span className="gold-inv-camera__frame" aria-hidden="true" />
              </div>
              <p className="gold-inv-camera__label" role="status">
                {mode === 'starting' ? 'Abriendo la cámara…' : hint || 'Apuntá al QR de la pantalla de caja.'}
              </p>
              <p className="gold-inv-muted">La cámara solo se usa mientras esta pantalla está abierta.</p>
            </>
          ) : mode === 'app' || mode === 'app-scanning' ? (
            <>
              <div className="gold-inv-status">
                <span className="gold-inv-status__icon">
                  <GoldIcon name="camera" size={28} />
                </span>
                <h1>Escaneá el QR de la pantalla de caja</h1>
                <p>La cámara de la app lee el QR y te muestra los puntos de tu factura.</p>
              </div>
              <p className="gold-inv-camera__label" role="status">
                {mode === 'app-scanning' ? 'Abriendo la cámara…' : hint}
              </p>
            </>
          ) : (
            <>
              <div className="gold-inv-status">
                <span className="gold-inv-status__icon">
                  <GoldIcon name="camera" size={28} />
                </span>
                <h1>{(STATUS_COPY[mode] || STATUS_COPY.unsupported).title}</h1>
                <p>{(STATUS_COPY[mode] || STATUS_COPY.unsupported).body}</p>
              </div>
              <PhoneCameraSteps />
            </>
          )}
          <div className="gold-inv-actions">
            {['app', 'app-scanning', 'app-denied', 'app-failed'].includes(mode) && (
              <button
                type="button"
                className="gold-inv-button"
                onClick={scanWithApp}
                disabled={mode === 'app-scanning'}
                aria-busy={mode === 'app-scanning'}
              >
                {mode === 'app' || mode === 'app-scanning' ? 'Escanear el QR de la caja' : 'Probar de nuevo'}
              </button>
            )}
            <button type="button" className="gold-inv-button is-quiet" onClick={onClose}>
              Volver a Miembro Gold
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
