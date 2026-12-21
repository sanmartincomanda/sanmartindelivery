// Routes of Comanda and Delivery Manager (src/apps/internalRoutes.js).
// Pure checks: no Firebase, no network.
import assert from 'node:assert/strict';
import {
  buildComandaPath,
  getLandingPath,
  getLegacyViewPath,
  getManagerGroupsForRole,
  getStoreSectionPath,
  MANAGER_GROUPS,
  resolveInternalRoute,
} from '../src/apps/internalRoutes.js';

let checks = 0;
const check = (fn) => {
  fn();
  checks += 1;
};

// Landing page per role.
check(() => assert.equal(getLandingPath('admin'), '/inicio/resumen'));
check(() => assert.equal(getLandingPath('branch_admin'), '/sucursal/tienda'));
check(() => assert.equal(getLandingPath('operator'), '/comanda'));

// "/" redirects to the landing page and already resolves to its screen.
for (const role of ['admin', 'branch_admin', 'operator']) {
  check(() => {
    const route = resolveInternalRoute('/', role);
    assert.equal(route.redirect, getLandingPath(role));
    assert.equal(resolveInternalRoute(route.redirect, role).redirect, null);
  });
}

// Comanda: every internal role, the three views, canonical addresses.
for (const role of ['admin', 'branch_admin', 'operator']) {
  for (const view of ['pedidos', 'cocina', 'nuevo']) {
    check(() => {
      const route = resolveInternalRoute(buildComandaPath(view), role);
      assert.deepEqual(route, { app: 'comanda', view, redirect: null });
    });
  }
}
check(() => assert.equal(resolveInternalRoute('/comanda/', 'operator').redirect, '/comanda'));
check(() => assert.equal(resolveInternalRoute('/COMANDA/Cocina', 'operator').redirect, '/comanda/cocina'));
check(() => assert.equal(resolveInternalRoute('/comanda/otra', 'admin').redirect, '/comanda'));
check(() => assert.equal(resolveInternalRoute('/comanda', 'client').app, 'none'));
check(() => assert.equal(resolveInternalRoute('/comanda', 'kitchen').app, 'none'));
check(() => assert.equal(resolveInternalRoute('/comanda', '').app, 'none'));

// Operators never open Delivery Manager: any other address goes to Comanda.
for (const path of ['/inicio/resumen', '/catalogo/productos', '/configuracion/usuarios', '/sucursal/tienda']) {
  check(() => {
    const route = resolveInternalRoute(path, 'operator');
    assert.equal(route.app, 'comanda');
    assert.equal(route.redirect, '/comanda');
  });
}

// Role visibility is the same as AdminTV.
const toolIds = (role) => getManagerGroupsForRole(role).flatMap((group) => group.tools.map((tool) => `${group.id}/${tool.id}`));
check(() => assert.deepEqual(toolIds('branch_admin'), ['inicio/resumen', 'sucursal/tienda']));
check(() => assert.ok(!toolIds('admin').includes('sucursal/tienda')));
check(() => assert.equal(getManagerGroupsForRole('operator').length, 0));
check(() => assert.equal(getManagerGroupsForRole('kitchen').length, 0));
check(() => {
  // Pedidos and Cocina are not duplicated in Delivery Manager.
  const screens = MANAGER_GROUPS.flatMap((group) => group.tools.map((tool) => tool.screen));
  assert.ok(!screens.some((screen) => /lista|cocina|pedidos|kitchen|orders/.test(screen)));
});
check(() => {
  // Every AdminTV view of the administrator still has a place.
  const legacy = new Set(MANAGER_GROUPS.flatMap((group) => group.tools.map((tool) => tool.legacy)).filter(Boolean));
  for (const view of ['home', 'catalogo', 'clientes', 'tienda_virtual', 'marketing', 'beneficios', 'reportes', 'configuracion']) {
    assert.ok(legacy.has(view), view);
  }
});

// No address collides with static folders, store branches or legal pages.
check(() => {
  const reserved = new Set(['tienda', 'crm', 'assets', 'granada', 'nindiri', 'masaya', 'privacidad', 'eliminar-cuenta', 'release.json', '.netlify']);
  for (const group of MANAGER_GROUPS) assert.ok(!reserved.has(group.id), group.id);
  assert.ok(!reserved.has('comanda'));
});

// Each admin tool resolves to itself; a branch admin cannot open admin tools.
for (const group of getManagerGroupsForRole('admin')) {
  for (const tool of group.tools) {
    check(() => {
      const route = resolveInternalRoute(`/${group.id}/${tool.id}`, 'admin');
      assert.equal(route.app, 'manager');
      assert.equal(route.redirect, null);
      assert.equal(route.screen, tool.screen);
    });
    check(() => {
      const route = resolveInternalRoute(`/${group.id}/${tool.id}`, 'branch_admin');
      if (group.id === 'inicio' && tool.id === 'resumen') {
        assert.equal(route.redirect, null);
      } else {
        assert.notEqual(route.screen, tool.screen === 'home' ? 'x' : tool.screen);
        assert.ok(route.redirect, `${group.id}/${tool.id} must redirect for branch_admin`);
      }
    });
  }
}
// Puntos por factura (Miembro Gold with SICAR invoices): admin only.
check(() => {
  const route = resolveInternalRoute('/fidelizacion/facturas', 'admin');
  assert.deepEqual(
    { app: route.app, screen: route.screen, redirect: route.redirect },
    { app: 'manager', screen: 'goldInvoices', redirect: null }
  );
});
check(() => assert.equal(resolveInternalRoute('/fidelizacion/facturas', 'branch_admin').redirect, '/sucursal/tienda'));
check(() => assert.equal(resolveInternalRoute('/fidelizacion/facturas', 'operator').redirect, '/comanda'));
check(() => assert.equal(resolveInternalRoute('/fidelizacion/facturas', 'gold_display').app, 'none'));
check(() => assert.equal(resolveInternalRoute('/fidelizacion/facturas', 'client').app, 'none'));
check(() => assert.ok(!toolIds('branch_admin').includes('fidelizacion/facturas')));
check(() => assert.equal(resolveInternalRoute('/Fidelizacion/Facturas/', 'admin').redirect, '/fidelizacion/facturas'));
// Pagos con tarjeta (BAC switch, margin, test accounts): admin only.
check(() => {
  const route = resolveInternalRoute('/operacion/pagos', 'admin');
  assert.deepEqual(
    { app: route.app, screen: route.screen, redirect: route.redirect },
    { app: 'manager', screen: 'bacPayments', redirect: null }
  );
});
check(() => assert.equal(resolveInternalRoute('/operacion/pagos', 'branch_admin').redirect, '/sucursal/tienda'));
check(() => assert.equal(resolveInternalRoute('/operacion/pagos', 'operator').redirect, '/comanda'));
check(() => assert.equal(resolveInternalRoute('/operacion/pagos', 'kitchen').app === 'manager', false));
check(() => assert.equal(resolveInternalRoute('/operacion/pagos', 'client').app, 'none'));
check(() => assert.ok(!toolIds('branch_admin').includes('operacion/pagos')));
check(() => assert.ok(toolIds('admin').includes('operacion/pagos')));
check(() => assert.equal(resolveInternalRoute('/catalogo', 'admin').redirect, '/catalogo/productos'));
check(() => assert.equal(resolveInternalRoute('/catalogo/nada', 'admin').redirect, '/catalogo/productos'));
check(() => assert.equal(resolveInternalRoute('/desconocido', 'admin').redirect, '/inicio/resumen'));
check(() => assert.equal(resolveInternalRoute('/granada', 'admin').redirect, '/inicio/resumen'));

// The view saved by AdminTV opens the same screen at its new address.
const legacyExpectations = {
  admin: {
    home: '/inicio/resumen', lista: '/comanda', cocina: '/comanda/cocina', ingreso: '/comanda/nuevo',
    catalogo: '/catalogo/productos', clientes: '/clientes/directorio', tienda_virtual: '/inicio/tienda',
    marketing: '/marketing/promociones', beneficios: '/fidelizacion/gold', reportes: '/reportes/rendimiento',
    configuracion: '/configuracion/usuarios',
  },
  branch_admin: { home: '/inicio/resumen', lista: '/comanda', cocina: '/comanda/cocina', tienda_virtual: '/sucursal/tienda' },
  operator: { home: '/comanda', lista: '/comanda', cocina: '/comanda/cocina', ingreso: '/comanda/nuevo' },
};
for (const [role, views] of Object.entries(legacyExpectations)) {
  for (const [view, path] of Object.entries(views)) {
    check(() => {
      assert.equal(getLegacyViewPath(view, role), path, `${role}:${view}`);
      assert.equal(resolveInternalRoute(path, role).redirect, null, `${role}:${view} -> ${path}`);
    });
  }
}
check(() => assert.equal(getLegacyViewPath('', 'admin'), ''));
check(() => assert.equal(getLegacyViewPath('martin', 'admin'), ''));

// Shortcuts inside the storefront summary keep the address in sync.
for (const section of ['resumen', 'catalogo', 'venta_por_cajas', 'categorias', 'promos_tienda', 'cupones', 'popup_ads', 'recompensas', 'descuentos', 'regalias', 'sucursales', 'entrega', 'ruta_san_martin']) {
  check(() => {
    const path = getStoreSectionPath(section);
    const route = resolveInternalRoute(path, 'admin');
    assert.equal(route.redirect, null, section);
    assert.equal(route.screen, `store:${section === 'entrega' ? 'sucursales' : section}`);
  });
}

// Puntos Gold, the cashier app, opens only on admintv /caja/ (and local hosts).
{
  const { CAJA_PATH, CAJA_ROLE, isCajaLocation, isCajaPath } = await import('../src/apps/internalRoutes.js');
  const { canonicalCajaPath } = await import('../src/apps/caja/cajaRoute.js');
  check(() => assert.equal(CAJA_PATH, '/caja/'));
  check(() => assert.equal(CAJA_ROLE, 'gold_display'));
  for (const path of ['/caja', '/caja/', '/CAJA', '/caja/algo']) {
    check(() => assert.equal(isCajaPath(path), true, path));
    check(() => assert.equal(isCajaLocation({ hostname: 'admintv.sanmartinsr.com', pathname: path }), true, path));
    check(() => assert.equal(isCajaLocation({ hostname: 'localhost', pathname: path }), true, path));
  }
  for (const path of ['/', '/cajas', '/catalogo/cajas', '/comanda', '/inicio/resumen', '/cajachica']) {
    check(() => assert.equal(isCajaLocation({ hostname: 'admintv.sanmartinsr.com', pathname: path }), false, path));
  }
  for (const hostname of ['tienda.sanmartinsr.com', 'cocina.sanmartinsr.com', 'driver.sanmartinsr.com', 'crm.sanmartinsr.com', 'sanmartinsr.com']) {
    check(() => assert.equal(isCajaLocation({ hostname, pathname: '/caja/' }), false, hostname));
  }
  check(() => assert.equal(canonicalCajaPath('/caja'), '/caja/'));
  check(() => assert.equal(canonicalCajaPath('/caja/'), '/caja/'));
  // The existing landings and routes do not change.
  check(() => assert.equal(getLandingPath('admin'), '/inicio/resumen'));
  check(() => assert.equal(resolveInternalRoute('/catalogo/cajas', 'admin').screen, 'store:venta_por_cajas'));
}

console.log(`Internal routes: ${checks} checks passed (Comanda, Delivery Manager, roles, AdminTV links, Puntos Gold).`);
