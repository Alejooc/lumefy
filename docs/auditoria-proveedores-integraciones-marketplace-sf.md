# Auditoría independiente · Proveedores, integraciones, marketplace y cierre del storefront

[Plan general](LUMEFY-ODD.md) · [Base PM01–PM15](lumefy-proveedores-y-marketplace.md) · [Tablero original del comprador](auditoria-storefront-94cd10c.md)

## Tablero de entregas

Las quince entregas están verificadas localmente. A01–A11 corrigen lo observado después del cierre PM. A12–A15 cierran las cuatro filas SF y la regresión integrada. La aceptación externa se registra en ODD-13.

| Orden | Resultado | Estado | Cambio, pruebas, evidencia y pendiente |
|---|---|---|---|
| [A01](#a01) | P0 · Moneda de las ofertas y conciliación con Compras | Verificada local | COP inicial, moneda editable y validación API. [Capturas y pruebas](odd-evidence/revision-pm-sf/A01/resultado.md) |
| [A02](#a02) | P0 · Ocultar, suspender y publicar una app | Verificada local | Visibilidad independiente, suspensión con impacto y revocación. [Pruebas](odd-evidence/revision-pm-sf/A02/resultado.md) |
| [A03](#a03) | P1 · Conector correcto al abrir ElegantHome | Verificada local | Contexto de app y proveedor conservado, conector fijo desde la app. [Pruebas](odd-evidence/revision-pm-sf/A03/resultado.md) |
| [A04](#a04) | P1 · Proveedor, ofertas y preferencia por variante | Verificada local | Edición sin borrar, conflicto de versión y acceso a conexión. [Evidencia](odd-evidence/revision-pm-sf/A04/resultado.md) |
| [A05](#a05) | P1 · Compra, recepción y devolución | Verificada local | Líneas adaptables, importes ISO y origen del coste al editar. [Evidencia](odd-evidence/revision-pm-sf/A05/resultado.md) |
| [A06](#a06) | P1 · Asistente de conexión y recuperación de errores | Verificada local | Prueba y continuación, borrador explícito y opciones avanzadas. [Evidencia](odd-evidence/revision-pm-sf/A06/resultado.md) |
| [A07](#a07) | P1 · Mapeo, simulación y sincronización | Verificada local | Mapeo adaptable, duplicados bloqueados y confirmación protegida. [Evidencia](odd-evidence/revision-pm-sf/A07/resultado.md) |
| [A08](#a08) | P1 · Marketplace, instalación y accesibilidad | Verificada local | Catálogo inmediato, diálogo con foco y recuperación. [Evidencia](odd-evidence/revision-pm-sf/A08/resultado.md) |
| [A09](#a09) | P1 · Portal del desarrollador | Verificada local | Administración plegable, borrador y reenvío tras cambios. [Evidencia](odd-evidence/revision-pm-sf/A09/resultado.md) |
| [A10](#a10) | P1 · Revisión de terceros y catálogo SaaS | Verificada local | Cola separada, motivos por versión e impacto. [Evidencia](odd-evidence/revision-pm-sf/A10/resultado.md) |
| [A11](#a11) | P1 · Contrato real entre apps y proveedores | Verificada local | Acceso por instalación y conector registrado. [Evidencia](odd-evidence/revision-pm-sf/A11/resultado.md) |
| [A12](#a12) | P1 · SF07 · Pago y entrega | Verificada local | Vista previa vigente, cobertura y reintento. [Evidencia](odd-evidence/revision-pm-sf/A12/resultado.md) |
| [A13](#a13) | P1 · SF04 · Colecciones y filtros | Verificada local | Filtros compatibles por variante e historial. [Evidencia](odd-evidence/revision-pm-sf/A13/resultado.md) |
| [A14](#a14) | P2 · SF01 · Buscador | Verificada local | Sugerencias accesibles, SKU y precio por variante. [Evidencia](odd-evidence/revision-pm-sf/A14/resultado.md) |
| [A15](#a15) | Cierre · SF13 y regresión integrada de las tres áreas | Verificada local | Compra, entrega, devolución y rendimiento de laboratorio. [Evidencia](odd-evidence/revision-pm-sf/A15/resultado.md) |

## Qué se comprobó

Revisión del árbol local con cambios PM y SF sobre `5a5210d`. Chrome sobre Angular compilado. Móvil de 360 px de ancho, con 800 px de alto en los formularios simulados y 900 en el piloto conectado. Escritorio 1440 × 900. El recorrido de referencia también pasó por 768 px. [Medidas de controles y tablas](odd-evidence/auditoria-pm-sf/medidas.csv). Las 36 capturas enlazadas son páginas completas. Las coordenadas verticales se miden desde el inicio del documento. Un control bajo el primer pantallazo requiere desplazamiento, lo que por sí solo no demuestra un fallo.

- **Conectado.** Se repitió el piloto de `backend/tests/pm_connected_pilot.py` con PostgreSQL temporal, API, Angular, Next y proveedores HTTP sintéticos. Se incluyeron la ficha del proveedor, sus referencias y conexiones. El recorrido terminó correctamente. Los proveedores, empresas y pagos son de ensayo.
- **Simulado.** Se amplió temporalmente `frontend_mantis/scripts/verify-marketplace-browser.mjs` para medir cajas internas, observar el envío de oferta, probar las entradas de ElegantHome y Escape, y revisar catálogo, portal y administración. La API simulada permite confirmar lo que envía Angular. No prueba escrituras en compañías reales. El verificador original no aporta la lista completa de conectores a todas las vistas. La segunda pasada incluyó REST y ElegantHome, esperó al cierre de avisos y comprobó el conector seleccionado.
- **Código y evidencia anterior.** Se contrastaron rutas, permisos, formularios y contratos de API. Los escenarios A12–A15 se verificaron localmente y constan en sus evidencias. Quedan para ODD-13 el teléfono físico, la pasarela real y la cuenta de proveedor real.
- **Precaución visual.** Algunas capturas de escritorio tomadas justo tras pasar de móvil a escritorio muestran un lateral encima del contenido. Repetir con carga directa, tras cambiar de ancho y tras terminar la transición. No atribuir a producción un recorte que solo aparezca durante la captura.

## A01

### Una oferta de 45.000 en una empresa COP sale como MXN

[alta · 360 px](odd-evidence/auditoria-pm-sf/alta-360.png) · [alta · 1440 px](odd-evidence/auditoria-pm-sf/alta-1440.png) · [guardada · 360 px](odd-evidence/auditoria-pm-sf/guardada-360.png) · [guardada · 1440 px](odd-evidence/auditoria-pm-sf/guardada-1440.png)

**Reproducción en ambos anchos.** En Angular con sesión sintética de empresa COP, editar producto → Proveedores → Distribuidora Norte → coste 45000 → Asociar proveedor. El formulario carece de selector de moneda. Se registró en las dos solicitudes `unit_cost=45000`, `currency=MXN` e `is_preferred=true`. El servidor de prueba devolvió lo recibido. En `modules/products/product-form/product-form.component.ts` existe `offerCurrency = 'MXN'`. Las plantillas de Producto y Proveedor también usan MXN al faltar moneda. Compras conserva el coste local si la moneda difiere. Una oferta mal etiquetada puede quedar sin aplicar.

**Corrección y cierre.** Inicializar con la moneda de empresa resuelta, permitir elegir explícitamente la moneda de la oferta y mostrar ISO en formulario, ficha y compra. Si falta, presentar «Moneda sin declarar» y exigir aclaración cuando se introduce un coste. No inferir divisa por el símbolo ni convertir automáticamente. Mantener la protección del coste de compra ante moneda diferente. Probar COP, MXN, USD y moneda desconocida desde UI hasta PostgreSQL, recarga y compra. Preparar consulta de diagnóstico de posibles registros anteriores con divisa discordante para revisión humana, sin reescribir históricos ni asumir que cada oferta extranjera es errónea.

## A02

### Ocultar una ficha puede detener una app instalada

[global · 360 px](odd-evidence/auditoria-pm-sf/global-360.png) · [global · 1440 px](odd-evidence/auditoria-pm-sf/global-1440.png) · [revision · 360 px](odd-evidence/auditoria-pm-sf/revision-360.png) · [revision · 1440 px](odd-evidence/auditoria-pm-sf/revision-1440.png)

**Confirmado por código.** En `modules/apps/app-admin-catalog.component.html` se asocia «Publicada/Oculta» a `is_active`. `toggleActive` envía ese campo. El backend distingue `is_listed` de `is_active` y filtra disponibilidad e instalaciones por activación. El botón promete menos impacto del que puede tener. No se desactivó ninguna app real.

**Corrección y cierre.** Separar visibilidad en catálogo, estado operativo y aprobación de cada versión. «Ocultar del catálogo» debe conservar las instalaciones operativas y respetar la distribución privada. Impedir nuevas instalaciones públicas no autorizadas. Para suspender, indicar empresas afectadas, consecuencias para sincronizaciones, motivo, confirmación y auditoría. Validar por API además de UI. Las apps externas deben publicarse y restaurarse por el flujo de revisión de versión correspondiente. Probar dos empresas activas, ocultar, abrir una conexión existente, intentar una instalación nueva, suspender, reactivar y comprobar que no se reanudan tareas antiguas por accidente.

## A03

### Abrir ElegantHome debe seleccionar ElegantHome

[desde-app · 360 px](odd-evidence/auditoria-pm-sf/desde-app-360.png) · [desde-app · 1440 px](odd-evidence/auditoria-pm-sf/desde-app-1440.png) · [desde-proveedor · 360 px](odd-evidence/auditoria-pm-sf/desde-proveedor-360.png) · [desde-proveedor · 1440 px](odd-evidence/auditoria-pm-sf/desde-proveedor-1440.png)

**Reproducción.** Simulando la app habilitada y los dos conectores disponibles, abrir `/apps/installed/eleganthome/connections` y pulsar Nueva conexión. En 360 y 1440, `#integration-provider` seleccionó `custom_rest`. Al abrir `/integrations?default_supplier_id=norte` se conservó Norte con REST. Una entrada genérica puede ofrecer REST. El problema aparece al llegar desde una app concreta. Sin instalación se comprobó la redirección a la tienda de apps.

**Corrección y cierre.** `app-store.component.ts → setupDestination` y `integration-list.component.ts → ngOnInit/emptyForm` deben conservar contexto de app, proveedor y retorno. Resolver el conector por la instalación autorizada, sin confiar en parámetros del navegador. Mostrar nombre e identidad de la conexión antes de guardar. Probar desde proveedor, app instalada, instalación nueva, lista general, recarga y acceso directo. Invertir el orden de las respuestas de proveedores y conectores. Verificar en la solicitud y en la base `provider_key`, instalación, proveedor y empresa. No modificar conexiones antiguas al abrirlas ni elegir otra app cuando falta la esperada.

## A04

### Ficha del proveedor y gestión de ofertas

[ficha · 360 px](odd-evidence/auditoria-pm-sf/ficha-360.png) · [ficha · 1440 px](odd-evidence/auditoria-pm-sf/ficha-1440.png) · [ofertas · 360 px](odd-evidence/auditoria-pm-sf/ofertas-360.png) · [ofertas · 1440 px](odd-evidence/auditoria-pm-sf/ofertas-1440.png) · [conexiones · 360 px](odd-evidence/auditoria-pm-sf/conexiones-360.png) · [conexiones · 1440 px](odd-evidence/auditoria-pm-sf/conexiones-1440.png)

**Móvil.** La tabla de referencias requiere 728 px en 245. En Producto, la oferta guardada requiere 660 en 260. Se pierden de vista coste, preferido y acción. En escritorio se muestran, pero aparecen cuatro acciones de alta y asociación al mismo nivel. La ficha de conexión solo indica nombre, `custom_rest` y `ACTIVE`. Las pestañas de proveedor son enlaces con clic sin destino ni patrón completo de teclado.

**Función pendiente.** Producto asigna la primera preferencia automáticamente. En la tabla revisada solo aparece Quitar. El backend ya admite PATCH en `supplier_product_links.py`. Incorporar edición de SKU, coste, moneda, mínimo, plazo y preferencia por producto o variante sin borrar la relación. Mostrar cuándo se guarda la asociación y qué ocurre al cancelar la edición del producto. Conservar el nombre de cada proveedor aunque cambie la búsqueda.

**Cierre.** Fichas móviles con referencia, variante, coste permitido, preferencia y acción directa. En escritorio distinguir acción principal y menú secundario. Permitir abrir la conexión concreta, ver última ejecución y estado traducido, añadir una segunda y regresar. Probar dos proveedores de una variante y uno general, cambio de preferido, conflicto simultáneo, inactivación, búsqueda con más de 100 registros y perfil sin permiso para costes. Validar acceso con Tab, flechas, Enter y foco visible.

## A05

### Compras, devoluciones y coste

[compra-1 · 360 px](odd-evidence/auditoria-pm-sf/compra-1-360.png) · [compra-1 · 1440 px](odd-evidence/auditoria-pm-sf/compra-1-1440.png) · [compra-fuera-catalogo · 360 px](odd-evidence/auditoria-pm-sf/compra-fuera-catalogo-360.png) · [compra-fuera-catalogo · 1440 px](odd-evidence/auditoria-pm-sf/compra-fuera-catalogo-1440.png)

La orden recibida ocupa 491 px en 260. Precio y subtotal quedan fuera de la primera vista. En escritorio se leen fechas en inglés, valores con símbolo ambiguo y avisos técnicos de asociación. La asociación opcional de una referencia fuera de catálogo ya existe. Conservarla.

En móvil presentar línea, SKU, variante, recibido, devuelto, saldo retornable, coste y subtotal sin desplazamiento lateral. En escritorio alinear importes, usar fecha y moneda de la empresa y explicar si el coste proviene de oferta, lista o edición. Conservar el aviso al cambiar proveedor, sin aplicar en silencio el coste anterior. Probar asociación cancelada, dos recepciones, devolución parcial por lote, doble clic y conciliación de saldo y bodega. El botón de devolución debe explicar los límites por línea.

## A06

### Asistente de conexión

[desde-app · 360 px](odd-evidence/auditoria-pm-sf/desde-app-360.png) · [desde-app · 1440 px](odd-evidence/auditoria-pm-sf/desde-app-1440.png) · [error · 360 px](odd-evidence/auditoria-pm-sf/error-360.png) · [error · 1440 px](odd-evidence/auditoria-pm-sf/error-1440.png)

Con el conector cargado, Probar y Guardar empiezan en y=2586 en móvil y 1326 en escritorio. Se muestran campos de órdenes y parámetros técnicos en el primer paso, incluso con uso de solo catálogo. La pantalla vacía puede seguir ofreciendo crear otra conexión mientras hay una en edición. El aviso de error queda lejos de la acción que lo causó.

Convertir la configuración normal en pasos breves. Identidad y proveedor → acceso y prueba → entidades → mapeo → simulación. Mantener parámetros avanzados bajo demanda y solo para entidades activas. Diferenciar «Guardar borrador» de «Probar y continuar». Ofrecer reintento si faltan conectores o proveedores. Conservar datos no sensibles ante fallo y llevar el foco al primer error. No mostrar credenciales al volver. Probar creación, edición, salida con cambios y reconexión. Usar una API de prueba que entregue conectores reales del contrato. El simulador original puede devolver una lista vacía y aun así permitir clics programáticos.

## A07

### Mapeo y sincronización

[mapeo · 360 px](odd-evidence/auditoria-pm-sf/mapeo-360.png) · [mapeo · 1440 px](odd-evidence/auditoria-pm-sf/mapeo-1440.png) · [simulacion · 360 px](odd-evidence/auditoria-pm-sf/simulacion-360.png) · [simulacion · 1440 px](odd-evidence/auditoria-pm-sf/simulacion-1440.png)

Móvil de 360 con una sola regla de SKU, tabla de 538 px en 260. Quedan fuera confianza y alternativas. En escritorio la pantalla combina homologación, tarjetas, ejecución, acciones de activación y «Ver previa / debug». Confirmar sincronización cae en y=824 en móvil. Algunos avisos de guardado anteriores cubren la pantalla siguiente si se avanza por script.

Usar por campo una ficha móvil con origen, valor de ejemplo, destino editable, resultado y advertencia. Priorizar en escritorio las correspondencias dudosas. Traducir términos técnicos, dejar diagnóstico separado y mostrar únicamente la acción de estado aplicable. En la simulación abrir el detalle de conflictos y diferencias antes de confirmar. Verificar con SKU repetido, dos fuentes, producto y variante, exclusión de Color en props y specs conservando Medida, precio manual y modificación local. Probar simulación obsoleta, silencio de red, reintento y doble confirmación. Validar una única ejecución persistida y que los datos anteriores no desaparezcan al desactivar.


## A08

### Encontrar, instalar y reactivar una app

[tienda · 360 px](odd-evidence/auditoria-pm-sf/tienda-360.png) · [tienda · 1440 px](odd-evidence/auditoria-pm-sf/tienda-1440.png) · [app-detalle · 360 px](odd-evidence/auditoria-pm-sf/app-detalle-360.png) · [app-detalle · 1440 px](odd-evidence/auditoria-pm-sf/app-detalle-1440.png) · [app-reactivar · 360 px](odd-evidence/auditoria-pm-sf/app-reactivar-360.png) · [app-reactivar · 1440 px](odd-evidence/auditoria-pm-sf/app-reactivar-1440.png)

En la tienda simulada, el primer «Ver detalles» empieza en y=1323 en móvil y 949 en escritorio. El bloque ilustrado con cifras sin contexto y el acceso por código desplazan el catálogo. En ambos tamaños Escape dejó abierto el detalle. El foco quedó en BODY o BUTTON al abrirlo. En `app-store.component.html`, el panel de detalle carece de semántica de diálogo.

Priorizar búsqueda, filtros y la primera ficha. Reservar el código privado para una acción secundaria. Mostrar editor, precio, permisos y alcance antes de confirmar. Evitar repetir la descripción. Mantener privacidad, soporte y capturas cuando existan. Implementar diálogo identificado con foco inicial, recorrido interno, cierre accesible y retorno al disparador. Comprobar con teclado y toque, lista vacía, carga lenta, fallo recuperable, instalada, pausada, reactivación, desinstalación, revocación y primer paso de configuración. Verificar el destino de A03.

## A09

### Completar una versión desde el portal

[portal · 360 px](odd-evidence/auditoria-pm-sf/portal-360.png) · [portal · 1440 px](odd-evidence/auditoria-pm-sf/portal-1440.png)

En `/apps/developers` con organización seleccionada, la creación de otra organización y la invitación de colaboradores preceden a las versiones. El documento móvil mide 3216 px y Guardar borrador aparece en y=3066 frente a 2267 en escritorio. La vista previa observada apenas permite validar nombre y descripción.

Separar administración de organización y colaboradores del flujo de crear, probar, previsualizar y enviar versión. Mantener visibles organización, app, versión y estado. Mostrar la ficha que verá el comerciante, precio, permisos y cambios pendientes. Validar archivos y manifiesto con mensajes junto al campo. Probar borrador recuperado, instalación de prueba aislada, envío, rechazo con motivo y reenvío. Verificar que cambiar de organización no arrastra permisos ni datos del borrador anterior.

## A10

### Revisar aplicaciones de terceros desde el SaaS

[global · 360 px](odd-evidence/auditoria-pm-sf/global-360.png) · [global · 1440 px](odd-evidence/auditoria-pm-sf/global-1440.png) · [revision · 360 px](odd-evidence/auditoria-pm-sf/revision-360.png) · [revision · 1440 px](odd-evidence/auditoria-pm-sf/revision-1440.png)

El superusuario que abre la tienda acaba en `/apps/admin`. Allí se ofrece un alta con JSON antes del catálogo. Crear app aparece en y=1167 y la tabla exige 450 px en 260 disponibles en móvil. No encontré una entrada clara a la revisión desde el catálogo. Al abrir `/apps/developers` la cola aparece bajo Portal de desarrolladores en y=923 y 827 respectivamente. En `developer-portal.component` las filas comparten un solo `reviewReason`.

Dar acceso directo a pendientes e historial desde el catálogo, separar el alta avanzada y ofrecer fichas móviles. Mostrar editor, cambios entre versiones, permisos nuevos y empresas afectadas. Mantener motivo por versión, confirmar la decisión e impedir doble envío. Probar dos apps simultáneas con motivos distintos, revisión concurrente, usuario sin permisos, aprobación y rechazo. Verificar historial, visibilidad e instalaciones conforme a A02.

## A11

### Qué puede hacer una app de proveedor

El registro de `backend/app/services/integration_connectors.py` incluye `custom_rest` y `eleganthome`. En `developer_marketplace.py` el alcance externo revisado es `products:read` y las capacidades son `external_api`, `webhooks` y `webhook_consumer`. Publicar una app que lee catálogo o recibe eventos no registra por sí mismo un conector de importación.

Documentar esa diferencia en el portal y la tienda. Mostrar «Conectar proveedor» solo si la instalación autoriza un conector registrado. Resolver mediante configuración aprobada la relación entre versión, instalación, conector y proveedor. Reutilizar REST genérico donde aplique, sin excepciones por nombre de app. Mantener la política de permisos, sin ejecutar código subido ni conceder escritura a terceros. Probar dos empresas y dos proveedores simulados con ID y SKU coincidentes. Comprobar aislamiento de credenciales, mapeos, costes, eventos y tareas. Al revocar, detener accesos futuros y conservar referencias e historial.

## A12

### [SF07](auditoria-storefront-94cd10c.md#sf07) · Entrega y pago

Conservar los avances de autocompletado, foco, flete y acción principal. Probar recogida, dirección sin cobertura, tarifa fija, cambios rápidos de dirección con respuestas en orden inverso, cupón vencido, impuestos y teclado virtual. Mostrar la opción elegida, plazo y total actualizado antes de pagar. Impedir confirmar una cotización obsoleta. Comparar moneda e importes de vista previa, pedido persistido y solicitud a pasarela simulada. Verificar reintento sin duplicados.

## A13

### [SF04](auditoria-storefront-94cd10c.md#sf04) · Colecciones y filtros

Conservar la respuesta visual inmediata y la carga limitada a la cuadrícula. Probar 100 opciones, desplazamiento dentro del filtro, altas y bajas rápidas, red lenta, respuesta antigua, error y reintento, atrás, adelante y recarga. Sincronizar URL, selección, conteos y resultados. Con PostgreSQL probar que color, medida y stock positivo pertenecen a la misma variante. Una medida agotada no puede aparecer por el stock de otra. Verificar foco y posición al cerrar el panel móvil.

## A14

### [SF01](auditoria-storefront-94cd10c.md#sf01) · Búsqueda

La [captura anterior](odd-evidence/proveedores-marketplace/PM14/storefront/buscador-modal-360.png) sirve de referencia. Confirmar precio y disponibilidad de sugerencias reales frente a ficha y variante. Probar texto con y sin tilde, SKU, escritura rápida, duplicados, consulta vacía, cero resultados y fallo de red. Validar flechas, Enter, Escape, toque y retorno de foco. Llegar tanto al producto como a todos los resultados mediante controles visibles, sin duplicar encabezados.

## A15

### [SF13](auditoria-storefront-94cd10c.md#sf13) · Regresión completa

Ejecutar todos los criterios de SF13. Partir de carrito vacío, buscar, filtrar, elegir variante, añadir, comprar, reintentar el pago, despachar, entregar y consultar la misma orden en cuenta. Comprobar avisos simulados, seguimiento, posventa, devolución, existencias y analítica. Incluir competencia por la última unidad entre POS y web. Enlazar con un artículo sincronizado en A07 y recibido en A05. Probar que cambiar proveedor o desinstalar la app conserva la marca y el historial comercial. Registrar rendimiento y estabilidad visual comparables antes y después.

## Reglas de continuidad y cierre

1. Retomar la primera fila abierta. Leer solo el contexto necesario. Guardar cambios, comandos, resultado, límites y enlace a evidencia en la tabla tras cada fila. Usar `docs/odd-evidence/revision-pm-sf/Axx/` sin sobrescribir capturas anteriores. Actualizar también la fila SF correspondiente cuando se cumplan sus criterios originales. Mantener abierta toda prueba pendiente.
2. Ampliar los verificadores del repositorio. Ejecutar `node frontend_mantis/scripts/verify-marketplace-browser.mjs` desde la raíz si las rutas lo permiten o desde el proyecto Angular con ruta relativa. Compilar Angular y Next, ejecutar lint y pruebas de compra de Next y las suites backend afectadas. Para el piloto integrado usar desde backend `python -m pytest tests/test_commercial_http_postgres.py` con `LUMEFY_RUN_PM_PILOT=1` y `LUMEFY_TEST_DATABASE_URL` apuntando exclusivamente a PostgreSQL desechable. Verificar que el piloto se ejecutó sin omisiones.
3. Comprobar 360 × 800, 768 y 1440 × 900, carga directa y después de redimensionar, teclado, toque y zoom al 200 %. Revisar tablas internas, foco, solapamientos y controles visibles antes de interactuar. El lateral siguió tapando parte de la ficha y de Compras tras esperar 1450 ms al ampliar a escritorio en el piloto. Comparar con una sesión nueva y corregir si se reproduce. No sustituir la navegación de usuario por clics programáticos en elementos ocultos.
4. Separar resultados simulados, integrados y externos. Usar datos sintéticos sin secretos. Reservar lo externo a ODD-13. Si hay un bloqueo, registrar la causa, continuar lo independiente y volver al final. Cerrar con pruebas ejecutadas, fallos pendientes y riesgos para el despliegue.

## Goal para copiar

> /goal Lee las secciones 1 y 2 de docs/LUMEFY-ODD.md y ejecuta docs/auditoria-proveedores-integraciones-marketplace-sf.md. Empieza por A01 y continúa por orden hasta A15, incluidos SF07, SF04, SF01 y SF13. Reproduce, implementa y verifica cada fila en móvil y escritorio. Actualiza la evidencia y avanza sin esperar confirmación. Preserva cambios locales, permisos, aislamiento y datos históricos. Usa PostgreSQL desechable y servicios simulados. Si algo se bloquea, sigue con lo independiente y vuelve al bloqueo al final. Sin producción, envíos reales, commit, push ni despliegue.
