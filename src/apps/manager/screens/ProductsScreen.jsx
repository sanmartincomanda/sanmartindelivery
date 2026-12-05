import React, { useMemo, useState } from 'react';
import { Button, Icon, RowMenu, SearchField, Select, formatCordobas } from '../../shared/ui.jsx';

const BRANCHES = [
  { id: 'granada', short: 'GR' },
  { id: 'masaya', short: 'MY' },
  { id: 'nindiri', short: 'NI' },
];

/*
 * Delivery Manager · Catálogo · Productos (presentational).
 * Nindirí uses Granada's price (existing business rule), so prices are shown
 * as "Granada y Nindirí" and "Masaya"; availability stays per branch.
 */
export default function ProductsScreen({ products, onEdit, onCreate, onSicarAction, query: initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState('all');
  const [state, setState] = useState('all');

  const categories = useMemo(
    () => ['all', ...Array.from(new Set(products.map((product) => product.category)))],
    [products]
  );

  const visible = products.filter((product) => {
    const text = query.trim().toLowerCase();
    if (text && !`${product.name} ${product.code}`.toLowerCase().includes(text)) return false;
    if (category !== 'all' && product.category !== category) return false;
    const activeSomewhere = Object.values(product.active).some(Boolean);
    if (state === 'active' && !activeSomewhere) return false;
    if (state === 'inactive' && activeSomewhere) return false;
    if (state === 'no-photo' && product.image) return false;
    return true;
  });

  return (
    <div className="sm-page">
      <div className="sm-page-head">
        <div className="sm-toolbar" style={{ flex: 1 }}>
          <SearchField label="Buscar producto" value={query} onChange={setQuery} placeholder="Nombre o código" />
          <Select
            label="Categoría"
            value={category}
            onChange={setCategory}
            options={categories.map((item) => ({ value: item, label: item === 'all' ? 'Todas las categorías' : item }))}
          />
          <Select
            label="Estado"
            value={state}
            onChange={setState}
            options={[
              { value: 'all', label: 'Todos los estados' },
              { value: 'active', label: 'Disponibles' },
              { value: 'inactive', label: 'No disponibles' },
              { value: 'no-photo', label: 'Sin foto' },
            ]}
          />
        </div>
        <div className="sm-toolbar">
          <RowMenu
            buttonLabel="SICAR"
            buttonIcon="sync"
            items={[
              { label: 'Actualizar precios desde SICAR', icon: 'sync', onSelect: () => onSicarAction?.('prices') },
              { label: 'Agregar vendidos en 30 días', icon: 'plus', onSelect: () => onSicarAction?.('sold-30d') },
            ]}
          />
          <Button variant="primary" icon="plus" onClick={onCreate}>Nuevo producto</Button>
        </div>
      </div>

      <section className="sm-panel" aria-label="Productos">
        <div className="sm-table-wrap">
          <table className="sm-table">
            <thead>
              <tr>
                <th>Producto</th>
                <th className="dm-hide-phone">Categoría</th>
                <th className="is-num">Granada y Nindirí</th>
                <th className="is-num dm-hide-phone">Masaya</th>
                <th className="dm-hide-phone">Disponible en</th>
                <th className="dm-hide-phone">SICAR</th>
                <th className="is-actions"><span className="sm-visually-hidden">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((product) => (
                <tr key={product.code}>
                  <td>
                    <span className="dm-product">
                      <span className={`dm-thumb${product.image ? '' : ' is-missing'}`} aria-hidden="true">
                        <Icon name="image" size={18} />
                      </span>
                      <span>
                        <strong>{product.name}</strong>
                        <small>{product.code} · por {product.unit}</small>
                      </span>
                    </span>
                  </td>
                  <td className="dm-hide-phone">
                    {product.category}
                    <div className="dm-note">{product.subcategory}</div>
                  </td>
                  <td className="is-num">{formatCordobas(product.prices.granada)}</td>
                  <td className="is-num dm-hide-phone">{formatCordobas(product.prices.masaya)}</td>
                  <td className="dm-hide-phone">
                    <span className="dm-branch-dots">
                      {BRANCHES.map((branch) => (
                        <span
                          key={branch.id}
                          className={product.active[branch.id] ? '' : 'is-off'}
                          title={`${branch.short}: ${product.active[branch.id] ? 'disponible' : 'no disponible'}`}
                        >
                          {branch.short}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="dm-hide-phone">
                    <span className={`dm-sync${product.protectedFields.length ? ' is-manual' : ''}`}>
                      {product.protectedFields.length ? `${product.protectedFields.join(', ')} manual` : product.sicar}
                    </span>
                  </td>
                  <td className="is-actions">
                    <Button variant="ghost" onClick={() => onEdit?.(product)}>Editar</Button>
                    <RowMenu
                      label={`Más acciones para ${product.name}`}
                      items={[
                        { label: 'Ver en la tienda', icon: 'external' },
                        { label: 'Copiar código', icon: 'catalog' },
                        'divider',
                        { label: 'Desactivar en todas las sucursales', icon: 'close', danger: true },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="dm-list-foot">
          <span>{visible.length} de {products.length} productos</span>
          <span>Orden: más vendidos en 90 días</span>
        </div>
      </section>
    </div>
  );
}
