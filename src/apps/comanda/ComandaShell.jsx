import React from 'react';
import { Icon } from '../shared/ui.jsx';
import '../shared/internalTheme.css';
import './comanda.css';

const BRAND_LOGO_PATH = '/tienda/branding/logo-mark.svg';

/*
 * Comanda frame: two destinations (Pedidos, Cocina) and one visible action
 * (Nuevo pedido). Kitchen-only accounts get `views={['cocina']}` and no
 * Nuevo pedido button.
 *
 * layout="workspace": fixed-height list + detail (new orders screen).
 * layout="page": the page scrolls, for existing screens mounted in the frame.
 * onOpenManager: administrators get a link back to Delivery Manager.
 */
export default function ComandaShell({
  branchName,
  activeView = 'pedidos',
  views = ['pedidos', 'cocina'],
  pendingCount = 0,
  canCreateOrder = true,
  layout = 'workspace',
  onNavigate,
  onCreateOrder,
  onOpenManager,
  onLogout,
  filters,
  children,
}) {
  const items = [
    { id: 'pedidos', label: 'Pedidos', icon: 'orders', badge: pendingCount },
    { id: 'cocina', label: 'Cocina', icon: 'kitchen' },
  ].filter((item) => views.includes(item.id));

  return (
    <div className="sm-app" data-app="comanda" data-layout={layout}>
      <header className="cm-topbar">
        <div className="cm-brand">
          <img src={BRAND_LOGO_PATH} alt="" />
          <span>
            <strong>Comanda</strong>
            <small>{branchName}</small>
          </span>
        </div>

        {items.length > 1 && (
          <nav className="cm-nav" aria-label="Comanda">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={activeView === item.id ? 'page' : undefined}
                onClick={() => onNavigate?.(item.id)}
              >
                <Icon name={item.icon} />
                {item.label}
                {item.badge > 0 && <b aria-label={`${item.badge} pendientes`}>{item.badge}</b>}
              </button>
            ))}
          </nav>
        )}

        <div className="cm-topbar__end">
          {onOpenManager && (
            <button type="button" className="cm-manager-link" onClick={onOpenManager} title="Abrir Delivery Manager">
              <Icon name="settings" />
              <span>Delivery Manager</span>
            </button>
          )}
          {canCreateOrder && (
            <button type="button" className="cm-new-order" onClick={onCreateOrder} aria-label="Nuevo pedido">
              <Icon name="plus" />
              <span>Nuevo pedido</span>
            </button>
          )}
          {onLogout && (
            <button type="button" className="cm-icon-button" onClick={onLogout} aria-label="Cerrar sesión" title="Cerrar sesión">
              <Icon name="logout" />
            </button>
          )}
        </div>
      </header>

      {filters || <span className="cm-filters-empty" aria-hidden="true" />}

      <main className="cm-main">{children}</main>

      {items.length > 1 && (
        <nav className="cm-mobile-nav" aria-label="Comanda">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={activeView === item.id ? 'page' : undefined}
              onClick={() => onNavigate?.(item.id)}
            >
              <Icon name={item.icon} size={20} />
              {item.label}
            </button>
          ))}
          {canCreateOrder && (
            <button type="button" aria-current={activeView === 'nuevo' ? 'page' : undefined} onClick={onCreateOrder}>
              <Icon name="plus" size={20} />
              Nuevo pedido
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
