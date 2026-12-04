# Endurecimiento de seguridad: qué cambió y cómo publicarlo

Rama: `fix/security-hardening`. Nada de esto está publicado hasta seguir los
pasos de abajo. Ninguna prueba tocó producción: todo se verificó en emuladores.

## Qué cambió

**Reglas de Realtime Database** (`firebase.database.rules.json`)
- Pedidos: operador y cocina solo escriben pedidos de Granada y no pueden borrarlos.
- Contadores de pedidos: cada rol solo avanza la numeración que usa.
- Clientes y directorio: un cliente de la tienda crea o actualiza su propia ficha, nunca la de otro.
- Campañas: solo administrador y servicio administran el nodo; los clientes conservan el flujo del cupón de bienvenida.
- Resumen del catálogo: el administrador de sucursal solo marca la hora de actualización.
- Ruta manual (nodo antiguo): cocina solo actualiza entradas existentes.

**Reglas de Storage** (`firebase.storage.rules`): solo un administrador sube fotos de
catálogo y promociones, y solo imágenes. El permiso lo confirma el servidor
(claim `staffRole`), no el correo de la cuenta.

**Proyecto antiguo de la tienda** (`firestore.storefront.rules`, `storage.storefront.rules`):
la app ya no lo usa; queda en solo lectura y los cupones dejan de ser públicos.

**Fuera del código del navegador**
- PIN de anulación y PIN de cupones: se validan en la función `staff-security`
  con variables de entorno, con bloqueo de 15 minutos tras 5 intentos fallidos.
- Claves de repartidores: ya no se derivan del nombre. Las cuentas nuevas reciben
  una clave aleatoria que se muestra una sola vez; la lista ya no muestra claves.
- Scripts (`bootstrapAuthUsers`, `bootstrapBranchAdmins`, `firebaseScriptAuth`,
  `syncDriverAuthCredentials`): sin claves por defecto. Si falta la variable de
  entorno, una cuenta existente conserva su clave y una nueva recibe una aleatoria.
- `scripts/rotateInternalPasswords.mjs`: rota las claves de todas las cuentas internas.

## Orden de publicación

1. **Rotar claves ya**, sin esperar a publicar. En una computadora de confianza con
   credenciales de Firebase Admin:
   - `npm run auth:rotate` lista las cuentas internas sin cambiar nada.
   - `npm run auth:rotate -- --apply` rota todas y cierra sus sesiones.
   - Si un script de SICAR inicia sesión con una de esas cuentas, actualizá
     `SICAR_FIREBASE_PASSWORD` en esa computadora el mismo día.
2. **Reglas de base de datos** (compatibles con la app publicada hoy):
   `npm run firebase:deploy:database`.
3. **Reglas del proyecto antiguo de la tienda** (la app no lo usa):
   `npx firebase-tools deploy --only firestore:rules,storage --project tiendavirtual-2ced1 --config firebase.storefront.json`.
4. **Variables de entorno en Netlify**, antes de publicar la web:
   `ORDER_CANCEL_PIN` y `COUPONS_PIN`, con valores nuevos. Sin ellas, anular
   pedidos y entrar a Cupones queda bloqueado (la función falla cerrada).
5. **Publicar la web** (integrar en `main`, que publica Netlify y la tienda).
   Verificar los dominios reales y su `/release.json`, como pide `AGENTS.md`.
   `GET https://admintv.sanmartinsr.com/.netlify/functions/staff-security`
   responde solo si cada PIN está configurado
   (`{"orderCancelPin":true,"couponsPin":true}`), nunca su valor.
   Netlify lee las variables al publicar, así que un PIN agregado después
   requiere volver a publicar.
6. **Probar en producción** con un administrador: subir una foto de producto,
   entrar a Cupones con el PIN nuevo y anular un pedido de prueba si lo autorizás.
7. **Reglas de Storage**, solo después del paso 6:
   `npm run firebase:deploy:storage`. Si se publican antes, el administrador no
   podrá subir fotos hasta que la web nueva esté en línea.

Para volver atrás en una regla: publicar la versión anterior del archivo desde `main`.

## Pruebas (solo emuladores)

```bash
firebase emulators:exec --only database,storage --project demo-security --config firebase.security-test.json "npm run test:security-rules"
```

```bash
firebase emulators:exec --only firestore,storage --project demo-storefront --config firebase.security-storefront-test.json "npm run test:storefront-rules"
```

```bash
firebase emulators:exec --only database --project demo-staff-security --config firebase.box-sales-test.json "npm run test:staff-security"
```

Las pruebas existentes de reglas (`test:box-announcement-rules`, `test:kitchen-staff`,
`test:route-rules`, `test:box-sales-rules`, `test:store-reward-reservations`)
siguen pasando con las reglas nuevas.

## Lo que el código no resuelve

- El repositorio es público: pasarlo a privado en GitHub (Settings → General →
  Danger Zone). Lo que ya se publicó sigue en el historial, por eso hay que rotar
  claves y PINs aunque el repositorio pase a privado.
- Un operador todavía puede anular un pedido de Granada escribiendo directo en la
  base de datos; el PIN se valida en el servidor, pero la anulación sigue
  ocurriendo desde el navegador.
