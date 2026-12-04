import React, { useState } from 'react';
import ComandaShell from '../comanda/ComandaShell.jsx';
import OrdersWorkspace, { OrdersFilters, useOrderFilters } from '../comanda/OrdersWorkspace.jsx';
import ManagerShell from '../manager/ManagerShell.jsx';
import HomeScreen from '../manager/screens/HomeScreen.jsx';
import ProductsScreen from '../manager/screens/ProductsScreen.jsx';
import ProductEditor from '../manager/screens/ProductEditor.jsx';
import { MANAGER_GROUPS } from '../manager/managerNavigation.js';
import { Select } from '../shared/ui.jsx';
import MapScreen from './MapScreen.jsx';
import { PREVIEW_BRANCH, PREVIEW_HOME, PREVIEW_ORDERS, PREVIEW_PRODUCTS } from './fixtures.js';

/*
 * Design preview with SIMULATED data. It imports no Firebase or SICAR code,
 * so it cannot read or write production data. Not part of the production
 * build (served only by the Vite dev server at /preview.html).
 *
 *   ?screen=mapa | comanda | comanda-ruta | inicio | catalogo | editar
 */

const params = new URLSearchParams(window.location.search);
const SCREEN = params.get('screen') || 'mapa';

function PreviewNotice() {
  return (
    <div
      role="note"
      style={{
        position: 'fixed',
        left: '50%',
        top: window.innerWidth <= 760 ? 'auto' : 16,
        bottom: window.innerWidth <= 760 ? 64 : 'auto',
        zIndex: 200,
        transform: 'translateX(-50%)',
        padding: '4px 10px',
        borderRadius: 999,
        background: '#fff7d6',
        border: '1px solid #e6cf7a',
        color: '#5c4700',
        font: '600 11px/1.4 system-ui, sans-serif',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      Vista previa con datos simulados
    </div>
  );
}

function ComandaPreview({ service }) {
  const [selectedKey, setSelectedKey] = useState(service === 'route' ? null : 'o1');
  const [routeSelection, setRouteSelection] = useState([]);
  const filters = useOrderFilters(PREVIEW_ORDERS, { initialService: service });
  const pending = PREVIEW_ORDERS.filter((order) => order.status === 'Pendiente').length;
  const isPhone = window.innerWidth <= 760;

  return (
    <ComandaShell
      branchName={PREVIEW_BRANCH.shortName}
      pendingCount={pending}
      filters={
        <OrdersFilters
          service={filters.service}
          onServiceChange={filters.setService}
          filter={filters.filter}
          onFilterChange={filters.setFilter}
          query={filters.query}
          onQueryChange={filters.setQuery}
          counts={filters.counts}
        />
      }
    >
      <OrdersWorkspace
        orders={PREVIEW_ORDERS}
        selectedKey={isPhone && params.get('detail') !== '1' ? null : selectedKey}
        onSelect={setSelectedKey}
        onAction={() => {}}
        filters={filters}
        routeSelection={routeSelection}
        onToggleRoute={(key) =>
          setRouteSelection((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))
        }
        onDispatchRoute={() => {}}
      />
    </ComandaShell>
  );
}

function ManagerPreview({ screen }) {
  const groupId = screen === 'inicio' ? 'inicio' : 'catalogo';
  const toolId = screen === 'inicio' ? 'resumen' : 'productos';
  const [editing, setEditing] = useState(screen === 'editar' ? PREVIEW_PRODUCTS[0] : null);
  const [scope, setScope] = useState('all');

  return (
    <ManagerShell
      groups={MANAGER_GROUPS}
      activeGroupId={groupId}
      activeToolId={toolId}
      username="admin"
      role="admin"
      scopeControl={
        <Select
          label="Sucursal"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: 'Todas las sucursales' },
            { value: 'granada', label: 'Granada' },
            { value: 'masaya', label: 'Masaya' },
            { value: 'nindiri', label: 'Nindirí' },
          ]}
        />
      }
    >
      {screen === 'inicio' ? (
        <HomeScreen data={PREVIEW_HOME} />
      ) : (
        <ProductsScreen products={PREVIEW_PRODUCTS} onEdit={setEditing} onCreate={() => {}} />
      )}
      {editing && <ProductEditor product={editing} onClose={() => setEditing(null)} onSave={() => setEditing(null)} />}
    </ManagerShell>
  );
}

export default function PreviewApp() {
  let content;
  if (SCREEN === 'comanda') content = <ComandaPreview service="delivery" />;
  else if (SCREEN === 'comanda-ruta') content = <ComandaPreview service="route" />;
  else if (['inicio', 'catalogo', 'editar'].includes(SCREEN)) content = <ManagerPreview screen={SCREEN} />;
  else content = <MapScreen />;

  return (
    <>
      {content}
      {SCREEN !== 'mapa' && <PreviewNotice />}
    </>
  );
}
