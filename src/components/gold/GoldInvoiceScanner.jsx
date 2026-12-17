import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RetailBackActions } from '../storefront/RetailHomeNavigation';
import { GOLD_CLAIM_ORIGIN, parseGoldClaimUrl } from '../../services/goldClaimLink';
import { GoldIcon } from './GoldIcons';
import './goldInvoice.css';

// "Escanear factura": reads the QR of the till display with the browser's own
// BarcodeDetector. The camera is requested only after the customer taps the
// button that opens this screen, and stops when it closes. Where the browser
// has no detector (for example Safari) or no camera permission, the screen
// explains how to scan with the phone's normal camera: the QR is a link.
// The Android and iPhone apps do not open the camera (owner's decision, 17
// December 2026): until an app version with its own scanner, they show how to
// scan with the phone's camera. The QR link opens the invoice in the web store.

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

const startMode = () => {
  if (isNativeApp()) return 'native';
  return hasDetector() ? 'starting' : 'unsupported';
};

const STATUS_COPY = {
  denied: {
    title: 'No tenemos permiso para usar la cámara',
    body: 'Podés activarlo en los ajustes del navegador, o usar la cámara normal de tu teléfono.',
  },
  native: {
    title: 'Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja',
    body: 'Desde la app todavía no se puede escanear. La factura se abre en la tienda web: iniciá sesión ahí con la misma cuenta de la app.',
  },
  unsupported: {
    title: 'Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja',
    body: 'Este navegador no puede leer el QR desde la tienda, pero la cámara de tu teléfono sí.',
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
              if (code.rawValue) setHint('Ese QR no es de una factura de San Martín.');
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
            <button type="button" className="gold-inv-button is-quiet" onClick={onClose}>
              Volver a Miembro Gold
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
