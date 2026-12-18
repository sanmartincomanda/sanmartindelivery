# Miembro Gold con facturas SICAR y QR automático: auditoría y arquitectura

Estado: **propuesta para aprobación**. Esta rama (`feature/gold-sicar-qr`) agrega:

- este documento;
- una vista previa con datos simulados (`/preview-gold.html`, solo con `npm run dev`).

No cambia la tienda, las reglas, el integrador ni ningún saldo. La función nueva no existe todavía y, cuando exista, nace **desactivada**.

**Base revisada:** `revision/main-propuesto` (3f6862c), que es `origin/main` 5034f79 (verificado con `git ls-remote` el 2026-12-04) más los cambios de seguridad y el diseño de Comanda.

La guía de trabajo que mencionás como adjunta **no llegó** ni está en el repositorio. Este documento usa `AGENTS.md`, `docs/` y el código.

Las referencias `archivo:línea` señalan la evidencia. Lo que el repositorio no demuestra está en la sección 1.6, **"A verificar en la PC de SICAR"**, con la consulta de solo lectura que hay que correr. Nada de esa lista se da por cierto en el diseño.

---

## 1. Auditoría: lo que existe hoy

### 1.1 Miembro Gold

**Nodos de Firebase** (`src/services/storeRewards.js:14-18`):

| Nodo | Qué guarda |
|---|---|
| `storeRewardSettings` | Configuración del programa |
| `storeRewards` | Catálogo de premios |
| `storeRewardAccounts/{uid}` | Saldo, reservas (`holds`) y recibos de idempotencia |
| `storeRewardTransactions/{uid}/{txId}` | Movimientos |
| `storeOrderRewardRedemptions` | Canjes por pedido |

**Fórmula vigente.** `calculateEarnedRewardPoints` (`storeRewards.js:176-187`) calcula:

> puntos = piso(monto ÷ `amountPerPoint` × `pointsPerAmount`)

- Valores por defecto: `amountPerPoint` 10 y `pointsPerAmount` 1 (`storeRewards.js:51-58`). Con esos valores, C$10 equivalen a 1 punto, pero la equivalencia real es la que esté guardada en `storeRewardSettings`.
- La fórmula **no tiene versión** guardada. Hoy cada movimiento guarda los puntos y, en el pedido, `basedOnTotal`, pero no la fórmula que se aplicó.

**Vencimiento.** `pointsExpirationMonths` existe y se edita en el administrador (`StoreRewardsAdminSection.jsx:804`), pero **ningún código lo aplica**. No hay vencimiento real de puntos, y este diseño no lo introduce (decisión pendiente 9).

**Cómo ganan puntos los pedidos online.** Lo hace el integrador local, en `scripts/storeRewardsSync.mjs:233-245`:

- **Cuándo.** El pedido de tienda (`canal = tienda_virtual`) acredita al pasar a Enviado (desde 2026-09-16) o a Entregado (`storeRewards.js:21-36`). Además, `totalAproximado` tiene que ser `false`, o sea que el total ya lo actualizó SICAR.
- **Sobre qué monto.** `resolveStoreRewardOrderFinalAmount` (`storeRewards.js:496-514`) usa el total de productos cotizado en SICAR sin el envío (`deriveQuotedProductSubtotal`, `scripts/sicarQuoteSync.mjs:453-465`). Los artículos de regalo van a C$0.
- **Idempotencia.** Hay una transacción sobre la cuenta con la llave `earnedOrderPoints/{orderKey}` (`storeRewards.js:966-1053`). El movimiento `earned_{orderKey}` se escribe **después**, en una segunda escritura.
- **Reversión.** Si el pedido se cancela, `reverseStoreRewardEarnedPoints` (`storeRewards.js:1055-1130`) borra esa llave y deja el saldo en 0 como mínimo (`Math.max(0, …)`). Si el cliente ya gastó los puntos, la diferencia se pierde sin aviso.

**Dónde corre.** Las recompensas, la sincronización de clientes y el archivo solo corren en el integrador de **Granada** (`scripts/sicarBridgeServer.mjs:65` y `1073-1092`). Masaya y Nindirí solo cotizan.

**Reservas de canje.** Están documentadas en `docs/gold-reservation-safety.md`: no se devuelven por ausencia, hay recibos idempotentes y existen 20 pruebas en el emulador. Se conservan tal cual.

**Reglas actuales** (`firebase.database.rules.json`):

- **Cuentas y movimientos.** Solo `admin` y `service` escriben saldos. El cliente solo puede crear su cuenta en cero y leer la suya y sus movimientos.
- **Configuración y premios.** Son de lectura pública y solo admin y service los escriben.

**Lecturas.** La tienda lee la cuenta propia y los últimos 30 movimientos (`storeRewards.js:1289-1322`, con `limitToLast` sobre el índice `createdAt`).

### 1.2 Cuenta y código de cliente

- **Cuenta.** La cuenta de tienda es `storeUsers/{uid}`, con uid de Firebase Auth. Web, Android e iPhone usan la misma cuenta, y el saldo Gold ya es **uno solo**, en `storeRewardAccounts/{uid}`. No hay saldos por plataforma ni por sucursal.
- **Código.** El código de cliente de tienda es `TV-{últimos 4 del teléfono}{inicial}-{4 del uid}` (`src/services/storeUsers.js:46-54`). Los códigos viejos `TV-WEB` o `TV-1234` se regeneran (`storeUsers.js:54-60`).
- **Paso a SICAR.** `scripts/sicarClientSync.mjs` copia los clientes de tienda a SICAR, en la tabla `cliente` con `clave` igual al código (`sicarClientSync.mjs:489`). Trae los clientes de SICAR a `clients/sicar_{clave}` (`sicarClientSync.mjs:362-383`).
- **Esa sincronización tiene límites:**
  - solo corre en Granada y solo si `enableClientSync` está activo, y el ejemplo de configuración lo trae en `false` (`config/sicar.branch.example.json`);
  - en Masaya y Nindirí, el SICAR local **no tiene** los códigos TV;
  - los clientes que nacieron en SICAR, con clave numérica, no tienen cuenta de tienda.
- **Pedidos online.** Cada pedido guarda `sicarQuote.cliId` y `sicarQuote.clientCode` del cliente SICAR vinculado (`sicarQuoteSync.mjs:1182-1185`).

### 1.3 SICAR: lo que está demostrado en el repositorio

**Instalación.** Cada sucursal tiene su propio MySQL 5.6 local: puerto 3307, base `sicar`, acceso con `mysql.exe` (`sicar.local.example.json`, `docs/SICAR_MULTITIENDA_API.md`).

**Integrador.**

- Usa el usuario `root`, en `sicar.local.example.json`; no hay un usuario de solo lectura.
- Escucha en `127.0.0.1:3077`, con `apiKey` por sucursal (`sicarBridgeServer.mjs:48-49`).
- Arranca con una tarea programada al iniciar Windows (`scripts/installSicarIntegratorTask.ps1:41-63`).

**Tablas citadas en la auditoría** (`AUDITORIA_SICAR_INTEGRACION.md:60-66`):

- `articulo`, `venta`, `detallev`, `categoria` y `unidad`;
- `articuloimagen` con `imagen`;
- `cliente`, `cotizacion`, `detallecot`, `cotizacionimp`, `detallecotimpuesto`, `usuario`, `vendedor` y `moneda`, que usan los scripts.

**Columnas usadas por el código:**

| Tabla | Columnas | Evidencia |
|---|---|---|
| `venta` | `ven_id`, `fecha`, `status` | `sicarBridgeServer.mjs:353-362` |
| `detallev` | `ven_id`, `art_id`, `cantidad`, `unidad`, `importeCon` | `sicarBridgeServer.mjs:371-386` |
| `articulo` | `art_id`, `clave`, `descripcion`, `status`, `servicio`, `precio1`, `cat_id`, `unidadVenta` | Mismas líneas |
| `cliente` | `cli_id`, `clave`, `nombre`, `domicilio`, `telefono`, `celular`, `mail`, `rfc`, `status`, `comentario` | `sicarClientSync.mjs:362-383` y `489` |
| `cotizacion` | `cot_id`, `fecha`, `subtotal`, `descuento`, `total`, `footer`, `folioMovil`, `serieMovil`, `status`, `cli_id`, `usu_id`, `vnd_id`, `mon_id` | `sicarQuoteSync.mjs:1259` y `1640-1680` |

**Estados demostrados** (`AUDITORIA_SICAR_INTEGRACION.md:88-91`):

- `venta.status = 1`: venta vigente.
- `venta.status = -1`: venta anulada o cancelada.
- `articulo.servicio = 0`: producto físico.

**Volumen.** Granada tenía 18,778 ventas entre el 18 de marzo y el 18 de junio de 2026, unas 205 por día (`AUDITORIA_SICAR_INTEGRACION.md:76-83`).

**Cotización y venta son tablas distintas.** Las cotizaciones de pedidos online van a `cotizacion` y nunca se escriben en `venta`.

### 1.4 Lo que NO existe hoy

- **Ningún vínculo cotización → venta en el código.** No se sabe qué venta salió de la cotización de un pedido online.
- **Ninguna lectura de caja, folio o serie de una venta, ni de devoluciones.**
- **Ningún usuario MySQL de solo lectura.**
- **Ningún escáner de QR, permiso de cámara ni enlace universal** en Android o iPhone (`capacitor.config.json`, `AndroidManifest.xml`). *(Al 18 de diciembre de 2026: el escáner de las apps está en la rama `feature/gold-escaner-app`; ver «Hecho: escáner dentro de las apps».)*
- **Ninguna versión de la fórmula.**

### 1.5 Consecuencias para el diseño

1. Una factura se identifica como `{sucursal}_{instancia}_{ven_id}`. Cada sucursal tiene su propia base, así que `ven_id` se repite entre sucursales. La instancia cubre una reinstalación de SICAR que reinicie la numeración.
2. **Crítico:** si una venta que salió de un pedido online muestra un QR en el monitor, otra persona podría cobrar puntos que ya ganó el pedido. Hasta comprobar el vínculo (consulta V7), esas ventas no muestran QR y quedan en revisión.
3. Los códigos TV solo existen en el SICAR de Granada. En Masaya y Nindirí, una factura con cliente no se puede asociar a una cuenta de tienda por código.
4. La lectura de SICAR tiene que usar un usuario MySQL de **solo lectura**, distinto del `root` de hoy.

### 1.6 A verificar en la PC de SICAR (solo lectura)

**Forma recomendada:** correr `scripts/sicarGoldDiagnostico.mjs` en cada sucursal, con la guía `docs/gold-sicar-consultas.md`. Usa la conexión del integrador, solo ejecuta `SELECT` y `SHOW` en transacciones de solo lectura, y no copia datos personales. La tabla siguiente queda como referencia para correr las consultas a mano.

Correr en cada sucursal, con `mysql.exe -u root -p -D sicar` o el usuario nuevo de solo lectura. **Solo** consultas `SHOW` y `SELECT`. Guardá el resultado fuera de Git, porque puede traer datos de clientes.

| # | Qué hay que saber | Consulta |
|---|---|---|
| V1 | Columnas reales de la venta: caja, folio, serie, cliente, totales, impuestos, descuento, crédito, tipo de documento | `SHOW CREATE TABLE venta;` |
| V2 | Índices: si `ven_id` es autoincremental y si hay índice por fecha | `SHOW INDEX FROM venta;` |
| V3 | Qué estados existen además de 1 y -1 (pendiente, apartado, crédito) | `SELECT status, COUNT(*) FROM venta WHERE fecha >= CURDATE() - INTERVAL 60 DAY GROUP BY status;` |
| V4 | Detalle de línea: impuesto, descuento, importe sin impuesto | `SHOW CREATE TABLE detallev;` |
| V5 | Tablas de caja, cortes, devoluciones, notas de crédito, abonos o facturas electrónicas | `SHOW TABLES LIKE '%caj%'; SHOW TABLES LIKE '%cort%'; SHOW TABLES LIKE '%dev%'; SHOW TABLES LIKE '%nota%'; SHOW TABLES LIKE '%abon%'; SHOW TABLES LIKE '%fact%';` |
| V6 | Para cada tabla de V5: cómo se relaciona con `venta` | `SHOW CREATE TABLE <tabla>;` |
| V7 | Si una cotización convertida deja rastro en la venta o la cotización | `SHOW CREATE TABLE cotizacion;` y buscar `ven_id` en la cotización o `cot_id` en la venta |
| V8 | Si SICAR modifica una venta después de crearla (anulación tardía, fecha de cancelación) | Comparar V1 con un caso real anulado: `SELECT * FROM venta WHERE status = -1 ORDER BY ven_id DESC LIMIT 3;` |
| V9 | Cuál es el cliente "Público en general" | `SELECT cli_id, clave, nombre FROM cliente ORDER BY cli_id LIMIT 5;` |
| V10 | Versión y registro binario (para descartar eventos o binlog) | `SELECT @@version, @@log_bin;` |
| V11 | Si hay triggers que podrían cambiar el comportamiento | `SHOW TRIGGERS;` |
| V12 | Si hay varias cajas por base y cómo se numeran los folios por caja o por período | Depende de V1 y V5 |
| V13 | Ritmo real por caja en hora pico, para dimensionar la cola | `SELECT DATE_FORMAT(fecha,'%Y-%m-%d %H'), COUNT(*) FROM venta WHERE fecha >= CURDATE() - INTERVAL 7 DAY GROUP BY 1 ORDER BY 2 DESC LIMIT 10;` |

Si V5 no muestra devoluciones parciales, las devoluciones solo se pueden reflejar con ajustes manuales (sección 8). Si V7 no muestra un vínculo, la regla de la sección 7 queda en "revisión" para las ventas de clientes con pedido online del día.

---

## 2. Una sola membresía

**La cuenta.** La membresía **es** la cuenta actual: `storeUsers/{uid}` más `storeRewardAccounts/{uid}`. No se crea otro programa, otro saldo ni otra tarjeta. La pantalla muestra:

- nombre (`storeUsers.nombre`);
- código de cliente existente (`storeUsers.codigo`);
- puntos disponibles (`pointsBalance`);
- puntos reservados, solo si hay `holds`;
- puntos pendientes, solo si hay facturas en revisión a su nombre;
- premios e historial.

**El código.** El código **identifica pero no autoriza**. Se muestra para que el cliente se lo dé al cajero, si quiere que la factura quede a su nombre. Ningún movimiento se hace con el código: todo reclamo exige sesión iniciada.

**Conciliación, sin fusiones automáticas.** Un reporte de administrador lista los casos y una persona decide:

- cuentas de tienda sin código o con código viejo;
- códigos TV repetidos;
- clientes SICAR con el mismo teléfono que una cuenta de tienda;
- cuentas de tienda sin cliente en SICAR.

Hoy no existe una herramienta para fusionar y este diseño no la crea.

**Sin foto de perfil, sin suscripción paga y sin niveles nuevos.**

---

## 3. Conector local y generación automática

**Dónde corre.** Es un módulo nuevo del integrador existente, `scripts/goldInvoiceConnector.mjs`, cargado por `sicarBridgeServer.mjs`. Lo apagan dos llaves:

- `enableGoldInvoices: false` en el `sicar.local.json` de cada sucursal;
- `goldInvoiceSettings.enabled` en Firebase, que nace en `false`.

Corre en cada sucursal, no solo en Granada, porque cada una tiene su SICAR.

**Acceso a SICAR.** Usa un usuario MySQL `csm_gold_ro` con `SELECT` solo sobre `venta`, `detallev`, `articulo`, `cliente` y las tablas de caja y devolución que confirme V5. Se crea en cada PC con `CREATE USER … IDENTIFIED BY …` y `GRANT SELECT ON sicar.venta TO …`. MySQL sigue sin exponerse a internet, y no viajan credenciales al navegador ni a Netlify.

**Sin eventos.** MySQL 5.6 no ofrece eventos de cambio sin replicación. Leer el binlog exige privilegios de replicación, así que se usa **sondeo local acotado**:

- **Ventas nuevas,** cada 5 segundos, configurable:

  ```sql
  SELECT ven_id, fecha, status, … FROM venta
  WHERE ven_id > :cursor ORDER BY ven_id LIMIT 50
  ```

  Usa la llave primaria y no lee historial.
- **Cambios de estado,** cada 60 segundos:

  ```sql
  SELECT ven_id, status FROM venta WHERE ven_id IN (…)
  ```

  Solo revisa las facturas abiertas (en cola, mostrándose o reclamables) y las acreditadas dentro de la ventana de anulación (decisión pendiente 6, propuesta de 30 días).

**Cursor persistente.** Se guarda primero en un archivo local, `tmp/gold-invoice-cursor.{sucursal}.json`, y se refleja en `goldConnectorState/{sucursal}` para verlo desde el administrador. Si Firebase no responde, el cursor no avanza más allá de lo que se registró: nada se salta.

**Punto de inicio.** Al activar se guarda `startVenId = MAX(ven_id)` de ese momento, por sucursal. Nunca se generan QR del historial anterior.

**Reconexión.** Al volver, lee todo lo pendiente desde el cursor, sin duplicados, porque `{sucursal}_{instancia}_{ven_id}` es la llave del registro.

- Lo de hace menos de 30 minutos (decisión pendiente 8) entra a la cola.
- Lo más viejo se registra con `recovered: true`: aparece en la lista Hoy/Ayer de la pantalla y se puede mostrar a mano, pero nunca pasa solo al QR principal.

**Elegibilidad.** Entra a la cola una venta que cumple todo esto:

- `status = 1`;
- sucursal y caja con monitor activo;
- monto elegible de al menos lo que da 1 punto;
- que no venga de un pedido online (sección 7).

Las cotizaciones están en otra tabla y nunca entran. Los estados pendiente, apartado o crédito dependen de V3. Mientras no se confirmen, solo cuenta `status = 1`.

**Monto elegible (propuesta, decisión pendiente 1).** La idea es igualar la regla online, que usa el total de productos pagado sin envío:

```
SUM(detallev.importeCon) WHERE articulo.servicio = 0
```

Los descuentos de encabezado se tratan según V1/V4. El conector calcula los puntos con la fórmula vigente y guarda en la factura:

- `eligibleAmount`;
- el desglose (`amountBasis`);
- `formulaVersion` y los parámetros (`amountPerPoint`, `pointsPerAmount`);
- `displayId`, la pantalla de caja que muestra su QR (por ejemplo `granada_caja3`), si la caja tiene una. El reclamo lo usa para marcar el ticket de esa pantalla.

**Versión de la fórmula.** Se agrega `storeRewardSettings.formulaVersion`, que el administrador actualiza al cambiar la equivalencia. Un cambio posterior **no recalcula** facturas ya registradas ni movimientos anteriores.

### Implementado (rama `feature/gold-conector`, 16 de diciembre de 2026)

Local, sin publicar y sin correr contra un SICAR ni un Firebase reales. Archivos:

- `scripts/goldInvoiceConnector.mjs`: el conector;
- `scripts/goldSicarQueries.mjs`: **todo** el SQL de SICAR, en un solo lugar;
- `netlify/functions/_shared/goldConnectorActions.mjs`: las acciones del conector en `gold-invoice`;
- `scripts/sicarBridgeServer.mjs`: lo carga.

**Llaves.** Corre solo con las tres encendidas:

1. `"enableGoldInvoices": true` en `sicar.local.json`;
2. `goldInvoiceSettings.enabled` en Firebase;
3. la caja dentro de `goldInvoiceSettings.scope`.

Sin la primera ni siquiera se carga. Una configuración inválida lo deja apagado y el integrador sigue igual.

**Configuración en `sicar.local.json`** (la PC de cada sucursal; el archivo no se sube al repositorio):

| Llave | Qué es |
| --- | --- |
| `goldInvoiceMode` | `shadow` (predeterminado) o `live` |
| `goldInvoiceInstanceId` | instancia de SICAR de la sucursal (predeterminado `1`) |
| `goldInvoiceDisplays` | por caja: `{ "3": { "displayId": "granada_caja3", "label": "Caja 3" } }`; el `displayId` empieza con la sucursal |
| `goldInvoiceMysql` | `{ "user": "csm_gold_ro", "password": "…" }`; nunca `root`. La clave pasa a `mysql.exe` en `MYSQL_PWD`, no en la línea de comandos |
| `goldInvoiceSicar` | las columnas que confirme el diagnóstico (abajo) y `"confirmed": true` |
| `goldInvoiceFunctionUrl` | opcional; por omisión la función de la tienda |

Si la cuenta de Firebase del integrador no es la de servicio de la sucursal, el conector usa otra cuenta, definida en el entorno de la PC: `SICAR_GOLD_FIREBASE_USERNAME` (o `SICAR_GOLD_FIREBASE_EMAIL`), `SICAR_GOLD_FIREBASE_SCOPE` (por omisión `service`) y `SICAR_GOLD_FIREBASE_PASSWORD`.

**Cuenta de Firebase (decisión 17).** Al arrancar, el conector lee su propio `userRoles/{uid}` y se niega a correr si no tiene `role: service` y el `branchId` de la sucursal. Una sesión de administrador también se rechaza.

> **Ojo:** el integrador de Granada probablemente entra hoy como administrador. `firebaseScriptAuth.mjs` usa por omisión el usuario `admin` con alcance `admin`, y `storeRewardsSync` consulta `orders` por `fecha`, que las reglas solo permiten al administrador. Por eso existen las variables `SICAR_GOLD_FIREBASE_*`.

**Modo sombra.** Lee SICAR, calcula y clasifica igual que en vivo, pero no escribe nada que vea un cliente ni la pantalla. Deja:

- un registro local, `tmp/gold-invoice-shadow.{sucursal}.jsonl`, sin códigos ni nombres de clientes;
- contadores por día en `goldConnectorState/{sucursal}/shadow/days/{AAAA-MM-DD}`, de los últimos 14 días: facturas, elegibles, puntos, en línea, en revisión, sin puntos, no válidas, fuera de alcance, anuladas después.

**Modo en vivo** (se niega a arrancar sin `goldInvoiceSicar.confirmed` y la columna de caja):

- **Cursor.** `tmp/gold-invoice-cursor.{sucursal}.json` (se escribe entero y luego se renombra), con `startVenId = MAX(ven_id)` al activar. Cambiar de modo o de instancia arranca de nuevo desde el máximo de ese momento. Avanza después de cada factura **confirmada por Firebase**. Si Firebase no responde, el registro espera y el cursor no pasa de ahí. Al volver se relee desde el cursor; la llave `{sucursal}_{instancia}_{ven_id}` evita duplicados.
- **Ritmos.** Ventas nuevas cada 5 s (de a 50); estados cada 60 s; la pantalla cada 2 s; latido (`lastConnectorSyncAt`) cada 30 s; limpieza cada 10 min.
- **Elegibilidad.** Una venta se omite en estos casos:
  - anulada al detectarla;
  - con un estado no válido;
  - de una caja fuera de alcance;
  - con el programa apagado;
  - vendida antes de la activación;
  - por debajo de 1 punto.

  Con el programa apagado las ventas se saltan y el cursor avanza: al encenderlo no aparecen QR de lo vendido mientras estaba apagado. Las de un estado de `pendingStatuses` se vigilan hasta un día y se registran si pasan a válidas.
- **Monto.** Fórmula 2 (`goldInvoiceCore`):
  - líneas sin servicio ni envío;
  - monto sin IVA (`lineNetColumn`, o el IVA de `articuloimpuesto` si no hay columna);
  - el descuento de la factura se pasa a monto sin IVA con la proporción de la factura cuando `headerDiscountIncludesTax`.
- **Estado de cada factura registrada:**
  - **`claimable`:** solo esta recibe un token (`mintGoldToken`; se guarda el hash en `goldInvoiceTokens`);
  - **`linked_online`:** la venta viene de una cotización de `sicarLinkedQuotes` de la sucursal (con `quoteLinkColumn`, por coincidencia exacta);
  - **`review`:**
    - `possible_online_order`: sin esa columna, una cotización del mismo día con el mismo cliente con nombre o el mismo total (±0,50);
    - `named_customer_without_store_code`: un cliente con nombre cuyo código no empieza con `TV-`.
- **Escritura.** Una sola actualización atómica: `goldInvoices/{id}` (con `displayId`), el ticket en `goldDisplays/{displayId}/tickets/{id}` y `goldInvoiceTokens/{hash}`. `generatedAt` y `expiresAt` usan la hora del servidor.
- **Pantalla.** El contrato de "Nodo de la pantalla", completo:
  - `current` y la cola: 20 s mínimo con fila, 3 min solo, 4 s de "Puntos acreditados";
  - las recuperadas nunca pasan a `current`;
  - `tickets` de hoy y ayer (lo anterior se borra);
  - una `available` vencida pasa a `expired` sin token;
  - `voided` al anular;
  - `label`, `programEnabled` y `lastConnectorSyncAt`.
- **Anulaciones, devoluciones y reclamos cortados.** El conector no toca saldos. Llama a la función `gold-invoice` con su token de sesión:
  - `connector_void`: anulación;
  - `connector_return`: devolución, con el monto devuelto sin IVA y el número de documento;
  - `connector_repair`: reparar reclamos cortados.

  La función exige `role: service` y su `branchId`, y solo acepta facturas de esa sucursal. Funcionan con el programa apagado, porque una anulación debe aplicarse igual. `lastStatusCheckAt`, que el reclamo exige fresco (503 `CONNECTOR_STALE`), se escribe solo si no quedó una anulación sin avisar.
- **No escribe** `goldPendingInvoices` (no sabe a qué cuenta corresponde un código de SICAR) ni el cliente en SICAR (decisiones 3, 4 y 11, bloqueadas).

**Lo que el diagnóstico debe confirmar** (`goldInvoiceSicar`; entre corchetes, las secciones del informe de `sicarGoldDiagnostico.mjs`):

| Llave | Qué es | Informe | Verificación |
| --- | --- | --- | --- |
| `tillColumn` | columna de `venta` con la caja; **obligatoria** para vivo | A3, A4, C1 | V1, V12 |
| `folioColumn` | folio impreso que ve el cliente (si falta, `ven_id`) | A3, A4, D1 | V1, V12 |
| `lineNetColumn` | importe de `detallev` sin IVA después del descuento de línea (supuesto `importeSin`, como `detallecot`) | A6 | V4 |
| `headerDiscountColumn`, `headerDiscountIncludesTax` | descuento de la factura y si trae IVA | A4, B1 | V1, V4 |
| `pendingStatuses` | estados (además de 1 y −1) que pueden volverse venta válida | A8, B3 | V3 |
| `genericCustomerIds` | `cli_id` de Público en general (supuesto `[1]`) | F1 | V9 |
| `quoteLinkColumn` | columna de `venta` con la cotización de origen; sin ella, los pedidos en línea a Público en general se detectan solo por el total | A4, A7, E1, E2 | V7 |
| `returns` | tablas de devolución (encabezado: documento, venta, estado; líneas: documento, artículo, importe sin IVA). Sin ellas no se procesan devoluciones parciales | A2, A3, G* | V5, V6 |

Además: que `ven_id` crece con el tiempo [A5, A10], los disparadores o eventos que cambian una venta ya creada [A11, A12] (V8, V11) y el pico por hora y caja para el tamaño de lote [A9, C2] (V13). Al leer el informe se pone `"confirmed": true`.

**Usuario MySQL.** `csm_gold_ro` con `SELECT` en `venta`, `detallev`, `articulo`, `articuloimpuesto`, `impuesto`, `cliente`, `cotizacion` y las tablas de devolución que confirme G*. Se crea a mano en cada PC con autorización.

**Instalación.** El conector importa `netlify/functions/_shared/goldInvoiceLedger.mjs` y `src/services/*`, así que la PC necesita el repositorio completo, no solo `scripts/`.

**Pruebas.** `npm run test:gold-connector`, con un SICAR simulado y el emulador (`firebase.gold-connector-test.json`, proyecto `demo-gold-connector`, puertos 19380 a 19382). Cubre:

- la configuración, las fechas y el SQL (solo lectura, identificadores validados);
- las reglas y sus negaciones;
- las acciones;
- el modo sombra;
- en vivo:
  - una ráfaga de ventas, reclamo y "Puntos acreditados", tiempos de la pantalla;
  - reinicio, Firebase caído, escritura atascada, confirmación perdida y caída;
  - recuperadas y pedidos en línea;
  - anulaciones antes y después del reclamo, devoluciones parciales y totales, pendiente que pasa a válida;
  - función caída (`CONNECTOR_STALE`), programa apagado, pantalla en espera, limpieza;
  - ningún dato personal.

---

## 4. Pantalla de caja

**Dónde se configura.** En el administrador: Delivery Manager › Fidelización › Miembro Gold › **Puntos por factura**, o AdminTV si todavía no está separado. Desde ahí se crea un monitor por sucursal y caja, con su cuenta propia.

**La cuenta del monitor** tiene el rol nuevo `gold_display`, con `displayId`. Solo puede leer `goldDisplays/{displayId}`. **No escribe nada** en Firebase: el ticket elegido en la caja queda solo en la app, y el estado de conexión lo da `lastConnectorSyncAt`, que escribe el conector. No ve pedidos, clientes ni saldos.

**Una app instalada en la laptop de la caja (decisión 12b).** La pantalla de caja es la app web "Puntos Gold", instalada desde Edge o Chrome. No es una pestaña del navegador ni un programa de Windows aparte.

- **Por qué:** se instala con un clic, tiene su propio ícono y su propia ventana, ocupa toda la pantalla, se actualiza sola con cada publicación, no muestra avisos de instaladores de Windows, no necesita firma de código y usa el mismo código que la web.
- **Dirección:** `admintv.sanmartinsr.com/caja`. No hace falta cambiar DNS. La caja que se muestra la decide la cuenta con la que se inicia sesión, no la dirección.
- **Manifiesto** propio con alcance `/caja/` y `display: "fullscreen"`, con `standalone` como respaldo. Hoy el sitio no tiene manifiesto ni service worker: estos serían los primeros, limitados a `/caja/`, así que no tocan la tienda ni las otras rutas de AdminTV. Hay que confirmar en la laptop si Edge abre la app instalada a pantalla completa o en ventana; si abre en ventana, la app ofrece pantalla completa (F11).
- **Service worker** que guarda solo el armazón de la app (HTML, JS, CSS e íconos). **Nunca** guarda tokens, QR ni facturas.
- **Pantalla siempre encendida** con Screen Wake Lock mientras la app está abierta.
- **Arranque con Windows:** en `edge://apps`, la opción de iniciar la app al iniciar sesión. Si no está disponible, un acceso directo en la carpeta Inicio de Windows.
- **Sesión:** queda iniciada con la cuenta `gold_display` de esa caja, que solo ve su propia caja.
- **Sin internet:** muestra "Sin conexión" y la última lista que tenía en memoria. No guarda nada en el disco.
- **Primera vez,** una vez por laptop: abrir `admintv.sanmartinsr.com/caja` en Edge, instalar, iniciar sesión con la cuenta de la caja y activar el arranque con Windows.
- **Alternativa:** un programa de escritorio (Electron) solo si algún día no se puede usar el navegador.

**Contenido en pantalla.** "Escaneá y sumá tus puntos Miembro Gold", con:

- QR grande;
- referencia de la factura: caja y folio, o `ven_id` mientras V1 no confirme el folio;
- monto elegible y puntos.

**Nunca** muestra nombre, teléfono, correo ni saldo.

**Sin factura disponible:**

- espera discreta con el logo;
- estado de conexión: "Conectado" o "Sin conexión con caja desde 10:40";
- hora de la última sincronización.

No promete detección inmediata.

**Cola por monitor (propuesta, decisión pendiente 3).** El conector agrega cada factura elegible al final de la cola de su caja.

**Estados de una factura:**

| Estado | Significa |
|---|---|
| `queued` | Esperando turno |
| `showing` | En pantalla |
| `opened` | Alguien abrió el enlace |
| `claimed` | Puntos acreditados |
| `expired` | Venció sin reclamarse |
| `voided` | Anulada en SICAR |
| `review` | Necesita decisión de una persona |
| `missed` | Detectada al reconectar, fuera de la ventana; no se mostró |

**Tiempos propuestos:**

- **Tiempo mínimo:** 20 segundos en pantalla.
- **Con cola:** si hay otra esperando, pasa a la siguiente al cumplir el mínimo.
- **Sin cola:** se queda hasta 3 minutos y después muestra la espera.
- **Después de un reclamo:** "Puntos acreditados" durante 4 segundos, y sigue sola.
- **Varias en espera:** se ve "+2 en espera", y cada factura igual recibe su tiempo mínimo.

Ninguna se salta en silencio.

**Elegir otro ticket en la caja (decisión 12b).** La pantalla tiene, a la derecha, la lista de tickets del día de esa caja (y los de ayer).

- **Automático:** la factura nueva aparece sola en el centro, como hasta ahora.
- **Elegido en caja:** con doble clic, Enter o el botón **Mostrar** de cada fila, el QR de ESE ticket pasa al centro de la pantalla, no a una ventana encima. Se ve la marca "Elegido en caja" y la acción "Volver a la factura nueva".
- **Si llega una factura nueva mientras hay un ticket elegido,** no lo reemplaza. Aparece el aviso "Llegó una factura nueva" con el botón Mostrar, y la lista se actualiza.
- **Vuelve a automático:**
  - cuando se reclama el ticket elegido, después de los 4 segundos de "Puntos acreditados";
  - con "Volver a la factura nueva";
  - o después de **3 minutos sin uso** (aprobado).
- **Un ticket sin QR disponible** (Reclamado, Vencido, Ya sumó online o En revisión) muestra su mensaje en el centro en lugar del QR.
- Nada de esto muestra datos personales.

**Vigencia del QR.** Es independiente del monitor: 24 horas desde que se genera (decisión 2). El cliente que abrió el QR y está iniciando sesión puede terminar aunque la pantalla ya muestre otra venta. Una venta nueva nunca cambia el monto ni el destino de un QR anterior, porque cada token apunta a una sola factura.

### Nodo de la pantalla (contrato con el conector)

La app "Puntos Gold" solo lee `goldDisplays/{displayId}`. Lo escribe el conector de esa caja (decisión 17); el reclamo lo actualiza la función `gold-invoice` o el conector. Las reglas ya existen: lo lee solo la cuenta `gold_display` con ese `displayId`, y nadie lo escribe desde un navegador.

```
goldDisplays/{displayId}
  label                 "Granada · Caja 3"             texto del encabezado
  branchId, tillId      "granada", "3"
  programEnabled        true | false                   copia de goldInvoiceSettings para esta caja
  lastConnectorSyncAt   ms, hora del servidor          última lectura de SICAR (pie de pantalla)
  current               invoiceId | null               la factura que la pantalla muestra sola
  queue                 { 1: invoiceId, 2: ... }       en espera, la más vieja primero (también vale un arreglo)
  tickets/{invoiceId}
    ref                 "48236"                        caja y folio, o ven_id hasta confirmar V1
    soldAt              ms                             hora de la venta
    eligibleAmount      1186.5                         subtotal elegible, fórmula 2
    points              118
    status              available | claimed | expired | online | review | voided
    token               solo mientras status = available
    generatedAt         ms, hora del servidor
    expiresAt           ms (generatedAt + 24 h)
    recovered           true si se detectó al reconectar (decisión 8)
    recoveredAt         ms
    orderRef            "GR-131", solo en facturas de pedidos online
    claimedAt           ms
```

- **El QR es** `https://tienda.sanmartinsr.com/gold/factura#t=<token>`. Es la misma dirección que lee la página de reclamo de la tienda. El token va después de `#`, así que el navegador nunca lo envía a un servidor.
- **Sin datos personales:** ni nombre, ni teléfono, ni correo, ni código de cliente, ni saldo. La app lee solo los campos de arriba e ignora cualquier otro.
- **Estados de la sección anterior:** `queued`, `showing` y `opened` se escriben como `available`; `missed` se escribe como `available` con `recovered: true`. Un estado desconocido, o `available` sin token, se muestra como En revisión. Si pasa `expiresAt` según la hora del servidor, la app lo muestra como Vencido aunque el conector todavía no lo haya cambiado.
- **El conector:**
  - pone cada factura elegible nueva en `tickets`; si `current` está libre (vacío, o su factura ya no está disponible) la pone en `current`, y si no, al final de `queue`;
  - maneja los tiempos de la sección anterior (mínimo en pantalla, pasar a la siguiente de `queue`, espera) cambiando `current` y `queue`;
  - nunca pone en `current` una factura recuperada al reconectar;
  - deja en `tickets` solo las de hoy y ayer (hora de Managua) y borra las más viejas;
  - actualiza `lastConnectorSyncAt` en cada lectura, aunque no haya ventas (por ejemplo cada 30 segundos);
  - en una anulación pone `status: voided` o borra el ticket: la app lo saca de la lista y de la pantalla.
- **Al reclamar,** la función `gold-invoice` pone `status: claimed`, `claimedAt` (la misma hora que `goldInvoices/{id}/claim/claimedAt`) y borra `token`, en una sola escritura sobre `goldDisplays/{displayId}/tickets/{invoiceId}`, con el `displayId` que el conector guardó en la factura. No crea tickets: si el conector no lo puso o ya lo borró, no escribe nada. Si esa escritura falla, el reclamo igual queda hecho y el conector lo corrige en su siguiente pasada. La pantalla muestra "Puntos acreditados" 4 segundos y pasa sola a la siguiente de la cola, aunque el conector todavía no haya cambiado `current`.
- **Descargas:** un listener por pantalla sobre un nodo chico (dos días de una caja). Ninguna consulta global.

---

## 5. Experiencia del cliente y cálculo

**Entradas:**

- "Escanear factura" dentro de Miembro Gold;
- la cámara normal del teléfono.

El QR es una dirección HTTPS, `https://tienda.sanmartinsr.com/gold/factura#t={token}`, así que funciona sin la app instalada.

**Flujo:**

1. Compra.
2. QR automático en el monitor.
3. Escaneo.
4. Vista de la factura: sucursal, caja, fecha, monto elegible y puntos.
5. Iniciar sesión, si hace falta. La factura pendiente se conserva en `sessionStorage`, nunca en el historial ni en la URL de vuelta.
6. "Sumar 124 puntos".
7. "Puntos acreditados" y el saldo nuevo.

**Abrir no es reclamar.**

- Abrir la dirección, cargar la vista o que un bot genere la vista previa **no consume** el QR.
- La vista previa es una consulta sin efectos.
- El reclamo es otra llamada, autenticada, que valida todo en el servidor.

**Cálculo.** No se calcula en el navegador. El servidor acredita exactamente los puntos guardados en la factura al registrarla, que son los que mostró el monitor. Se conserva la regla online tal cual: no cambian sus montos, sus momentos ni su fórmula.

---

## 6. QR, seguridad y un solo reclamo

> **Actualizado por la sección 13b.** Donde este texto difiere de las decisiones del dueño, valen las de 13b: el QR vale 24 horas, el saldo puede quedar negativo tras una anulación o devolución, no hay ventana de reconexión, y la base de puntos es la fórmula 2 (subtotal después de descuentos, sin IVA, servicios ni envío).

**Token.**

- 16 bytes aleatorios de `crypto.randomBytes`, en base64url (22 caracteres).
- Lo genera el conector.
- En Firebase solo se guarda su **hash** SHA-256, en `goldInvoiceTokens/{hash} → invoiceId`.
- El token completo solo vive en el QR y en el nodo del monitor que lo muestra.

**Qué viaja en el QR.** No lleva credenciales, montos ni puntos. Va en el fragmento `#`, que el navegador no envía al servidor, así que no aparece en registros de Netlify, analítica ni `Referer`.

**Función nueva `gold-invoice`** (Netlify, Admin SDK, mismo patrón que `first-order-reward.mjs`). Tiene tres acciones:

1. **`status`.** Sin sesión ni token. Devuelve solo `{ enabled, qrValidityHours }`. La tienda la llama únicamente al abrir Miembro Gold con sesión o la página de una factura, nunca en el inicio, y guarda la respuesta 5 minutos. Ante cualquier error la tienda la toma como apagado (falla cerrada) y deja Miembro Gold como estaba.
2. **`preview`.** No exige sesión. Devuelve:
   - sucursal, caja y fecha;
   - monto elegible y puntos;
   - estado;
   - si es "al portador" o está a nombre de alguien, sin decir de quién.

   No cambia nada, salvo marcar `openedAt` para que el monitor sepa que se abrió. Tiene límite por IP: 30 por hora, con la IP guardada como hash.
3. **`claim`.** Exige token de Firebase de un usuario con rol `client` y valida:
   - que el programa esté activo;
   - que la factura esté reclamable, sin vencer ni anular;
   - que la última revisión de estado del conector sea reciente;
   - la identidad del cliente.

**Límites del reclamo:**

- 5 intentos fallidos por token: el token pasa a revisión;
- 10 reclamos por cuenta por día (propuesta);
- respuesta genérica para tokens desconocidos.

**Facturas a nombre de alguien.** Si la venta tiene un cliente SICAR distinto de "Público en general" (V9), solo la reclama la cuenta cuyo `storeUsers.codigo` coincide con `cliente.clave`. Si no coincide, responde "Esta factura está a nombre de otro cliente".

**Facturas anónimas.** Se avisa antes de confirmar: "Este QR es al portador: lo puede usar quien lo escanee primero". Para más protección, el cliente puede dar su código al cajero.

**Acreditación atómica e idempotente.** Varios QR, escaneos simultáneos, reintentos o dispositivos distintos dan **un solo movimiento**, con estos pasos:

1. **Ganador único.** Transacción sobre `goldEarnRegistry/{purchaseKey}`. Si ya existe, se responde "ya acreditada" o "ya ganó puntos en línea", sin acreditar otra vez. Si no, se escribe `{ invoiceId, uid, attemptId, state: 'claiming' }`.
2. **Crédito.** Transacción sobre `storeRewardAccounts/{uid}`, con la llave existente `earnedOrderPoints/inv_{invoiceId}`. Es el mismo mecanismo de idempotencia que usan los pedidos, y el prefijo evita choques con las llaves de pedido.
3. **Movimiento.** `storeRewardTransactions/{uid}/earned_inv_{invoiceId}`, una llave fija que no se duplica.
4. **Cierre.** Registro y factura pasan a `claimed`, con el saldo resultante.

Si el proceso se corta entre pasos, el reintento del mismo usuario continúa desde donde quedó. Un reparador (en la función y en el integrador) completa los `claiming` viejos. Nunca reabre una factura para otra persona.

### Enlace del QR (contrato con el conector)

Lo implementa `src/services/goldClaimLink.js`; el conector debe generar exactamente esto:

```
https://tienda.sanmartinsr.com/gold/factura#t={token}
```

- `{token}`: 22 caracteres `[A-Za-z0-9_-]` (16 bytes en base64url). Nada más en el enlace: ni montos, ni puntos, ni datos del cliente, ni otros parámetros.
- El token va en el fragmento `#t=`. Un enlace con otro dominio, otra ruta o un token mal formado no es una factura: la tienda lo ignora.
- Al abrir la página, la tienda guarda el token en `sessionStorage` (`sanmartin_gold_invoice_claim`, 30 minutos, solo esa pestaña) y lo quita de la barra de direcciones antes de pasar a la ruta de la sucursal. Así sobrevive al inicio de sesión o a crear la cuenta, y no queda en el historial.
- La tienda lo olvida al sumar los puntos o ante cualquier respuesta final (vencido, anulado, ya usado, de otro cliente, desconocido, programa apagado). Solo lo conserva para iniciar sesión o reintentar tras un error de red o del conector.
- El token viaja únicamente en el cuerpo de un `POST` a `gold-invoice`, nunca en una dirección.
- El escáner de la tienda acepta solo estos enlaces; cualquier otro QR muestra "Ese QR no es de una factura de San Martín."

---

## 7. Compras online y presenciales

- **Pedido online:** hasta la activación sigue ganando con su regla actual (sección 1.1). Desde la activación usa la fórmula 2 (decisión 1). Detalle abajo, en "Pedidos online desde la activación".
- **Llave común:** `purchaseKey`. Es `order_{orderKey}` si la factura está vinculada a un pedido online, o `inv_{invoiceId}` si no.

**Vínculo factura ↔ pedido.**

- Si V7 muestra un vínculo cotización → venta, el vínculo es exacto. Esa venta no muestra QR y queda como `linked_online` con el `orderKey`.
- Si V7 **no** lo muestra, una venta cuyo `cli_id` es el `sicarQuote.cliId` de un pedido online del mismo día y la misma sucursal pasa a `review`. No muestra QR ni se acredita a ciegas. Las compras normales no se bloquean.

**Online después de presencial.** Antes de acreditar un pedido, `storeRewardsSync` también consulta `goldEarnRegistry/order_{orderKey}`. Si una factura vinculada ya ganó, el pedido queda como `already_earned_in_store`.

**Pedidos online desde la activación** (hecho en la rama `feature/gold-online-vencimiento`, sección 15):

- **Qué régimen tiene un pedido:** lo decide la hora en que se hizo (`order.timestamp`; si falta, el inicio del día de `fecha` en Managua). Un pedido hecho antes de `goldInvoiceSettings.activationAt`, o con `activationAt` en 0, sigue exactamente como hoy.
- **Base de la fórmula 2:** la calcula el sincronizador de cotizaciones de **cada sucursal**, que es el que tiene su MySQL, y la guarda en el pedido como `sicarQuote.goldBasis` (`buildGoldOnlineBasis`, en `src/services/goldOnlineRewards.js`). Son los productos sin IVA después de sus descuentos, sin artículos de servicio (`articulo.servicio`) y sin envío. Un cupón de la tienda que no está dentro de las líneas de SICAR (cotización sin `[CSM-P1]`) se reparte entre los productos y se descuenta sin IVA, a la tasa de cada línea.
- **El integrador de Granada** (`storeRewardsSync`, que procesa los pedidos de las tres sucursales) nunca usa la base vieja para un pedido de la fórmula 2. Si la base todavía no está, deja el pedido `pending` con `waitingFor: 'gold_basis'` y lo acredita cuando llega.
- **Una compra, un abono:** antes de acreditar, el integrador toma `goldEarnRegistry/order_{orderKey}` con una transacción (`source: 'online'`). La función `gold-invoice`, al reclamar una factura con `orderKey` (lo escribe el conector cuando la factura es de un pedido online, seguro o posible), toma la misma entrada. Si el pedido ya ganó antes de la activación, no tiene entrada: la función la crea a partir del registro del pedido. Quien llega segundo no suma: el pedido queda `already_earned_in_store`, y la factura queda `linked_online` y responde `LINKED_ONLINE` ("Este pedido ya sumó sus puntos"). La revisión de pedidos archivados también lo respeta.
- **Anulación online:** si el pedido ganó con la fórmula 2, la anulación descuenta todo lo que dio, aunque el saldo quede negativo (decisión 6). Los pedidos acreditados antes de la activación siguen deteniéndose en 0.
- **Hora del abono:** la del servidor (la hora de la PC corregida con `.info/serverTimeOffset`). Con ella empieza a contar el vencimiento.
- **Si el integrador no puede leer `goldInvoiceSettings`** (por ejemplo, antes de desplegar la regla nueva), los pedidos siguen con la regla actual y el estado del integrador lo muestra en `goldSettingsError`.

**Casos anteriores a la mejora.** El punto de inicio excluye todas las ventas previas. Los pedidos online ya acreditados no se tocan.

---

## 8. Anulaciones, devoluciones y auditoría

> **Actualizado por la sección 13b.** Donde este texto difiere de las decisiones del dueño, valen las de 13b: el QR vale 24 horas, el saldo puede quedar negativo tras una anulación o devolución, no hay ventana de reconexión, y la base de puntos es la fórmula 2 (subtotal después de descuentos, sin IVA, servicios ni envío).

- **Anulada antes del reclamo** (`status` pasa a -1). Queda `voided`: el token deja de servir y el monitor la retira.
- **Anulada después de acreditar.** Se agrega el movimiento `reversed_inv_{invoiceId}`, con su propia llave. El movimiento original **no se borra**: a diferencia del flujo online, no se elimina `earnedOrderPoints`.
  - Si el saldo alcanza, se descuenta.
  - Si los puntos ya se gastaron, **no** se crea saldo negativo: queda en `review` con "Anulación con puntos ya usados" (decisión pendiente 6).
- **Devolución parcial.** Solo si V5 demuestra que SICAR la registra. El ajuste es la diferencia de puntos, con la llave `adj_inv_{invoiceId}_{devId}`, así que no se descuenta dos veces. Si SICAR no la registra, queda el ajuste manual existente (`adjustStoreRewardPoints`) con motivo obligatorio.
- **Lo que no es anulación:** archivar un pedido, borrar una cotización, perder conexión o vencer el QR.
- **Auditoría.** Cada factura guarda:
  - sucursal, instancia, caja, `ven_id` y folio;
  - fecha SICAR y fecha de detección;
  - monto elegible, desglose, fórmula y versión, y puntos;
  - estado e historial de estados;
  - cliente: uid y clave SICAR;
  - fechas de muestra, apertura y reclamo;
  - responsable de los ajustes manuales, con motivo.

  El token completo nunca se guarda.
- **Métricas en el administrador.** Puntos online y presenciales, facturas reclamadas, pendientes, vencidas, en revisión y reversadas, con filtros por sucursal, caja y fecha.

  Se calculan del rango elegido con consultas por índice de fecha, sin escuchas globales. Muestran la última sincronización de cada conector.

  Recuperar una factura `missed` o vencida es una acción excepcional del administrador, nunca del cajero.

---

## 9. Nuevo diseño de Miembro Gold

**Aprobada por el dueño el 4 de diciembre de 2026:** la vista previa con las decisiones de la sección 13b (commit `cfc74e6`). Pendientes de esa vista: el cambio de cliente en SICAR (diagnóstico y contador) y escanear el código de barras con el lector de una caja.

La vista previa (`/preview-gold.html`) sigue **solo** la línea visual actual de la tienda:

- tokens de `src/styles/storefrontRetail.css` y `docs/storefront-design-system.md`: azul `#0044c5`, texto `#142c3c` y `#586875`, bordes `#e1e6e9`;
- dorado sobrio de Gold: `#f8f3e7`, `#614916` y `#73581e`;
- Space Grotesk;
- radios de 8 a 12 px, controles de 44 px y foco de 3 px.

**Orden de la pantalla:**

1. Identidad y puntos disponibles, en una membresía compacta.
2. "Escanear factura" como acción principal.
3. Progreso real hacia el próximo premio.
4. Premios disponibles.
5. Accesos a Mis movimientos, Mis premios y Cómo funciona.

**Cómo se muestra:**

- Reservados y pendientes aparecen solo si existen.
- El detalle de un movimiento se abre aparte.
- Sin tarjetas dentro de tarjetas, sin brillos, sin niveles nuevos y sin estadísticas inventadas.
- Usa los premios reales del catálogo semilla, con saldos simulados.
- Respeta las zonas seguras y el movimiento reducido.

**Cámara.** Se pide solo al tocar "Escanear factura". Si el permiso se niega, la alternativa es escanear con la cámara normal del teléfono, porque el QR es un enlace.

---

## 10. Firebase: costo estimado

Hay que medirlo en el emulador antes de activar. La estimación usa las ~205 ventas diarias de Granada.

| Parte | Lecturas y escrituras | Estimado por día y sucursal |
|---|---|---|
| Conector | 1 registro (~1.2 kB) + 1 índice de token + 3 cambios del monitor por factura; latido cada 30 s | ~0.5 MB de escritura |
| Monitor | 1 escucha sobre un nodo de ~1 kB | ~0.6 MB de bajada |
| Reclamo | 1 llamada de vista previa + 1 de reclamo con 4 escrituras pequeñas | Proporcional a los reclamos |
| Membresía | La de hoy: cuenta propia + 30 movimientos | Sin cambio |
| Administrador | Facturas del rango elegido, consulta por índice de fecha (~250 kB por día visto) | Solo al abrir la pantalla |

No se agregan escuchas globales, no se lee el historial completo y ninguna pantalla consulta SICAR.

---

## 11. Llave de activación, activación y reversión

**Apagado por defecto en tres lugares:**

- `goldInvoiceSettings.enabled` en `false`;
- `enableGoldInvoices` en `false` en cada integrador;
- botón "Escanear factura" oculto mientras la llave remota esté apagada.

Con la llave apagada, la función responde "Programa no disponible".

**Etapas de activación:**

1. **Sombra.** En la caja piloto, el conector detecta y calcula, pero sin tokens ni monitor. Durante una semana se comparan los montos con los reportes de SICAR.
2. **Piloto interno.** Facturas de prueba autorizadas, cuentas del personal y monitor en una caja.
3. **Público** en esa caja.
4. **Resto** de cajas y sucursales.

**Reversión.** Se apaga la llave remota:

- el monitor vuelve a la espera;
- la función rechaza;
- el botón se oculta;
- los movimientos acreditados se conservan;
- el cursor queda guardado.

**Publicaciones separadas:**

- **Reglas,** con autorización.
- **Web y funciones,** con `main`.
- **Integrador,** en cada PC de SICAR. Se reinicia con cotizaciones y archivo inactivos, como dice `gold-reservation-safety.md`.
- **Apps nativas,** solo si se agrega el escáner dentro de la app; necesita los permisos de cámara.

---

## 12. Pruebas previstas

Todas corren en el emulador o con datos simulados. Las facturas reales solo se usan con autorización. **localhost no garantiza aislamiento de producción.**

| Área | Casos |
|---|---|
| Conector | Venta válida, montos límite (justo debajo y arriba de 1 punto), varias cajas, ventas consecutivas, reinicio con cursor, reconexión dentro y fuera de la ventana, `ven_id` repetido entre sucursales, venta anulada antes de mostrarse |
| Cola y monitor | Ráfaga de 5 ventas, tiempo mínimo, "+N en espera", reclamo mientras se muestra otra, vencimiento, desconexión y vuelta, ningún dato personal en pantalla |
| QR | Vista previa sin efecto (y vista previa de bots), token desconocido, vencido, anulado, intentos excedidos, sin token en registros |
| Reclamo | Doble escaneo, 10 reclamos simultáneos del mismo QR, dos cuentas a la vez, reintento tras corte entre registro y crédito, entre crédito y movimiento y entre movimiento y cierre, cliente incorrecto, factura al portador, login desde un QR viejo dentro y fuera de la vigencia |
| Online + presencial | Pedido acreditado y luego factura vinculada; factura reclamada y luego pedido Enviado; vínculo dudoso en revisión; pedidos anteriores al punto de inicio sin cambios |
| Anulación y devolución | Anulada antes y después; puntos ya gastados en revisión; devolución parcial repetida sin doble descuento |
| Existentes | Las 20 de `test:store-reward-reservations`, `test:store-reward-status`, `test:order-traceability`, `build` y los controles de `AGENTS.md` |

---

## 13. Decisiones pendientes

1. **Monto elegible en tienda.** ¿Con IVA y después de descuentos, sin artículos de servicio, igual que online? Depende de V1 y V4.
2. **Vigencia del QR.** Propuesta: 2 horas. Otra opción: hasta el cierre del día.
3. **Tiempos del monitor.** Propuesta: 20 segundos mínimo, 3 minutos máximo sin cola y 4 segundos de "Puntos acreditados".
4. **Facturas de "Público en general".** ¿QR al portador con aviso? ¿Desde qué monto mínimo?
5. **Factura con cliente sin cuenta de tienda,** o en Masaya o Nindirí sin códigos TV. ¿Revisión, o al portador?
6. **Anulación con puntos ya gastados.** Propuesta: revisión del administrador. Además: ¿cuánto tiempo se vigilan anulaciones después del reclamo? Propuesta: 30 días.
7. **Devoluciones parciales.** Automáticas solo si V5 lo permite. Si no, ajuste manual.
8. **Reconexión.** Propuesta: lo de menos de 30 minutos entra a la cola; lo demás queda como `missed`, recuperable por el administrador.
9. **Vencimiento de puntos.** Hoy no se aplica aunque esté configurado en 6 meses. ¿Se mantiene así?
10. **Punto de inicio y piloto.** ¿Qué sucursal y qué caja?
11. **Usuario MySQL de solo lectura.** ¿Quién lo crea en cada PC de SICAR?
12. **Monitores.** Equipo, dirección (`admintv…/caja/{id}`) y cuentas de monitor.
13. **Ventas de pedidos online.** ¿Sin QR (propuesta) o con el mensaje "Tus puntos llegan con tu pedido"?
14. **Escáner dentro de la app.** ¿Primero solo web (cámara del navegador y cámara normal), o plugin nativo con publicación de Android e iPhone?
15. **Código de cliente en la membresía.** ¿Solo texto, o también código de barras para el cajero?
16. **"Puntos pendientes".** ¿Se muestran las facturas en revisión a nombre del cliente?

---

## 13b. Decisiones del dueño (4 de diciembre de 2026)

Respuestas a las 16 decisiones de la sección 13. Todas las propuestas y confirmaciones de esta tabla quedaron **aprobadas por el dueño** el mismo día.

| # | Decisión | Consecuencia en el diseño |
|---|---|---|
| 1 | Puntos sobre el **subtotal después de descuentos, sin IVA y sin servicios**, **igual para tienda y online** (confirmado). | Una sola base para las dos formas de compra: lo que el cliente pagó antes de impuestos, sin artículos de servicio (`articulo.servicio`) y sin envío. Los pedidos online dejan de usar el total de la cotización menos el envío. **Aprobado:** la base nueva es la versión 2 de la fórmula y rige desde la activación (1 de enero de 2027). Los movimientos anteriores no se recalculan. El cambio online se hace en el integrador de Granada (`storeRewardsSync`), con las columnas sin IVA que confirme el diagnóstico (A6, A7). En artículos con IVA el cliente suma algo menos que hoy, así que hay que explicarlo en "Cómo funciona". |
| 2 | El QR **dura un día**. En la plataforma se elige el ticket con **doble clic** y se abre su QR. | La vigencia es de 24 horas desde que se genera el QR. La pantalla de caja muestra sola la factura nueva y, además, tiene la lista de tickets del día de esa caja. Con doble clic se vuelve a abrir el QR de un ticket anterior, que sigue siendo el mismo QR de esa factura. |
| 3, 4, 11 | Al reclamar una factura a **Público en general**, la factura pasa a nombre del cliente **en SICAR y en el ERP**. La conexión lee y además cambia el cliente. | **Cambia la regla original de solo lectura, por decisión del dueño.** Ver "Escritura del cliente en SICAR" abajo. |
| 5 | La **cuenta de la tienda es obligatoria**. | Solo se reclama con sesión iniciada. El QR al portador solo existe para facturas a Público en general, y quien reclama primero queda como dueño de la factura. |
| 6 | Se **permiten puntos negativos**. | Si se anula o devuelve una factura cuyos puntos ya se gastaron, el saldo queda negativo. Con saldo negativo no se canjean premios, y las compras nuevas lo van compensando. **Aprobado:** que también aplique a las anulaciones de pedidos online, que hoy dejan el saldo en 0. |
| 7 | Devoluciones parciales: **pidió recomendación**. | **Aprobado:** se recalculan los puntos de la factura con lo que queda después de la devolución y se descuenta la diferencia. Así nunca se quita más de lo que se dio. Cada devolución se registra una sola vez, por su número de documento, como movimiento de ajuste ligado a la factura, y el movimiento original nunca se borra. Si la devolución llega antes del reclamo, el QR solo da los puntos de lo que quedó, y una factura devuelta completa deja de valer. |
| 8 | Al **reconectar**, se actualiza todo lo pendiente. | Sin ventana de pérdida: el conector procesa todas las facturas desde su último punto. **Aprobado:** las atrasadas no se muestran en el monitor, pero quedan en la lista del día para abrirlas con doble clic, y valen un día desde que se generan. |
| 9 | **Vencimiento:** después de 3 meses sin acumular, se quitan 100 puntos por mes. | **Aprobado:** la inactividad se cuenta desde la última vez que el cliente ganó puntos, online o en tienda, y nunca desde antes de la fecha de activación, para que nadie pierda puntos el día del lanzamiento. El vencimiento se detiene en 0 y no genera saldo negativo. Solo afecta puntos disponibles, nunca los reservados para un premio. Se avisa una semana antes, por la app o por notificación, y cada descuento queda como movimiento "Vencimiento". Reemplaza a `pointsExpirationMonths`, que hoy no se aplica. |
| 10 | **Piloto:** Granada, Caja 3, desde el 1 de enero. | El punto de inicio es la primera venta de la Caja 3 del 1 de enero de 2027. En diciembre, el conector corre en modo silencioso para compararlo con SICAR. |
| 12 | La pantalla de caja es una **laptop**. | Navegador a pantalla completa, con una cuenta de pantalla limitada a esa caja. La pantalla tiene que mirar al cliente; si no, conviene un monitor externo. |
| 12b | La pantalla de caja es **una app descargada** donde salen los QR, y se puede **elegir otro ticket** para presentarlo (4 de diciembre de 2026). | App web instalada ("Puntos Gold") en la laptop, en `admintv.sanmartinsr.com/caja`, con su ícono, su ventana, pantalla completa y actualización automática. Elegir un ticket de la lista (doble clic, Enter o Mostrar) lo pone en el centro de la pantalla; una factura nueva no lo reemplaza, solo avisa. **Aprobado** (con la vista previa, el mismo día): vuelve sola a la factura nueva después de 3 minutos sin uso. Detalle en la sección 4. |
| 13 | Los pedidos online ya ganan puntos, y online y tienda son **los mismos puntos**. | Un solo saldo. La factura de un pedido online no muestra QR: muestra "Este pedido ya sumó sus puntos". **Aprobado.** |
| 14 | Escanear **también desde la app**. | Hace falta una versión nueva de Android y iPhone con acceso a la cámara. Es una publicación aparte. |
| 15 | Código de cliente: **texto y código de barras**. | Los dos en la membresía. |
| 16 | **Mostrar puntos pendientes.** | Se muestran los puntos de facturas detectadas que todavía no se reclamaron o están en revisión. |
| 17 | **El conector escribe en Firebase con la cuenta que ya usa el integrador de SICAR**, limitada a su sucursal (aprobado el 4 de diciembre de 2026). | Rol `service` con `branchId`: solo crea y actualiza las facturas, el estado del conector y la pantalla de su sucursal. No acredita puntos: eso lo hace solo la función `gold-invoice` con el SDK de administrador. Las reglas exactas se escriben con el conector, porque dependen del diagnóstico. Se descartan la llave de administrador en cada PC y una llave nueva por sucursal. |
| 18 | **Solo un administrador prende o apaga el programa** desde Delivery Manager (aprobado el 4 de diciembre de 2026). | Regla de escritura de administrador en `goldInvoiceSettings`, con cada campo validado. Las reglas de Gold se publican solas, sobre las reglas actuales de producción y sin los cambios de seguridad pendientes, que van con la nueva versión. |

**Aprobado el 17 de diciembre de 2026:**

- **Permiso de cámara** (`Permissions-Policy: camera=(self)`): la tienda puede pedir la cámara, solo en su propio dominio y solo al tocar "Escanear factura".
- **"Cerrar sesión" en la pantalla de caja** solo en las pantallas de error y de espera, nunca mientras muestra un QR.
- **Apps de Android y iPhone** (decisión 14): hasta la versión con su propio escáner, "Escanear factura" no abre la cámara y explica cómo escanear con la cámara del teléfono. La factura se abre en la tienda web, con la misma cuenta.

### Hecho: escáner dentro de las apps (18 de diciembre de 2026)

Es el trabajo de la "versión con su propio escáner" de la nota anterior. Está en la rama `feature/gold-escaner-app` y sale con la próxima versión de las apps de Android e iPhone. Las apps instaladas hoy no cambian: llevan su propia copia de la tienda.

- **Plugin:** `@capacitor/barcode-scanner` 3.1.6, el oficial de Capacitor y la última versión para Capacitor 8 (la 3.1.7 ya pide Capacitor 9). Abre su propia pantalla de cámara, solo QR y cámara trasera, en Android y en iPhone.
- **Pantalla** (`GoldInvoiceScanner.jsx` y `goldAppScanner.js`): en la app, "Escanear factura" abre el escáner enseguida, como la cámara de la web. El texto leído pasa por el mismo `parseGoldClaimUrl` y abre la misma hoja de la factura. Si el cliente cancela, queda el botón "Escanear el QR de la caja". Otro QR muestra "Ese QR no es de una factura de San Martín.". Sin permiso de cámara explica cómo activarlo en los ajustes del teléfono y cómo usar la cámara normal, con "Probar de nuevo". Una app sin el plugin muestra las instrucciones de antes. `goldAppScanner.js` habla con el plugin nativo directamente y solo se descarga dentro de la app (833 bytes): no se importa el paquete, porque su parte web trae `html5-qrcode`, que la tienda no usa. En la web cambian solo la pantalla de la tienda (+2,3 KB) y la política de privacidad; el inicio y el CSS son iguales.
- **Android:** `minSdkVersion` sube de 24 a 26 (Android 8.0), porque la biblioteca del escáner lo exige. Los teléfonos con Android 7 ya no reciben versiones nuevas; conservan la que tienen. La biblioteca agrega el permiso `CAMERA`; el manifiesto de la app declara la cámara como opcional (`uses-feature ... required="false"`), para que Google Play no oculte la app a equipos sin cámara.
- **iPhone:** el paquete Swift de la app (`CapApp-SPM`) incluye el plugin, que pide iOS 15, igual que la app. `Info.plist` tiene el texto del permiso: "Usamos la cámara solo para leer el QR de tu factura en la caja y sumar tus puntos Miembro Gold. No tomamos ni guardamos fotos."
- **Privacidad:** la política tiene la sección "Camara para Miembro Gold" (solo para leer el QR, sin fotos ni galería). Antes decía que la app no pide la cámara; ahora la pide solo para esto. Al publicar las apps hay que declarar el uso de la cámara en Google Play (seguridad de los datos) y en App Store Connect (privacidad), sin datos recopilados.
- **Pruebas:** `test:gold-tienda` suma tres casos con la app simulada en el navegador (el puente nativo de Capacitor, sin el teléfono): el escáner se abre una sola vez al entrar, la cancelación, otro QR, el QR propio que acredita, sin permiso, el error y la app sin plugin. `test:ios-config` revisa el paquete Swift y el texto de la cámara; `test:retail-profile` acepta la cámara solo para el QR y sigue sin galería ni almacenamiento.
- **No se pudo probar aquí:** compilar Android (no hay SDK de Android) ni iPhone (no hay Xcode). Se prueba con los flujos de GitHub (`android-release.yml`, `ios-build.yml`) y en un teléfono real antes de publicar.

### Escritura del cliente en SICAR (decisiones 3, 4 y 11)

- **Qué cambia:** solo el cliente de la venta, y el nombre si SICAR lo guarda en la venta. Nunca totales, artículos, estado ni fechas.
- **Cuándo:** solo si la venta es válida (no anulada), está a nombre de Público en general, y el reclamo lo confirmó una cuenta con sesión iniciada.
- **Cliente:** tiene que existir en el catálogo de clientes de SICAR, con su código de tienda. Hoy la sincronización de clientes corre solo en Granada, así que alcanza para el piloto. Para Masaya y Nindirí hay que activarla después.
- **Permisos:** un usuario MySQL propio que solo puede leer, y actualizar únicamente la columna de cliente de `venta` (MySQL permite permisos por columna). No se usa el usuario administrador.
- **Auditoría y reversión:** se guarda el antes y el después de cada cambio, y se puede revertir.
- **A confirmar antes de programarlo:**
  - qué columnas guardan el cliente de la venta, con el informe de diagnóstico (A4);
  - si hay factura electrónica o documentos fiscales que no se deban modificar (A2 y G);
  - que el contador apruebe cambiar el cliente de una factura ya emitida;
  - en el ERP: qué sistema es y si su API permite cambiar el cliente de una venta, o si lo toma solo de SICAR.
- **Si SICAR o el contador no lo permiten:** el vínculo se guarda solo en Firebase y la factura queda como está.

## 14. Riesgos

- **El esquema real de SICAR puede no tener caja, folio, devoluciones o el vínculo con la cotización** (V1, V5 y V7). Sin el vínculo, las ventas de clientes con pedido online del día quedan en revisión.
- **QR al portador:** quien fotografíe el monitor puede reclamar. Lo mitigan el monitor de cara al cliente, el tiempo corto, las facturas a nombre del cliente y los límites de intentos.
- **El integrador usa `root` hoy.** El conector nuevo no debe arrancar sin el usuario de solo lectura.
- **Varias PC.** Cada sucursal necesita su actualización y su reinicio del integrador, y un integrador caído atrasa los QR. El monitor muestra la última sincronización.
- **Reloj.** El de la PC de SICAR puede estar mal. Por eso vigencias y vencimientos usan la hora del servidor.
- **Cámara en iPhone.** La cámara de WKWebView dentro de la app necesita una publicación nativa. La primera etapa usa la cámara normal y la web.

---

## 15. Orden de implementación

### Hecho: primera etapa, sin depender de SICAR (4 de diciembre de 2026)

Todo local y apagado. No se publicó nada, no se desplegaron reglas y no se tocó SICAR ni datos reales.

- **Fórmula y cálculos** (`src/services/goldInvoiceCore.js`, sin Firebase):
  - fórmula 2: monto elegible a partir de las líneas que entregará el conector (sin servicios ni envío, después de descuentos y sin IVA; el descuento de la factura se reparte por monto);
  - los puntos usan la misma fórmula que los pedidos online, ahora en `src/services/storeRewardFormula.js` (`storeRewards.js` la reexporta sin cambios);
  - devoluciones parciales y anulaciones: se descuenta solo la diferencia, una vez por documento;
  - vencimiento: desde la última ganancia o la activación, 100 por mes después de 3 meses, se detiene en 0, no toca reservados, aviso una semana antes.
- **Datos y reglas** (`firebase.database.rules.json`): `goldInvoiceSettings` (nace apagado), `goldInvoices`, `goldInvoiceTokens`, `goldEarnRegistry`, `goldConnectorState`, `goldDisplays` y `goldInvoiceLimits`. Los clientes no leen ni escriben nada de esto; el administrador lee; la pantalla de caja lee solo su propio nodo; todo se escribe con el Admin SDK.
- **Función `gold-invoice`** (`netlify/functions/gold-invoice.mjs` y `_shared/goldInvoiceLedger.mjs`):
  - `preview` sin sesión y `claim` con la cuenta de la tienda;
  - apagada responde "Programa no disponible";
  - un solo movimiento aunque haya reintentos, cortes o escaneos simultáneos;
  - límites por IP (como hash), por cuenta y por factura;
  - en una factura a Público en general, el reclamo solo deja anotado `sicarCustomerUpdate: 'pending'`: no escribe en SICAR.
  - Ayudas para el conector: anulación (`voidGoldInvoice`), devolución parcial (`applyGoldInvoiceReturn`) y reparación de reclamos cortados (`repairStaleGoldClaims`).
- **Saldo negativo en el código actual** (`src/services/storeRewards.js`): el saldo ya no se recorta a 0 al leerlo; una anulación online nunca borra un saldo negativo; un ajuste manual positivo puede reducirlo. Con los datos de hoy no cambia nada, porque ningún saldo es negativo.
- **Pruebas:** `npm run test:gold-invoice` con el emulador (`firebase.gold-invoice-test.json`, puertos 19350 a 19352).

### Hecho: la tienda (rama `feature/gold-tienda`, 14 de diciembre de 2026)

Local y apagado, como la etapa anterior. Con `goldInvoiceSettings.enabled` en falso la tienda se ve igual que la publicada (34179f5): 13 estados de la tienda en escritorio y teléfono, Miembro Gold incluido, a 0 px.

- **Acción `status`** en `gold-invoice` (sección 6).
- **Página de la factura** (`src/components/gold/GoldInvoiceClaimSheet.jsx`), en `tienda.sanmartinsr.com/gold/factura#t=…` (contrato en "Enlace del QR"):
  - vista previa: sucursal y caja, factura, fecha, subtotal elegible, puntos y hasta cuándo vale el QR, con la nota "Subtotal después de descuentos, sin IVA, servicios ni envío";
  - aviso de "Público en general" cuando corresponde;
  - iniciar sesión o crear cuenta sin perder la factura;
  - confirmar ("Sumar N puntos", a la cuenta y código que se muestran) y resultado con el saldo nuevo;
  - un mensaje propio para cada respuesta de la función: apagado, desconocido, vencido, anulado, devuelto, pedido en línea, ya usado, de otro cliente, en revisión, fuera de alcance, sin puntos, conector sin revisar, límite diario, límite de vistas, sin cuenta de tienda, sesión vencida y sin conexión;
  - "La factura quedó a tu nombre" **no se muestra** hasta aprobar el cambio de cliente en SICAR (decisiones 3, 4 y 11).
- **Miembro Gold nuevo** (`src/components/gold/GoldInvoiceMember.jsx`, dentro de `StoreRewardsSheet`), solo con el programa encendido y sesión iniciada:
  - aviso de saldo negativo (canje bloqueado) y aviso de vencimiento;
  - puntos pendientes y reservados, solo si existen;
  - "Escanear factura";
  - "Tu código de cliente" en texto y en Code 128 (`src/services/code128.js`, el mismo de la vista previa);
  - movimientos con su detalle (factura, sucursal y caja, subtotal elegible, versión del cálculo, saldo después) y "Cómo funciona".
  - Lee solo nodos propios: `storeRewardAccounts/{uid}`, `storeRewardTransactions/{uid}` (los mismos de hoy) y `goldPendingInvoices/{uid}`. Ninguna consulta global.
- **Escáner** (`src/components/gold/GoldInvoiceScanner.jsx`): usa `BarcodeDetector` del navegador; la cámara se pide solo al tocar "Escanear factura" y se apaga al cerrar. Sin detector (Safari, por ejemplo) o sin permiso muestra "Abrí la cámara de tu teléfono y apuntá al QR de la pantalla de caja". Las apps Android e iPhone tienen su propio escáner en la rama `feature/gold-escaner-app` (ver «Hecho: escáner dentro de las apps»).
- **Puntos pendientes:** nodo nuevo `goldPendingInvoices/{uid}/{invoiceId} = { reference, branchId, tillId, points, status ('claimable' o 'review'), createdAt }`. Lo escribirá el servidor (conector o función) para facturas a nombre del cliente que todavía no escaneó; el cliente solo lee el suyo. Regla nueva en `firebase.database.rules.json` (requiere desplegar reglas).
- **Aviso de vencimiento:** campo `storeRewardAccounts/{uid}/goldExpiryNotice = { at, points }`, que escribirá la tarea diaria de vencimiento. La tienda lo muestra mientras `at` sea futuro.
- **Cámara:** la cabecera `Permissions-Policy` pasa de `camera=()` a `camera=(self)` en `netlify.toml` y `firebase.json`. Sin ese cambio el navegador bloquea la cámara en la tienda. Aplica a los cinco dominios; solo la tienda la usa.
- **Pruebas:**
  - `npm run test:gold-invoice` suma `status` (apagado, encendido, sin datos de más, sin efectos) y la regla de `goldPendingInvoices`;
  - `npm run test:gold-tienda`, nueva: el navegador contra una compilación QA de la tienda y los emuladores (`firebase.gold-tienda-test.json`, proyecto `demo-gold-tienda`, puertos 19360 a 19363). Cubre apagado (la página lo dice; el inicio no llama a la función; Miembro Gold queda como antes), vista previa, inicio de sesión, reclamo y saldo, Miembro Gold nuevo y detalle, el mismo QR otra vez, vencido, pedido en línea, de otro cliente, desconocido y el escáner con y sin detector. La función corre en el mismo proceso con el emulador; nada sale a producción.

### Hecho: app de caja "Puntos Gold" (rama `feature/gold-caja-pwa`, local)

Sin publicar. No necesita SICAR: lee el nodo de la pantalla de arriba.

- **Ruta** `admintv.sanmartinsr.com/caja/` (`src/apps/caja/`). Se carga en su propio paquete; la tienda y las otras rutas no cambian. Con una cuenta `gold_display` abre la pantalla de su caja; con cualquier otra cuenta dice "Esta pantalla es solo para la caja".
- **Pantalla** como la vista previa aprobada: QR automático de la factura nueva, lista Hoy/Ayer, elegir con doble clic, Enter o Mostrar, aviso de factura nueva, "Puntos acreditados" 4 segundos, vuelve sola después de 3 minutos sin uso, mensajes de los estados sin QR, aviso "Sin conexión" con la última lista y "Puntos por factura está apagado".
- **App instalable** solo en `/caja/`: manifiesto "Puntos Gold" (pantalla completa, con ventana como respaldo), íconos del logo Miembro Gold, service worker que guarda solo el armazón (nunca tokens ni facturas) y pantalla siempre encendida.
- **Cuentas de pantalla:** `scripts/goldDisplayAccount.mjs` crea el usuario `<usuario>@caja.auth.sanmartinsr.local` y su `userRoles` (`role: gold_display`, `displayId`). Por ahora **solo funciona con los emuladores**; la contraseña se pasa en `GOLD_DISPLAY_PASSWORD`, nunca en la línea de comandos:

  ```
  GOLD_DISPLAY_PASSWORD=... firebase emulators:exec --only auth,database --project demo-comanda \
    --config firebase.gold-caja-test.json \
    "node scripts/goldDisplayAccount.mjs --username granada-caja3 --display granada_caja3"
  ```

  Crear las cuentas reales necesita autorización del dueño.
- **Pruebas:** `npm run test:gold-caja` con el emulador (`firebase.gold-caja-test.json`, puertos 19370 a 19373) y Playwright. Simula al conector con el Admin SDK y lee el QR de la pantalla con un decodificador.

### Hecho: integración y correcciones (14 de diciembre de 2026)

- Las ramas `feature/gold-tienda` y `feature/gold-caja-pwa` quedaron unidas en `feature/gold-sicar-qr`.
- **El dueño de una factura lo decide solo el servidor.** En un mismo proceso, una lectura de una ruta vigilada y la primera pasada de una transacción incluyen escrituras que el servidor todavía no aceptó. Un reclamo podía contestar "ya usada" al dueño real (la falla intermitente de la prueba de dos cuentas), y en teoría acreditar a quien todavía no había ganado. Ahora ninguna transacción del libro se cancela por lo que ve: vuelve a escribir el mismo valor y el servidor lo confirma o la repite con su valor. El registro se consulta así (`confirmedRegistry`) y el abono pasa siempre por su transacción. La prueba nueva usa una segunda app sin conexión y falla con el código anterior.
- **El reclamo marca el ticket de la pantalla** (sección 4, "Nodo de la pantalla").

### Hecho: conector (rama `feature/gold-conector`, 16 de diciembre de 2026)

Local, sin publicar; nada corrió contra SICAR ni Firebase reales. El detalle está en la sección 3, en "Implementado".

- **Conector** con modo sombra y en vivo. Todo el SQL está en `scripts/goldSicarQueries.mjs`, con marcas de lo que falta confirmar.
- **Escritura con la cuenta de servicio de la sucursal** (decisión 17), con reglas nuevas en `firebase.database.rules.json`:
  - `goldInvoiceSettings`: lectura de `service`;
  - `goldInvoices/$invoiceId`: `service` lee y **crea** (no modifica ni borra) solo las de su sucursal (`{sucursal}_`), con todos los campos validados; una `claimable` exige su token en la misma escritura;
  - `goldInvoiceTokens/$tokenHash`: `service` solo crea, nunca lee. Cada lado comprueba al otro en la misma escritura;
  - `goldConnectorState/$branchId`: `service` lee y escribe solo la suya, con campos fijos;
  - `goldDisplays/$displayId`: `service` lee y escribe solo las de su sucursal, con campos y estados fijos; la cuenta `gold_display` sigue leyendo solo la suya.

  Las pruebas demuestran las negaciones: otra sucursal, cliente, pantalla, modificar o borrar una factura, `claimable` sin token, token sin factura, campos de más, `points` decimal y leer tokens.
- **Acciones nuevas en `gold-invoice`:** `connector_void`, `connector_return` y `connector_repair`. Piden el token de sesión, rol `service` y su sucursal; `repairStaleGoldClaims` acepta `branchId`.
- **Sesión aparte opcional** para el conector (`createScriptFirebaseSession` en `firebaseScriptAuth.mjs`), sin cambiar la del integrador.
- **Pruebas:** `npm run test:gold-connector`, 219 comprobaciones.

**Entregable de reglas:** `entregas/firebase-gold/reglas-firebase-con-gold.json` (fuera de este repositorio) ya las incluye desde la versión del 16 de diciembre (ver "Hecho: ramas unidas"). Son las reglas de `service` de arriba, en estas rutas:

- `goldInvoiceSettings/.read`;
- `goldInvoices/$invoiceId`;
- `goldInvoiceTokens/$tokenHash`;
- `goldConnectorState/$branchId`;
- `goldDisplays/$displayId`.

### Hecho: pedidos online y vencimiento (rama `feature/gold-online-vencimiento`, 16 de diciembre de 2026)

Local y apagado. No se publicó nada, no se desplegaron reglas y no se tocaron datos reales ni SICAR.

- **Pedidos online** (sección 7, "Pedidos online desde la activación"): `scripts/storeRewardsSync.mjs`, `scripts/sicarQuoteSync.mjs`, `src/services/goldOnlineRewards.js`, `src/services/storeRewards.js` y `netlify/functions/_shared/goldInvoiceLedger.mjs`.
  - **Depende del diagnóstico (A6, A7).** La base sin IVA sale de las columnas que ya lee la cotización (`detallecot.importeSin`, después del descuento de cada línea) y de `articulo.servicio`, que ahora se agrega a esa consulta. Está aislado en `buildGoldOnlineBasis` con la marca "MAPEO PENDIENTE DEL DIAGNÓSTICO DE SICAR" y la versión `GOLD_ONLINE_BASIS_MAPPING`. Si el diagnóstico muestra otra columna o que el descuento del encabezado (`cotizacion.descuento`) también cuenta, se cambia solo ahí.
  - **Antes de la activación hay que actualizar también los integradores de Masaya y Nindirí** (el sincronizador de cotizaciones calcula la base). Sin eso, sus pedidos de la fórmula 2 quedan esperando la base y no suman.
  - **El cálculo que la tienda muestra antes de pagar sigue con la fórmula actual.** Desde la activación puede mostrar algo más de lo que se acredita. Queda para la pantalla de la tienda.
- **Vencimiento (decisión 9):** función programada de Netlify `gold-expiry` (`netlify/functions/gold-expiry.mjs` y `_shared/goldExpiry.mjs`), cada hora a los :17 (UTC), con el Admin SDK.
  - **Por qué en Netlify y no en el integrador:** usa la hora del servidor; no depende de que la PC de Granada esté encendida ni de su reloj; usa el mismo SDK de administrador que el libro de `gold-invoice`, sin reglas nuevas para el integrador, y se publica con la página. Netlify corre las funciones programadas solo en la versión publicada, con un límite de 30 segundos: cada corrida trabaja unos 20 y deja el resto para la hora siguiente. Todo paso es idempotente.
  - **Apagado** mientras `goldInvoiceSettings.expiry.enabled` no sea verdadero o no haya pasado `activationAt`. Entonces cada corrida lee solo ese nodo y el estado de la tarea, y no escribe nada.
  - **Sin descargas globales:** cada cuenta guarda `goldExpiryCheckAt`, cuándo la tarea debe volver a mirarla, con `.indexOn` en `storeRewardAccounts`. La tarea pide solo las cuentas vencidas. Lo ponen en "ahora" todas las formas de ganar (pedido online, QR en tienda, ajuste manual positivo) y una reserva liberada. Una cuenta en 0 y sin reservas sale del índice. La única lectura completa es una pasada paginada, una vez por activación y configuración de vencimiento, que marca las cuentas con puntos (`goldExpiryJob/seed`).
  - **Cálculo:** desde la última ganancia que todavía tiene puntos, o desde la activación si es más reciente. Después de 3 meses quita 100 por mes, se detiene en 0 y nunca toca los reservados ni un saldo negativo. Los meses que pasan con solo puntos reservados se consumen sin quitar nada. Aviso una semana antes en `goldExpiryNotice = { at, points }`, que se borra al ganar. Cada descuento es un movimiento "Vencimiento" (`type: 'expired'`) con llave `exp_{anchorAt}_{mes}`; si una corrida se corta, la siguiente escribe el movimiento que falta (`goldExpiryState.unrecorded`).
  - **Apagar y volver a encender** nunca quita de golpe los meses en que estuvo apagado (`goldExpiryJob/enabledSince`).
  - Campos nuevos de la cuenta, que `normalizeStoreRewardAccount` conserva: `goldExpiryCheckAt`, `goldExpiryState` y `goldLastManualEarnAt`. El registro de cada abono guarda `awardedAt`, `formulaVersion` y `eligibleAmount`.
- **Reglas nuevas** (en `firebase.database.rules.json`; ya están en el paquete de reglas de Gold del 16 de diciembre):
  - `goldInvoiceSettings`: también la lee el rol `service`;
  - `goldEarnRegistry/order_*`: el integrador (administrador o `service`) crea y actualiza solo su entrada `source: 'online'` del mismo pedido y cliente, la lee una por una y nunca toca las de facturas ni lista el registro;
  - `storeRewardAccounts`: `.indexOn: ["goldExpiryCheckAt"]`, y `goldLastManualEarnAt` debe ser una hora que no esté en el futuro;
  - `goldExpiryJob`: lo lee el administrador; nadie lo escribe desde la app.
- **Por confirmar con el dueño:**
  - un ajuste manual positivo cuenta como ganancia y reinicia el vencimiento (así quedó; un ajuste negativo no);
  - el vencimiento tiene su propio interruptor (`expiry.enabled`), aparte de Puntos por factura;
  - un pedido sigue la fórmula de la hora en que se hizo, no la de la hora en que se envió.
- **Pruebas** con el emulador (`firebase.gold-online-test.json`, puertos 19400 a 19402):
  - `npm run test:gold-online`: proyecto `demo-gold-online`; régimen antes y después de la activación, esperar la base, abono único con el QR en los dos órdenes y en simultáneo, anulación negativa, reglas y campos que sobreviven;
  - `npm run test:gold-expiry`: proyecto `demo-gold-expiry`; una temporada con reloj simulado (aviso, primer descuento, meses siguientes, se detiene en 0, reservados, repetir la corrida, base de activación, ganar online, por QR y por ajuste manual), apagar y encender, cambio de configuración, corrida cortada y la función programada.

### Hecho: Puntos por factura en Delivery Manager (rama `feature/gold-admin`, local)

Sin publicar y sin desplegar nada. El programa sigue apagado: la pantalla solo cambia `goldInvoiceSettings` cuando un administrador guarda.

- **Ruta** `admintv.sanmartinsr.com/fidelizacion/facturas`, pestaña "Puntos por factura" junto a Miembro Gold (`src/apps/internalRoutes.js`). Solo el rol `admin`: un administrador de sucursal o un operador vuelve a su inicio, y sin sesión pide iniciar sesión. Las reglas siguen siendo la autorización real: `goldInvoiceSettings` y `goldInvoices` ya eran solo de administrador. La pantalla (`src/apps/manager/gold/`) se carga en su propio paquete y sus estilos solo afectan a sus clases (`gi-`).
- **Programa** (secciones 11 y 13b, decisión 18): dice claramente "Apagado" y qué significa. "Encender programa…" pide marcar "Entiendo lo que cambia para los clientes" en una ventana que explica, con las cajas y la fecha guardadas, qué ven los clientes, la pantalla de caja y la tienda. No deja encender sin fecha de inicio ni cajas guardadas, ni con cambios sin guardar. Apagar también pide confirmación. Solo escribe `enabled`, `updatedAt` y `updatedBy`.
- **Configuración** sobre `goldInvoiceSettings`, con los mismos límites que la regla: fecha de inicio (medianoche de Managua; si es el mismo día se conserva la hora guardada), vigencia del QR (1 a 72 horas), facturas por cuenta al día (1 a 100), intentos fallidos por factura (1 a 20), consultas por hora (1 a 1000), minutos sin revisión del conector (1 a 120) y cajas activas (`scope/{sucursal}/{caja}`). Guardar nunca enciende ni apaga. La fórmula 2 y el vencimiento se muestran fijos; guardar conserva `expiry.enabled` como esté (el vencimiento tiene su propio interruptor y este formulario no lo cambia).
- **Conectores** desde `goldConnectorState/{sucursal}`. Contrato con el conector (confirmado al unir las ramas): `mode` (`shadow` o `live`), `lastStatusCheckAt` (última revisión de anulaciones, la misma que usa el reclamo para `CONNECTOR_STALE`), `lastHeartbeatAt`, `cursor` (número), `startVenId`, y `lastError` (texto) con `lastErrorAt`. Marca "Atrasado" con más de `maxConnectorStalenessMinutes` sin revisión.
- **Facturas de hoy y ayer** (día de Managua): una consulta por día con `orderByChild('detectedAt')`, `startAt`/`endAt` y como máximo 300 facturas; la cola "En revisión" usa `orderByChild('status')`, `equalTo('review')` y como máximo 50. El detalle escucha solo esa factura mientras está abierto. Filtro por estado, búsqueda por factura o código de cliente y detalle con sucursal y caja, venta en SICAR, subtotal elegible y su cálculo, puntos, historial y el reclamo (código de cuenta de la tienda, nunca nombre ni teléfono). El token y su hash nunca llegan a la pantalla.
- **Acciones del administrador**, dentro de la función `gold-invoice` (`netlify/functions/_shared/goldInvoiceAdmin.mjs`; se verifica `userRoles/{uid}/role === 'admin'` en el servidor):
  - `adminRecover` (excepcional): solo una factura vencida sin reclamar cuyo ticket de pantalla todavía existe (hoy o ayer). Genera un token nuevo, invalida el anterior, reinicia la vigencia y actualiza el ticket de la pantalla. Pide un motivo que queda en el historial (`recoveries` y `statusHistory`).
  - `adminResolve`: una factura en revisión queda "Puede reclamarse" (vuelve a disponible, reinicia los intentos fallidos y recibe un QR nuevo con la vigencia completa en su ticket de la pantalla, porque el conector no genera QR para una factura en revisión; el anterior deja de servir y, como al recuperar, el ticket tiene que existir) o "Es de un pedido en línea" (`linked_online`; la pantalla muestra "Ya sumó online"). También pide motivo.
  - **Con el conector:** después de una recuperación el ticket de la pantalla tiene un token nuevo. El conector solo escribe un ticket completo al registrar la factura; después cambia campos sueltos. Al vencer un ticket lo hace con una transacción sobre la copia del servidor, para no borrar un QR que el administrador acaba de recuperar.
- **Pruebas:** `npm run test:gold-admin` con los emuladores (`firebase.gold-admin-test.json`, proyecto `demo-gold-admin`, puertos 19390 a 19393) y Playwright: modelo, reglas, acciones de la función (sin sesión, sin rol, motivos, estados, sin escrituras a medias) y el navegador (permisos por rol, apagado, errores de validación, cajas, guardar, encender y apagar con confirmación, conectores, listas, detalle, recuperar y resolver, un reclamo real con el token recuperado, sin tokens en la página, solo lecturas acotadas y teléfono sin desbordes). `test:internal-routes` suma los permisos de la ruta nueva.

### Hecho: ramas unidas (16 de diciembre de 2026)

`feature/gold-conector`, `feature/gold-online-vencimiento` y `feature/gold-admin` quedaron unidas en `feature/gold-sicar-qr`. Local, sin publicar.

- **Un solo campo para el pedido online de una factura:** `orderKey`, que escribe el conector (pedido seguro o posible) y que el libro usa al reclamar para no abonar dos veces.
- **Error del conector:** Puntos por factura lee `lastError` (texto) y `lastErrorAt`, como los escribe el conector y los validan las reglas.
- **Resolver una revisión como reclamable** genera un QR nuevo en el ticket de la pantalla, porque el conector no genera QR para facturas en revisión.
- **El conector vence un ticket con una transacción** sobre la copia del servidor, para no borrar un QR recién recuperado.
- **Paquete de reglas** (`entregas/firebase-gold/reglas-firebase-con-gold.json`, versión del 16 de diciembre): las reglas de producción esperadas más todos los nodos de Gold (`goldInvoiceSettings`, `goldInvoices`, `goldInvoiceTokens`, `goldEarnRegistry`, `goldConnectorState`, `goldDisplays`, `goldInvoiceLimits`, `goldPendingInvoices`, `goldExpiryJob`) y, en `storeRewardAccounts`, el índice `goldExpiryCheckAt` y la validación de `goldLastManualEarnAt`. Solo agrega líneas; no quita ninguna.
- **Pruebas:** todas las suites del repositorio pasan en la rama unida, menos `test:box-images`, que ya falla en `main` (su simulación de `src/firebase.js` no exporta `auth`, que usa `staffSecurity.js` desde el cambio de seguridad). Las suites de Gold también pasan con el paquete de reglas. Las 38 pantallas de la tienda y de las apps internas (escritorio y teléfono, sin sesión) son iguales a `main` 67a1381, con 0 píxeles de diferencia, y los estilos que se agregan a la tienda son solo `.gold-inv-*`.

### Pendiente

1. **Diagnóstico de Granada** (informe de `sicarGoldDiagnostico.mjs`), usuario `csm_gold_ro` en la PC de SICAR y llenar `goldInvoiceSicar` (tabla de la sección 3).
2. **Cuenta de servicio de Granada** para el conector. Si el integrador entra como administrador, crear la cuenta (`role: service`, `branchId: granada`) y ponerla en `SICAR_GOLD_FIREBASE_*`. Desplegar las reglas nuevas. Luego, modo sombra en la PC, unos días, comparando los contadores con el cierre de caja.
3. **Pantalla de caja**: el conector ya escribe el nodo y el `displayId`. Falta crear las cuentas reales y probarla en la laptop de la Caja 3.
4. **Cambio del cliente en SICAR** para facturas a Público en general, después del diagnóstico y con el visto bueno del contador.
5. **Pedidos online**: hechos (arriba). Falta confirmar el mapeo sin IVA con el diagnóstico (A6, A7), actualizar los tres integradores antes de la activación y desplegar las reglas nuevas con el paquete de Gold. El conector ya escribe `orderKey` en la factura de un pedido online (seguro o posible), y el libro lo usa para no abonar dos veces.
6. **Vencimiento**: hecho (arriba), apagado. Para encenderlo: desplegar las reglas, publicar (la tarea solo corre en la versión publicada) y poner `goldInvoiceSettings.expiry.enabled` en verdadero. Ojo: las transacciones de `src/services/storeRewards.js` (pedidos online, canjes) vuelven a escribir la cuenta con `normalizeStoreRewardAccount`, que solo conserva los campos que conoce. Todo campo nuevo de la cuenta debe agregarse ahí, o guardarse en un nodo aparte; si no, el siguiente pedido online lo borra.
7. **Pantallas**: las de la tienda y Puntos por factura en Delivery Manager están hechas (arriba). El escáner de las apps Android e iPhone está hecho en la rama `feature/gold-escaner-app` (arriba): después de publicar Gold, compilar y publicar versiones nuevas de las apps, probarlas en un Android y un iPhone reales con la pantalla de caja, y declarar el uso de la cámara en las tiendas. Puntos por factura todavía no muestra el estado de cada pantalla de caja: los `displayId` no se deducen de la sucursal y la caja, y leer todo `goldDisplays` no está acotado; se agrega cuando el conector publique un índice de pantallas. Para encender en la tienda: desplegar la regla de `goldPendingInvoices` y publicar el cambio de `Permissions-Policy`.
8. **Activación** por caja y métricas.

**No se considera terminado** hasta demostrar en el piloto un QR automático por factura y una acreditación única, sin ningún botón del cajero.
