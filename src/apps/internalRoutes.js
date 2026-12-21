/*
 * Routes of the two internal apps on admintv.sanmartinsr.com.
 *
 *   /comanda, /comanda/cocina, /comanda/nuevo   -> Comanda (operación diaria)
 *   /{grupo}/{herramienta}                      -> Delivery Manager
 *   /                                           -> landing page of the role
 *   /caja/                                      -> Puntos Gold, the cashier app on the till
 *                                                  laptop (role gold_display). src/main.jsx
 *                                                  opens it before this app loads, so it is
 *                                                  never a Comanda or Manager route.
 *
 * cocina.sanmartinsr.com keeps opening Cocina (Comanda in kitchen mode) on any
 * path. Hiding a screen is not a permission: Firebase rules and the Netlify
 * functions remain the real authorization.
 *
 * Pure module (no React, no Firebase) so it can be tested with node.
 */

export { CAJA_PATH, isCajaPath, isCajaLocation } from './caja/cajaRoute.js';
export const CAJA_ROLE = 'gold_display';

export const INTERNAL_ROLES = Object.freeze({
  ADMIN: 'admin',
  BRANCH_ADMIN: 'branch_admin',
  OPERATOR: 'operator',
});

export const COMANDA_ROLES = [INTERNAL_ROLES.ADMIN, INTERNAL_ROLES.BRANCH_ADMIN, INTERNAL_ROLES.OPERATOR];
export const MANAGER_ROLES = [INTERNAL_ROLES.ADMIN, INTERNAL_ROLES.BRANCH_ADMIN];

export const COMANDA_VIEWS = ['pedidos', 'cocina', 'nuevo'];
const COMANDA_PATHS = { pedidos: '/comanda', cocina: '/comanda/cocina', nuevo: '/comanda/nuevo' };

/*
 * Each tool opens an existing screen, unchanged:
 *   home        -> MerchantAdminHome (resumen operativo)
 *   store:<id>  -> ConfiguracionView mode="store", section <id>
 *   branchStore -> TiendaVirtualAdminView of the branch (BranchStoreAdminView)
 *   customers   -> BaseDatosView (clientes de tienda virtual y manuales)
 *   reports     -> CrmView (rendimiento, historial y trazabilidad)
 *   users       -> ConfiguracionView mode="users" (usuarios, cocina, preparadores, entregadores)
 *   goldInvoices -> Puntos por factura (new: Miembro Gold with SICAR invoices,
 *                   docs/gold-sicar-qr-plan.md; admin only)
 *   bacPayments -> Pagos con tarjeta (new: BAC switch, margin, test accounts
 *                  and payments to review, docs/bac-powertranz-plan.md; admin only)
 * `legacy` is the AdminTV view that showed it before.
 */
export const MANAGER_GROUPS = Object.freeze([
  {
    id: 'inicio',
    label: 'Inicio',
    icon: 'home',
    tools: [
      { id: 'resumen', label: 'Resumen', screen: 'home', roles: MANAGER_ROLES, legacy: 'home' },
      { id: 'tienda', label: 'Tienda virtual', screen: 'store:resumen', roles: ['admin'], legacy: 'tienda_virtual' },
    ],
  },
  {
    id: 'sucursal',
    label: 'Tienda de sucursal',
    icon: 'operation',
    tools: [
      { id: 'tienda', label: 'Tienda de sucursal', screen: 'branchStore', roles: ['branch_admin'], legacy: 'tienda_virtual' },
    ],
  },
  {
    id: 'catalogo',
    label: 'Catálogo',
    icon: 'catalog',
    tools: [
      { id: 'productos', label: 'Productos', screen: 'store:catalogo', roles: ['admin'], legacy: 'catalogo' },
      { id: 'cajas', label: 'Venta por cajas', screen: 'store:venta_por_cajas', roles: ['admin'] },
      { id: 'categorias', label: 'Categorías', screen: 'store:categorias', roles: ['admin'] },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    icon: 'marketing',
    tools: [
      { id: 'promociones', label: 'Promociones', screen: 'store:promos_tienda', roles: ['admin'], legacy: 'marketing' },
      { id: 'cupones', label: 'Cupones', screen: 'store:cupones', roles: ['admin'] },
      { id: 'popups', label: 'Anuncios popup', screen: 'store:popup_ads', roles: ['admin'] },
    ],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    icon: 'customers',
    tools: [
      { id: 'directorio', label: 'Clientes', screen: 'customers', roles: ['admin'], legacy: 'clientes' },
    ],
  },
  {
    id: 'fidelizacion',
    label: 'Fidelización',
    icon: 'loyalty',
    tools: [
      { id: 'gold', label: 'Miembro Gold', screen: 'store:recompensas', roles: ['admin'], legacy: 'beneficios' },
      { id: 'facturas', label: 'Puntos por factura', screen: 'goldInvoices', roles: ['admin'] },
      { id: 'descuentos', label: 'Descuentos por cliente', screen: 'store:descuentos', roles: ['admin'] },
      { id: 'regalo', label: 'Regalo de primera compra', screen: 'store:regalias', roles: ['admin'] },
    ],
  },
  {
    id: 'operacion',
    label: 'Operación',
    icon: 'operation',
    tools: [
      { id: 'sucursales', label: 'Sucursales y entrega', screen: 'store:sucursales', roles: ['admin'] },
      { id: 'ruta', label: 'Ruta San Martín', screen: 'store:ruta_san_martin', roles: ['admin'] },
      { id: 'pagos', label: 'Pagos con tarjeta', screen: 'bacPayments', roles: ['admin'] },
    ],
  },
  {
    id: 'reportes',
    label: 'Reportes',
    icon: 'reports',
    tools: [
      { id: 'rendimiento', label: 'Rendimiento e historial', screen: 'reports', roles: ['admin'], legacy: 'reportes' },
    ],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    icon: 'settings',
    tools: [
      { id: 'usuarios', label: 'Usuarios y accesos', screen: 'users', roles: ['admin'], legacy: 'configuracion' },
    ],
  },
]);

export const getManagerGroupsForRole = (role) =>
  MANAGER_GROUPS
    .map((group) => ({ ...group, tools: group.tools.filter((tool) => tool.roles.includes(role)) }))
    .filter((group) => group.tools.length > 0);

export const buildManagerPath = (groupId, toolId) => `/${groupId}${toolId ? `/${toolId}` : ''}`;
export const buildComandaPath = (view = 'pedidos') => COMANDA_PATHS[view] || COMANDA_PATHS.pedidos;

export const getLandingPath = (role) => {
  if (role === INTERNAL_ROLES.OPERATOR) return COMANDA_PATHS.pedidos;
  if (role === INTERNAL_ROLES.BRANCH_ADMIN) return buildManagerPath('sucursal', 'tienda');
  return buildManagerPath('inicio', 'resumen');
};

const cleanPath = (pathname = '/') =>
  String(pathname || '/')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .toLowerCase() || '/';

/*
 * Resolves a pathname for a role. Returns the screen to show and, when the
 * address is not the canonical one (/, unknown or not allowed), `redirect`
 * with the address to replace it with.
 */
export const resolveInternalRoute = (pathname = '/', role = '') => {
  const path = cleanPath(pathname);
  // The address as typed; anything that differs from the canonical one
  // (trailing slash, capitals) is replaced.
  const typed = String(pathname || '/').split(/[?#]/)[0] || '/';
  const segments = path.split('/').filter(Boolean);
  const landing = getLandingPath(role);

  if (segments[0] === 'comanda') {
    const view = segments[1] || 'pedidos';
    if (!COMANDA_ROLES.includes(role)) {
      return { app: 'none', redirect: null };
    }
    if (!COMANDA_VIEWS.includes(view) || segments.length > 2) {
      return { app: 'comanda', view: 'pedidos', redirect: COMANDA_PATHS.pedidos };
    }
    const canonical = COMANDA_PATHS[view];
    return { app: 'comanda', view, redirect: canonical === typed ? null : canonical };
  }

  if (!MANAGER_ROLES.includes(role)) {
    return COMANDA_ROLES.includes(role)
      ? { app: 'comanda', view: 'pedidos', redirect: landing }
      : { app: 'none', redirect: null };
  }

  const groups = getManagerGroupsForRole(role);
  const group = groups.find((item) => item.id === segments[0]);
  if (!group) {
    const target = resolveInternalRoute(landing, role);
    return { ...target, redirect: landing };
  }
  const tool = group.tools.find((item) => item.id === segments[1]) || group.tools[0];
  const canonical = buildManagerPath(group.id, tool.id);
  return {
    app: 'manager',
    groupId: group.id,
    toolId: tool.id,
    screen: tool.screen,
    redirect: canonical === typed ? null : canonical,
  };
};

/*
 * AdminTV kept the last view in sessionStorage (sanmartin_admin_active_view)
 * and in the old in-app navigation. Translate those ids to the new addresses.
 */
export const LEGACY_VIEW_PATHS = Object.freeze({
  home: buildManagerPath('inicio', 'resumen'),
  lista: COMANDA_PATHS.pedidos,
  cocina: COMANDA_PATHS.cocina,
  ingreso: COMANDA_PATHS.nuevo,
  catalogo: buildManagerPath('catalogo', 'productos'),
  clientes: buildManagerPath('clientes', 'directorio'),
  marketing: buildManagerPath('marketing', 'promociones'),
  beneficios: buildManagerPath('fidelizacion', 'gold'),
  reportes: buildManagerPath('reportes', 'rendimiento'),
  configuracion: buildManagerPath('configuracion', 'usuarios'),
});

export const getLegacyViewPath = (view = '', role = '') => {
  const id = String(view || '').trim();
  if (id === 'tienda_virtual') {
    return role === INTERNAL_ROLES.BRANCH_ADMIN
      ? buildManagerPath('sucursal', 'tienda')
      : buildManagerPath('inicio', 'tienda');
  }
  if (id === 'home' && role === INTERNAL_ROLES.OPERATOR) return COMANDA_PATHS.pedidos;
  return LEGACY_VIEW_PATHS[id] || '';
};

/* Store sections linked from the storefront summary (StorefrontAdminOverview). */
const STORE_SECTION_PATHS = Object.freeze({
  resumen: buildManagerPath('inicio', 'tienda'),
  catalogo: buildManagerPath('catalogo', 'productos'),
  venta_por_cajas: buildManagerPath('catalogo', 'cajas'),
  categorias: buildManagerPath('catalogo', 'categorias'),
  promos_tienda: buildManagerPath('marketing', 'promociones'),
  cupones: buildManagerPath('marketing', 'cupones'),
  popup_ads: buildManagerPath('marketing', 'popups'),
  recompensas: buildManagerPath('fidelizacion', 'gold'),
  descuentos: buildManagerPath('fidelizacion', 'descuentos'),
  regalias: buildManagerPath('fidelizacion', 'regalo'),
  sucursales: buildManagerPath('operacion', 'sucursales'),
  entrega: buildManagerPath('operacion', 'sucursales'),
  ruta_san_martin: buildManagerPath('operacion', 'ruta'),
});

export const getStoreSectionPath = (section = '') => STORE_SECTION_PATHS[String(section || '')] || '';
