# Comanda y Delivery Manager: inventario, mapa y propuesta

Estado: **propuesta para aprobación**. La rama `feature/comanda-delivery-manager`
solo agrega una vista previa con datos simulados (`/preview.html`, servida por
`npm run dev`). No cambia la aplicación publicada: el `index` de producción
compila idéntico a `main` (`/assets/index-kFE_fZNE.js`) y pasan `npm run build`,
`test:web-release`, `test:retail-home`, `test:store-editorial` y
`test:manual-route`.

La guía `CLAUDE-ADMINTV-TIENDA-20261203.txt` no llegó adjunta ni está en el
repositorio; este documento usa `AGENTS.md`, `docs/` y el código.

## 1. Inventario de lo que existe hoy

### 1.1 Entradas y dominios

Un solo paquete web atiende todos los dominios (`src/main.jsx`, `src/App.jsx`):

| Dominio | Qué abre | Acceso |
|---|---|---|
| tienda.sanmartinsr.com | Tienda virtual (`PublicStoreApp`) | Clientes |
| admintv.sanmartinsr.com | AdminTV (`MerchantAdminShell`) | admin, branch_admin, operator |
| cocina.sanmartinsr.com | Cocina (`KitchenView`) | rol kitchen |
| driver.sanmartinsr.com | Driver (`DriverView`) | rol driver |
| crm.sanmartinsr.com | Reportes (`CrmView`) | admin |

`App.jsx` importa todos los módulos de forma estática: quien abre Cocina o
Pedidos descarga también catálogo, marketing, clientes, reportes y Driver
(fragmento `App` de 625 kB + `TiendaVirtualView` de 587 kB).

### 1.2 Qué ve cada rol en AdminTV

| Rol | Vistas |
|---|---|
| admin (maestro) | Las 10: Inicio, Pedidos, Cocina, Catálogo, Clientes, Tienda Virtual, Marketing, Beneficios, Reportes, Configuración |
| branch_admin | Inicio, Pedidos, Cocina y Tienda Virtual de su sucursal (entra directo a Tienda Virtual) |
| operator | Inicio, Pedidos, Cocina y Nuevo pedido |
| kitchen | Solo Cocina, en cocina.sanmartinsr.com |

No existe editor de usuarios administrativos ni de permisos: el apartado
"Administrativo" es informativo. Solo los entregadores se crean desde la UI.

### 1.3 Pedidos (`ListaPedidos.jsx`): acciones por estado

| Estado | Acciones existentes |
|---|---|
| Pendiente, En preparación, Preparado (Delivery) | Ajustar cantidades reales (pedidos de tienda) o editar texto (manuales) |
| Pedidos de tienda, salvo Cancelado | Actualizar total: cotización SICAR y mensaje de WhatsApp |
| Preparado + retiro en tienda | Marcar como recogido (pasa a Entregado) |
| Preparado + Delivery o Ruta | Enviar con repartidor (pasa a Enviado) |
| Preparado + Ruta | Incluir en salida y enviar por lote con el repartidor de Ruta |
| Enviado | Cambiar repartidor; cancelar envío y volver a Preparado |
| Cualquier estado no final | Anular pedido (PIN y confirmación) |
| Siempre | Llamar, WhatsApp, abrir mapa |

El repartidor marca Entregado desde Driver; Pedidos solo confirma retiros.
Hoy hay dos barras de pestañas (Delivery/Ruta y estado), sin búsqueda.

### 1.4 Cocina (`KitchenView.jsx`)

- Pestañas Delivery, Ruta San Martín y "Ruta manual". Esta última lee el nodo
  heredado `rutaOrders` y solo la ve el administrador.
- Pendiente → Seleccionar carnicero (pasa a En preparación, guarda preparador y hora).
- En preparación → Pedido listo / Listo para recoger (pasa a Preparado).
- Preparado → Volver a preparar.
- No anula pedidos ni ajusta cantidades.

### 1.5 Nuevo pedido (`OrderForm.jsx`)

- Cliente del directorio o nuevo, productos del catálogo, notas, pago.
- Modalidad Delivery, Retiro o Ruta San Martín. Ruta exige pin, zona, mínimo y franja, y pasa por la función `route-san-martin`.
- Numeración `GR-`, `MY-`, `NI-` por día y `RS-` global.
- `WhaticketClientLinkPanel` se muestra junto al formulario.
- La puerta de publicación (`scripts/lib/webRelease.mjs`) exige que ambos sigan en el paquete web.

### 1.6 Administración: dónde está cada herramienta hoy

| Herramienta | Ubicación actual |
|---|---|
| Artículos, Categorías, Venta por cajas | Catálogo. Categorías y cajas **también** en Tienda Virtual |
| Promociones y colecciones (tipo "sin descuento", Menú Navideño) | Marketing › Promociones |
| Anuncios popup, Cupones (detrás de PIN) | Marketing |
| Regalo de primera compra | Marketing › Regalías |
| Miembro Gold, Descuentos por cliente | Beneficios. El ajuste de puntos **también** está en Clientes |
| Clientes tienda virtual y manuales | Clientes |
| Sucursales, horarios, tarifas, IVA, coberturas | Un solo formulario en Tienda Virtual › Sucursales y entrega |
| Ruta San Martín | Tienda Virtual › Ruta San Martín (guarda por la función de Netlify) |
| Entregadores, Preparadores, Acceso Cocina | Configuración |
| Rendimiento, Historial y trazabilidad | Reportes (y crm.sanmartinsr.com) |

**Código no accesible desde la UI:**
- Sección `pedidos` de Configuración.
- `promociones` ("Historias").
- `DeliverySettingsManager`.
- Herramientas SICAR de prueba y vista previa.
- Pestaña `historial` de `BaseDatosView`.
- `PedidosRuta.jsx` (vacío).
- `handleEnviarPedido` de `App.jsx`, que `ListaPedidos` no recibe.

### 1.7 Descargas de Firebase a vigilar

Ninguna nueva. Estas ya existen y se mantendrán o mejorarán, nunca empeorarán:

- **Roles de sucursal:** `orders` por `storeBranchId` sin límite de fecha (se filtra hoy y los pendientes en el navegador).
- **Pendientes de Ruta del administrador:** `orders` con `fecha <= hoy` sin inicio.
- **Nuevo pedido:** `clients` o `clientDirectory` completos.
- **Al abrir secciones administrativas:** `storeCatalog`, `storeUsers` y `storeRewardAccounts` completos, y `orders` de 60 días.

## 2. Hallazgos de seguridad

El inventario encontró problemas de permisos que ya existen hoy. El detalle se
entregó por un canal privado y no se publica aquí porque el repositorio es
público. Ninguno se modifica sin autorización expresa; varios requieren publicar
reglas o funciones, con pruebas previas en el emulador de Firebase.

## 3. Mapa propuesto

### 3.1 Comanda: operación diaria

- **Pedidos**: Delivery (incluye retiro en tienda) y Ruta San Martín en un selector, con los filtros de estado en la misma fila. Lista a la izquierda y detalle a la derecha en tablet; en celular, lista y detalle a pantalla completa.
- **Cocina**: Delivery y Ruta San Martín, preparador y marcar preparado.
- **Nuevo pedido**: botón fijo arriba y en la barra inferior del celular. Abre el formulario existente con Whaticket.
- Cada pedido muestra número, cliente, hora o franja, estado, modalidad, origen (WEB, APP Android, APP iPhone, Manual), premios Gold, regalo de primera compra y descuentos.
- **Una acción principal según el estado**; el resto va en "Más acciones":

| Estado | Acción principal | En "Más acciones" |
|---|---|---|
| Pendiente | Asignar preparador | Llamar, WhatsApp, ajustar/editar, actualizar total SICAR, anular |
| En preparación | Marcar preparado | Igual que arriba |
| Preparado | Enviar con repartidor · Entregar al cliente (retiro) · Incluir en salida (Ruta) | Volver a preparar, actualizar total, anular |
| Enviado | Sin botón: "En camino con …" | Cambiar repartidor, cancelar envío |
| Entregado, Cancelado | Sin acciones | Llamar, WhatsApp |

No incluye catálogo, campañas, sucursales ni reportes.

### 3.2 Delivery Manager: administración

El menú muestra solo los grupos; las herramientas aparecen en una sola fila
dentro del grupo elegido. Pedidos y Cocina no se duplican: hay un acceso fijo
"Abrir Comanda". El historial de consulta queda en Reportes.

| Grupo | Herramientas | Roles |
|---|---|---|
| Inicio | Resumen, avisos accionables, servicios, accesos frecuentes | admin, branch_admin |
| Catálogo | Productos · Categorías · Venta por cajas | admin (branch_admin: Productos de su sucursal) |
| Marketing | Promociones · Colecciones destacadas · Cupones · Anuncios popup | admin |
| Clientes | Clientes de tienda virtual · Clientes manuales | admin |
| Fidelización | Miembro Gold · Descuentos por cliente · Regalo de primera compra | admin |
| Operación | Sucursales · Horarios y entrega · Coberturas · Ruta San Martín · Repartidores | admin (branch_admin: Horarios de su sucursal) |
| Reportes | Rendimiento · Historial y trazabilidad | admin |
| Configuración | Preparadores · Acceso de Cocina · Cuenta y permisos (informativo) | admin |

### 3.3 Qué es nuevo y qué ya existe

**Ya existe y solo cambia de lugar:**
- Todas las herramientas de la tabla anterior.
- Las acciones de pedidos y cocina.
- Asignar preparador desde el detalle del pedido: la misma acción de Cocina, disponible para los mismos roles.

**Nuevo, solo de interfaz y sin datos ni reglas nuevas:**
- Búsqueda de pedidos dentro de los ya cargados.
- Filtro de sucursal para el administrador en Comanda.
- Vista "Colecciones destacadas", que filtra el mismo nodo de promociones.
- Dividir el formulario de sucursal en tres herramientas que guardan el mismo nodo.
- Avisos de Inicio, cada uno calculado con un dato que ya se lee.
- Si un dato no se puede consultar (por ejemplo, el integrador SICAR fuera de la red local), el aviso no aparece.

## 4. Rutas y dominios (propuesta, sin cambiar DNS)

**Etapa 1, recomendada, sin DNS ni cambios en funciones:**

| Dirección | Abre |
|---|---|
| admintv.sanmartinsr.com/ | Delivery Manager. Un operador que entra aquí pasa directo a Comanda |
| admintv.sanmartinsr.com/comanda | Comanda |
| admintv.sanmartinsr.com/catalogo/productos, /marketing/cupones, … | Herramientas de Delivery Manager con enlace directo |
| cocina.sanmartinsr.com | Comanda en modo Cocina (rol kitchen, mismo inicio de sesión) |
| crm., driver., tienda. | Sin cambios |

**Compatibilidad:**
- Los enlaces actuales siguen abriendo lo mismo.
- La vista guardada en `sanmartin_admin_active_view` se traduce a la nueva ruta (por ejemplo, `lista` pasa a `/comanda`).
- Los hashes locales `#cocina` y `#admin` siguen funcionando.
- Netlify y Firebase Hosting ya redirigen `/*` a `index.html`.

**Etapa 2, opcional y con tu autorización:** `comanda.sanmartinsr.com`. Requiere:
- Un CNAME en el DNS.
- Un alias de dominio en Netlify.
- Agregar el dominio a la lista CORS de las funciones `route-san-martin` y `first-order-reward`, que hoy solo aceptan tienda, admintv y cocina.

## 5. Arquitectura

**Dos entradas en el mismo repositorio, sin copiar el proyecto:**
- `src/apps/comanda/`, `src/apps/manager/` y `src/apps/shared/`, con el tema común (`internalTheme.css`) y los componentes base.
- `App.jsx` decide por dominio y ruta, y carga cada aplicación con `React.lazy`.
- Driver, Reportes y los módulos administrativos dejan de descargarse en Comanda.

**Reutilizar sin reescribir:**
- Las secciones administrativas existentes se montan dentro de Delivery Manager, sin sus barras de pestañas internas.
- Después se rediseñan por etapas con los patrones nuevos: lista con "Editar" y menú secundario, y edición en panel lateral.

**Una sola lógica de pedidos:**
- Las escrituras de `ListaPedidos` y `KitchenView` (enviar, recoger, anular, preparador, preparado, salida de Ruta) pasan a `src/services/orderOperations.js`.
- Comanda las usa, y se conservan campos, marcas de hora y efectos secundarios. Por ejemplo, la conciliación del regalo de primera compra al anular.

**Se mantiene sin cambios:**
- Nombres de archivo de `ListaPedidos`, `KitchenView`, `OrderForm`, etc. `preserveLegacyChunkAliases` copia fragmentos por nombre.
- Marcas de publicación de Ruta manual y Whaticket.
- Nombres de estado guardados en Firebase.

**Permisos:**
- La interfaz oculta lo que el rol no usa, pero la autorización real sigue en reglas y funciones.
- Los servicios nuevos llaman a `assertRole` antes de escribir, igual que hoy con entregadores.
- Los hallazgos de la sección 2 quedan documentados para su propia etapa.

**Descargas:** Comanda no agrega suscripciones. Una mejora posible es un índice compuesto sucursal-fecha para no bajar el historial vivo de la sucursal, pero requiere cambiar reglas y escrituras y queda propuesta.

## 6. Diseño

- Marca de Carnes San Martín:
  - Logo rojo.
  - Azul `#0044c5` para acciones.
  - Azul marino `#071e35`.
  - Space Grotesk para títulos y números de pedido.
  - Letra del sistema para tablas y formularios.
- Comanda usa barra superior azul marino y está pensada para tablet: botones de 44 px y lista con detalle.
- Delivery Manager usa barra lateral blanca y tablas densas.
- Estados con color y texto (nunca solo color), sin tarjetas dentro de tarjetas, sin degradados decorativos.
- Formularios:
  - Lo esencial primero; lo avanzado en secciones desplegables.
  - En tablet y escritorio, Desactivar a la izquierda, y Cancelar y Guardar a la derecha.
  - En celular, Cancelar y Guardar abajo, y la acción destructiva al final del formulario.
- Paneles y diálogos con desplazamiento interno, a pantalla completa en celular.

## 7. Etapas y pruebas

1. **Inventario, mapa y vista previa.** Esta entrega.
2. **Entradas separadas:** rutas, `React.lazy`, redirección por rol y compatibilidad de enlaces. Al terminar, Comanda y Delivery Manager muestran las pantallas actuales dentro de los marcos nuevos.
3. **Comanda:** nueva pantalla de Pedidos con `orderOperations.js`, Cocina con el mismo marco, y Nuevo pedido en panel.
4. **Delivery Manager:** grupo por grupo, sin pestañas internas y con formularios plegados.
5. **Pruebas:**
   - Build y las pruebas de `AGENTS.md`.
   - Las pruebas de módulos afectados: `kitchen-staff`, `store-collections`, `box-sales-ui`, `popup-ads`, `admin-reports`, `order-traceability`, `store-order-source`, `first-order-rewards` y `route-rules`.
   - Pruebas nuevas de `orderFlow.js` y `orderOperations.js`.
   - Navegador en 390, 820, 1024, 1180 y 1440 px.
6. **Escrituras:** se prueban solo contra el **emulador de Firebase** o datos simulados, nunca contra producción. localhost usa el proyecto real si no se configura el emulador.
7. **Publicación:** solo con tu autorización. Después hay que verificar GitHub, admintv, cocina, tienda y driver, y su `/release.json`.

## 8. Decisiones pendientes

1. ¿Aprobás el mapa y la propuesta visual?
2. ¿Rutas de la Etapa 1 (`admintv…/comanda`) o querés el subdominio `comanda.` desde ya?
3. ¿La pestaña "Ruta manual" de Cocina (nodo `rutaOrders`) sigue en uso, o puede quedar solo como consulta?
4. ¿Cuándo querés tratar los hallazgos de seguridad?
