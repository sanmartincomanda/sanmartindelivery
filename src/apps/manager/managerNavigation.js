/*
 * Delivery Manager navigation map.
 *
 * `source` records which existing screen provides each tool today, so the
 * reorganization moves features instead of rewriting them:
 *   CV:<section>  -> ConfiguracionView store/users section id
 *   component     -> existing component rendered directly
 * `today` is where staff find the same tool in the current AdminTV.
 *
 * `roles` lists who can open the tool. The rules in Firebase and the Netlify
 * functions remain the real authorization; hiding a tool is not a permission.
 */

export const MANAGER_GROUPS = [
  {
    id: 'inicio',
    label: 'Inicio',
    icon: 'home',
    roles: ['admin', 'branch_admin'],
    tools: [{ id: 'resumen', today: 'Inicio (resumen operativo) y Tienda Virtual › Resumen', label: 'Resumen', source: 'new: MerchantAdminHome + StorefrontAdminOverview data', roles: ['admin', 'branch_admin'] }],
  },
  {
    id: 'catalogo',
    label: 'Catálogo',
    icon: 'catalog',
    roles: ['admin', 'branch_admin'],
    tools: [
      { id: 'productos', today: 'Catálogo › Artículos; sucursal: Tienda Virtual de su sucursal', label: 'Productos', source: 'CV:catalogo (admin) | BranchStoreAdminView (branch_admin)', roles: ['admin', 'branch_admin'] },
      { id: 'categorias', today: 'Catálogo › Categorías y Tienda Virtual › Presentación de categorías', label: 'Categorías', source: 'CV:categorias', roles: ['admin'] },
      { id: 'cajas', today: 'Catálogo › Venta por cajas y Tienda Virtual › Venta por cajas', label: 'Venta por cajas', source: 'StoreBoxSalesAdminSection', roles: ['admin'] },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    icon: 'marketing',
    roles: ['admin'],
    tools: [
      { id: 'promociones', today: 'Marketing › Promociones (tipo descuento)', label: 'Promociones', source: 'CV:promos_tienda (type discount)', roles: ['admin'] },
      { id: 'colecciones', today: 'Marketing › Promociones (tipo selección sin descuento)', label: 'Colecciones destacadas', source: 'CV:promos_tienda (type collection)', roles: ['admin'] },
      { id: 'cupones', today: 'Marketing › Cupones', label: 'Cupones', source: 'CV:cupones', roles: ['admin'] },
      { id: 'popups', today: 'Marketing › Anuncios popup', label: 'Anuncios popup', source: 'CV:popup_ads', roles: ['admin'] },
    ],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    icon: 'customers',
    roles: ['admin'],
    tools: [
      { id: 'tienda', today: 'Clientes › Clientes Tienda Virtual', label: 'Clientes de tienda virtual', source: 'StoreCustomersAdminSection', roles: ['admin'] },
      { id: 'manuales', today: 'Clientes › Clientes Manuales', label: 'Clientes manuales', source: 'BaseDatosView (ClientesManager)', roles: ['admin'] },
    ],
  },
  {
    id: 'fidelizacion',
    label: 'Fidelización',
    icon: 'loyalty',
    roles: ['admin'],
    tools: [
      { id: 'gold', today: 'Beneficios › Recompensas', label: 'Miembro Gold', source: 'StoreRewardsAdminSection', roles: ['admin'] },
      { id: 'descuentos', today: 'Beneficios › Descuentos', label: 'Descuentos por cliente', source: 'StoreCustomerDiscountsAdminSection', roles: ['admin'] },
      { id: 'regalo', today: 'Marketing › Regalías', label: 'Regalo de primera compra', source: 'FirstOrderRewardAdminSection', roles: ['admin'] },
    ],
  },
  {
    id: 'operacion',
    label: 'Operación',
    icon: 'operation',
    roles: ['admin', 'branch_admin'],
    tools: [
      { id: 'sucursales', today: 'Tienda Virtual › Sucursales y entrega', label: 'Sucursales', source: 'StoreBranchesAdminSection (datos, contacto, visibilidad)', roles: ['admin'] },
      { id: 'horarios', today: 'Tienda Virtual › Sucursales y entrega; sucursal: Tienda Virtual', label: 'Horarios y entrega', source: 'StoreBranchesAdminSection (horario, tarifas, IVA) | BranchStoreAdminView (horario)', roles: ['admin', 'branch_admin'] },
      { id: 'coberturas', today: 'Tienda Virtual › Sucursales y entrega', label: 'Coberturas', source: 'StoreBranchesAdminSection (radios de cobertura)', roles: ['admin'] },
      { id: 'ruta', today: 'Tienda Virtual › Ruta San Martín', label: 'Ruta San Martín', source: 'RouteSanMartinAdminSection', roles: ['admin'] },
      { id: 'repartidores', today: 'Configuración › Entregadores', label: 'Repartidores', source: 'CV users:entregadores (DriversManager)', roles: ['admin'] },
    ],
  },
  {
    id: 'reportes',
    label: 'Reportes',
    icon: 'reports',
    roles: ['admin'],
    tools: [
      { id: 'rendimiento', today: 'Reportes › Rendimiento', label: 'Rendimiento', source: 'CrmView (Rendimiento)', roles: ['admin'] },
      { id: 'historial', today: 'Reportes › Historial y trazabilidad', label: 'Historial y trazabilidad', source: 'OrderHistoryReport', roles: ['admin'] },
    ],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    icon: 'settings',
    roles: ['admin'],
    tools: [
      { id: 'preparadores', today: 'Configuración › Preparadores', label: 'Preparadores', source: 'KitchenStaffAdminSection', roles: ['admin'] },
      { id: 'cocina', today: 'Configuración › Acceso Cocina', label: 'Acceso de Cocina', source: 'CV users:cocina', roles: ['admin'] },
      { id: 'administrativo', today: 'Configuración › Administrativo', label: 'Cuenta y permisos', source: 'CV users:administrativo (informativo)', roles: ['admin'] },
    ],
  },
];

export const getGroupsForRole = (role) =>
  MANAGER_GROUPS
    .filter((group) => group.roles.includes(role))
    .map((group) => ({ ...group, tools: group.tools.filter((tool) => tool.roles.includes(role)) }))
    .filter((group) => group.tools.length > 0);

export const buildManagerPath = (groupId, toolId) => `/${groupId}${toolId ? `/${toolId}` : ''}`;

export const parseManagerPath = (pathname = '/', groups = MANAGER_GROUPS) => {
  const [groupId = '', toolId = ''] = String(pathname || '/').replace(/^\/+|\/+$/g, '').split('/');
  const group = groups.find((item) => item.id === groupId) || groups[0];
  const tool = group?.tools.find((item) => item.id === toolId) || group?.tools[0];
  return { group, tool };
};
