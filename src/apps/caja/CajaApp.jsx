import React, { useEffect, useMemo, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { database } from '../../firebase';
import goldLogo from '../../assets/miembro-gold-logo-original.jpg';
import {
  fetchUserRole,
  onFirebaseAuthChange,
  signInInternalUser,
  signOutCurrentUser,
} from '../../services/authRoles.js';
import CajaDisplay from './CajaDisplay.jsx';
import { normalizeDisplayNode } from './cajaModel.js';
import { addManifestLink, registerCajaServiceWorker, useWakeLock } from './pwa.js';
import './caja.css';

/*
 * Puntos Gold (admintv.sanmartinsr.com/caja/): the app installed on the till
 * laptop. Signs in with the till's own account (role gold_display, with its
 * displayId) and reads only goldDisplays/{displayId}. Any other role sees that
 * the screen is only for the till. It writes nothing to Firebase.
 */
export const GOLD_DISPLAY_ROLE = 'gold_display';
const TICK_MS = 15000;

function useServerClock() {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => onValue(ref(database, '.info/serverTimeOffset'), (snapshot) => setOffset(Number(snapshot.val()) || 0)), []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now + offset;
}

function useConnected() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    // Firebase reports false while it is still opening the first connection;
    // give it a moment before showing "Sin conexión".
    let timer = null;
    const off = onValue(ref(database, '.info/connected'), (snapshot) => {
      window.clearTimeout(timer);
      if (snapshot.val() === true) setOnline(true);
      else timer = window.setTimeout(() => setOnline(false), 3000);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, []);
  return online;
}

function Frame({ children }) {
  return <div className="gp-appwin gp-caja">{children}</div>;
}

function Message({ title, body, action }) {
  return (
    <Frame>
      <main className="gp-caja-message">
        <img src={goldLogo} alt="" />
        <h1>{title}</h1>
        {body && <p>{body}</p>}
        {action}
      </main>
    </Frame>
  );
}

function SignOutButton() {
  return (
    <button type="button" className="gp-caja-secondary" onClick={() => signOutCurrentUser().catch(() => {})}>
      Cerrar sesión
    </button>
  );
}

function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError('Escribí el usuario y la contraseña de la caja.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await signInInternalUser({ username, password, scope: 'caja' });
    } catch (signInError) {
      setError(signInError?.code === 'auth/network-request-failed'
        ? 'Sin conexión. Probá de nuevo cuando vuelva la conexión.'
        : 'Usuario o contraseña incorrectos.');
      setBusy(false);
    }
  };

  return (
    <Frame>
      <main className="gp-caja-login">
        <img src={goldLogo} alt="" />
        <h1>Puntos Gold</h1>
        <p>Iniciá sesión con la cuenta de esta caja. La sesión queda abierta en esta laptop.</p>
        <form onSubmit={submit} noValidate>
          <label>
            <span>Usuario</span>
            <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder="Usuario" />
          </label>
          <label>
            <span>Contraseña</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Contraseña" />
          </label>
          {error && <p className="gp-caja-error" role="alert">{error}</p>}
          <button type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Iniciar sesión'}</button>
        </form>
      </main>
    </Frame>
  );
}

function LiveDisplay({ displayId }) {
  const [raw, setRaw] = useState(undefined);
  const [denied, setDenied] = useState(false);
  const online = useConnected();
  const now = useServerClock();
  useWakeLock(true);

  useEffect(() => onValue(
    ref(database, `goldDisplays/${displayId}`),
    (snapshot) => setRaw(snapshot.val()),
    () => setDenied(true)
  ), [displayId]);

  const node = useMemo(() => (raw ? normalizeDisplayNode(raw, now) : null), [raw, now]);

  if (denied) {
    return (
      <Message
        title="Esta cuenta no puede abrir esta caja"
        body="Pedile a un administrador que revise la cuenta de la caja."
        action={<SignOutButton />}
      />
    );
  }
  if (raw === undefined) {
    return online
      ? <Message title="Abriendo Puntos Gold…" />
      : <Message title="Sin conexión" body="Los QR de las compras aparecen aquí cuando vuelva la conexión." />;
  }
  if (!node) {
    return (
      <Message
        title="Esta caja todavía no está conectada"
        body="Cuando el programa de la caja envíe su primera lectura, los QR aparecen aquí."
        action={<SignOutButton />}
      />
    );
  }
  if (!node.programEnabled) {
    return (
      <Message
        title="Puntos por factura está apagado en esta caja"
        body="Cuando un administrador lo active, los QR de las compras aparecen aquí solos."
      />
    );
  }
  return (
    <Frame>
      <CajaDisplay node={node} online={online} now={now} />
    </Frame>
  );
}

const OFFLINE_START = { title: 'Sin conexión', body: 'Puntos Gold se abre solo cuando vuelva la conexión.' };

export default function CajaApp() {
  const [session, setSession] = useState({ state: 'loading' });
  // Reading the role waits for the connection (Firebase does not fail a read
  // while offline), so a laptop that starts without internet says so.
  const online = useConnected();

  useEffect(() => {
    addManifestLink();
    registerCajaServiceWorker();
  }, []);

  useEffect(() => {
    let retry = null;
    let active = true;
    const resolveRole = async (user) => {
      window.clearTimeout(retry);
      try {
        const role = await fetchUserRole(user.uid);
        if (!active) return;
        const displayId = String(role?.displayId || '').trim();
        if (role?.role === GOLD_DISPLAY_ROLE && /^[a-z0-9_-]{1,64}$/.test(displayId)) {
          setSession({ state: 'display', displayId });
        } else {
          setSession({ state: 'notDisplay' });
        }
      } catch {
        // Usually no internet when the laptop starts: try again shortly.
        if (!active) return;
        setSession({ state: 'offline' });
        retry = window.setTimeout(() => resolveRole(user), 5000);
      }
    };
    const off = onFirebaseAuthChange((user) => {
      if (!user) {
        window.clearTimeout(retry);
        setSession({ state: 'signedOut' });
        return;
      }
      setSession({ state: 'loading' });
      resolveRole(user);
    });
    return () => {
      active = false;
      window.clearTimeout(retry);
      off();
    };
  }, []);

  if (session.state === 'loading') return online ? <Message title="Abriendo Puntos Gold…" /> : <Message {...OFFLINE_START} />;
  if (session.state === 'offline') return <Message {...OFFLINE_START} />;
  if (session.state === 'signedOut') return <Login />;
  if (session.state === 'notDisplay') {
    return (
      <Message
        title="Esta pantalla es solo para la caja"
        body="Iniciá sesión con la cuenta de la caja para mostrar los QR de Miembro Gold."
        action={<SignOutButton />}
      />
    );
  }
  return <LiveDisplay displayId={session.displayId} />;
}
