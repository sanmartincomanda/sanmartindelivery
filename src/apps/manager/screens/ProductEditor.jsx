import React, { useState } from 'react';
import { Button, Disclosure, Field, Icon, Sheet, Switch, formatCordobas } from '../../shared/ui.jsx';

/*
 * Product editor (presentational). Essentials first; per-branch prices,
 * quantity rules, description and SICAR protection are collapsed.
 * Field names map to the existing storeCatalog product shape
 * (name, price, unit, category, subcategory, minQuantity, quantityStep,
 * branchSettings, sync.overrides) so no data model change is needed.
 */
export default function ProductEditor({ product, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    name: product.name,
    category: product.category,
    subcategory: product.subcategory,
    unit: product.unit,
    price: product.prices.granada,
    masayaPrice: product.prices.masaya,
    active: product.active,
    minQuantity: product.unit === 'lb' ? 0.5 : 1,
    quantityStep: product.unit === 'lb' ? 0.5 : 1,
    description: '',
    protect: {
      name: product.protectedFields.includes('Nombre'),
      price: product.protectedFields.includes('Precio'),
      image: product.protectedFields.includes('Foto'),
    },
  }));

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const activeCount = Object.values(form.active).filter(Boolean).length;
  const protectedCount = Object.values(form.protect).filter(Boolean).length;

  return (
    <Sheet
      title={product.name}
      onClose={onClose}
      onSave={() => onSave?.(form)}
      destructive={<Button variant="danger">Desactivar producto</Button>}
    >
      <div className="sm-form">
        <div className="dm-photo">
          <span className={`dm-thumb${product.image ? '' : ' is-missing'}`} aria-hidden="true">
            <Icon name="image" size={24} />
          </span>
          <div style={{ display: 'grid', gap: 6 }}>
            <Button icon="image">{product.image ? 'Cambiar foto' : 'Agregar foto'}</Button>
            <span className="dm-note">Se recorta en formato cuadrado.</span>
          </div>
        </div>

        <div className="sm-form-grid">
          <Field label="Nombre en la tienda" wide>
            <input className="sm-input" value={form.name} onChange={(event) => update({ name: event.target.value })} />
          </Field>
          <Field label="Código SICAR" hint="Lo asigna SICAR; no se edita aquí.">
            <input className="sm-input" value={product.code} readOnly />
          </Field>
          <Field label="Unidad de venta">
            <select className="sm-select" value={form.unit} onChange={(event) => update({ unit: event.target.value })}>
              <option value="lb">Libra (lb)</option>
              <option value="unidad">Unidad</option>
              <option value="caja">Caja</option>
            </select>
          </Field>
          <Field label="Categoría">
            <select className="sm-select" value={form.category} onChange={(event) => update({ category: event.target.value })}>
              {['Res', 'Cerdo', 'Pollo', 'Embutidos', 'Mariscos'].map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <Field label="Subcategoría">
            <select className="sm-select" value={form.subcategory} onChange={(event) => update({ subcategory: event.target.value })}>
              <option>{form.subcategory}</option>
            </select>
          </Field>
          <Field label="Precio Granada y Nindirí" hint="Nindirí usa el precio de Granada.">
            <span className="sm-input-affix">
              <b>C$</b>
              <input className="sm-input" inputMode="decimal" value={form.price} onChange={(event) => update({ price: event.target.value })} />
            </span>
          </Field>
          <Field label="Precio Masaya">
            <span className="sm-input-affix">
              <b>C$</b>
              <input className="sm-input" inputMode="decimal" value={form.masayaPrice} onChange={(event) => update({ masayaPrice: event.target.value })} />
            </span>
          </Field>
        </div>

        <Disclosure title="Disponibilidad por sucursal" summary={`${activeCount} de 3 sucursales`} defaultOpen>
          <table className="dm-branch-prices">
            <thead>
              <tr><th>Sucursal</th><th>Precio</th><th>Disponible</th></tr>
            </thead>
            <tbody>
              {[
                { id: 'granada', name: 'Granada', price: formatCordobas(form.price) },
                { id: 'masaya', name: 'Masaya', price: formatCordobas(form.masayaPrice) },
                { id: 'nindiri', name: 'Nindirí', price: 'Precio de Granada' },
              ].map((branch) => (
                <tr key={branch.id}>
                  <td>{branch.name}</td>
                  <td className="dm-note">{branch.price}</td>
                  <td>
                    <Switch
                      label={form.active[branch.id] ? 'Sí' : 'No'}
                      checked={Boolean(form.active[branch.id])}
                      onChange={(checked) => update({ active: { ...form.active, [branch.id]: checked } })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Disclosure>

        <Disclosure title="Cantidad mínima e incrementos" summary={`Desde ${form.minQuantity} ${form.unit}, de ${form.quantityStep} en ${form.quantityStep}`}>
          <div className="sm-form-grid">
            <Field label="Cantidad mínima">
              <input className="sm-input" inputMode="decimal" value={form.minQuantity} onChange={(event) => update({ minQuantity: event.target.value })} />
            </Field>
            <Field label="Incremento">
              <input className="sm-input" inputMode="decimal" value={form.quantityStep} onChange={(event) => update({ quantityStep: event.target.value })} />
            </Field>
          </div>
        </Disclosure>

        <Disclosure title="Descripción" summary={form.description ? 'Escrita' : 'Sin descripción'}>
          <Field label="Texto que ve el cliente">
            <textarea className="sm-input" value={form.description} onChange={(event) => update({ description: event.target.value })} />
          </Field>
        </Disclosure>

        <Disclosure title="Sincronización con SICAR" summary={protectedCount ? `${protectedCount} ${protectedCount === 1 ? 'campo protegido' : 'campos protegidos'}` : 'Todo se actualiza desde SICAR'}>
          <p className="dm-note">Marcá lo que SICAR no debe reemplazar en la próxima sincronización.</p>
          <div className="dm-protect">
            {[
              { id: 'name', label: 'Conservar el nombre de la tienda' },
              { id: 'price', label: 'Conservar el precio manual' },
              { id: 'image', label: 'Conservar la foto manual' },
            ].map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={form.protect[item.id]}
                  onChange={(event) => update({ protect: { ...form.protect, [item.id]: event.target.checked } })}
                />
                {item.label}
              </label>
            ))}
          </div>
        </Disclosure>
      </div>
    </Sheet>
  );
}
