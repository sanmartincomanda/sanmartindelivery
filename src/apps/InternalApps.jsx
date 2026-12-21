import React, { lazy, Suspense } from 'react';
import ComandaShell from './comanda/ComandaShell.jsx';
import ManagerShell from './manager/ManagerShell.jsx';
import LegacyFrame, { ScreenBoundary, ScreenLoading } from './shared/LegacyFrame.jsx';
import { buildComandaPath, getLegacyViewPath, getStoreSectionPath } from './internalRoutes.js';

/*
 * Comanda and Delivery Manager on real data. Every screen is the existing
 * AdminTV component, mounted in its new place with the same props, data and
 * role checks it had in App.jsx. Each one loads on demand, so the kitchen
 * tablet no longer downloads catalog, marketing or reports.
 */
const ListaPedidos = lazy(() => import('../components/ListaPedidos'));
const KitchenView = lazy(() => import('../components/KitchenView'));
const OrderForm = lazy(() => import('../components/OrderForm'));
const WhaticketClientLinkPanel = lazy(() => import('../components/WhaticketClientLinkPanel'));
const MerchantAdminHome = lazy(() => import('../components/admin/MerchantAdminHome'));
const ConfiguracionView = lazy(() => import('../components/ConfiguracionView'));
const TiendaVirtualAdminView = lazy(() => import('../components/TiendaVirtualAdminView'));
const BaseDatosView = lazy(() => import('../components/BaseDatosView'));
const CrmView = lazy(() => import('../components/CrmView'));
// New screen built on the shared theme (not an AdminTV screen): no legacy frame.
const GoldInvoicesScreen = lazy(() => import('./manager/gold/GoldInvoicesScreen.jsx'));
const BacPaymentsScreen = lazy(() => import('./manager/bac/BacPaymentsScreen.jsx'));

const COMANDA_MODULES = { pedidos: 'lista', cocina: 'cocina', nuevo: 'ingreso' };

export function ComandaApp({
  mode = 'staff',
  view = 'pedidos',
  isAdmin = false,
  isOperator = false,
  branchName = '',
  pendingCount = 0,
  orders = [],
  carryoverRouteOrders = [],
  clientes = [],
  nextOrderNumber = 1,
  ordersBranchId = null,
  onAddOrder,
  onEnviarPedido,
  onNavigate,
  onOpenManager,
  onLogout,
}) {
  const isKitchenMode = mode === 'kitchen';
  const activeView = isKitchenMode ? 'cocina' : view;

  let content = null;
  if (activeView === 'cocina') {
    content = (
      <KitchenView
        orders={orders}
        carryoverRouteOrders={carryoverRouteOrders}
        {...(isKitchenMode ? {} : { allowRuta: isAdmin })}
      />
    );
  } else if (activeView === 'nuevo') {
    content = (
      <>
        {(isAdmin || isOperator) && (
          <WhaticketClientLinkPanel clientes={clientes} branchScope={isAdmin ? '' : 'granada'} />
        )}
        <OrderForm
          onAddOrder={onAddOrder}
          clientes={clientes}
          allowClientDirectory={isAdmin || isOperator}
          nextOrderNumber={nextOrderNumber}
          branchId={ordersBranchId || 'granada'}
        />
      </>
    );
  } else {
    content = (
      <ListaPedidos pedidos={[...orders, ...carryoverRouteOrders]} onEnviarPedido={onEnviarPedido} isAdmin={isAdmin} />
    );
  }

  return (
    <ComandaShell
      layout="page"
      branchName={isKitchenMode ? 'Cocina' : branchName}
      activeView={activeView}
      views={isKitchenMode ? ['cocina'] : ['pedidos', 'cocina']}
      pendingCount={pendingCount}
      canCreateOrder={!isKitchenMode}
      onNavigate={(next) => onNavigate?.(buildComandaPath(next))}
      onCreateOrder={() => onNavigate?.(buildComandaPath('nuevo'))}
      onOpenManager={isKitchenMode ? undefined : onOpenManager}
      onLogout={isKitchenMode ? undefined : onLogout}
    >
      <LegacyFrame module={COMANDA_MODULES[activeView]} screenKey={activeView}>
        {content}
      </LegacyFrame>
    </ComandaShell>
  );
}

const LEGACY_HOME_ITEMS = {
  admin: ['home', 'lista', 'cocina', 'catalogo', 'clientes', 'tienda_virtual', 'marketing', 'beneficios', 'reportes', 'configuracion'],
  branch_admin: ['home', 'cocina', 'lista', 'tienda_virtual'],
};

export function ManagerApp({
  role = 'admin',
  groups = [],
  groupId,
  toolId,
  screen = 'home',
  username = '',
  branch = null,
  orders = [],
  stats = {},
  clientes = [],
  onNavigatePath,
  onOpenComanda,
  onLogout,
}) {
  const [screenType, storeSection] = String(screen).split(':');
  const navigateLegacyView = (legacyView) => {
    const path = getLegacyViewPath(legacyView, role);
    if (path) onNavigatePath?.(path);
  };

  let content = null;
  if (screenType === 'home') {
    content = (
      <MerchantAdminHome
        branch={branch}
        navItems={(LEGACY_HOME_ITEMS[role] || ['home']).map((id) => ({ id }))}
        onNavigate={navigateLegacyView}
        orders={orders}
        role={role}
        stats={stats}
      />
    );
  } else if (screenType === 'store' && role === 'admin') {
    content = (
      <ConfiguracionView
        key="manager-store"
        mode="store"
        initialSection={storeSection}
        hideNavigation
        onSectionChange={(section) => {
          const path = getStoreSectionPath(section);
          if (path) onNavigatePath?.(path);
        }}
      />
    );
  } else if (screenType === 'branchStore' && branch?.id) {
    content = <TiendaVirtualAdminView branchScope={branch} username={username} />;
  } else if (screenType === 'customers' && role === 'admin') {
    content = <BaseDatosView clientes={clientes} initialSection="clientes" showModuleNav={false} />;
  } else if (screenType === 'reports' && role === 'admin') {
    content = <CrmView />;
  } else if (screenType === 'users' && role === 'admin') {
    content = <ConfiguracionView key="manager-users" mode="users" username={username} />;
  }
  const isGoldInvoices = screenType === 'goldInvoices' && role === 'admin';
  const isBacPayments = screenType === 'bacPayments' && role === 'admin';

  return (
    <ManagerShell
      groups={groups}
      activeGroupId={groupId}
      activeToolId={toolId}
      onNavigate={(nextGroupId, nextToolId) => onNavigatePath?.(`/${nextGroupId}${nextToolId ? `/${nextToolId}` : ''}`)}
      comandaHref={buildComandaPath('pedidos')}
      onOpenComanda={onOpenComanda}
      username={username}
      role={role}
      onLogout={onLogout}
    >
      {isGoldInvoices || isBacPayments ? (
        <ScreenBoundary key={screenType}>
          <Suspense fallback={<ScreenLoading />}>
            {isGoldInvoices ? <GoldInvoicesScreen /> : <BacPaymentsScreen />}
          </Suspense>
        </ScreenBoundary>
      ) : (
        <LegacyFrame module={screenType === 'store' ? 'store' : screenType} screenKey={screenType}>
          {content}
        </LegacyFrame>
      )}
    </ManagerShell>
  );
}
