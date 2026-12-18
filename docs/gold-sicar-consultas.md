# Diagnóstico de SICAR para Miembro Gold (QR por factura)

**Para:** la persona que tiene acceso a la PC de SICAR de cada sucursal (Granada, Masaya y Nindirí).
**Tiempo:** unos 5 minutos por sucursal. El programa tarda menos de un minuto.
**Cuándo:** fuera del horario de operación (después de las 5:30 p. m.).

## Qué es

Un programa que averigua cómo guarda SICAR las ventas: caja, folio, estados, anulaciones,
devoluciones y cotizaciones. Sin eso no se puede diseñar el QR por factura sin adivinar.

- **Solo lee.** No crea, no cambia y no borra nada, ni toca facturas ni la configuración de SICAR. Cada consulta corre en modo de solo lectura y se deshace al terminar. Además, el programa rechaza cualquier instrucción que no sea de lectura.
- **Usa la conexión del integrador que ya está instalado** (el archivo `sicar.local.json`). No hace falta escribir contraseñas.
- **No copia datos de clientes.** En los ejemplos solo aparecen números, fechas y códigos cortos. Un nombre de cliente aparece solamente si es "Público en general" o parecido.

## Qué necesitás

- La PC de SICAR de la sucursal: la misma donde corre el integrador, que tiene una carpeta con `sicar.local.json`.
- El archivo `sicarGoldDiagnostico.mjs`.

## Pasos

1. Buscá la carpeta del integrador. Abrí PowerShell (menú Inicio, escribí `powershell`) y pegá:

   ```
   (Get-ScheduledTask -TaskName 'SanMartin SICAR Integrator').Actions.WorkingDirectory
   ```

   Muestra la carpeta, por ejemplo `C:\sanmartindelivery`. Adentro están `sicar.local.json` y la carpeta `scripts`. Si dice que no encuentra la tarea, esa no es la PC del integrador.
2. Copiá `sicarGoldDiagnostico.mjs` dentro de la carpeta `scripts` de esa carpeta. Es la misma carpeta donde está `sicarBridgeServer.mjs`.
3. En PowerShell, entrá a la carpeta del integrador (cambiá la ruta por la que salió en el paso 1):

   ```
   cd C:\sanmartindelivery
   ```
4. Si querés, mirá antes qué consultas fijas va a correr. Esto no se conecta a nada:

   ```
   node scripts\sicarGoldDiagnostico.mjs --mostrar
   ```

5. Correlo:

   ```
   node scripts\sicarGoldDiagnostico.mjs
   ```

6. Al terminar, el programa dice dónde quedó el informe: `Documentos\diagnostico-sicar-gold\diagnostico-<sucursal>-<fecha>.md`, junto con un `.json` del mismo nombre.
7. Abrí el `.md` con el Bloc de notas y revisalo. Si algo parece un dato de un cliente (nombre, teléfono, dirección), borrá esa línea y avisá.
8. Enviá los dos archivos (`.md` y `.json`) por un canal privado. No los mandes a grupos.

Repetí los pasos en cada sucursal.

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `node` no se reconoce | En esa PC no corre el integrador. Buscá la PC donde está instalada la tarea del integrador SICAR. |
| No se encontró mysql.exe | Revisá `mysqlExePath` en `sicar.local.json`. Tiene que apuntar al `mysql.exe` de SICAR. |
| Access denied | La contraseña de `sicar.local.json` no coincide. El integrador también estaría fallando: avisá. |
| Algunas consultas con "Error" en el informe | Es normal si una tabla no existe. Enviá el informe igual: los errores también informan. |

## Qué averigua el informe

| Sección | Para qué sirve |
|---|---|
| A1 | Versión de MySQL y si guarda un registro de cambios. Sirve para saber si se pueden detectar ventas nuevas sin preguntar cada pocos segundos. |
| A2, A3 | Qué tablas y columnas existen para caja, folio, serie, anulación, devolución y cotización. |
| A4–A7 | Estructura real de ventas, detalle y cotizaciones. |
| A8, B1–B3 | Qué estados usa SICAR y qué cambia en una venta anulada. |
| A9, C1, C2 | Ventas por hora y por caja, para calcular cuántas facturas se acumulan en la pantalla de caja. |
| A10 | Si el número de venta siempre sube. El conector se basa en eso. |
| D1 | Si el folio se repite, para identificar cada factura sin confusiones. |
| E1, E2 | Si una cotización convertida en venta deja rastro. Evita dar puntos dos veces por un pedido online pagado en tienda. |
| F1 | Cuál es el cliente "Público en general". |
| A11, A12 | Si hay procesos automáticos dentro de la base que cambien ventas. |
| A13 | Cuántos clientes de esa sucursal tienen código de tienda virtual. |
| G | Tablas de caja, cortes, devoluciones y notas de crédito, con 3 filas de ejemplo sin datos personales. |

## Otra opción: el ERP que ya recibe las ventas en tiempo real

Si un ERP ya recibe las ventas de SICAR al momento, puede ser una mejor fuente:

- **A favor:** una sola conexión para las tres sucursales y nada que instalar en cada PC.
- **En contra:** depende de que el ERP esté disponible y de su retraso, y necesita una conexión segura desde internet hasta el ERP.

Para decidir, quien administra el ERP tiene que responder:

1. ¿Qué ERP es y quién lo administra?
2. ¿Recibe las ventas de Granada, Masaya y Nindirí? ¿Con cuánto retraso: segundos o minutos?
3. ¿Cómo le llegan: las envía SICAR, un conector, o se cargan a mano?
4. ¿Tiene API o avisos automáticos (webhooks) para ventas nuevas, anulaciones y devoluciones?
5. ¿Qué trae cada venta? Interesa: sucursal, caja, folio y serie, fecha y hora, estado, anulación, devolución o nota de crédito, código de cliente, subtotal, IVA, descuento, total, líneas (artículo, cantidad e importe) y el vínculo con la cotización o el pedido.
6. ¿Se puede crear un acceso de solo lectura, solo para ventas?
7. ¿Hay un ambiente de pruebas?
8. ¿Tiene límites de uso o costo?

Las claves de acceso nunca se pegan en un chat. Se cargan por el formulario seguro cuando haga falta.

Con el informe de SICAR y estas respuestas se elige la fuente, y recién después se escribe el conector.
