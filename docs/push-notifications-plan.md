# Notificaciones push: plan para aprobación

Estado: **propuesta**. No forma parte de la publicación del 4 de diciembre.
La rama `feature/push-notifications` solo agrega este documento y una vista
previa con datos simulados (`/preview-push.html`, servida por `npm run dev`).
No cambia la aplicación publicada ni importa Firebase en la vista previa.

## 1. Qué hay hoy (verificado en el código)

- **No hay notificaciones push.** No existe `firebase/messaging`, ningún plugin de
  notificaciones de Capacitor ni un service worker. El único plugin nativo de
  Firebase es `@capacitor-firebase/authentication`.
- **Un solo proyecto de Firebase.** Web, Android (`com.sanmartinsr.app` y
  `com.sanmartinsr.tienda`) e iPhone usan `comanda-digital-ac1ec`. Firebase Cloud
  Messaging (FCM) sirve para los tres.
- **Las apps nativas cargan la web empaquetada** (`webDir: dist`). Cualquier
  cambio nativo exige una versión nueva en Google Play y en App Store. Android
  está en 1.2.18 (código 21).
- **La tienda no tiene manifest de PWA.** En iPhone, el push web solo funciona
  si la tienda está agregada a la pantalla de inicio (iOS 16.4 o más nuevo), y
  para eso hace falta un manifest.
- **Quién cambia cada estado:**

| Estado | Dónde se escribe |
|---|---|
| Preparado | Cocina (`KitchenView`) y Pedidos (`ListaPedidos`, volver a preparar) |
| Enviado | Pedidos (`ListaPedidos`, Enviar con repartidor) y salida de Ruta (`App.jsx`) |
| Entregado | Driver (`DriverView`) y Pedidos (retiro en tienda) |
| Total y pesos reales | Pedidos (`storeOrderEditor.js`) y el integrador SICAR (`sicarQuoteSync.mjs`) |

  Todas son escrituras directas a Realtime Database desde la app del personal o
  desde el integrador. No hay ningún servidor que se entere de un cambio de estado.
- **El link de pago lo crea el cliente.** Lo crea al tocar Pagar: `poket-paylink`
  recibe la sesión del cliente y solo crea el link si el pedido tiene
  `totalAproximado: false` y está Preparado o Enviado. Por eso "Ya puedes
  realizar tu pago 💳" se envía cuando el pedido **pasa a poder pagarse**. No se
  envía al crear el link, porque el link todavía no existe en ese momento.
- **El cambio de pesos ya tiene aceptación, pero queda solo en el teléfono.**
  - Cuando Pedidos o SICAR cambian algo que el cliente ve, se guarda una revisión
    nueva en `sicarQuote.customerUpdateRevision`.
  - La tienda muestra "Tu pedido ha sido actualizado" con **ACEPTAR CAMBIO** y
    con "rechazar por WhatsApp".
  - La aceptación se guarda solo en el navegador del cliente (`localStorage`).
    El local no ve si el cliente aceptó, y en otro teléfono se le vuelve a preguntar.
- **Los pedidos manuales no tienen cuenta de cliente.** Solo los pedidos de
  tienda virtual (`canal: tienda_virtual`, con `storeUserKey`) pueden recibir push.
  Los manuales siguen por WhatsApp.

## 2. Canales

| Canal | Cómo | Alcance | Requiere |
|---|---|---|---|
| Web (Chrome, Edge, Firefox en Android y computadora) | FCM web con service worker propio y clave VAPID | Cualquiera que acepte el permiso | Publicar la web |
| iPhone en la web | El mismo push web | Solo con la tienda **instalada** en la pantalla de inicio, iOS 16.4 o más nuevo | Manifest de PWA |
| App Android | FCM con `@capacitor-firebase/messaging`, de la misma familia que el plugin de inicio de sesión | Android 13 o más nuevo pide permiso | Versión nueva en Google Play |
| App iPhone | El mismo plugin, con FCM sobre APNs | Pide permiso | Clave APNs y versión nueva en App Store |

El service worker de push se registra con su propio alcance y no intercepta
descargas, así que no toca el control de versiones (`release.json`) ni la caché
de la tienda. Dentro de las apps nativas se usa el plugin, no el push web.

## 3. Datos (Realtime Database)

Son pocos datos y están protegidos por reglas. No hay lecturas globales.

| Nodo | Contenido | Quién escribe | Quién lee |
|---|---|---|---|
| `pushDevices/{uid}/{deviceId}` | token, plataforma, sucursal elegida, temas, `createdAt`, `lastSeenAt` | Solo funciones (Admin SDK) | Nadie desde la app |
| `pushPrefs/{uid}` | `pedidos` (sí/no), `promos` (sí/no) | Solo funciones | El propio cliente |
| `pushCampaigns/{id}` | Texto, enlace, audiencia, fecha, estado y resultado | Solo funciones | admin |
| `pushConfig` | Interruptor general, avisos automáticos activos, horario de silencio y máximo por día | admin | admin y funciones |
| `pushOutbox/{id}` | `orderKey`, evento y revisión | Personal (en la misma escritura del cambio de estado) e integrador | Solo funciones |
| `pushOrderEvents/{orderKey}/{evento}` | Hora, dispositivos, enviados y fallidos | Solo funciones | admin |

- **El `deviceId` lo calcula el servidor** a partir del token (hash), así que un
  mismo teléfono no se registra dos veces.
- **Las campañas usan temas de FCM:** `promos`, `promos-granada`,
  `promos-masaya` y `promos-nindiri`. Enviar una campaña es una sola llamada a
  FCM. No se leen tokens de la base.

## 4. Envío

Hay tres funciones nuevas en Netlify, que usan el Admin SDK por el
`getFirebaseAdmin()` que ya existe:

1. **`push-register`**, para el cliente con sesión iniciada:
   - Registra o quita el token.
   - Guarda sus preferencias y lo suscribe o desuscribe de los temas.
   - Rechaza cuentas internas.
2. **`push-send`**, solo para admin (rol en `userRoles`, igual que `staff-security`):
   - Envía una campaña ahora, la programa, la cancela o manda una prueba al
     propio teléfono (los dispositivos del admin que lo pide).
   - Valida:
     - Título hasta 50 caracteres y mensaje hasta 160.
     - Enlaces solo a `tienda.sanmartinsr.com`.
     - Imágenes solo de nuestro Storage.
     - Horario de silencio y máximo de campañas por día.
3. **`push-order-event`**, para el personal y el integrador SICAR. Envía los
   avisos automáticos (sección 5).

Además hay una **función programada de Netlify cada 2 minutos**. Procesa
`pushOutbox` (los avisos que no salieron en el momento) y las campañas
programadas que ya llegaron a su hora. Cuando no hay nada, lee un nodo vacío.

Los tokens que FCM marca como inválidos se borran al enviar.

## 5. Mensajes automáticos

El título es el número de pedido, por ejemplo "Pedido GR-046". El texto es
exactamente el que pediste.

| Evento | Cuándo, con datos que ya existen | Texto | Para |
|---|---|---|---|
| En camino | El estado pasa a **Enviado** (Enviar con repartidor o salida de Ruta) | Tu pedido está en camino | Delivery y Ruta San Martín |
| Listo | El estado pasa a **Preparado** | Tu pedido está listo | Retiro en tienda (ver decisión 1) |
| Pago | Pedido con Link de pago, con `totalAproximado: false`, Preparado o Enviado y sin pago confirmado | Ya puedes realizar tu pago 💳 | Pedidos con Link de pago |
| Cambio | `sicarQuote.customerUpdateRevision` nueva (Pedidos o SICAR cambiaron pesos o total) | Tu pedido ha cambiado (Acepta los nuevos pesos) | Pedidos de tienda virtual |

**Al tocar la notificación** se abre el seguimiento del pedido en la tienda o
en la app. Hoy no existe un enlace directo al detalle de un pedido; hay que
agregarlo dentro de Actividad, conservando el comportamiento de Volver.

**Reglas para no molestar:**
- Un aviso por pedido y evento. "Cambio" se envía una vez por revisión.
- Si "Cambio" y "Pago" ocurren en la misma actualización, sale solo "Cambio".
  La pantalla de cambio ya trae el botón para pagar.
- Nunca se envía a un pedido Cancelado o Entregado. El estado se revisa en el
  momento de enviar, no cuando se pidió el aviso.
- Los avisos de pedidos no respetan el horario de silencio, porque ocurren con
  la tienda abierta. Las promociones sí lo respetan.

**Cómo se garantiza que el aviso sea verdadero y salga una sola vez:**
1. Junto con el cambio de estado, en la **misma escritura**, la app del personal
   agrega una entrada en `pushOutbox`. Esto entra en `orderOperations.js` (etapa 3 de
   Comanda), en `KitchenView`, en la salida de Ruta y en `sicarQuoteSync.mjs`.
2. Enseguida llama a `push-order-event`. Si esa llamada se pierde (por ejemplo,
   la tablet se queda sin internet), la función programada la procesa en 2 minutos.
3. El servidor:
   - Vuelve a leer el pedido y comprueba que la condición del evento se cumpla en ese momento.
   - Reserva `pushOrderEvents/{orderKey}/{evento}` con una transacción, así dos
     llamadas no envían dos veces.
   - Envía a los dispositivos del dueño del pedido.
4. **Nadie puede inventar un aviso:**
   - Los clientes no pueden escribir en `pushOutbox`.
   - El personal solo puede pedir avisos de eventos que ya ocurrieron.
   - El texto lo arma el servidor.

**Aceptar el cambio de pesos (propuesta, decisión 5).** Hoy la aceptación ya
existe, pero solo en el teléfono del cliente. Se propone que **ACEPTAR CAMBIO**
también guarde `orders/{key}/customerUpdateAck = { revision, at }`. Lo puede
escribir solo el dueño del pedido y solo en ese campo. Así Comanda mostraría
"Cliente aceptó 10:42" y otro teléfono no volvería a preguntar. Rechazar sigue
siendo por WhatsApp, como hoy.

## 6. Delivery Manager › Marketing › Notificaciones

Solo para admin, igual que el resto de Marketing.

- **Lista:** programadas, borradores y enviadas (las enviadas son el historial).
  Cada fila muestra título, audiencia, fecha y estado; al abrir una enviada se
  ve el detalle.
- **Nueva notificación:**
  - Campos:
    - Título y mensaje, con contador de caracteres.
    - Al tocar abre: inicio de la tienda, una promoción, una categoría o un producto.
    - Imagen opcional.
    - Audiencia: todas las sucursales o una.
    - Cuándo: ahora o programada.
  - Junto al formulario, una vista de cómo se ve en el teléfono.
  - Acciones: "Enviarme una prueba", Cancelar y Programar o Enviar.
- **Avisos de pedidos:**
  - Un interruptor por evento, con su texto y cuándo se envía.
  - El horario de silencio para promociones.
  - El máximo de promociones por día.
  - El interruptor general, apagado hasta terminar las pruebas.
- **La audiencia solo usa datos que ya existen:** quién aceptó promociones y la
  sucursal que eligió en la tienda. No se crean segmentos inventados. Gold u
  otros grupos quedan para después (decisión 4).

## 7. Costo en Firebase y Netlify

- **FCM:** no tiene costo.
- **Avisos de pedidos:** cada aviso lee un pedido (3 a 6 KB) y los dispositivos
  de un cliente (menos de 1 KB), y escribe un registro corto. Son unos 20 KB por
  pedido con tres avisos. Con 300 pedidos al día, unos 180 MB al mes.
- **Campañas:** van por tema. No leen tokens ni clientes.
- **Registro de tokens:** una escritura pequeña por teléfono, solo cuando el
  token cambia o una vez por semana.
- **Función programada:** 720 lecturas al día de un nodo casi siempre vacío.
- **No se agregan listeners nuevos** en la tienda ni en Comanda.
- **Netlify:** unas 22 mil ejecuciones al mes de la función programada, más los
  registros y los avisos. Conviene confirmar el límite del plan actual.

## 8. Publicación por etapas

Cada etapa se publica por separado y solo con tu autorización.

1. **Web (Netlify):**
   - Incluye:
     - Las tres funciones y la función programada.
     - El service worker y el manifest.
     - El permiso en la tienda y la pantalla de Delivery Manager.
   - Hace falta:
     - Desplegar las reglas de los nodos nuevos (`firebase deploy --only database`).
     - Configurar la variable de entorno `VITE_FIREBASE_VAPID_KEY`.
   - Queda apagada (`pushConfig.enabled = false`) hasta terminar las pruebas.
   - Llega a Android, a computadoras y a iPhone con la tienda instalada.
2. **Android 1.2.19:**
   - Incluye:
     - El plugin de mensajes y el permiso `POST_NOTIFICATIONS`.
     - Los canales "Pedidos" y "Promociones" y el ícono de notificación.
   - Después, la versión en Play Console, actualizando "Seguridad de los datos"
     (identificadores del dispositivo).
3. **iPhone:**
   - Antes: subir la clave APNs a Firebase y activar Push Notifications y Remote
     notifications en el proyecto de Xcode.
   - Después, la versión nueva y la revisión de Apple, actualizando "Privacidad
     de la app".

**Esfuerzo estimado:**

| Etapa | Desarrollo y pruebas | Además |
|---|---|---|
| Web | 3 a 4 días | |
| Android | 1 a 1,5 días | Revisión de Google: de horas a 3 días |
| iPhone | 1,5 a 2 días | Revisión de Apple: 1 a 3 días |

## 9. Pruebas

- **Reglas:** se prueban en el emulador de Realtime Database:
  - Un cliente no puede leer los dispositivos de otro.
  - Nadie escribe en `pushOutbox` salvo el personal.
  - Solo admin lee las campañas.
- **Funciones:** con FCM simulado, igual que `testStaffSecurity`. Se cubren:
  - Permisos y validación.
  - Idempotencia: dos llamadas mandan un solo aviso.
  - Que no se envíe a un pedido cancelado.
  - Que "Cambio" y "Pago" juntos manden un solo aviso.
  - Horario de silencio y máximo diario.
  - Limpieza de tokens inválidos.
- **Teléfonos reales:** solo con cuentas de prueba y con el tema `promos-prueba`.
  Nunca a clientes reales hasta que lo apruebes.
- **Siempre:** las pruebas de `AGENTS.md`.

## 10. Decisiones pendientes

1. ¿"Tu pedido está listo" también para Delivery? Recomiendo que no: unos
   minutos después llega "en camino". Solo para retiro en tienda.
2. ¿Los textos automáticos son fijos o editables desde Delivery Manager?
   Recomiendo fijos en esta primera etapa.
3. Horario de silencio para promociones. Propongo de 8:00 p. m. a 7:00 a. m.
   y como máximo una promoción por día.
4. Audiencias de la primera etapa: todas las sucursales o una. ¿Querés Miembro
   Gold u otros grupos después?
5. ¿Guardamos en el servidor la aceptación del cambio de pesos, para que
   Comanda la vea?
6. ¿Cuándo se pide permiso? Recomiendo hacerlo en la confirmación del pedido
   ("¿Te avisamos cómo va tu pedido?"), con las promociones como opción aparte
   y apagadas. No se pide al entrar.
7. Orden de publicación: web, después Android, después iPhone.
8. ¿Medimos cuántos clientes tocan cada campaña? Haría falta una función que
   cuente toques, sin datos personales.

## 11. Lo que hace falta de tus cuentas

- **Firebase Console** (`comanda-digital-ac1ec`):
  - Confirmar que la API de Cloud Messaging V1 está activa.
  - Generar el certificado Web Push (clave VAPID). La clave pública es la que
    va a Netlify.
  - Subir la clave APNs.
- **Apple Developer:**
  - Crear una clave APNs (`.p8`) y anotar su Key ID y el Team ID.
  - Activar Push Notifications en el App ID `com.sanmartinsr.app`.
- **Google Play Console:** publicar la versión nueva y actualizar "Seguridad de los datos".
- **Netlify:**
  - Configurar `VITE_FIREBASE_VAPID_KEY`.
  - Confirmar que la cuenta de servicio de `FIREBASE_SERVICE_ACCOUNT_JSON`
    puede enviar mensajes. La cuenta de Firebase Admin que trae el proyecto
    puede hacerlo.
- **Tu autorización** para desplegar las reglas de los nodos nuevos.
