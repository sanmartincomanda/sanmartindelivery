import React, { useEffect, useState } from 'react';
import { Button, Icon } from '../shared/ui.jsx';
import '../shared/internalTheme.css';
import './manager.css';

const BRAND_LOGO_PATH = '/tienda/branding/logo-mark.svg';

const ROLE_LABELS = {
  admin: 'Administrador maestro',
  branch_admin: 'Administrador de sucursal',
};

/*
 * Delivery Manager frame. The sidebar lists only groups; the tools of the
 * selected group appear as one row under the title. Pedidos and Cocina are not
 * here: "Abrir Comanda" links to the operation app.
 */
export default function ManagerShell({
  groups,
  activeGroupId,
  activeToolId,
  onNavigate,
  comandaHref = '/comanda',
  onOpenComanda,
  scopeControl,
  username = '',
  role = 'admin',
  onLogout,
  children,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const group = groups.find((item) => item.id === activeGroupId) || groups[0];

  useEffect(() => {
    setMenuOpen(false);
  }, [activeGroupId, activeToolId]);

  return (
    <div className="sm-app" data-app="manager">
      <aside className={`dm-sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Delivery Manager">
        <div className="dm-brand">
          <img src={BRAND_LOGO_PATH} alt="" />
          <span>
            <strong>Delivery Manager</strong>
            <small>Carnes San Martín</small>
          </span>
        </div>

        <nav className="dm-groups" aria-label="Grupos">
          {groups.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={item.id === group.id ? 'page' : undefined}
              onClick={() => onNavigate?.(item.id, item.tools[0]?.id)}
            >
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="dm-sidebar__foot">
          <a
            className="dm-open-comanda"
            href={comandaHref}
            onClick={(event) => {
              if (!onOpenComanda || event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              onOpenComanda();
            }}
          >
            <Icon name="orders" />
            <span>Abrir Comanda</span>
            <Icon name="external" size={16} />
          </a>
          <div className="dm-account">
            <span aria-hidden="true">{String(username || 'AD').slice(0, 2).toUpperCase()}</span>
            <div>
              <strong>{username || 'Administrador'}</strong>
              <small>{ROLE_LABELS[role] || 'Usuario interno'}</small>
            </div>
            <Button variant="ghost" icon="logout" aria-label="Cerrar sesión" onClick={onLogout} />
          </div>
        </div>
      </aside>

      <div className="dm-main">
        <header className="dm-topbar">
          <Button variant="ghost" icon="menu" aria-label="Abrir menú" className="dm-topbar__menu" onClick={() => setMenuOpen(true)} />
          <h1>{group.label}</h1>
          {scopeControl && <div className="dm-scope">{scopeControl}</div>}
        </header>

        {group.tools.length > 1 && (
          <nav className="dm-tools" aria-label={`Herramientas de ${group.label}`}>
            {group.tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                aria-current={tool.id === activeToolId ? 'page' : undefined}
                onClick={() => onNavigate?.(group.id, tool.id)}
              >
                {tool.label}
              </button>
            ))}
          </nav>
        )}

        <main>{children}</main>
      </div>

      {menuOpen && (
        <button
          type="button"
          aria-label="Cerrar menú"
          onClick={() => setMenuOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 65, border: 0, background: 'rgba(7, 30, 53, 0.38)' }}
        />
      )}
    </div>
  );
}
