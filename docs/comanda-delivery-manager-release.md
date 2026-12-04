# Comanda y Delivery Manager: primera publicación

Esta entrega aplica la Etapa 2 del plan (`docs/comanda-delivery-manager-plan.md`)
y una primera parte de la Etapa 4. Separa AdminTV en dos aplicaciones internas
sin cambiar datos, reglas, funciones ni DNS. Cada pantalla es la misma que existía,
movida a su nuevo lugar con los mismos datos, permisos y acciones.

## Direcciones

| Dirección | Abre | Quién |
|---|---|---|
| admintv.sanmartinsr.com/ | Página inicial del rol | Todos los internos |
| admintv.sanmartinsr.com/comanda | Comanda: Pedidos | admin, branch_admin, operator |
| admintv.sanmartinsr.com/comanda/cocina | Comanda: Cocina | admin, branch_admin, operator |
| admintv.sanmartinsr.com/comanda/nuevo | Comanda: Nuevo pedido (con el panel de Whaticket para admin y operador) | admin, branch_admin, operator |
| admintv.sanmartinsr.com/inicio/resumen | Delivery Manager: Inicio | admin, branch_admin |
| admintv.sanmartinsr.com/inicio/tienda | Resumen de la tienda virtual | admin |
| /catalogo/productos, /catalogo/cajas, /catalogo/categorias | Catálogo | admin |
| /marketing/promociones, /marketing/cupones, /marketing/popups | Marketing (cupones sigue detrás del PIN del servidor) | admin |
| /clientes/directorio | Clientes de tienda virtual y manuales | admin |
| /fidelizacion/gold, /fidelizacion/descuentos, /fidelizacion/regalo | Fidelización | admin |
| /operacion/sucursales, /operacion/ruta | Sucursales y entrega, Ruta San Martín | admin |
| /reportes/rendimiento | Rendimiento, historial y trazabilidad | admin |
| /configuracion/usuarios | Usuarios, Acceso de Cocina, Preparadores y Entregadores | admin |
| /tienda/sucursal | Tienda de la sucursal | branch_admin |
| cocina.sanmartinsr.com | Comanda en modo Cocina, con el mismo inicio de sesión | kitchen |
| tienda., driver., crm. | Sin cambios | |

Página inicial por rol: admin abre `/inicio/resumen`; branch_admin abre `/tienda/sucursal`, igual que antes entraba
a Tienda Virtual; operator abre `/comanda`.

Una dirección que el rol no puede usar lo lleva a su página inicial. Por ejemplo,
un operador nunca abre Delivery Manager. Ocultar una pantalla no es un permiso: la
autorización sigue en las reglas de Firebase y en las funciones de Netlify.

## Compatibilidad

- `admintv.sanmartinsr.com/` sigue funcionando para todos.
- Si una pestaña abierta antes de publicar guardó su vista en `sanmartin_admin_active_view`, esa vista se abre una vez en su nueva dirección. Por ejemplo, `lista` abre `/comanda`.
- En localhost siguen valiendo `#cocina`, `#admin`, `#driver`, `#crm` y `#tienda`.
- Netlify y Firebase Hosting ya redirigen `/*` a `index.html`, así que las direcciones nuevas abren directo.
- Los fragmentos `ListaPedidos`, `KitchenView`, `OrderForm`, `ConfiguracionView`, etc., vuelven a ser archivos separados con su nombre. `preserveLegacyChunkAliases` copia los nombres anteriores.

## Qué cambió en el código

- `src/apps/internalRoutes.js` define direcciones, roles y la traducción de vistas de AdminTV. No depende de React ni de Firebase, y se prueba con `npm run test:internal-routes`.
- `src/apps/InternalApps.jsx` monta las pantallas existentes dentro de `ComandaShell` y `ManagerShell`. `src/apps/shared/LegacyFrame.jsx` les da los mismos estilos que tenían.
- `App.jsx` conserva el inicio de sesión, las suscripciones y la escritura de pedidos, con las mismas consultas y condiciones. Cada destino se carga bajo demanda: el fragmento `App` pasó de 625 kB a unos 40 kB, y Cocina ya no descarga catálogo, marketing ni reportes.
- `ConfiguracionView` acepta `hideNavigation` y `onSectionChange`: Delivery Manager muestra las herramientas en su propia fila.

## Pendiente (próximas etapas)

- **Etapa 3:** nueva pantalla de Pedidos con lista y detalle, y escrituras en `orderOperations.js`. Hoy Pedidos sigue siendo `ListaPedidos` dentro del marco nuevo.
- **Etapa 4, resto:** dividir Sucursales en tres herramientas, separar Colecciones de Promociones, Repartidores en Operación, y formularios plegados.
- **Pantallas del operador:** la vista Inicio de AdminTV no tiene equivalente. El operador entra a Comanda, que muestra los mismos pedidos y contadores.
- **Buscador de módulos (Ctrl K):** no está en Delivery Manager. Los grupos y las herramientas reemplazan esa navegación.
- **Vista previa:** `preview.html` sigue siendo solo de desarrollo y no se publica.

## Pruebas

- `npm run build`
- Las pruebas de `AGENTS.md`: `test:web-release`, `test:retail-home`, `test:store-editorial` y `test:manual-route`.
- `npm run test:internal-routes`
- Pruebas de módulos afectados: `test:kitchen-staff`, `test:route-rules`, `test:store-collections`, `test:box-sales-ui`, `test:popup-ads`, `test:admin-reports`, `test:order-traceability`, `test:store-order-source` y `test:first-order-rewards`.
- Navegador contra los emuladores de Firebase, con datos simulados y todo el tráfico externo bloqueado:
  - Cuatro roles.
  - 390 y 1024 px.
  - Todas las herramientas de Delivery Manager.
  - Volver atrás del navegador.
  - Traducción de la vista guardada.
  - Separación por sucursal: el operador no ve Masaya y la sucursal Masaya no ve Granada.
