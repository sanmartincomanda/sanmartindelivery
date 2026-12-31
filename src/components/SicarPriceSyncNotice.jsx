import React, { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { database } from '../firebase';
import { SICAR_PRICE_SYNC_STATUS_PATH, describeSicarPriceSync } from '../services/sicarPriceSyncStatus';

// The automatic SICAR prices, next to the "Actualizar precios SICAR" buttons.
// Reads one small node (storeCatalogMeta/sicarPriceSync).
const TONES = {
  ok: { background: '#effaf3', border: '#b7e4c7', color: '#14532d' },
  idle: { background: '#f5f7fa', border: '#d9e1ea', color: '#334155' },
  warning: { background: '#fff8e6', border: '#f3d48b', color: '#6b4a00' },
  error: { background: '#fff1f1', border: '#f3b7b7', color: '#8a1f1f' },
};

export default function SicarPriceSyncNotice({ style }) {
  const [status, setStatus] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => onValue(ref(database, SICAR_PRICE_SYNC_STATUS_PATH), (snapshot) => setStatus(snapshot.val()), () => setStatus(null)), []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const view = describeSicarPriceSync(status, now);
  const tone = TONES[view.tone] || TONES.idle;
  return (
    <section
      className="sicar-price-sync-notice"
      data-tone={view.tone}
      aria-label={view.title}
      style={{
        display: 'grid',
        gap: 4,
        padding: '12px 14px',
        borderRadius: 12,
        border: `1px solid ${tone.border}`,
        background: tone.background,
        color: tone.color,
        lineHeight: 1.45,
        ...style,
      }}
    >
      <strong>{view.title}</strong>
      {view.lines.map((line) => <span key={line} style={{ fontWeight: 600 }}>{line}</span>)}
    </section>
  );
}
