# Pasarela BAC (Powertranz): plan por pasos

Plan para cobrar con tarjeta en la tienda (web, Android y iPhone) usando la
pasarela de BAC Credomatic, que procesa Powertranz. BAC se suma a los métodos
actuales: Poket, tarjeta con POS al entregar y efectivo siguen igual.

Estado: pasos 4, 5 y 6 hechos en la rama `feature/bac-powertranz`, sin publicar.
También está lista la protección CSP en modo de solo aviso, que sale en el paso 9,
y el recuadro de la tarjeta muestra la respuesta de Powertranz tal cual, en una
página puente aislada (ver "Cómo se abre la página del banco").
La corrección de reglas de Poket del paso 8 está lista en la rama, sin publicar.
Pasos 2 y 3 hechos: la página alojada existe (`PTZ/SanMartin` / `sanmartin1`) y el
laboratorio está armado en `bac-lab`. El paso 7 está frenado: en staging, 3D
Secure 2 falla con el error 540 del lado de Powertranz (ver paso 7). El correo a
Powertranz salió el 22 de diciembre y esperamos respuesta.
La Billetera (tarjetas guardadas) está diseñada, sin código. En el laboratorio hay
una prueba corta para saber si Powertranz devuelve el token: ver "Después:
Billetera" › "Primera prueba en el laboratorio".
Todo lo que se construya nace apagado.

## Cómo va a funcionar

**Cliente**

1. Elige **Tarjeta en línea (BAC)** al pagar. Solo aparece para entregas de hoy a
   3 días.
2. Ve cuánto se aparta: "Reservaremos hasta C$1,100 por posibles variaciones de
   peso. Cobraremos solo el total final de tu pedido. Lo que no se use se libera
   según los tiempos de tu banco."
3. Escribe la tarjeta en la página segura de Powertranz, dentro de la tienda, y
   pasa la verificación de su banco (3D Secure). La tienda nunca ve ni guarda el
   número de la tarjeta.
4. Vuelve a la tienda con "Tarjeta autorizada" o "No se pudo autorizar", y puede
   intentar de nuevo o cambiar el método de pago.

**Operación**

1. El pedido pasa a preparación solo con la tarjeta autorizada. Comanda muestra
   "Fondos reservados", no "Pagado".
2. Cocina pesa. Si el total final pasa de lo reservado, Comanda no lo deja
   guardar: hay que ajustar el pedido para no pasarse.
3. Al quedar preparado con el total final, se cobra solo ese total y Powertranz
   libera el resto. Comanda muestra "Cobrado C$1,040".
4. Si se cancela antes del cobro, se libera todo. Si se cancela después, se
   devuelve con un reembolso, que solo puede hacer un administrador.

## Seguridad de la tarjeta

**Regla:** la tarjeta nunca pasa por nosotros, ni siquiera cifrada. Guardarla nos
obligaría a cumplir el estándar completo de tarjetas (PCI DSS), con auditorías y
escaneos, y una filtración sería responsabilidad nuestra. Con la página de
Powertranz nos toca el nivel más simple de ese estándar (SAQ A).

**Qué pasa con cada dato**

| Dato | Dónde se escribe | Qué guardamos |
|---|---|---|
| Número, vencimiento, código de seguridad y nombre | En la página de Powertranz, en su propio dominio | Nada. La tienda no puede leer esa página y nuestro servidor nunca los recibe. |
| Resultado del banco | Nuestro servidor lo confirma con Powertranz | Estado, montos, código de autorización, número de referencia (RRN), marca (Visa, Mastercard o Amex) y resultado de 3D Secure. |
| Token de la sesión de pago (SpiToken) | Lo usa el navegador mientras paga | Solo su huella (hash) mientras se paga; se borra al terminar. |
| Datos extra que el banco pueda mandar: token de la tarjeta, número enmascarado, nombre, código 3D Secure | En la respuesta de Powertranz | Nada: el servidor solo lee una lista corta de campos. |
| Usuario y clave de Powertranz | En las variables de Netlify | Solo los usa el servidor. No están en la tienda ni en la base de datos. |
| Nombre, correo y teléfono del cliente | Ya están en el pedido y en su cuenta | El servidor se los manda a Powertranz porque 3D Secure los pide. No guardamos nada nuevo. |

**Protecciones**
- **3D Secure obligatorio:** si el banco no confirma la tarjeta, no se cobra.
- **El navegador no decide:** el servidor confirma el resultado con Powertranz
  antes de soltar el pedido. Solo el servidor escribe los pagos; las reglas de la
  base no dejan que nadie más los cambie.
- **Contra quien prueba tarjetas robadas:**
  - hay que tener cuenta e iniciar sesión;
  - 5 intentos por pedido;
  - 8 intentos por cliente al día, sumando todos sus pedidos.
- **Cómo se abre la página del banco:** la respuesta de Powertranz
  (`RedirectData`) es una página suya, con su propio script, que tiene que
  correr tal cual: abre la página de la tarjeta (o es esa página).
  - **Lo que hacía antes:** la tienda copiaba el formulario y lo enviaba sin
    correr el script. En la primera prueba en staging, Powertranz respondió
    "12 – Invalid transaction" en 1 o 2 segundos, sin mostrar la página de la
    tarjeta.
  - **Lo que hace ahora:** la tienda envía la respuesta, sin tocarla, a nuestra
    página puente (`bac-hosted-frame`), dentro del recuadro. La página puente la
    muestra tal cual, con tres candados:
    - **Permiso firmado:** solo la muestra si es exactamente lo que Powertranz
      respondió para ese pedido, durante 10 minutos. El permiso lo firma nuestro
      servidor al iniciar el pago, así que no sirve para mostrar otra cosa.
    - **Aislada:** corre con un origen propio (sandbox). Sus scripts no pueden
      leer ni cambiar la tienda, su sesión ni sus datos, ni mover la ventana de
      la tienda.
    - **Solo dentro de la tienda:** no se deja abrir como página suelta ni en
      otro sitio, y no se guarda en caché.
  - No lee ni escribe la base de datos. La tienda sigue sin scripts en línea.
  - Si la respuesta no se puede mostrar, el cliente ve "No pudimos abrir la
    página de pago de BAC". Si alguien la cambió en el camino, el recuadro dice
    "Esta página de pago ya no es válida".
- **Página de respuesta:**
  - solo se deja mostrar dentro de la tienda, las apps y la página de Powertranz;
  - a la tienda le avisa solo el número de pedido y el resultado.
- **Registros:** las funciones no anotan datos de la tarjeta ni respuestas
  completas del banco.
- **Reembolsos:** solo administradores.
- **Política de seguridad de contenido (CSP):** le dice al navegador qué código
  puede correr en nuestras páginas: solo el nuestro y el de unos pocos servicios
  (Firebase, Google para iniciar sesión y mapas). Así, aunque alguien lograra
  meter un script en la tienda, no podría leer ni cambiar el recuadro de la
  tarjeta. Sale primero en modo de solo aviso (ver paso 9).

**Cómo se comprueba**
- `test:bac-tienda` paga con un Powertranz simulado que, como el real:
  - abre su página en otro dominio;
  - muestra nuestra página de respuesta dentro de la suya;
  - manda datos extra de la tarjeta.

  Comprueba que la tienda no puede leer la página del banco, que el aviso llega a
  la tienda, y que no quedan datos de la tarjeta en la base, en los registros de
  las funciones ni en el código de la tienda.
- `test:bac-payments` comprueba lo mismo del lado del servidor, más los límites
  de intentos.
- Pruebas de mutación: si alguien guarda un dato de la tarjeta, lo anota en los
  registros, quita a Powertranz de los marcos permitidos o quita el límite
  diario, las pruebas fallan.
- `test:csp` revisa la política (ver paso 9) y `test:bac-tienda` corre todo el
  flujo con ella puesta.

**Pendiente**
- **Paso 7, en staging:**
  - confirmar el dominio exacto desde el que Powertranz muestra su página (si no
    es el de su API, se agrega en `BAC_FRAME_ANCESTORS`);
  - confirmar que 3D Secure funciona dentro de las apps;
  - confirmar con la respuesta real que el recuadro abre la página (ver paso 7).
- **CSP:** lista en modo de solo aviso; sale en el paso 9 y se activa antes del
  paso 12 (ver paso 9).
- **Tarjetas guardadas:** van después, en la Billetera, con la tokenización de
  Powertranz: Powertranz guarda la tarjeta y nosotros solo una referencia que no
  sirve fuera de nuestra cuenta (ver "Después: Billetera").

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| BAC y Poket | Van juntos. |
| Forma de cobro | Preautorizar al pedir, cobrar el total final después de pesar (Auth + Capture). No se usa venta directa. |
| Margen | 10% sobre los productos por peso. El domicilio y los productos de precio fijo no llevan margen. Se cambia desde AdminTV. |
| Si el pesaje pasa de lo reservado | Cocina no se pasa: no se guarda un total mayor. |
| Pedidos programados | BAC solo para entregas de hoy a 3 días. |
| Cuándo se cobra | Automático al quedar preparado con el total final. |
| Verificación del banco | Y o A: sigue. N o R: no se cobra. U: se bloquea hasta acordarlo con BAC. |
| Guardar tarjetas | Queda para una segunda etapa. |

## Lo que ya confirmaron Powertranz y BAC

- La cuenta permite SPI + página alojada + 3D Secure con Auth y después Capture.
- Es una sola cuenta de Powertranz para todo el comercio.
- Moneda: solo córdobas (código 558, el que ya usa el servidor).
- Margen: BAC confirma autorizar con un 10% sobre el monto y avisarle al cliente.
  El 10% va completo desde la autorización (si el monto es 100, se autoriza 110),
  que es como lo hace el servidor. Nuestra reserva lleva el 10% solo sobre lo que
  se pesa, así que nunca pasa del 10% del total. La tienda ya le muestra al
  cliente cuánto se reserva y que solo se cobra el total final.
  - **Falta decidir:** Delivery Manager deja configurar el margen de 0 a 30%. Si
    alguien lo sube de 10%, autorizaríamos más de lo que confirmó BAC.
    Recomendación: máximo 10%.
- 3D Secure: Powertranz deja completar el pago con Y, A o U. Con U el comercio
  pierde la protección contra ciertos contracargos. Seguimos bloqueando U.
- Visa y Mastercard con 3DS versión 2. American Express con SafeKey.
- Se autoriza el monto con el margen incluido. Se captura el total final, nunca
  más de lo autorizado. Lo que sobra lo libera la pasarela sola.
- No hay autorización adicional: si hiciera falta más, es una transacción nueva.
- Plazo para capturar: 4 días desde la autorización.
- El sobrante vuelve según el banco del cliente: tarjetas BAC a más tardar al
  final del día; otros bancos, de inmediato a 5 días.
- Para saber cómo quedó una transacción, sin repetirla:
  `GET /Api/Transactions/<TransactionIdentifier>`.
- Pruebas: staging en `https://staging.ptranz.com/api/spi/<Endpoint>`, solo con
  las tarjetas de prueba de Powertranz, aprobadas y denegadas de cada marca, en
  córdobas.
- Producción: Powertranz da acceso después de aprobar las pruebas. Las pruebas en
  producción van de lunes a viernes, de 8:30 a 5:30 hora del Atlántico (6:30 am a
  3:30 pm de Managua en esta época). Después Powertranz pide el visto bueno a
  BAC. No hay pasos a producción viernes, fines de semana ni feriados de Bermuda.
- Portal del Comercio: el acceso llega en otro correo, de `support@powertranz.bm`,
  con los usuarios y un enlace para crear la contraseña.
- Soporte: `BACSOPORTE@POWERTRANZ.bm`, identificando el comercio con su
  PowerTranz ID.

## Los pasos

Cada paso dice quién lo hace y cuándo está listo.

### Paso 1. Cerrar las dudas con BAC y Powertranz
**Quién:** vos, con el correo preparado.
**Ya respondido:** el margen, la moneda, que es una sola cuenta y qué pasa con U
(ver arriba).
**Falta saber:**
- si tenemos Kount (antifraude);
- si hay que registrar la dirección de respuesta;
- la lista de casos de certificación.

**Listo cuando:** tengamos las respuestas por escrito.

### Paso 2. Portal y página alojada
**Quién:** vos.
1. Entrar al portal con el correo de `support@powertranz.bm` (revisar spam).
2. Crear la página alojada: Admin › Hosted Payment Page › buscar el comercio ›
   Create Hosted Payment Page › Page Template: Email › Create › Action › Editor ›
   nombre y color › Save. El correo del cliente debe quedar obligatorio.
3. Mandarme el `PageSet` y el `PageName`. No son secretos. El portal solo acepta
   letras y números en el `PageSet` (sin `/`), pero a la API se le manda con
   `PTZ/` delante. Sin el prefijo, Powertranz no encuentra la página y responde
   "12 – Invalid transaction" sin mostrarla (pasó en staging el 21 y 22 de
   diciembre).

Las credenciales de pruebas que te llegaron por correo seguro se quedan con vos
hasta el paso 7. No van en el chat.
**Listo cuando:** la página exista y yo tenga `PageSet` y `PageName`.
**Estado: hecho.** En el portal se ve `SanMartin`; en `BAC_HPP_PAGESET` va
`PTZ/SanMartin`. PageName `sanmartin1`.

### Paso 3. Laboratorio aparte
**Quién:** vos configurás, yo preparo el código.
Un sitio de pruebas que no toca la tienda real: no manda pedidos a cocina ni a
SICAR, no mueve inventario, no da puntos y no avisa a clientes.
- **Vos:**
  - crear un proyecto de Firebase solo para pruebas;
  - en Netlify, activar una publicación aparte para la rama del laboratorio, con
    sus propias variables, separadas de las de producción.
- **Yo:** hacer que la tienda pueda usar ese Firebase de pruebas sin cambiar nada
  para la tienda real, que sigue usando el suyo. **Hecho en la rama, sin
  publicar.**

**Estado: hecho.** Ninguno de estos datos es secreto:
- Firebase de pruebas: `sanmartin-lab-8cbdef`, con las reglas de `bac-lab` y la
  semilla cargadas, y un usuario `admin`.
- Dirección: https://bac-lab--verdant-youtiao-5cd9d3.netlify.app (publicación de
  la rama `bac-lab` en el mismo sitio de Netlify; producción sigue saliendo de
  `main`).
- Las variables del laboratorio están solo en `branch:bac-lab`. Las de
  producción quedaron idénticas, y los 5 dominios reales siguieron en c864576.

**Cómo funciona el laboratorio**
- Es la misma web, publicada por Netlify desde una rama aparte (`bac-lab`). Queda
  en una dirección propia, `https://bac-lab--<sitio>.netlify.app`.
- La web usa el Firebase de pruebas cuando recibe su configuración en
  `VITE_LAB_FIREBASE_CONFIG`. Sin esa variable todo sigue como hoy. Si la
  configuración está incompleta o apunta al Firebase real, la página no abre.
- Llama a las funciones de su propia dirección, nunca a las de la tienda real.
- `/granada`, `/masaya` y `/nindiri` abren la tienda. La raíz abre Comanda, como en
  una computadora local.
- Abajo se ve siempre una franja: "Laboratorio: datos de prueba, no es la tienda
  real".
- **Candado del servidor.** Toda publicación de Netlify que no sea la real (una
  rama o una vista previa) cuenta como laboratorio, aunque herede las variables de
  la tienda real. Ahí las funciones:
  - se niegan a usar el Firebase real;
  - solo usan staging de Powertranz;
  - no llaman a Poket;
  - hacen que el banco responda al laboratorio, no a la tienda.
- Las tareas programadas (el cobro cada 15 minutos y el vencimiento Gold) solo
  corren en la publicación real. En el laboratorio, el cobro se hace desde Comanda.
- **Nunca llama a SICAR.** El puente de SICAR corre en la computadora de la tienda
  y trabaja sobre la base real, así que el laboratorio no lo llama nunca, ni
  para revisar si está encendido: muestra "En el laboratorio no se usa SICAR.".
  Al tocar "Guardar cantidades y sincronizar SICAR", Comanda guarda el total
  pesado y da la cotización por lista (`labSimulated`), para que se pueda cobrar
  la tarjeta igual que en la tienda. No sale el mensaje de WhatsApp al cliente.
- **Para la tienda real no cambia nada de lo que ve el cliente.** Netlify corre un
  paso más al construir, que en la publicación real solo anota "production". Si se
  usan vistas previas de Netlify, sus funciones ya no pueden escribir en la base
  real.
- Pruebas:
  - `npm run test:lab` tiene 11 pruebas y detectó las 11 fallas que le metí a
    propósito;
  - en el navegador abrí la versión real y la del laboratorio con todo el tráfico
    de salida bloqueado. La real queda igual y el laboratorio solo habla con su
    Firebase. Las 4 fallas que le metí a propósito se detectaron.

**Lo que hacés vos, en este orden**
1. **Firebase:** crear un proyecto nuevo solo para pruebas (por ejemplo
   `sanmartin-lab`). Ahí:
   - crear la Realtime Database;
   - en Authentication, activar "Correo y contraseña";
   - en Configuración del proyecto › Tus apps, agregar una app web y mandarme el
     objeto de configuración. No es secreto;
   - en Cuentas de servicio, generar una clave privada. Ese archivo **sí es
     secreto**: va solo en Netlify, nunca en el chat;
   - en Realtime Database › Reglas, pegar las reglas de la rama (te las paso);
   - en Realtime Database › Importar JSON, cargar
     `docs/lab/semilla-laboratorio.json` (un catálogo de prueba y los horarios);
   - en Authentication, crear el usuario `admin@admin.auth.sanmartinsr.local` con
     una contraseña de prueba. Después, en la base, agregar
     `userRoles/<UID de ese usuario>` con `{"role": "admin", "username": "admin"}`.
2. **Netlify:** cuando autorices subir la rama `bac-lab` (no es main y no cambia la
   tienda real):
   - en Branches and deploy contexts, activar la publicación de la rama `bac-lab`;
   - en las variables, poner un valor solo para esa rama (o para "Branch
     deploys"):
     - `VITE_LAB_FIREBASE_CONFIG`: la configuración web del paso anterior;
     - `FIREBASE_DATABASE_URL`: la de la base de pruebas;
     - `FIREBASE_SERVICE_ACCOUNT_JSON`: la clave privada del proyecto de pruebas;
     - `BAC_PTZ_ENV` = `staging`;
     - `BAC_PTZ_ID` y `BAC_PTZ_PASSWORD`: las de staging de Powertranz;
     - `BAC_HPP_PAGESET` y `BAC_HPP_PAGENAME`: los de la página que creaste en el
       portal.
   - No hace falta poner direcciones de respuesta: el laboratorio usa la suya.

**Listo cuando:** el laboratorio abra con datos de prueba y la tienda real siga
igual.

### Paso 4. Servidor de pagos con un Powertranz simulado
**Quién:** yo.
- **Funciones del servidor:**
  - iniciar la reserva;
  - recibir la respuesta del banco;
  - cobrar, liberar y reembolsar;
  - consultar el estado;
  - un repaso automático cada 15 minutos que cobra lo pendiente, libera lo
    cancelado y avisa lo que pasa de 72 horas sin cobrar.
- **Seguridad:**
  - el monto lo calcula el servidor con lo guardado en el pedido, nunca con lo
    que mande el teléfono;
  - un candado por pedido evita cobros dobles;
  - si se corta la conexión, se consulta el estado antes de reintentar.
- **Datos:**
  - el estado del pago va en un lugar donde solo escribe el servidor;
  - nunca se guarda número de tarjeta ni CVV;
  - las claves de Powertranz solo viven en Netlify.
- **Pruebas automáticas:**
  - autorizada y rechazada;
  - 3DS Y, A, N, R y U;
  - respuesta duplicada y doble toque;
  - corte de red;
  - cobro menor, igual y mayor a lo reservado;
  - cancelación antes y después del cobro;
  - vencimiento;
  - pedido de otro cliente;
  - entrega a más de 3 días.

**Listo cuando:** pasen todas.

**Estado: hecho en la rama `feature/bac-powertranz`, sin publicar.**

**Archivos:**
- `netlify/functions/_shared/bacPayments.mjs`: la lógica.
- Las funciones `bac-payment` (acciones), `bac-payment-response` (respuesta del
  banco) y `bac-payment-sweep` (cada 15 minutos).
- Las reglas de `storePayments/bac` y `storePaymentSettings/bac`.
- El Powertranz simulado (`scripts/qa/fakePowertranz.mjs`) y 32 pruebas
  (`npm run test:bac-payments` con el emulador; 5 se sumaron en el paso 5 y 2
  con la seguridad de la tarjeta).

**Cómo quedó:**
- El pedido se paga con el método exacto `TARJETA EN LINEA BAC`. "POS BAC" sigue
  siendo el datáfono y no se confunde.
- Se cobra solo si:
  - el pedido está preparado, enviado o entregado;
  - el total ya no es aproximado;
  - la cotización de SICAR no está pendiente;
  - el total final se guardó después de autorizar la tarjeta.

  Lo último evita que un cliente que escribe un "total final" al crear su
  pedido provoque el cobro.
- La página de pago abierta y sin terminar vence a los 30 minutos. El cliente
  puede volver a intentar hasta 5 veces por pedido.
- Las tarjetas sin 3D Secure versión 2 se rechazan por defecto, igual que el
  estado U.
- Si Powertranz no responde, el pago queda en "verificar". Un administrador lo
  cierra después de mirar el portal, escribiendo lo que vio.

**Para el paso 5:** hoy la tienda convierte cualquier método que diga
"TARJETA" en POS. La opción BAC se tiene que revisar antes, y SICAR tiene que
recibir el nombre correcto del método.

**Para el paso 6:** en pedidos BAC, Comanda tiene que guardar el total final
después de pesar aunque no cambie nada. Si no se guarda, no se cobra, y a las 72
horas aparece el aviso. Al cancelar un pedido BAC ya cobrado, Comanda tiene que
avisar que falta el reembolso: el repaso automático solo libera pedidos que
todavía no se cobraron.

**Para el paso 7, confirmar en staging:**
- la forma exacta de la respuesta que llega del banco;
- los campos de anulación;
- el formato de la consulta de transacciones. Hoy solo se guarda lo que
  responde, sin decidir nada con eso.

### Paso 5. Tienda: web, Android y iPhone
**Quién:** yo.
- La opción de pago y el aviso con el máximo a reservar.
- La página de Powertranz dentro de la tienda y el regreso.
- Reintentar o cambiar de método.
- Si no se autoriza en 30 minutos, el pedido se cancela solo y devuelve puntos y
  cupón.
- Retener el aviso a cocina, la cotización de SICAR y los mensajes mientras la
  tarjeta no esté autorizada.
- Revisar que la verificación del banco funcione dentro de las apps.

**Listo cuando:** pasen las pruebas y las capturas en computadora y teléfono.

**Estado: hecho en la rama `feature/bac-powertranz`, sin publicar.**

**Cómo quedó:**
- **BAC apagado:** la tienda le pregunta al servidor si el cliente puede pagar
  con BAC. Si está apagado o la consulta falla, muestra exactamente los métodos
  de hoy. Comparación con `main` píxel a píxel: 14 pantallas (inicio, carrito,
  entrega, retiro, pago, revisión y un pedido en efectivo, en teléfono y
  computadora), 0 diferencias.
- **Opción de pago:** "Tarjeta en línea" aparece primero, con el aviso "Reservamos
  hasta C$X en tu tarjeta": el total aproximado más 10% de los productos por
  peso. Las cajas, los productos por unidad, el envío y los regalos no llevan
  margen. En Ruta San Martín programada a más de 3 días la opción aparece
  desactivada. En la revisión el botón dice "Confirmar y pagar".
- **Pedido retenido:** al confirmar, el pedido se crea esperando la tarjeta, con
  la hora del servidor. Mientras espera:
  - Comanda y Cocina no lo ven;
  - SICAR no lo cotiza, y por eso tampoco sale el WhatsApp al cliente, que se
    arma con la cotización.
- **Página del banco:** se abre dentro de la tienda.
  - Si el banco rechaza: "Intentar de nuevo" o "Cambiar método de pago".
  - Si autoriza: el servidor pasa el pedido a la tienda (aviso a cocina y
    cotización de SICAR).
- **Cambiar de método:** POS, Poket o efectivo. El pedido pasa a la tienda sin
  cobrar nada.
- **En "Tu pedido":** "Esperando tu tarjeta", con la hora límite y los botones
  "Pagar con tarjeta" y "Cambiar método de pago". Después muestra "Tarjeta
  autorizada", lo cobrado, lo liberado o el reembolso.
- **A los 30 minutos sin autorizar:** el servidor anula el pedido ("anulado por
  falta de pago") y devuelve la regalía. Los puntos Gold y el cupón vuelven por
  el puente de SICAR, como en cualquier cancelación. Lo hace el repaso de cada
  15 minutos, o antes si el cliente vuelve a la tienda.
- **Reglas** (en el archivo del repositorio, se publican en el paso 8):
  - un pedido BAC del cliente nace retenido, con la hora del servidor;
  - el cliente no puede soltarlo, ni al cancelar;
  - el cliente no puede mandarlo a SICAR.
- **Pruebas:**
  - `test:bac-tienda`: 25 pasos en el navegador, teléfono y computadora, contra
    la tienda real con emuladores y el Powertranz simulado. Cubre BAC apagado,
    compra, rechazo, reintento, autorización, cambio a efectivo, vencimiento,
    que Comanda no muestra los pedidos retenidos y la seguridad de la tarjeta.
  - `test:bac-core`: 7 grupos de reglas compartidas.
  - `test:security-rules`: 14 casos nuevos.
  - Las pruebas de mutación detectan cada regla nueva, el filtro de Comanda y el
    error de pantalla que se corrigió (la página del banco se cerraba antes de
    tiempo).

**Para antes de encender:**
- **Integrador de SICAR:** tiene que recibir la versión que reconoce "TARJETA EN
  LINEA BAC". Si no, la cotización diría "Efectivo". Es un cambio en tu servidor
  de SICAR: lo hacemos con tu autorización.
- **Apps:** el código ya deja que la respuesta del banco se muestre dentro de
  las apps. Falta probarlo en un teléfono con staging (paso 7): que la página de
  Powertranz y el desafío del banco carguen dentro de la app. Si Powertranz no
  deja mostrarla dentro, se abre en el navegador del teléfono y se vuelve con el
  enlace "Volver a la tienda".
- **Paso 6:** los pedidos anulados por falta de pago gastan un número. Comanda
  va a ver saltos en la numeración; conviene mostrarlos aparte como "anulado:
  tarjeta no autorizada" (sigue pendiente, ver paso 6).

### Paso 6. Comanda y AdminTV
**Quién:** yo. **Estado:** hecho en la rama, sin publicar.

**Comanda › Pedidos** (solo en pedidos pagados con "Tarjeta en línea BAC"):
- **Marca en la lista:** "Tarjeta · Reservado", "Cobrado", "Liberado",
  "Reembolso parcial", "Revisar pago", "Tarjeta rechazada" o "Sin autorizar".
  Los pedidos que esperan la tarjeta no aparecen (paso 5).
- **Panel en el detalle del pedido:** cuánto se reservó, qué falta para cobrar
  ("Se cobra solo cuando el pedido quede preparado con el total pesado", "Falta
  guardar las cantidades reales", "Esperando la cotización de SICAR"), lo cobrado
  y lo liberado, y los avisos del repaso.
- **El freno del total:** si el total pesado pasa lo reservado, "Guardar
  cantidades" no guarda y dice cuánto se reservó. Además, el servidor nunca cobra
  más de lo reservado: marca el pago "El total pesado pasa lo reservado" y espera
  a que alguien ajuste.
- **El cobro automático:** cuando el pedido queda preparado, con el total pesado
  guardado después de autorizar la tarjeta y la cotización de SICAR lista,
  Comanda pide el cobro. Se cobra una sola vez aunque haya varias pantallas
  abiertas. Si ninguna pantalla está abierta, el repaso cada 15 minutos lo hace.
  Si un cobro falla, Comanda no lo repite; el repaso lo intenta hasta 3 veces
  en total y después lo deja marcado "El cobro falló 3 veces" para que una
  persona revise el portal y lo cobre desde el pedido.
- **La liberación al cancelar:** al anular con el PIN, la confirmación avisa que
  se libera la reserva, y Comanda la libera. Si el pedido ya se cobró, avisa que
  falta el reembolso, y el pedido queda marcado "Tarjeta · Falta reembolso"
  hasta que un administrador lo haga.
- **Solo administradores:** reembolsar (total o parcial, con motivo), liberar
  sin cobrar (con motivo) y anotar lo que dice el portal de Powertranz en un pago
  trabado. Cualquier persona de la tienda puede consultar el estado en
  Powertranz. El servidor revisa el permiso de cada acción: esconder un botón no
  es un permiso.
- Solo se escucha el pago de cada pedido BAC de la lista: no se descargan todos
  los pagos.

**Delivery Manager › Operación › Pagos con tarjeta** (solo administradores):
- **Interruptor:** apagado. Encenderlo pide confirmar que ya se probó con las
  cuentas de prueba y dice qué cambia para los clientes.
- **Margen de la reserva:** 10%, de 0 a 30, solo en productos que se pesan.
- **Pedidos programados:** de hoy a 3 días, de 0 a 3.
- **Cuentas de prueba:** se buscan por correo, teléfono o código del cliente.
  Ven BAC en la tienda aunque esté apagado.
- **Pagos para revisar:** los trabados o marcados por el repaso, del más viejo
  al más nuevo. Las acciones se hacen en el pedido, en Comanda.
- Guarda solo `storePaymentSettings/bac`; la regla revisa cada campo. La opción
  de aceptar tarjetas sin 3D Secure no aparece: se queda bloqueada, como se
  decidió.

**Pruebas:**
- `test:bac-tienda`: 34 pasos. Los nuevos, en Comanda y Delivery Manager: la
  marca, el freno, el cobro automático una sola vez, la liberación al anular con
  PIN, el reembolso parcial de un administrador, que un operador no ve botones,
  y la pantalla de configuración (margen, cuenta de prueba, encender y apagar).
- `test:bac-payments`: 33 escenarios; el nuevo prueba que lo que guarda la
  pantalla pasa las reglas y que las lecturas son acotadas.
- `test:bac-core`: 22 grupos (los nuevos: lo que ve el personal, el freno y la
  pantalla de configuración).
- `test:internal-routes`: la herramienta nueva es solo para administradores.
- Pruebas de mutación: se rompió a propósito el freno, el cobro automático, el
  permiso de reembolso (en la lógica y en la pantalla), el cobro con un aviso
  pendiente, el freno mientras carga y lo que guarda la configuración. Las 7
  fallaron por la razón esperada.
- Comparación con main (Comanda › Pedidos, detalle, Cocina y Delivery Manager,
  en teléfono y computadora, con pedidos sin tarjeta): 0 píxeles de diferencia,
  salvo la pestaña nueva "Pagos con tarjeta" en Operación. Las 10 acciones de
  Pedidos (recoger, enviar, cambiar repartidor, cancelar envío, Ruta, cantidades,
  editar, anular con PIN, total por WhatsApp y enlaces) dejan los pedidos
  exactamente iguales que en main.

**Pendiente:**
- Los pedidos anulados por falta de pago siguen sin verse en Comanda, así que la
  numeración tiene saltos. Si querés verlos aparte ("anulado: tarjeta no
  autorizada"), lo agrego.

### Paso 7. Pruebas reales en staging de Powertranz
**Quién:** vos ponés las credenciales de pruebas en las variables del laboratorio,
y yo corro las pruebas.
- **Casos:**
  - aprobadas y denegadas de Visa, Mastercard y Amex, en córdobas;
  - verificación con desafío;
  - cobro parcial;
  - liberación;
  - reembolso;
  - consulta de estado.
- **Seguridad (ver "Seguridad de la tarjeta"):**
  - el dominio desde el que Powertranz muestra su página;
  - nuestra página de respuesta dentro de la suya;
  - 3D Secure dentro de las apps Android y iPhone.
- **El recuadro, lo que fue saliendo en staging:**
  - **21 de diciembre:** Powertranz respondió "12 – Invalid transaction" en 1 o 2
    segundos, sin mostrar la página de la tarjeta. Había dos fallas: la tienda
    copiaba su formulario sin correr su script (ahora la muestra tal cual en la
    página puente, ver "Cómo se abre la página del banco"), y el `PageSet` iba
    sin `PTZ/`.
  - **22 de diciembre, con `PTZ/SanMartin`:** la página de la tarjeta sí se abrió.
    Al pagar con la Visa de prueba, Powertranz respondió "3D3 – 3DS2 error", sin
    resultado de 3D Secure, en los dos intentos. Lo que le mandábamos para 3D
    Secure no tenía el formato que pide:
    - el país solo, sin dirección ni ciudad (van los tres juntos o ninguno);
    - el teléfono sin el 505, o con "+";
    - el nombre con tildes o ñ.

    Ahora va el nombre sin tildes ni símbolos, el teléfono solo con números y con
    el 505, y el correo solo si está completo. No va dirección: no tenemos una de
    facturación.
  - El Powertranz simulado ahora rechaza esos datos con "3D3" y no abre la página
    si no corre su script. Con el código viejo, las pruebas fallan como falló
    staging.
  - Estas reglas salen de integraciones públicas de Powertranz, no de su
    documentación oficial. Falta confirmarlas con staging.
  - **22 de diciembre, con los datos corregidos:** sigue el "3D3 – 3DS2 error".
    El detalle nuevo que guarda el servidor dice error **540 "3DS2 authenticate
    error"**, con `FingerprintIndicator` "U" y sin resultado de 3D Secure:
    - pasa con Visa y Mastercard, con y sin desafío (V2-01-YA, V2-03-YA,
      M2-01-YA, M2-03-YA), en Chrome de computadora y en iPhone;
    - nunca aparece el desafío del banco. Con M2-03-YA se llega a ver el logo de
      Mastercard cargando, y después el error;
    - con la Visa sin 3D Secure (VI-01-0A) Powertranz responde bien "3D1", y la
      tienda dice "Esta tarjeta no tiene la verificación de seguridad que
      pedimos", como corresponde;
    - "U" no es la causa: también aparece en pagos aprobados de los ejemplos;
    - la consola de Chrome no muestra errores del aislamiento de la página
      puente (cookies, almacenamiento, sandbox). Solo muestra que las reglas de
      seguridad de la propia página de Powertranz bloquean un audio suyo;
    - en el portal del comercio no aparecen estos intentos.

    Todo indica que 3D Secure 2 no está bien configurado para la cuenta de
    staging 77702281, o para córdobas. Eso lo ven y lo arreglan ellos. El correo
    salió el 22 de diciembre, con los `TransactionIdentifier` de cada intento.
    De nuestro lado no queda nada por cambiar hasta que respondan.
  - **22 de diciembre, después de que Powertranz arregló la cuenta:** apareció
    el desafío del banco (simulador DS/ACS, clave `3ds2`) y salió la **primera
    reserva aprobada**: pedido GR-006, C$234.70, con la Visa con desafío
    V2-03-YA. La tienda mostró "Tarjeta autorizada".
  - **El cobro al pesar no salía en el laboratorio:** para cobrar, Comanda pide
    que alguien confirme el total pesado con "Guardar cantidades y sincronizar
    SICAR", aunque el peso quede exacto (marcar "Preparado" solo no alcanza, para
    no cobrar nunca un pedido que nadie pesó). En el laboratorio ese botón
    llamaba al puente de SICAR, que no está, y al fallar deshacía lo guardado.
    Ahora el laboratorio no llama a SICAR y da la cotización por lista (ver
    "Cómo funciona el laboratorio"). La tienda real no cambia.
- **Tarjetas de prueba:** cualquier vencimiento futuro y cualquier código de 3
  dígitos (4 en Amex). La clave del desafío es `3ds2`. Esta lista coincide con la
  del plugin de BAC para WooCommerce.

  | Caso | Tarjeta | Escenario | Lo que debe pasar en la tienda |
  |---|---|---|---|
  | V2-01-YA | 4012000000020071 | Sin desafío, estatus Y | Reserva aprobada |
  | V2-02-AA | 4012000000020089 | Sin desafío, estatus A | Reserva aprobada |
  | M2-01-YA | 5100270000000023 | Sin desafío, estatus Y | Reserva aprobada |
  | V2-03-YA | 4012000000020006 | Con desafío, estatus Y | Desafío y reserva aprobada |
  | M2-03-YA | 5100270000000031 | Con desafío, estatus Y | Desafío y reserva aprobada |
  | V2-04-YA | 4012010000020070 | Sin desafío, huella digital, estatus Y | Reserva aprobada |
  | V2-05-AA | 4012010000020088 | Sin desafío, huella digital, estatus A | Reserva aprobada |
  | M2-04-YA | 5100271000000120 | Sin desafío, huella digital, estatus Y | Reserva aprobada |
  | V2-06-YA | 4012010000020005 | Con desafío, huella digital, estatus Y | Desafío y reserva aprobada |
  | VI-01-0A | 4333333333332222 | Visa sin 3D Secure | "Esta tarjeta no tiene la verificación de seguridad que pedimos" |
  | MC-01-0A | 5333333333332222 | Mastercard sin 3D Secure | El mismo mensaje |
  | A2-01-YA | 341111000000009 | Sin desafío, estatus Y | Reserva aprobada |
  | A2-02-AA | 341111000000011 | Sin desafío, estatus A | Reserva aprobada |
  | A2-03-YA | 341112000000001 | Con desafío, huella digital, estatus Y | Desafío y reserva aprobada |
  | A2-04-YA | 341111000000037 | Con desafío, estatus Y | Desafío y reserva aprobada |
  | A2-05-YA | 341112000008012 | Sin desafío, huella digital, estatus Y | Reserva aprobada |
  | AX-01-0A | 343333333333335 | Amex sin 3D Secure | "Esta tarjeta no tiene la verificación…" |
  | DS-01-0A | 6011111111111111 | Discover, sin 3D Secure | No las aceptamos: BAC habló de Visa, Mastercard y Amex |
  | JC-01-0A | 3528111111111108 | JCB, sin 3D Secure | Igual que Discover |

  BAC confirmó American Express con SafeKey (ver "Lo que ya confirmaron").
  Si las Amex fallan en 3D Secure, se confirma con Powertranz que el adquirente
  lo soporte, como pide su lista.

  **Rechazos, de la lista oficial de Powertranz (27 de diciembre):**

  | Caso | Tarjeta | Escenario | Lo que debe pasar en la tienda |
  |---|---|---|---|
  | V2-01-ND | 4012000000020121 | Sin desafío, estatus N | "Tu banco no confirmó la tarjeta" |
  | M2-01-ND | 5100270000000098 | Sin desafío, estatus N | El mismo mensaje |
  | M2-02-ND | 5100270000000056 | Con desafío, estatus N | El mismo mensaje |
  | M2-02-RA | 5100270000000072 | Sin desafío, estatus R | El mismo mensaje |
  | A2-01-ND | 341111000000029 | Amex sin desafío, estatus N | El mismo mensaje |
  | M2-03-UD | 5555666666662222 | Sin desafío, estatus U | "Tu banco no pudo verificar la tarjeta en este momento" (U se bloquea antes de autorizar) |
  | V2-02-AD | 4666666666662222 | Estatus A, ISO 05, CVV N | "Tu banco no aprobó el pago" |
  | M2-04-AD | 5111111111113333 | Estatus A, ISO 05 | El mismo mensaje |
  | V2-03-AD | 4111111111119999 | Estatus A, ISO 98 | El mismo mensaje |
  | V2-04-YD | 4111111111110000 | Con desafío, estatus Y, ISO 91 | El mismo mensaje |
  | M2-05-YD | 5111111111110000 | Con desafío, estatus Y, ISO 91 | El mismo mensaje |
  | DS-01-0D | 6011111111111152 | Discover sin 3D Secure | No la aceptamos |
  | JC-01-0D | 3528111111111157 | JCB sin 3D Secure | No la aceptamos |

  Un rechazo del banco al autorizar (cualquier código que no sea 00) queda
  "Tarjeta rechazada" y guarda el código ISO para la evidencia. Las tarjetas sin
  3D Secure de la lista de aprobadas (VI-01-0A, MC-01-0A, AX-01-0A, Discover y
  JCB) Powertranz las aprobaría, pero la tienda las frena antes de autorizar,
  como se decidió.
- **CSP:** se revisa si el desafío de 3D Secure lleva el recuadro a otro
  dominio: se vería como un aviso de `frame-src`, y ese dominio se agregaría.
- **Evidencia:** una tabla con cada transacción para Powertranz, que la revisa en
  su portal.

**Listo cuando:** Powertranz apruebe las pruebas.

### Paso 8. Reglas de Firebase
**Quién:** yo preparo las reglas, vos las publicás.
- Permisos del nuevo lugar del estado de pago.
- Corrección de un hallazgo: hoy un cliente puede crear un pedido que diga
  "Pagado con Poket", porque las reglas no le impiden escribir ese dato.
  **Lista en la rama, sin publicar.** Con la corrección, solo el servidor y los
  administradores escriben el pago de Poket de un pedido. El cliente no puede
  crear un pedido con ese dato, y al anular no puede cambiarlo, agregarle nada
  ni borrarlo. Operadores, cocina, repartidores y servicio siguen trabajando
  el pedido, pero tampoco pueden tocar ese dato (ninguna pantalla lo hacía).
  - También cierra dos caminos más que encontré. Si el cliente escribía el número
    de otro enlace de Poket ya pagado, nuestro servidor lo consultaba y marcaba
    el pedido como pagado. Y el aviso de Poket daba por bueno un "pagado" escrito
    por el cliente aunque el pago real fallara.
  - Pruebas en el emulador: 67 casos nuevos, entre ellos borrar cada uno de los 25
    datos que guarda el servidor y lo mismo para cada rol del personal. Rompí la
    regla de 7 maneras y las 7 fallaron.
  - Si el servidor empieza a guardar un dato nuevo del pago de Poket, hay que
    sumarlo a la regla y a la prueba.

**Listo cuando:** las reglas estén publicadas y verificadas.

### Paso 9. Publicar apagado
**Quién:** yo, con tu OK, fuera de horario.
Se verifican los 5 dominios y la tienda en teléfono. Nadie ve BAC todavía.
La política de seguridad de contenido (CSP) sale en modo de solo aviso. Se activa
antes del paso 12 si no hubo avisos.

**La CSP, ya preparada en la rama:**
- **Qué es:** el encabezado `Content-Security-Policy-Report-Only` en todas las
  páginas de Netlify (tienda, admintv, cocina, driver y crm) y de Firebase
  Hosting. El navegador no bloquea nada: solo avisa lo que bloquearía. Las
  páginas funcionan igual que hoy.
- **Qué permite:** nuestro código; Firebase (base, inicio de sesión, archivos);
  Google para iniciar sesión, los mapas y sus tipos de letra; OpenStreetMap
  para buscar direcciones; nuestras funciones de tienda y admintv; el puente de
  SICAR en la computadora de la tienda; el mapa de Google incrustado; y la
  página puente y la de Powertranz dentro del recuadro. Las imágenes pueden venir de cualquier
  dirección https, porque los administradores pegan enlaces. No permite scripts
  en línea ni `eval`, ni que otra página muestre las nuestras.
- **Un solo origen:** `scripts/lib/contentSecurityPolicy.mjs` explica cada
  dominio; `test:csp` revisa que `netlify.toml` y `firebase.json` lleven
  exactamente ese texto.
- **Los avisos:** llegan a la función `csp-report`, que anota una línea corta
  en su registro de Netlify (la función `csp-report`). Guarda solo el dominio, la
  regla, el archivo nuestro que lo causó y el tipo de navegador. No guarda
  direcciones completas (pueden traer el número de pedido o el código del
  banco), ni trozos de código, ni IP. No escribe en la base. Descarta los
  avisos de extensiones del navegador y de páginas que no son nuestras, y anota
  cada aviso repetido una sola vez cada 10 minutos.
- **Costo:** cada aviso es una llamada a la función. Si la política está bien,
  son pocos; si en los primeros días hubiera muchos, se quita el `report-uri` y
  se revisa.
- **Pruebas:**
  - `test:csp`: 12 pruebas del texto, de que nada se bloquea todavía, de que
    no se permiten scripts en línea, y de lo que guarda la función.
  - `test:bac-tienda` (38 pasos) sirve la tienda, el pago con tarjeta, Comanda
    y Delivery Manager con la política y comprueba que no bloquearía nada, ni
    siquiera al abrir la página del banco. Un script plantado al final sí se
    avisa, para saber que los avisos llegan.
  - `test:bac-tienda` también prueba el aislamiento. Una respuesta del banco
    que intenta tocar la tienda corre, pero no puede leer ni cambiar la página,
    su almacenamiento ni su base local, ni mover la ventana. Una respuesta sin
    permiso no abre nada, una cambiada en el camino se rechaza, y al reintentar
    con una respuesta buena sí se abre.
  - En la prueba, el Powertranz simulado corre en la propia computadora
    (127.0.0.1). Chromium no deja que una página de internet (la puente) navegue
    a una dirección local, así que esa revisión se apaga solo en el navegador de
    la prueba. El Powertranz real está en internet.
  - Un recorrido aparte, en el emulador, por 35 pantallas (las 19 de Delivery
    Manager, Comanda, Cocina, Driver, CRM, la caja de puntos, las tres tiendas
    y las páginas legales): 0 avisos. Un script inyectado a propósito sí se
    detectó.
  - Pruebas de mutación: si la política se activa antes de tiempo, si
    Firebase y Netlify quedan distintos, si se permiten scripts en línea, si se
    quita a Powertranz, si la función guarda direcciones completas, trozos de
    código o avisos de otras páginas, o si a la política le falta un dominio que
    la tienda usa, las pruebas fallan. Las 9 fallaron por la razón esperada.
  - Mutaciones del recuadro. Las pruebas fallan en todos estos casos, y las 11
    fallaron por la razón esperada:
    - la tienda vuelve a copiar el formulario, que es el error de staging;
    - la página puente:
      - pierde el aislamiento, o comparte el origen de la tienda;
      - puede mover la ventana de la tienda;
      - no revisa el permiso;
      - el permiso no incluye el pedido o no vence;
      - se deja abrir como página suelta o desde cualquier sitio;
      - no acepta los saltos de línea que manda el navegador.
- **Lo que las pruebas no cubren:** Google Maps (en las pruebas no hay clave),
  el inicio de sesión con Google y Apple, y la conexión de respaldo de Firebase.
  Si alguno necesita algo más, lo dirán los avisos reales.
- **Para activarla (antes del paso 12):** cambiar el nombre del encabezado a
  `Content-Security-Policy`, cuando staging confirme el recuadro y los avisos de
  producción solo muestren cosas ajenas a nosotros.

### Paso 10. Pruebas en producción
**Quién:** vos ponés las credenciales de producción en Netlify, y lo probamos
juntos.
- Solo las cuentas de prueba ven BAC.
- Tarjetas reales, montos chicos, aprobadas y denegadas.
- Cada prueba se libera o se reembolsa.
- Horario de Powertranz: lunes a jueves, para no caer en viernes.

### Paso 11. Visto bueno de BAC
**Quién:** Powertranz se lo pide a BAC.
**Listo cuando:** BAC lo apruebe.

### Paso 12. Encender para todos
**Quién:** vos, desde AdminTV, un lunes a jueves fuera de horario.
Antes, la CSP pasa de solo aviso a activa (ver paso 9), con su propia
publicación y verificación.
Revisamos juntos los primeros pedidos y los avisos del repaso automático.
**Aquí la pasarela queda lista.**

### Después: Billetera (tarjetas guardadas)
**Para qué:** que el cliente no tenga que escribir la tarjeta en cada compra. En
Mi cuenta ya existe un botón "Billetera" que dice "Próximamente" y no hace nada.
Hoy no se guarda ningún dato de tarjetas.
**Cuándo:** después de que el pago normal funcione en staging y Powertranz lo
apruebe (paso 7). Powertranz no va a aprobar tarjetas guardadas antes.

**Lo que tiene que confirmar Powertranz antes de escribir código** (la pregunta 3
del correo del 22 de diciembre):
1. Que activen la tokenización en la cuenta.
2. Que la tarjeta se pueda guardar **desde su página alojada** y que nos devuelvan
   la referencia (el token). Si para guardarla tuviéramos que mandarles el número,
   no se hace: la tarjeta pasaría por nuestro servidor y saldríamos del nivel más
   simple del estándar de tarjetas (SAQ A).
3. Si un pago con token pide el código de seguridad. Si lo pide, se escribe en una
   página de Powertranz, nunca en nuestra app. Si eso no se puede, no hay
   Billetera.
4. Qué datos devuelven para mostrar la tarjeta (marca, últimos 4, vencimiento) y
   si se puede borrar un token.
5. Si las pruebas de tokens son parte de su certificación.

**Primera prueba en el laboratorio (hecha, falta correrla en staging)**
Para no esperar la respuesta del correo: averiguar en staging si Powertranz
devuelve el token cuando se lo pedimos, sin guardar nada todavía.
- Solo en el laboratorio y contra staging (`canProbeCardToken`: despliegue que no
  es producción y `BAC_PTZ_ENV` staging). En la tienda real no aparece la casilla
  y el servidor ignora el pedido aunque llegue.
- La hoja de pago muestra "Guardar esta tarjeta para mis próximas compras",
  desmarcada. Al marcarla, la página del banco se abre de nuevo y la reserva va
  con `Tokenize: true`. 3D Secure sigue igual. "Intentar de nuevo" conserva lo
  elegido; al desmarcarla vuelve el pedido de siempre.
- El servidor anota en el pago solo sí o no: si volvió un token, si vino en la
  respuesta del pago o en el aviso de la página, si era un PanToken, y si trajo
  marca, últimos 4 y vencimiento (`tokenProbe`). El token, el número enmascarado
  y el vencimiento no se guardan, no se registran y no llegan al navegador.
- Comanda lo muestra en el pago: "Laboratorio · tarjeta guardada: Powertranz
  devolvió el token en la respuesta del pago (no se guardó). Con marca: sí,
  últimos 4: sí, vencimiento: sí." o "Powertranz no devolvió el token."
- En el laboratorio los límites de intentos suben a 10 por pedido y 80 por
  cliente al día, para las pruebas del paso 7 con muchas tarjetas. La tienda real
  sigue con 5 y 8.
- Pruebas: `test:bac-payments` (escenario del laboratorio: fuera del laboratorio
  no hay Tokenize; con la casilla sí; token devuelto, sin token y rechazo por 3D
  Secure; nada del token queda guardado), `test:bac-token-ui` (la casilla en
  teléfono y computadora, con un servicio simulado) y `test:bac-tienda` (en la
  tienda real no hay casilla ni Tokenize). Mutaciones: sin el candado del
  laboratorio, contra producción, guardando el token, sin Tokenize, con los
  límites del laboratorio en la tienda real, contando el SpiToken como token, con
  la casilla fuera del laboratorio, olvidando la casilla al reintentar o sin
  mandarla: las nueve hacen fallar alguna prueba.
- Cómo se corre: en el laboratorio, un pedido con tarjeta, marcar la casilla,
  pagar con una tarjeta aprobada (por ejemplo V2-01-YA 4012000000020071) y leer
  el pago en Comanda. Si devuelve el token, se sigue con la Billetera completa.
  Si no, se espera la respuesta de Powertranz a la pregunta 3.

**Cómo funcionaría**
- **Guardar:** al pagar con una tarjeta nueva, el cliente marca "Guardar esta
  tarjeta para mis próximas compras". Escribe la tarjeta en la página de
  Powertranz, como hoy. La tarjeta se guarda solo si la reserva sale aprobada,
  con 3D Secure.
- **Pagar con una guardada:** al confirmar el pedido, el cliente elige una
  tarjeta de su Billetera o "Usar otra tarjeta". El servidor le pide a Powertranz
  la autorización con el token, con el mismo margen y el cobro al pesar de
  siempre. 3D Secure se pide en cada pago, también con tarjeta guardada.
- **Billetera, en Mi cuenta:**
  - lista de tarjetas: marca, últimos 4 y vencimiento ("Visa •••• 0071, vence
    12/28"), y cuál es la principal;
  - elegir la principal y borrar, con confirmación;
  - las vencidas se marcan y no se pueden usar;
  - sin tarjetas: "Guarda una tarjeta la próxima vez que pagues con BAC".
- **Comanda y Delivery Manager:** el pago muestra "Visa •••• 0071, guardada".
  Nadie del personal ve el token ni puede pagar con la tarjeta de un cliente.

**Qué se guarda y dónde**
| Dato | Dónde | Quién lo lee |
|---|---|---|
| Token de Powertranz | Una ruta que solo usa el servidor, cifrado con una clave que vive en Netlify | Solo el servidor. Ni la tienda, ni el cliente, ni el personal |
| Marca, últimos 4, vencimiento, principal | La Billetera del cliente | El cliente dueño. Solo el servidor escribe |
| Número completo y código de seguridad | En ningún lado | Nadie |

El token cifrado protege por partida doble: aunque alguien leyera la base, no le
sirve sin la clave de Netlify ni las credenciales de Powertranz.

**Protecciones**
- Solo con consentimiento: no se guarda nada si el cliente no marcó la casilla.
- 3D Secure en cada pago: si alguien entra a la cuenta de un cliente, igual el
  banco le pide verificación.
- Hasta 5 tarjetas por cliente.
- Siguen los límites de intentos de hoy (por pedido y por cliente al día).
- Si el cliente borra una tarjeta, se borra en las dos rutas, y en Powertranz si
  lo permiten. Si se borra la cuenta, se borran sus tarjetas.
- Nace apagada, con su propio interruptor en Delivery Manager › Pagos con
  tarjeta, y primero solo para las cuentas de prueba.

**Pruebas**
- Reglas: un cliente no puede leer los tokens ni la Billetera de otro; nadie
  escribe en la Billetera salvo el servidor.
- El token no aparece en la tienda, en los registros de las funciones ni en las
  respuestas al navegador.
- Powertranz simulado con tokens: guardar, pagar, tarjeta vencida, token
  borrado, rechazo.
- Mutaciones: si se guarda sin consentimiento, si el token llega al navegador o
  si se paga sin 3D Secure, las pruebas fallan.
- En staging, con las tarjetas de prueba: guardar y pagar con desafío y sin
  desafío.

**Pasos:** respuesta de Powertranz → servidor, reglas y simulador → Billetera en la
tienda y las apps → pruebas en staging → publicar apagada → encender para las
cuentas de prueba → encender para todos.
**Listo cuando:** un cliente de prueba guarda una tarjeta, paga con ella sin
escribirla otra vez (con 3D Secure), la borra, y Powertranz lo aprueba.

### Después: otros
- Revisar con BAC la opción de cuotas, si les interesa.
