import React, { Component, Suspense } from 'react';
import './legacyFrame.css';

/*
 * Mounts an existing AdminTV screen inside Comanda or Delivery Manager with
 * the same ancestors and variables it had in the old shell (merchant-*), so
 * the screen keeps its look and behaviour while it moves to its new place.
 */
export default function LegacyFrame({ module = 'module', screenKey = module, children }) {
  return (
    <div className="merchant-admin-shell merchant-admin-shell--embedded">
      <div className="merchant-content">
        <section className={`merchant-module merchant-module--${module}`}>
          <ScreenBoundary key={screenKey}>
            <Suspense fallback={<ScreenLoading />}>{children}</Suspense>
          </ScreenBoundary>
        </section>
      </div>
    </div>
  );
}

export function ScreenLoading() {
  return (
    <div className="sm-screen-loading" role="status" aria-live="polite">
      Cargando…
    </div>
  );
}

// App.jsx clears sanmartin_chunk_recovery_once on every start, so screens use
// their own marker: at most one automatic reload per minute.
const SCREEN_RECOVERY_KEY = 'sanmartin_screen_recovery_at';
const SCREEN_RECOVERY_INTERVAL_MS = 60 * 1000;

const isChunkLoadFailure = (error) => {
  const message = String(error?.message || error || '').toLowerCase();
  return (
    message.includes('failed to fetch dynamically imported module') ||
    message.includes('error loading dynamically imported module') ||
    message.includes('importing a module script failed') ||
    message.includes('loading chunk') ||
    message.includes('expected a javascript-or-wasm module script')
  );
};

/* A screen that fails to load or render does not take the whole app down. */
export class ScreenBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error('No se pudo abrir la pantalla:', error);
    if (typeof window === 'undefined' || !isChunkLoadFailure(error)) return;
    // A new release replaced the files of this screen: reload once.
    const lastAttempt = Number(window.sessionStorage.getItem(SCREEN_RECOVERY_KEY) || 0);
    if (Date.now() - lastAttempt > SCREEN_RECOVERY_INTERVAL_MS) {
      window.sessionStorage.setItem(SCREEN_RECOVERY_KEY, String(Date.now()));
      window.location.reload();
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="sm-screen-error" role="alert">
        <strong>No se pudo abrir esta pantalla.</strong>
        <span>Recargá la página para intentarlo de nuevo.</span>
        <button type="button" onClick={() => window.location.reload()}>
          Recargar
        </button>
      </div>
    );
  }
}
