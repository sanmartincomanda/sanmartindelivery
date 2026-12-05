import React, { useEffect, useId, useRef, useState } from 'react';

/*
 * Shared primitives for Comanda and Delivery Manager.
 * No data access here: components receive everything through props so they
 * can be rendered with real services or with simulated data in the preview.
 */

const ICONS = {
  home: <><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10.5V20h13v-9.5M9.5 20v-6h5v6" /></>,
  orders: <><path d="M6 3h12v18H6z" /><path d="M9 7h6M9 11h6M9 15h4" /></>,
  kitchen: <><path d="M6 13.5a4 4 0 0 1 1-7.9 5 5 0 0 1 10 0 4 4 0 0 1 1 7.9V20H6v-6.5Z" /><path d="M6 16.5h12" /></>,
  catalog: <><path d="m4 7 8-4 8 4-8 4-8-4Z" /><path d="M4 7v10l8 4 8-4V7M12 11v10" /></>,
  marketing: <><path d="M4 13V9l13-5v14L4 13Z" /><path d="M7 14.5 8.5 20h3L10 14M20 8v6" /></>,
  customers: <><path d="M16 20v-1.5a4.5 4.5 0 0 0-4.5-4.5h-5A4.5 4.5 0 0 0 2 18.5V20" /><circle cx="9" cy="7" r="4" /><path d="M17 10a3.5 3.5 0 1 0 0-7M22 20v-1.5a4.5 4.5 0 0 0-3.5-4.4" /></>,
  loyalty: <><path d="m12 3 2.3 4.66 5.14.75-3.72 3.62.88 5.12L12 14.73l-4.6 2.42.88-5.12-3.72-3.62 5.14-.75L12 3Z" /></>,
  operation: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  reports: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  back: <path d="m15 18-6-6 6-6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z" />,
  pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  truck: <><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  bag: <><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
  route: <><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  sync: <><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  gift: <><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13" /><path d="M12 7H8.5a2 2 0 1 1 2-3.2L12 7Zm0 0h3.5a2 2 0 1 0-2-3.2L12 7Z" /></>,
  alert: <><path d="M12 4 2.5 20h19L12 4Z" /><path d="M12 10v4.5M12 17.5h.01" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
};

export function Icon({ name, size = 18, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name] || ICONS.home}
    </svg>
  );
}

export function Button({ variant = 'default', size, icon, children, className = '', ...rest }) {
  const classes = ['sm-btn'];
  if (variant !== 'default') classes.push(`sm-btn--${variant}`);
  if (size) classes.push(`sm-btn--${size}`);
  if (!children) classes.push('sm-btn--icon');
  if (className) classes.push(className);
  return (
    <button type="button" className={classes.join(' ')} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/* Order states keep the exact names staff already use in Firebase, the store,
   Cocina and the Driver app; this map only assigns each one a colour. */
export const ORDER_STATUS_META = {
  pendiente: { tone: 'new', label: 'Pendiente' },
  'en preparacion': { tone: 'prep', label: 'En preparación' },
  'en preparación': { tone: 'prep', label: 'En preparación' },
  preparado: { tone: 'ready', label: 'Preparado' },
  listo: { tone: 'ready', label: 'Preparado' },
  enviado: { tone: 'sent', label: 'Enviado' },
  entregado: { tone: 'done', label: 'Entregado' },
  cancelado: { tone: 'cancel', label: 'Cancelado' },
};

export const getOrderStatusMeta = (status = '') =>
  ORDER_STATUS_META[String(status || 'Pendiente').trim().toLowerCase()] || { tone: 'done', label: status || 'Sin estado' };

export function StatusBadge({ status, tone, children }) {
  const meta = tone ? { tone, label: children } : getOrderStatusMeta(status);
  return <span className={`sm-status sm-status--${meta.tone}`}>{children || meta.label}</span>;
}

export function Tag({ tone, icon, children }) {
  return (
    <span className={`sm-tag${tone ? ` sm-tag--${tone}` : ''}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
    </span>
  );
}

export function SearchField({ label, value, onChange, placeholder }) {
  return (
    <label className="sm-search">
      <span className="sm-visually-hidden">{label}</span>
      <Icon name="search" size={16} />
      <input
        className="sm-input"
        type="search"
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

export function Select({ label, value, onChange, options = [] }) {
  return (
    <label>
      <span className="sm-visually-hidden">{label}</span>
      <select className="sm-select" value={value} onChange={(event) => onChange?.(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

export function Field({ label, hint, wide = false, children }) {
  return (
    <label className={`sm-field${wide ? ' is-wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Switch({ label, checked, onChange }) {
  return (
    <label className="sm-switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange?.(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Disclosure({ title, summary, defaultOpen = false, children }) {
  return (
    <details className="sm-disclosure" open={defaultOpen || undefined}>
      <summary>
        <span>{title}</span>
        {summary && <small>{summary}</small>}
        <Icon name="chevron" size={16} />
      </summary>
      <div className="sm-disclosure__body">{children}</div>
    </details>
  );
}

/* Secondary actions for a row. Rare or destructive actions live here so a
   list shows only "Editar" plus this button. */
export function RowMenu({ label = 'Más acciones', items = [], buttonLabel, buttonIcon = 'more' }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      if (event.type === 'mousedown' && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <span className="sm-menu" ref={rootRef}>
      <Button
        variant={buttonLabel ? 'default' : 'ghost'}
        icon={buttonIcon}
        aria-label={buttonLabel ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        {buttonLabel}
      </Button>
      {open && (
        <span className="sm-menu__list" role="menu" id={menuId}>
          {items.map((item, index) =>
            item === 'divider' ? (
              <hr key={`divider-${index}`} />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={item.danger ? 'is-danger' : ''}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {item.icon && <Icon name={item.icon} size={16} />}
                {item.label}
              </button>
            )
          )}
        </span>
      )}
    </span>
  );
}

/* Edit surface: right-side panel on tablet/desktop, full screen on phones.
   Fixed action placement in every form:
   - tablet/desktop footer: destructive at the far left, Cancelar, Guardar at the far right;
   - phone: footer holds Cancelar and Guardar; the destructive action sits at the end of the form. */
export function Sheet({ title, onClose, destructive, onCancel, onSave, saveLabel = 'Guardar', children }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div className="sm-sheet-scrim" role="presentation" onMouseDown={onClose}>
      <section
        className="sm-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="sm-sheet__head">
          <Button variant="ghost" icon="back" aria-label="Volver" onClick={onClose} />
          <h2>{title}</h2>
        </header>
        <div className="sm-sheet__body">
          {children}
          {destructive && <div className="sm-sheet__danger-phone">{destructive}</div>}
        </div>
        <footer className="sm-sheet__foot">
          {destructive && <span className="sm-sheet__danger-wide">{destructive}</span>}
          <span className="sm-foot-spacer" />
          <Button onClick={onCancel || onClose}>Cancelar</Button>
          <Button variant="primary" onClick={onSave}>{saveLabel}</Button>
        </footer>
      </section>
    </div>
  );
}

export function PageHeader({ title, description, actions }) {
  return (
    <header className="sm-page-head">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="sm-toolbar">{actions}</div>}
    </header>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="sm-empty">
      <strong>{title}</strong>
      {children && <span>{children}</span>}
      {action}
    </div>
  );
}

export const formatCordobas = (value = 0) =>
  `C$${Number(value || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatQuantity = (value = 0, unit = 'lb') => {
  const amount = Number(value || 0);
  const text = Number.isInteger(amount) ? String(amount) : amount.toLocaleString('es-NI', { maximumFractionDigits: 2 });
  return `${text} ${unit}`;
};
