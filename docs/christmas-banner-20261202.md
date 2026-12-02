# Banner Descuentos de Navidad

- Arte entregado por el propietario: `Banner tienda virtual@1x.png` (1920 x 640).
- Se muestra una vez en Inicio, despues de todas las promociones y Venta por caja,
  sin cambiar el orden de las secciones ni los datos del catalogo.
- Click y teclado usan el acceso existente a promociones y enfocan su encabezado.
- Imagen completa, sin recorte; texto y acceso legibles adicionales en movil.
- WebP de 120,580 bytes (1920 px) y 45,136 bytes (960 px), frente a 1,516,213 bytes
  del original. Carga diferida, dimensiones explicitas y seleccion responsive.
- Vigencia visual: 1 al 28 de diciembre de 2026, inclusive, hora de Nicaragua.
  El banner no crea ni modifica descuentos comerciales.
- No se incluyen las correcciones pendientes de Gold del otro worktree, reglas,
  cambios de backend ni nuevos paquetes Android/iOS.

## QA antes de publicar

- Build web y tests: `christmas-banner`, `web-release`, `retail-home`,
  `retail-profile`, `store-editorial`, `manual-route`, `store-collections`.
- Navegador real contra preview local de Nindiri: 360x800, 390x844, 430x932,
  1440x1000. Imagen cargada, proporcion 3:1, sin overflow horizontal.
- Verificacion visual movil/escritorio; un solo banner despues de cajas y
  Navidad con descuentos; accion enfoca esa promocion correctamente.
- Pruebas automatizadas: multiples promociones, orden no mutado, fechas limite,
  accesibilidad del boton, assets y presupuestos de peso.
- Sin compras de prueba ni modificaciones de datos productivos.

La publicacion utiliza el checkout basado en `origin/main`, aislado del trabajo
pendiente de Miembro Gold. El build conserva la advertencia existente de Vite
por algunos chunks mayores de 500 kB.
