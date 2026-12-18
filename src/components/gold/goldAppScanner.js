import { registerPlugin } from '@capacitor/core';

// The scanner of the Android and iPhone apps: the native plugin
// @capacitor/barcode-scanner 3.1.6 (its own camera screen, QR only).
// GoldInvoiceScanner loads this file only inside an app whose binary includes
// the plugin, so the web store never downloads it.
//
// It talks to the native plugin directly instead of importing the package:
// the package's JS entry pulls html5-qrcode, its web fallback, which the store
// does not use (the web store reads the QR with BarcodeDetector).
// The numbers are the plugin's own enum values.

export const APP_SCANNER_PLUGIN = 'CapacitorBarcodeScanner';

const QR_CODE = 0;
const BACK_CAMERA = 1;
const ADAPTIVE_ORIENTATION = 3;
// Error codes, the same on Android and iOS.
const SCAN_CANCELLED = 'OS-PLUG-BARC-0006';
const CAMERA_DENIED = 'OS-PLUG-BARC-0007';

let scanner = null;

// Resolves { status: 'scanned', text } | { status: 'cancelled' } |
// { status: 'denied' } | { status: 'failed' }. It never throws.
export async function scanQrWithApp({ instructions = '' } = {}) {
  try {
    scanner ||= registerPlugin(APP_SCANNER_PLUGIN);
    const result = await scanner.scanBarcode({
      hint: QR_CODE,
      // iOS rejects the call when one of these keys is missing.
      scanInstructions: instructions || ' ',
      scanButton: false,
      scanText: ' ',
      cameraDirection: BACK_CAMERA,
      scanOrientation: ADAPTIVE_ORIENTATION,
      cancelButtonAccessibilityLabel: 'Cancelar',
      torchButtonOnAccessibilityLabel: 'Apagar la linterna',
      torchButtonOffAccessibilityLabel: 'Encender la linterna',
    });
    return { status: 'scanned', text: String(result?.ScanResult || '') };
  } catch (error) {
    const code = String(error?.code || '');
    if (code === SCAN_CANCELLED) return { status: 'cancelled' };
    if (code === CAMERA_DENIED) return { status: 'denied' };
    return { status: 'failed' };
  }
}
