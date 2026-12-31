# Precios de la tienda desde SICAR, automáticos

**Para:** la persona que tiene acceso a la PC de SICAR de Granada.
**Cuándo instalarlo:** fuera del horario de operación (después de las 5:30 p. m.), después de publicar esta versión.

## Qué hace

El integrador de Granada revisa los precios de SICAR **cada 30 minutos** y actualiza
la tienda virtual solo. El botón "Actualizar precios SICAR" sigue funcionando igual.

- **Escribe solo lo que cambió.** Si ningún precio cambió, no escribe nada y las
  tiendas no vuelven a descargar el catálogo.
- **Respeta los precios puestos a mano.** No toca:
  - los productos marcados "Precio manual" en AdminTV;
  - un precio propio de Granada que alguien escribió a mano;
  - los productos que no están vinculados a SICAR, ni las ventas por caja.
- **Cambios muy grandes esperan revisión.** Si un precio de SICAR baja a menos de
  la mitad o sube a más del doble, no se aplica solo: queda en la lista "Para
  revisar". Si el precio es correcto, apretá "Actualizar precios SICAR".
- **Solo Granada.** Nindirí usa los precios de Granada, así que también se
  actualiza. Masaya sigue como hoy.

## Dónde se ve

En AdminTV › Tienda virtual › Catálogo, y en el Administrador de sucursal de
Granada y de Nindirí, aparece el recuadro **"Precios automáticos desde SICAR"**:

- verde: la última revisión, cuántos precios cambió y cuándo fue el último cambio;
- amarillo: hay precios para revisar;
- rojo: la última revisión falló, o pasó más de una hora y cuarto sin revisiones.
  Revisá que la PC de SICAR y el integrador estén encendidos.

## Pasos

### 1. Vista previa (opcional, recomendada)

Muestra qué precios cambiarían con los precios de hoy, **sin escribir nada**.
Funciona con el integrador que ya está instalado.

1. Buscá la carpeta del integrador. Abrí PowerShell y pegá:

   ```
   (Get-ScheduledTask -TaskName 'SanMartin SICAR Integrator').Actions.WorkingDirectory
   ```

2. Copiá `sicarPriceSync.mjs` y `sicarPricePreview.mjs` dentro de la carpeta
   `scripts` de esa carpeta.
3. Entrá a la carpeta (cambiá la ruta por la del paso 1) y correla:

   ```
   cd C:\sanmartindelivery
   node scripts\sicarPricePreview.mjs
   ```

4. Mandá lo que muestra. Son códigos, nombres y precios de productos, nada privado.

### 2. Instalar

1. En la carpeta del integrador, actualizá los archivos:
   - si tiene una carpeta `.git`, corré `git pull`;
   - si no, copiá `scripts\sicarBridgeServer.mjs`, `scripts\sicarPriceSync.mjs`
     y `scripts\sicarPricePreview.mjs` de esta versión.
2. Reiniciá el integrador. El supervisor no levanta un puente nuevo si el viejo
   sigue corriendo, por eso el segundo comando cierra el puente anterior:

   ```
   Stop-ScheduledTask -TaskName 'SanMartin SICAR Integrator'
   Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*sicarBridgeServer.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId }
   Start-ScheduledTask -TaskName 'SanMartin SICAR Integrator'
   ```

   Mientras se reinicia (unos segundos) las cotizaciones SICAR esperan y siguen
   al volver.

3. En `logs\sicar-integrator.log` tiene que aparecer
   `Precios SICAR automaticos para granada: cada 30 minutos.`
4. Un minuto después, el recuadro de AdminTV muestra la primera revisión.

### Apagarlo

En `sicar.local.json` agregá `"enablePriceSync": false` y reiniciá el integrador.
El botón sigue funcionando.

## Detalles técnicos

- Código: `scripts/sicarPriceSync.mjs`, que se inicia desde `scripts/sicarBridgeServer.mjs`
  solo cuando `branchId` es `granada`. Usa la misma consulta de precios que el
  botón (`/api/sicar/prices`) y la sesión de Firebase que ya tiene el integrador.
- Lee el catálogo una vez y después solo recibe sus cambios. No hace consultas
  globales nuevas.
- Escribe por campo: `price`, `sync/sicarPrice` y `sync/syncedAt`, y en el precio
  propio de Granada `price`, `updatedAt` y `updatedBy: "sicar:auto"`. No reescribe
  productos enteros.
- Toca `storeCatalogMeta/updatedAt` solo si cambió un precio; si esa escritura
  falla, la siguiente revisión la repite.
- El resultado queda en `storeCatalogMeta/sicarPriceSync`. Ese nodo es público
  como el resto de `storeCatalogMeta`, por eso guarda solo horas, cantidades y
  códigos, nunca el texto de un error.
- No cambia reglas de Firebase ni credenciales.
- Pruebas: `test:sicar-price-sync` (emulador con las reglas del repositorio y SICAR
  simulado), `test:sicar-price-status` (textos de AdminTV) y
  `test:sicar-price-preview` (vista previa).
