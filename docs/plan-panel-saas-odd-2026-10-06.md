# Lumefy: diagnóstico y plan de ordenamiento del panel SaaS

Fecha: 6 de octubre de 2026. Código revisado: `378eb8a`.

## Decisión de producto

Lumefy debe presentarse como una plataforma para operar un comercio y vender por varios canales: tienda online, punto de venta y ventas administrativas. Catálogo, clientes, precios y existencias son compartidos. Las aplicaciones amplían las capacidades; no deben obligar al comerciante a entender cómo está organizado el código para trabajar.

El objetivo es que un negocio pueda configurar su operación, vender, cobrar, preparar pedidos y controlar stock con continuidad y trazabilidad. Agregar pantallas sin cerrar estos recorridos aumentaría el desorden.

Este documento conserva el diagnóstico inicial y registra la ejecución ODD por paquetes, con evidencia, estado vigente y bloqueos pendientes. Ya hay cambios implementados y probados; el rediseño total no está cerrado hasta superar los recorridos de extremo a extremo, la validación por roles y los criterios restantes de cada paquete.

## Alcance y límites de la revisión

La revisión diagnóstica inicial fue estática: navegación, rutas, guards, dashboards, ecommerce, ventas, modelos de inventario y endpoints seleccionados; contrastó documentación y pruebas existentes. Después se ejecutaron suites automatizadas, migraciones, escenarios PostgreSQL desechables y un recorrido autenticado local con cuentas sintéticas. Aún no se inspeccionó un servidor desplegado ni se midió usabilidad con comerciantes; el QA local por roles es parcial y no reemplaza esas verificaciones. Los objetivos numéricos siguientes son metas propuestas, no resultados actuales.

Estados: **confirmado** = observado en código; **propuesta** = decisión de producto; **por validar** = requiere recorrer la aplicación o probar integración. Tener un archivo o una ruta no demuestra que un proceso esté terminado.

El usuario confirmó **ODD = Outcome-Driven Development**, desarrollo orientado a resultados. El plan usa resultados medibles y criterios de aceptación para orientar cada entrega.

## Qué existe y debe aprovecharse

| Área | Evidencia actual | Orientación |
|---|---|---|
| Panel de empresa | Catálogo, inventario, compras, clientes, ventas, devoluciones, facturas, reportes, CRM y fabricación | Ordenar y conectar; evitar reconstrucción general |
| POS | Ruta dedicada, guard específico, sesiones y ticket | Validar apertura → cobro → devolución → cierre |
| Tienda | Next.js, configuración Angular, editor, colecciones, checkout, pagos, dominios y SEO | Separar administración de contenido y operación comercial |
| Pedidos compartidos | `Sale.origin_channel`, relación con pedido online y filtros por tienda, pago y proveedor | Ampliar el centro de pedidos existente |
| Inventario | Existencia y reserva, identidad por empresa/producto/sucursal/bodega/variante | Hacer visible la disponibilidad y demostrar concurrencia |
| SaaS | Empresas, planes, cobros y renovaciones manuales, usuarios globales, salud y catálogo de apps | Consolidar operación del proveedor y autoservicio del cliente |
| Controles | Guards de empresa/superusuario, disponibilidad de apps, permisos de backend y pruebas | Completar coherencia entre menú, URL, acción y API |
| Operación técnica | Workers, outbox, CI y documentación de recuperación | Verificar funcionamiento real y exponer excepciones útiles |

Fuentes: `frontend_mantis/src/app/app-routing.module.ts`, `frontend_mantis/src/app/core/apps/app-registry.ts`, `frontend_mantis/src/app/modules/sales/sales-list/sales-list.component.ts`, `backend/app/models/sale.py`, `backend/app/models/inventory.py`, `backend/app/workers/`, `backend/tests/`.

La evaluación de septiembre es antecedente, no estado vigente: hoy existe `storefront_order_expiry_worker.py` y `test_storefront_payment_expiry.py`; los cobros manuales tienen registro y aprobación; `/bulk-delete-all` conserva relaciones históricas mediante borrado protegido. La purga física sigue existiendo como operación separada con `purge_catalog`. No reutilizar hallazgos viejos sin contrastarlos.

## Falencias y mejoras identificadas

| ID | Estado / prioridad | Evidencia y efecto | Trabajo requerido |
|---|---|---|---|
| F01 | Confirmado / P1 — navegación inicial aplicada | La navegación separaba catálogo, inventario, compras, producción, ventas y logística en once grupos tenant | Ocho áreas superiores organizan Inicio, Catálogo, Inventario/Compras/Producción, Ventas/Despacho, Reportes, Canales, Apps y Gestión. Validar con roles y tareas reales |
| F02 | Confirmado / P1 — mejora aplicada, migración pendiente | Logística combinaba rutas `/inventory/*` y `/logistics/*` | El menú ahora usa `/logistics/board` y `/logistics/picking`; rutas canónicas de lista y permisos por subruta creados, manteniendo `/inventory/*` para compatibilidad |
| F03 | Confirmado / P1 — rutas raíz duplicadas retiradas | Ecommerce se monta en `/commerce` y `/apps/ecommerce`; editores raíz duplicados eludían el shell normal | Los editores ahora usan el shell autenticado. Mantener el alias de app hasta validar tráfico y enlaces; canonicalizarlo después |
| F04 | Confirmado / P0 — guard de rutas aplicado, validación pendiente | Las rutas tenant confiaban en pertenencia a empresa para abrir páginas | Se agregaron permisos requeridos por módulo; las APIs mantienen la autorización fina. Falta probar cada rol y acción en UI y servidor |
| F05 | Confirmado / P1 — corrección de navegación aplicada | Los grupos Catálogo y Logística ocultaban hijos válidos por requerir permiso en el padre | Se retiraron restricciones de padre y se anidaron Compras/Producción y Preparación/Despacho; probar permisos parciales |
| F06 | Confirmado / P1 — capacidades granulares aplicadas | Ecommerce y sus editores dependían de `manage_company`, mezclando operación de empresa y tienda; publicar un producto se ataba a inventario | Separa lectura, configuración de tienda/envíos, publicación/contenido, promociones y pagos en permisos propios; la publicación usa una vista segura del catálogo y mantiene inventario bajo su propio permiso |
| F07 | Confirmado / P1 — tareas y visibilidad por rol ampliadas | El overview de ecommerce muestra configuración, publicaciones y pasarelas; el dashboard mezclaba métricas comerciales y de personal para todo perfil con `view_dashboard` | Mantener resúmenes distintos para activación y operación; restringir cada indicador a su permiso y evitar solicitudes de datos inaccesibles |
| F08 | Confirmado / P1 — corregido | El resumen contaba todos los dominios registrados como si estuvieran verificados | El conteo ahora usa `is_verified` y presenta verificados frente a registrados. Estado de DNS/TLS continúa pendiente de validación operativa |
| F09 | Confirmado / P1 — bloqueos accionables ampliados | La checklist derivada de tienda y el readiness del servidor pueden divergir; algunos pasos llevan a rutas sin permiso | Separar progreso basado en configuración persistida del estado servidor de venta; ofrecer destino por bloqueo y explicar cuando falta permiso |
| F10 | Confirmado / P1 | El overview hace seis consultas con `forkJoin`, incluyendo listas completas de productos | Endpoint de resumen con agregados; cargar secciones de forma independiente cuando un fallo no deba bloquear todo |
| F11 | Confirmado / P1 | Listas de precios se ubican en Compras; Facturas y Cartera se agrupan en Ventas | Separar listas de venta y coste de proveedor, y documentos vs cobros; verificar semántica de cada implementación antes de mover |
| F12 | Confirmado / P1 | POS usa una superficie independiente; ecommerce y marketplace tienen también entradas fuera del layout general | Mantener POS/editor como espacios de trabajo dedicados, con retorno claro, empresa/sucursal/tienda visibles y estados conservados |
| F13 | Confirmado / P1 — cartera y monedas aplicadas | Dashboard SaaS tenía MRR estimado, empresas, usuarios y planes, pero no priorizaba gestión de cobro ni desglose multimoneda | Añadida bandeja de pendientes/vencimientos/sin registro, acceso a cartera y desglose por moneda; falta validar métricas de activación con usuarios |
| F14 | Confirmado / P1 — acceso añadido | `/billing` y el componente de suscripción ya existían, pero no estaban enlazados desde la navegación de empresa | El responsable ahora encuentra Mi plan y cobros; mostrar consumo de límites y optimizar este flujo queda pendiente |
| F15 | Propuesta / P1 | El comercio requiere continuidad entre pedido, pago, stock, entrega y devolución | Centro de pedidos con estados separados e historial; reutilizar filtros y relaciones existentes |
| F16 | Por validar / P0 | Reserva, callbacks, POS y expiración tienen implementación; no se demostró su recorrido conjunto | Probar última unidad, eventos repetidos, pago tardío, abandono y conciliación |
| F17 | Confirmado / P1 | Purga física disponible con permiso específico y advertencia que incluye líneas históricas | Sacarla del trabajo cotidiano; revisar acceso de administradores con permiso `all`, reservarla a operaciones controladas y probar conservación histórica |
| F18 | Confirmado / P2 — marca visible corregida | Coexisten archivos antiguos y `.component.*` en categorías/POS; dashboard funcional bajo `demo`; la referencia `Jaofy` de nav-content y el rótulo de landing se retiraron | Identificar referencias de dominio/contacto y activos duplicados; conservar valores `jaofy.com` hasta su verificación y retirar código muerto gradualmente |
| F19 | Por validar / P1 | Existencia de componentes no acredita consistencia visual, móvil, teclado o tratamiento de errores | Auditoría visual autenticada con roles y datos reales de prueba; diseño compartido y recorridos verificables |
| F20 | Confirmado / P1 — corregido en esta entrega | La bandeja Angular no enviaba `skip`/`limit`; pedidos posteriores a los primeros 100 quedaban inaccesibles | Añadida paginación por offset con lookahead, conservando todos los filtros actuales |
| F21 | Confirmado / P0 — corrección de interfaz en esta entrega | En ventas, un usuario `view_sales` veía acciones de mutación o podía abrir formularios de creación | Se ocultan acciones; crear/editar/formularios y mutaciones de detalle verifican el permiso específico, con la API como control final |
| F22 | Confirmado / P1 — implementado en esta entrega | Mi plan mostraba vigencia e historial de cobros, pero no uso frente a límites | Nuevo resumen tenant-scoped para usuarios, productos, sucursales, tiendas y apps; se usan las mismas tablas y reglas de conteo que `PlanLimitChecker` |
| F23 | Confirmado / P1 — corregido parcialmente en esta entrega | El inventario no mostraba la bodega, coloreaba la disponibilidad según stock físico y las sugerencias repetían filas/omitían reservas | El panel ahora filtra y etiqueta por bodega; los indicadores y reposición usan stock disponible (físico − reservado) |
| F24 | Confirmado / P1 — corregido en esta entrega | Los productos archivados (`is_active=false`) consumían cupo; la importación masiva podía saltarse el límite; dos altas simultáneas podían aprobarse con un conteo obsoleto | Conteo canónico excluye recursos inactivos; el importador consume capacidad disponible fila por fila bajo el lock de la empresa; las altas individuales serializan su comprobación. Las apps instaladas siguen contando aunque se deshabiliten; confirmar si esa es la regla comercial esperada |
| F25 | Confirmado / P2 — código muerto retirado | Existían un dataset fijo de testimonios ficticios y plantillas de blog con contenido de demostración, sin ruta de aplicación; sus enlaces llevaban a `/blogs/*` que devolvía 404 | Retirados el dataset testimonial y las plantillas/datos de blog sin referencias. Build y lint Next pasan; quedan JPEG de plantilla huérfanos en `public/images/blog` porque el entorno rechazó su borrado |
| F27 | Confirmado / P1 — cartera conectada con filtros | La bandeja de pendientes del dashboard SaaS enlazaba a una cartera sin filtro, obligando a buscar visualmente el estado | Cada indicador abre Cartera con su estado preseleccionado; la tabla filtra por estado y mantiene en paralelo el registro/renovación por empresa |
| F28 | Confirmado / P1 — estados de carga de cartera corregidos | El error al cargar cartera podía mostrarse como lista vacía; si fallaba el endpoint de planes, tampoco se consultaba cartera | Errores/vacíos diferenciados, reintento visible, datos previos preservados ante refresh fallido, consulta de cartera independiente y registro deshabilitado si no hay planes |
| F29 | Confirmado / P0 — formularios de edición seguros | Si fallaba cargar la empresa, sucursal o categoría, el formulario en blanco podía permitir guardar sobre un registro existente | La edición separa carga, error, vacío/no encontrado y éxito; ofrece reintento y bloquea guardar hasta tener el registro existente cargado |
| F30 | Confirmado / P1 — requisición de compra no depende de un timeout | El temporizador de 3 s ocultaba cargas incompletas; el formulario podía quedar utilizable sin proveedores, productos o sucursales | El guardado espera resultados reales de catálogos obligatorios; errores se muestran y permiten reintentar; lista de precios es opcional y su fallo permite coste manual informado |
| F31 | Confirmado / P1 — catálogo de categorías distingue error de vacío | El error de API se registraba solo en consola mientras la pantalla podía afirmar que no existían categorías | Estado de error visible con reintento; la tabla vacía solo se presenta tras una respuesta correcta y conserva registros previos si falla un refresh |
| F32 | Confirmado / P1 — listas operativas mostraban vacíos engañosos | Empresas SaaS, proveedores y listas de precios ocultaban fallos de consulta en consola; el usuario veía tablas vacías y sin forma de recuperar | Estados visibles con reintento y vacíos solo tras consulta correcta; las listas conservan datos previos si falla una actualización |
| F33 | Confirmado / P0 — venta administrativa podía operar con catálogos incompletos | La creación/edición de venta solo registraba en consola los fallos al cargar productos, sucursales o clientes; se podía enviar un pedido desde selectores parciales | Cada dependencia muestra su fallo/reintento; se bloquea agregar productos y guardar hasta recuperar los catálogos, y no se permite sobrescribir una venta que no pudo leerse |
| F34 | Confirmado / P0 — configuración SaaS podía guardarse desde valores predeterminados tras un fallo de lectura | Un error al consultar la configuración global solo se registraba en consola y el formulario mostraba defaults modificables | Se bloquea el formulario y el guardado hasta leer valores persistidos; el error es visible y reintentable |

### Línea base de roles incluida en el repositorio

`backend/seed_roles.py` define seis plantillas. La siguiente matriz refleja capacidades generales declaradas, no cada autorización particular de endpoint.

| Plantilla | Capacidades principales | Observación para ODD-01 |
|---|---|---|
| ADMINISTRADOR | `all` | Acceso total dentro de su empresa; nunca equivale a `manage_saas` |
| GERENTE | Empresa, configuración, usuarios, inventario, clientes, ventas, reportes y POS | Perfil amplio coherente con administración diaria |
| VENTAS_POS | Dashboard, catálogo, clientes, creación/lectura de ventas y POS | Puede vender y consultar; no tiene gestión de devoluciones |
| LOGISTICA | Dashboard, lectura de ventas/stock y `manage_sales` | `manage_sales` también habilita cambios generales de ventas/devoluciones; evaluar nueva capacidad `manage_fulfillment` antes de dividirlo |
| INVENTARIO_COMPRAS | Dashboard, catálogo, inventario y compras | Necesita acceso a recepción y precios de compra sin habilitar acciones de venta |
| REPORTES | Dashboard y lectura de ventas, inventario e informes | Debe poder usar vistas de lectura sin botones de mutación |

Este contraste deja una tarea de diseño de permisos para la siguiente iteración: hoy no hay una capacidad específica para preparación y despacho; reutilizar `manage_sales` permite demasiado. No se cambió la semántica de permisos existentes en esta entrega.

P0: integridad y acceso antes de ampliar funciones. P1: operación principal y claridad. P2: extensión y limpieza después de cerrar recorridos.

## Avance de implementación — primera entrega

Trabajo aplicado en esta sesión sobre ODD-00/01 y las primeras correcciones de ODD-03/05:

- Las rutas de los módulos principales ahora comprueban el permiso de lectura correspondiente además de la pertenencia al tenant. Se añadieron controles para Inicio, catálogo, stock, reportes, clientes/CRM, usuarios/roles, compras, ventas, devoluciones, facturas, sucursales, fabricación, perfil de empresa y ecommerce. El guard falla cerrado si se usa sin una política declarada; tiene cobertura unitaria para permiso requerido, permiso alternativo, denegación y falta de configuración. Los permisos de escritura siguen siendo validados por las APIs.
- Los bloqueos por falta de permiso, app deshabilitada o empresa aún no asociada conducen a una pantalla que explica el motivo sin volver a entrar en un ciclo de redirecciones.
- Ecommerce conserva sus editores bajo el layout autenticado; se retiraron rutas raíz duplicadas que los mostraban fuera del panel. Se conservan `/commerce` y el alias `/apps/ecommerce` durante compatibilidad.
- La navegación de empresa pasó de diez grupos funcionales a ocho: Inicio, Catálogo, Inventario (incluye Compras y Producción), Ventas (incluye Preparación y despacho), Reportes, Canales de venta, Apps y Gestión. Los permisos del padre ya no ocultan categorías o logística permitidas por los permisos de sus hijos.
- Preparación, picking, packing y empaque tienen rutas canónicas bajo `/logistics`; se conservan accesos previos en `/inventory/*`. Cada subruta nueva aplica el permiso de lectura o gestión que corresponde.
- Se alineó el acceso a Clientes con `manage_clients`, Roles con `manage_users`, y se añadió acceso a Mi plan y cobros para el responsable de empresa, reutilizando la pantalla e historial que ya existían. Facturas permiten acceso a ventas o inventario, de acuerdo con la autorización por tipo que aplica el backend.
- Ecommerce ahora diferencia dominios registrados de dominios verificados en el resumen.
- Revisión adicional ODD-01: las pantallas de movimientos de inventario, traslados, conteo de stock, altas/edición de proveedores y órdenes/listas de precio ahora requieren `manage_inventory` al entrar por URL directa. El detalle de compra y las listas/detalles de conteos y traslados siguen disponibles para lectura, pero los controles y métodos de mutación se ocultan/bloquean cuando falta ese permiso; las APIs conservan su autorización como límite final. Los alias `/inventory/picking` y `/inventory/picking/print/:id` exigen `manage_sales`, igual que el módulo de logística canónico.
- Revisión por subruta: Compras ahora exige `view_inventory` al entrar al módulo (antes también aceptaba `view_products`, aunque el contenido es proveedores/compras); las altas y cambios conservan `manage_inventory`. El listado de tomas de inventario ahora oculta “Nueva toma” a usuarios de solo lectura y el método bloquea creación sin `manage_inventory`; las rutas siguen permitiendo consultar el historial. Prueba de componente cubre la denegación y la ausencia de solicitud API.
- Pruebas focalizadas Angular: `AppAccessGuard` verifica URL directa para app habilitada/deshabilitada, permiso ausente y fallo de disponibilidad; `PermissionGuard` cubre acceso permitido/denegado y política ausente. En ese corte la suite tenía **20 archivos y 31 pruebas**; la verificación frontend más reciente queda registrada arriba (**27 archivos, 46 pruebas**). Son pruebas de guards/política, no E2E de todos los roles/rutas ni recorrido visual completo. ODD-01 sigue pendiente de validación integral.

**Verificación actualizada (7 de octubre de 2026):** suite backend completa con PostgreSQL 16 descartable: **272 passed, 0 skipped, 7 subtests passed** (291 warnings, principalmente deprecaciones Pydantic/datetime existentes). Incluye carrera concurrente de límites de plan y nueva cobertura de cotización/notificación y contacto sin datos ficticios. Suite frontend **27 archivos, 46 pruebas** antes de la corrección de visibilidad de toma de inventario, build Angular y lint storefront aprobados. Migraciones completas suben desde base vacía a `oj6k7l8m9n0` y pasan downgrade/upgrade. ODD-01 tiene recorrido autenticado local con roles sintéticos y se corrigió una brecha de creación de inventario desde una sesión de solo lectura; cierre visual/usabilidad y autorización multitenant completa requieren staging y comerciantes. ODD-03 conserva aliases por compatibilidad y usa rutas canónicas internamente. ODD-00 requiere baseline medido y entrevistas; recorridos completos de pagos/logística y validación real siguen abiertos por paquete.

## Avance ODD-02 — consistencia de stock y callbacks

- La auditoría confirmó que POS identificaba inventario por producto, sucursal y variante, pero no por bodega; al haber varias bodegas podía bloquear y descontar una fila arbitraria. POS ahora elige la bodega activa predeterminada de la sucursal (o la fila histórica sin bodega si no hay bodegas activas), bloquea esa identidad y reutiliza la misma fila para descontar; venta y movimiento guardan `warehouse_id`.
- Los callbacks genéricos y de Wompi ahora ignoran transiciones fuera de orden para estados aprobados o terminales. Una aprobación tardía tras rechazo/vencimiento sigue marcada para conciliación; `approved_stock_unavailable` permite reintentar solo con un evento de aprobación.
- Se agregaron pruebas unitarias del worker de expiración (pedido vencido libera y registra antes de notificar; pedido vigente conserva reserva) y de la política de transiciones. Las cuatro pruebas de transiciones pasan con `python -m unittest tests.test_storefront_payment_transitions -v`.
- La lista de productos del POS ahora muestra disponibilidad de esa misma bodega predeterminada y no suma existencias de bodegas que el checkout no consumiría. El uso de la bodega se extrae a una función compartida para listado y cobro.
- **Verificación parcial:** pasaron **61 pruebas backend** enfocadas en resolución de bodega POS, expiración/callbacks, reserva, límites de plan, aislamiento tenant y conservación histórica. Incluyen mocks y compilación de consultas.
- La prueba opt-in `test_pos_idempotency_postgres.py` se ejecutó contra PostgreSQL 16: dos transacciones con la misma clave producen una solicitud idempotente y una sola venta, y devuelven la misma respuesta. Confirma la compuerta única de persistencia previa a efectos; no cubre todo el endpoint ni la carrera stock-online/POS.
- `test_storefront_reservation_postgres.py` ejecuta `_reserve_storefront_sale` real en dos transacciones PostgreSQL simultáneas, con ventas distintas y una sola unidad disponible. Solo una queda confirmada, se escribe una reserva y un movimiento; la otra permanece en borrador. El esquema efímero contiene únicamente las tablas mínimas de inventario y movimientos, y se elimina al terminar. El test se ejecutó en PostgreSQL 16 temporal (1 aprobado); simula la venta/items ya cargados y parchea solo auditoría/outbox, por lo que no cubre callbacks HTTP ni el flujo completo de checkout/pago.
- **Pendiente:** confirmar con producto/operaciones qué bodega debe consumir cada canal. POS usa la bodega predeterminada de sucursal, mientras la tienda puede configurar otra bodega de preparación; si se eligen bodegas distintas, el inventario es independiente. Se requiere acordar y probar esa regla de negocio entre canales.
- **Avance cross-channel:** POS y storefront ahora usan `lock_sale_inventory`, que bloquea la identidad tenant+sucursal+bodega+producto+variante en el mismo orden y consulta. Una prueba PostgreSQL 16 enfrenta la reserva ecommerce real con la deducción POS usando este lock compartido; exactamente un canal obtiene la última unidad y queda un solo movimiento. El test cubre el arbitraje de inventario, no ejecuta el checkout HTTP completo ni pago/cierre de caja. Sigue pendiente acordar si las configuraciones de bodega POS/tienda deben compartir ubicación y probar ese contrato integrado.

## Avance ODD-07 — pedidos y permisos de acción

- `GET /sales/` ya paginaba en el servidor y aplicaba filtros. El cliente ahora solicita páginas de 50, con una fila adicional para detectar si existe página siguiente sin requerir un conteo total; cambiar filtros vuelve a la primera página y borrar el último registro de una página regresa una página.
- La pantalla de detalle oculta Confirmar, Picking, Empaque, Despachar, Entregar, Cerrar, Facturar y Devolver si el usuario no tiene `manage_sales`. Los métodos de mutación también salen sin enviar la solicitud si falta el permiso. La bandeja oculta borrar y crear para el rol de solo lectura.
- El endpoint genérico de cambio de estado ya no puede marcar una venta como entregada o completada. Esas operaciones deben pasar por los comandos dedicados, que también registran fecha/evidencia de entrega y reconocen contraentrega (COD). Se extrajo y probó la política de transiciones genéricas.
- **Hallazgo corregido:** el endpoint genérico aceptaba `DISPATCHED → DELIVERED` y `DELIVERED → COMPLETED`, saltándose el registro de evidencia/fecha y el reconocimiento de pago COD que implementa `/deliver`; además `COMPLETED` no asignaba `completed_at`. La UI ya usaba `/deliver` y `/complete`, por lo que el cambio cierra la ruta API alternativa sin alterar el flujo visible.
- **Pendiente:** recorrer con usuarios reales los roles `VENTAS_POS`, `LOGISTICA`, `REPORTES` y `GERENTE`; probar ventas >100, filtros combinados, eliminación desde la última página, y el proceso pedido → despacho → entrega → devolución. Falta una prueba integrada con PostgreSQL/API del flujo completo, incluyendo pago online pendiente vs COD y stock al despacho. La paginación usa offset y puede cambiar entre solicitudes si se insertan ventas nuevas; migrarla a cursor requiere medir volumen y acordar contrato.
- **Hallazgo adicional corregido:** al cambiar filtros rápidamente, una respuesta lenta de la consulta previa podía sobrescribir los resultados actuales. `salesRequestId` invalida respuestas y errores obsoletos; una prueba de componente resuelve las solicitudes en orden inverso y confirma que prevalece el filtro más reciente.

## Avance ODD-11 — consumo de plan

- Se añadió `GET /companies/me/plan-usage`: devuelve el plan vigente, sus límites configurados y los conteos de usuarios, productos, sucursales, tiendas y apps para la empresa autenticada. No acepta un `company_id` arbitrario. Usa el conteo canónico compartido con los guards de límites de creación, que excluye recursos `is_active=false`.
- La pantalla Mi plan muestra barras y conteos `usados de límite`; límites ausentes se indican como “Sin límite”. Si el plan está mal configurado o el servicio falla, muestra el error sin presentar datos inventados.
- La comprobación de cupo bloquea la fila de la empresa hasta que el endpoint termina su transacción; así, altas simultáneas de distintos recursos no pueden aprobarse sobre el mismo conteo obsoleto. La importación masiva respeta la capacidad restante y continúa actualizando IDs existentes aunque la empresa ya haya llenado su plan. Pruebas unitarias verifican el filtro activo y `FOR UPDATE`; la prueba opt-in concurrente con DB descartable queda como siguiente validación.
- **Verificado en PostgreSQL 16:** `test_plan_quota_postgres.py` compite con dos sesiones reales por el último cupo y prueba que solo una alta pasa; la suite completa opt-in queda en 265 aprobadas sin skips.
- **Pendiente:** contrastar los conteos con una empresa de prueba y todos los planes activos; validar cómo se comunica un límite alcanzado y decidir con producto si una app instalada pero deshabilitada sigue consumiendo cupo (actualmente sí, porque conserva su registro de instalación).

## Avance ODD-08 — contexto y disponibilidad de inventario

- La lista ahora permite filtrar por sucursal y bodega, nombra la bodega en cada fila y ajusta exportación y valoración al filtro elegido. El esquema del endpoint incluye la bodega relacionada.
- El color de disponibilidad se calcula con cantidad física menos reservas; además, evita mostrar negativos cuando los datos sean inconsistentes. Se añadieron pruebas para stock bajo reservado, agotado, sano y reserva mayor que existencia.
- Reabastecimiento ahora suma `físico − reservado` y agrupa por producto/sucursal para no duplicar la sugerencia al haber varias bodegas; al elegir bodega calcula solo para esa bodega.
- Recepción de compra parcial ahora asigna inventario y movimiento a la bodega predeterminada activa de la sucursal; rechaza bodega sin configurar, líneas duplicadas/desconocidas y cantidades no positivas. La recepción bloquea la orden (`FOR UPDATE`) y bloquea la fila de inventario existente al sumar stock, evitando que dos recepciones de la misma orden calculen sobre el mismo saldo.
- **Verificación parcial:** `backend/tests/test_purchase_workflow.py` aprobó **3 pruebas** (recepción parcial en bodega, línea ajena rechazada y transición de estados). Es cobertura de mocks/SQL construido, no validación de transacción concurrente contra PostgreSQL. Las suites dirigidas previas aprobaron **63 pruebas backend** y **22 pruebas frontend en 15 archivos**; `npm.cmd run build` aprobó.
- Se reemplazó la transferencia instantánea por documentos de traslado con estados borrador, en tránsito, recibido parcialmente, recibido y cancelado. El borrador no altera stock; despachar valida disponibilidad descontando reservas, retira el stock de origen y registra movimiento firmado en una transacción; recibir incrementa solo la cantidad confirmada, puede repetirse parcialmente y registra movimiento en destino. Bloqueos de traslado y producto serializan operaciones sobre el documento/SKU, y las filas de destino se inicializan en cero al despachar para evitar acreditar unidades antes de su recepción.
- Se valida empresa de bodegas, sucursales y producto, producto/variante duplicado, cantidades positivas, stock disponible, topes de recepción y estado permitido. Solo se cancela un borrador: un traslado ya despachado necesita una devolución/traslado compensatorio para no perder trazabilidad. El endpoint anterior de movimiento `TRF` responde 422 y la pantalla administrativa deja de ofrecer el atajo instantáneo.
- Se agregó una pantalla de seguimiento en Inventario para crear borrador de un SKU, despachar, recibir cantidades parciales y cancelar antes del despacho. API de traslados requiere `manage_inventory` para mutar y `view_inventory` para consultar.
- **Verificado:** 3 pruebas de política cubren recepción parcial, línea duplicada y recepción superior al saldo pendiente; una cuarta confirma que el endpoint instantáneo antiguo rechaza `TRF` antes de tocar la base. Las 6 pruebas dirigidas de inventario pasan con `unittest`. `configure_mappers`, import de endpoints, OpenAPI, `compileall`, `alembic heads` (`mh4e5f6a7b8c`) y build de Angular pasan. El comando `npm test` no pudo validar la suite completa: el harness `ng test` arroja errores preexistentes en módulos fuera de Inventario; pytest no está instalado en el Python disponible. La generación `alembic upgrade head --sql` no es compatible con una migración antigua que llama `inspect()` en modo offline; la migración nueva requiere verificación en una base PostgreSQL.
- La migración de traslados se ejecutó correctamente en una base PostgreSQL 16 nueva hasta `mh4e5f6a7b8c`, y también pasó el ciclo de downgrade a `lg3c4d5e6f7` y upgrade de nuevo; se confirmó un único tipo `inventorytransferstatus` y las dos tablas del agregado. Se corrigió el tipo de columna para impedir que `create_table()` intente recrear el enum explícitamente creado.
- **Verificación PostgreSQL (6 de octubre):** `tests/test_inventory_transfer_postgres.py` ejecuta `receive_inventory_transfer` real en esquema efímero: recepción parcial multi-SKU, rechazo por tenant ajeno, rollback cuando falla un movimiento de la segunda línea, y dos recepciones concurrentes del mismo traslado. Pasan las 3 pruebas PostgreSQL y 4 de ciclo de vida.**Pendiente:** probar endpoint HTTP autenticado; despacho/concurrencia de dos traslados, cancelación y flujo total; mostrar nombres en vez de IDs; y recepción integrada de compras proveedor.

## Estructura objetivo del panel de empresa

Máximo ocho áreas principales en escritorio; mostrar solo las pertinentes para cada rol. Los nombres siguientes son propuesta de navegación, no endpoints ya implementados.

| Área | Contenido | Reglas |
|---|---|---|
| Inicio | Pendientes, actividad, indicadores, checklist inicial | Caja para cajero; pedidos para operaciones; negocio para propietario |
| Ventas | Pedidos, cotizaciones, devoluciones, acceso a POS | Un pedido compartido entre canales, con filtros por canal/tienda/sucursal |
| Catálogo | Productos, variantes, categorías, marcas, precios de venta | Fuente compartida; publicación y precio por canal explícitos |
| Inventario y compras | Stock, movimientos, traslados, conteos, bodegas, proveedores, compras y recepción | Mostrar físico, reservado y disponible; separar ajustes de recepciones |
| Clientes | Clientes, historial y CRM si está habilitado | Vinculación controlada entre cuenta online y cliente comercial |
| Tienda online | Resumen, catálogo publicado, diseño, páginas, navegación, promociones, pagos, envíos y dominios | Selección persistente de tienda; pedidos enlazan al centro de Ventas |
| Finanzas y reportes | Facturas, cartera, pagos, cierres y análisis | Distinguir venta, cobro y factura; no prometer contabilidad completa sin validarla |
| Configuración | Empresa, sucursales, equipo, roles, mi plan, apps e integraciones | Opciones avanzadas según permiso; auditoría accesible al responsable |

Logística debe ser una sección operativa de pedidos, con tablero, picking, packing, despacho y entrega, y rutas canónicas propias. Fabricación se ofrece como capacidad opcional dentro de operaciones de inventario o como acceso contextual; no ocupa un grupo principal en un comercio que no fabrica.

Para evitar ocho secciones sobrecargadas: submenús de una sola expansión, accesos frecuentes en Inicio y enlaces contextuales entre entidades. El POS queda a pantalla completa con regreso al panel; no convertirlo en un formulario administrativo lento.

## Panel del proveedor SaaS

La separación ya existe en `NavContentComponent`, `TenantGuard` y `SuperuserGuard`; conservarla y hacerla más útil.

1. **Resumen operativo:** activación de empresas, próximos vencimientos, pagos pendientes, incidencias y tendencia de ingresos por moneda.
2. **Empresas:** búsqueda, ficha con plan/consumo/tiendas/actividad, historial y acciones auditadas de suspensión, renovación y soporte.
3. **Planes y suscripciones:** capacidades, límites, versiones de plan, vigencia y política de cambio; no alterar retrospectivamente periodos cobrados.
4. **Cobros y renovaciones:** ampliar el flujo manual existente con cartera, comprobantes, rechazo, vencimientos y trazabilidad. Automatizar después de demostrar conciliación e idempotencia.
5. **Apps:** catálogo global y reglas de elegibilidad; instalación/configuración permanece en la empresa.
6. **Operación y soporte:** salud, colas fallidas, dominios atascados, auditoría, comunicaciones y acceso de soporte con motivo y duración.
7. **Sitio público:** CMS y contenido comercial, separado de las tareas diarias de soporte.

No sumar MRR con monedas distintas ni equiparar MRR estimado con dinero recibido. Definir renovación, empresa activa, activación y cancelación antes de medirlos.

## Funciones que agregar o completar

### Necesarias para operar con autonomía

- Onboarding de negocio que reutilice creación de empresa/sucursal/bodega: elegir canales, importar productos, cargar stock, configurar impuestos/precios y completar primera venta. Cada paso persistente y retomable.
- Bandeja de pendientes: pedidos por cobrar/preparar, stock bajo, cierres pendientes, errores de sincronización y vencimiento de suscripción. Cada alerta lleva a una acción permitida.
- Detalle de pedido transversal: líneas, origen, cliente, importes, pagos, reserva, preparación, envío, devolución y eventos auditados.
- Vistas guardadas para pedidos e inventario; búsqueda, filtros y paginación del servidor donde falten. No descargar un catálogo completo para contar elementos.
- Mi plan: capacidades disponibles, uso real de límites, fecha de renovación y canal de pago/soporte; explicar restricciones antes de fallar al guardar.
- Devolución completa: aprobación, recepción física, reintegro o descarte de stock, reembolso/nota/documento y notificación. Puede comenzar con reembolso manual trazable.
- Centro de excepciones de integraciones: error entendible, última ejecución, reintento controlado y prevención de duplicados.

### Completar y validar sobre lo existente

- POS: caja/sesión, apertura, retiro/ingreso, cobro mixto si corresponde, cambio, ticket, devolución y cierre con diferencias. No afirmar offline hasta diseñar sincronización y conflictos.
- Inventario: transferencias, ajustes con motivo, reserva visible, conteos y trazabilidad de variante/bodega. Antes de agregar, recorrer las funciones existentes.
- Compras: solicitud → orden → recepción parcial/total → coste → obligación de pago; separar estado documental y movimiento físico.
- Tienda: requisitos para publicar, dominio, TLS, pasarela sandbox/producción, transporte, políticas, preview y publicación. Dominio propio no es requisito si existe URL válida de plataforma.
- Reportes: filtros compartidos de fecha/sucursal/canal; impuestos y moneda explícitos; bruto, neto, descuento, devolución y cobrado definidos.

### Posponer hasta validar demanda

Reseñas, fidelización, automatizaciones de marketing avanzadas, fabricación más profunda y contabilidad completa. Evaluar cada una por demanda y resultado esperado. No ampliar módulos ERP por simetría de menú.

## Ejecución ODD

Cada entrega sigue: **resultado esperado → evidencia del problema → contrato de comportamiento → implementación mínima completa → pruebas → medición → ajuste**.

Antes de programar cada paquete, crear una ficha con actor, recorrido, hipótesis, indicador, alcance, estado actual, contratos API, permisos, datos/migraciones, escenarios de fallo y criterio de aceptación. Un componente terminado no cierra la ficha si el recorrido de usuario sigue incompleto.

### Resultados objetivo

| Resultado | Indicador propuesto | Criterio inicial |
|---|---|---|
| O1: usuario encuentra su siguiente tarea | Éxito al localizar cinco tareas por rol | Al menos 4/5 sin ayuda en prueba moderada |
| O2: negocio inicia operación | Tiempo hasta primera venta de prueba | Meta ≤30 min con fixture de 10 productos; medir base antes |
| O3: venta conserva integridad | Duplicados y stock inválido en escenarios concurrentes | Cero duplicados/stock negativo en la suite acordada |
| O4: personal trabaja con acceso adecuado | Menú/URL/acción/API por rol | Todos los escenarios permitidos y denegados de la matriz pasan |
| O5: operación resuelve pendientes | Tiempo y éxito de preparación/cierre/devolución | Completar sin SQL ni intervención técnica en escenario de prueba |
| O6: proveedor gestiona renovación | Trazabilidad de cobro y efecto en suscripción | Una aprobación produce una renovación; rechazo no renueva |
| O7: tienda comunica su disponibilidad | Coincidencia UI/servidor/dominio/pasarela | Ningún estado “lista para vender” con bloqueos conocidos |

No usar estas metas como SLA contractual. Instrumentar eventos mínimos sin credenciales ni datos de pago: activación, primera venta, apertura/cierre POS, pedido preparado, devolución y renovación, con empresa/canal y correlación técnica apropiados.

### Backlog ordenado por dependencias

| Paquete | Prioridad / resultado | Entregable y aceptación | Depende de | Tamaño relativo |
|---|---|---|---|---|
| ODD-00 | P0 / todos | Inventario de rutas activas, roles, capacidades y recorridos; baseline visual y funcional; datos de prueba de dos empresas | — | M |
| ODD-01 | P0 / O4 | Matriz de permisos, guards de módulos y verificación de API; usuario sin permiso no entra por URL ni ejecuta acción | 00 | M |
| ODD-02 | P0 / O3 | Concurrencia POS/online sobre última unidad, callback repetido, expiración y pago tardío; historial conservado al retirar producto | 00 | L |
| ODD-03 | P1 / O1 | Menú nuevo, rutas canónicas, aliases y breadcrumbs; enlaces antiguos funcionan, grupo no oculta hijos permitidos | 01 | M |
| ODD-04 | P1 / O1 | Patrones compartidos de lista/formulario/detalle y contexto; carga, error, vacío y permiso en todas las pantallas intervenidas | 03 | L |
| ODD-05 | P1 / O2,O7 | Onboarding retomable y readiness coherente; dominios verificados reales, sandbox separado, bloqueos accionables | 01,03 | M |
| ODD-06 | P1 / O1,O5 | Inicio por rol y pendientes con datos reales, sin cifras de relleno; cada acción respeta permisos | 04,05 | M |
| ODD-07 | P1 / O3,O5 | Centro de pedidos y detalle transversal con pago/fulfillment separados; recorrido compra → entrega trazable | 02,04 | L |
| ODD-08 | P1 / O3,O5 | Inventario/compras coherentes: físico/reservado/disponible, recepción y traslado; sin doble movimiento | 02,04 | L |
| ODD-09 | P1 / O5 | POS completo: apertura → venta → devolución → cierre; importes cuadran, doble envío no cobra dos veces | 02,04,08 | L |
| ODD-10 | P1 / O5 | Devolución y reembolso trazables; parciales soportados si entran en alcance, stock y saldo consistentes | 07,08,09 | L |
| ODD-11 | P1 / O6 | Mi plan y panel proveedor: uso, cartera, renovación, historial y moneda; reutilizar billing manual | 01,04 | L |
| ODD-12 | P1 / O5,O7 | Resumen ecommerce agregado, excepciones de workers/integraciones y acciones de recuperación | 05,07 | M |
| ODD-13 | P1 / todos | QA integrado, pruebas por rol, móvil, recuperación de fallos y release verificable con rollback | 06–12 | L |
| ODD-14 | P2 / O1 | Consolidación de duplicados, marca y retirada de demos sin referencias; no cambia recorridos existentes | 13 | M |

### Estado de cierre por paquete (7 de octubre de 2026)

| Paquete | Estado actual | Evidencia / trabajo restante |
|---|---|---|
| ODD-00 | Parcial | Inventario y plan registrados; falta baseline observado, entrevistas y fixtures de dos empresas para medir éxito y tiempo de activación. |
| ODD-01 | Parcial; ecommerce granular y otras áreas ampliadas | Menú, guards y pantallas adaptadas. Ecommerce separa permisos también en API; publicar productos ahora es de contenido, con proyección segura para rol de tienda. Categorías, bodegas/ubicaciones, solicitudes de compra, proveedores, movimientos, conteos y recepción muestran/ejecutan mutaciones solo con `manage_inventory`; compras y listados conservan lectura donde la API lo permite. Falta matriz completa de todas las acciones, dos tenants en staging y QA integral. |
| ODD-02 | Parcial | Idempotencia, locks, expiración y carreras de stock cubiertas; falta acuerdo de bodega POS/tienda y checkout→pago→stock con sandbox. |
| ODD-03 | Implementado localmente; compatibilidad pendiente | Rutas canónicas y aliases protegidos; verificar deep links y medir uso antes de retirar alias. |
| ODD-04 | Parcial; estados de detalle/lista ampliados | Ventas y compras descartan respuestas antiguas al cambiar de registro, limpian el detalle previo y ofrecen reintento ante errores. Formularios de ventas y compras distinguen fallos/carga de catálogos y no permiten enviar información incompleta. Configuración global SaaS se bloquea hasta cargar valores persistidos. Inventario distingue carga/error/vacío para stock, lotes, valoración, reabastecimiento, sucursales, bodegas e historial. Producción carga recursos de forma independiente; Marcas, categorías, empresas SaaS, proveedores, listas de precios, sucursales, unidades, clientes/proveedores financieros y auditoría separan fallos de estados vacíos; ediciones bloquean guardar sobre datos no cargados. CRM, Facturación, Picking, Empaque, tipos de empaque, roles y las listas globales de usuarios/planes muestran errores/reintentos y bloquean acciones cuando faltan datos necesarios. Aún falta cobertura sistemática del resto del panel, QA móvil y accesibilidad por rol. |
| ODD-05 | Parcial; onboarding del canal ampliado | Checklist retomable derivada de configuración guardada; estados de bloqueo se enlazan con tienda, publicación, pagos, bodega/inventario y se ocultan acciones sin permiso. Publicación de catálogo separada de gestión de existencias. Readiness separa sandbox/producción y excluye pasarelas incompletas. Falta E2E de primera venta y validar DNS/TLS/cobro en staging. |
| ODD-06 | Parcial; métricas filtradas por rol | Las acciones de inicio y los datos del endpoint se limitan por capacidad; ramas se consultan solo para quien tiene acceso de configuración. Falta baseline y validar tareas/indicadores por rol con comercios. |
| ODD-07 | Parcial | Permisos, paginación y estados reforzados; venta, historial, detalle de empaque y tablero logístico muestran errores separados/reintentables. Falta E2E pedido→despacho→entrega→devolución y prueba COD/pago online. |
| ODD-08 | Parcial, fuerte cobertura backend | Stock por bodega/reservas, recepciones y traslados probados en PostgreSQL; UI separa estados en traslados, movimientos y conteo de stock, limita cantidad disponible, descarta selecciones/respuestas obsoletas y evita doble acción. Falta validar políticas y flujo UI con operadores. |
| ODD-09 | Implementado localmente; validación de operación externa pendiente | Apertura, checkout idempotente, pagos mixtos CASH/CARD, stock por bodega, anulación segura y cierre conciliado están cubiertos por pruebas; falta recorrido autenticado observado y validar el cobro en terminal/pasarela real. El split MIXED registra la distribución de un pago ya cobrado por el operador; no ejecuta un cargo de tarjeta en un proveedor. |
| ODD-10 | Parcial | Devolución y asiento manual trazables; falta política comercial de parciales y reembolso con pasarela. |
| ODD-11 | Parcial, CRUD de cuotas con round-trip verificado | Consumo, uso, renovación, idempotencia y bandeja SaaS implementados. El editor ya permite administrar las cuotas aplicadas y preserva claves heredadas; almacenamiento se muestra como no medido y no configurable. Faltan valores reales de planes y política de apps instaladas/deshabilitadas. |
| ODD-12 | Implementado localmente; UX/proveedor pendiente | Alertas tardías tienen cierre auditable; la cotización actualiza total/impuesto con bloqueo tenant, crea enlace firmado de 7 días y notifica por correo best-effort. Pago retomado valida token y reserva stock una sola vez; expiración libera la reserva. Falta prueba UX con proveedor SMTP y checkout sandbox en staging. |
| ODD-13 | Preparado; bloqueado por falta de staging (confirmado el 7 de octubre) | Runbook [odd-13-qa-staging-runbook.md](odd-13-qa-staging-runbook.md) define matriz por rol/tenant, recorrido integrado, responsive/teclado, evidencia y rollback. El usuario confirmó que no existe staging todavía; no se certifican los flujos integrados ni se declara ODD-13 cerrado hasta que esté desplegado el entorno con fixtures y sandbox. |
| ODD-14 | Parcial | Marca consolidada y assets/plantillas de blog huérfanos retirados; la portada ya no publica testimonios ficticios si no hay reseñas válidas. Falta confirmar dominio/correo productivos y validar marca en despliegue. |

Ningún paquete se declara cerrado solo por pasar pruebas técnicas. ODD-03 es el más completo en el repositorio; el cierre global depende principalmente de ODD-00/13 y de validar los paquetes parciales con usuarios, staging y políticas comerciales.

M/L son tamaños comparativos; estimar tiempo solo después de ODD-00 y de conocer equipo, cobertura y entorno. Cada paquete puede dividirse en entregas completas más pequeñas; no convertir toda la tabla en una sola PR.

### Orden de ciclos

1. **Fundamentos:** 00–02. Resolver acceso e integridad antes de ampliar el producto.
2. **Orden y activación:** 03–06. Dejar claro dónde trabajar y cómo iniciar el negocio.
3. **Venta y operación:** 07–10. Cerrar omnicanalidad, stock, caja y devoluciones.
4. **Autonomía SaaS:** 11–12. Plan, renovación, excepciones y monitoreo accionable.
5. **Salida y limpieza:** 13–14. Verificar recorridos y retirar deuda ya reemplazada.

## Contratos técnicos que deben acordarse

- Una misma identidad de pedido/venta enlaza pago y fulfillment. Separar estado comercial, estado de pago y estado logístico; registrar transiciones válidas y rechazar las inválidas.
- Empresa siempre delimitada en servidor. Sucursal, bodega y tienda seleccionadas no sustituyen autorización; cambio de contexto invalida filtros y cachés correspondientes.
- La disponibilidad de una app, la capacidad del plan y el permiso del usuario son condiciones distintas. Documentar qué ocurre si una suscripción vence o se desactiva un canal con pedidos pendientes.
- Definir fuente de verdad para stock, reservas y costes. Documentar efectos de pago, cancelación, expiración, devolución y traslado; reutilizar servicios actuales antes de crear otros.
- Operaciones de dinero e inventario requieren transacción e idempotencia. Precisar redondeo y tipos monetarios; revisar `Float` de coste/cantidad según unidades soportadas antes de cualquier migración.
- Conservar valores históricos de líneas, impuestos y descuentos aunque cambie o se archive el producto.
- Preferir servicios de dominio para lógica compartida entre POS, storefront e integraciones; evitar una reescritura masiva de `storefront.py`. Extraer gradualmente con pruebas del comportamiento vigente.
- Agregados y paginación del servidor para resumen/listas grandes. Fallos parciales no deben convertir todo el panel en una pantalla inutilizable.
- Migraciones compatibles durante el despliegue; cambios de estado/stock requieren reconciliación y plan de recuperación. Aliases antiguos se retiran solo tras comprobar uso.

## Criterio visual y de interacción

El diseño debe acompañar las tareas: encabezado con entidad y contexto, una acción principal clara, filtros consistentes, tabla legible y detalle con historial. Evitar tarjetas decorativas para datos que no existen.

Unificar tipografía, espaciado, colores semánticos, botones, estados, formularios, modales y mensajes. Usar “pedido”, “venta”, “pago”, “factura”, “tienda” y “bodega” con significado estable. Diferenciar borrador, pendiente y error.

Verificar teclado y foco, etiquetas, contraste y errores junto al campo. Probar 360/390 px, tablet y escritorio; adaptar listas al móvil sin perder la acción principal. Mantener cambios al navegar o advertir cuando haya edición sin guardar. La revisión visual autenticada define capturas antes/después y detecta problemas que el código por sí solo no demuestra.

## Verificación y definición de terminado

Para cada entrega: criterio ODD satisfecho, permiso comprobado en UI y API, errores recuperables, contexto correcto y evidencia enlazada en su ficha. Ejecutar pruebas pertinentes y builds de las superficies modificadas; no considerar el CI previo prueba del cambio actual.

Pruebas críticas integradas con PostgreSQL y fixtures de dos empresas:

1. Cajero vende la última unidad mientras otro comprador confirma checkout: no sobreventa ni reserva duplicada.
2. Doble clic y webhook repetido: un solo pedido/cobro/movimiento.
3. Pago después de expiración: aplicar política acordada sin confirmar venta sin stock.
4. Cambio de empresa o IDs de otra empresa: acceso denegado; no filtrar datos ajenos.
5. Pedido online → picking → packing → entrega → devolución: estados, dinero y stock trazables.
6. Apertura/cierre POS con diferencias: saldo explicable y registro auditado.
7. Recepción y traslado parciales: cantidades y coste consistentes, sin doble aplicación.
8. Renovación manual repetida: aprobación idempotente y vigencia correcta; rechazo sin renovación.
9. Dominio sin verificar/pasarela sandbox/stock faltante: interfaz no anuncia venta real lista.
10. Rol con permisos parciales y URL directa: navegación y ejecución coherentes; apps deshabilitadas bloqueadas.
11. Producto archivado: historial de venta/factura mantiene detalle e importes.
12. Fallo de worker o integración: visible, reintentable y sin duplicar efectos.

Usar `backend/tests/test_saas_billing.py`, `test_product_deletion.py`, `test_storefront_payment_expiry.py`, `test_tenant_isolation.py` y demás pruebas actuales como punto de partida; complementar escenarios integrados, no duplicar pruebas que solo reflejan el código.

La salida de cada ciclo incluye capturas verificadas, resultado de escenarios, migraciones revisadas si existen y procedimiento de reversión. La validación con proveedor de pagos se realiza en sandbox antes de ofrecerlo como operativo.

## Primera entrega a ejecutar

**ODD-00 + ODD-01**, seguidas de una primera porción de **ODD-03 y ODD-05**: inventario de rutas/roles, matriz de acceso, navegación coherente, aliases y corrección del estado de dominios/readiness. Produce una mejora visible y medible sin mover datos comerciales de forma innecesaria.

La siguiente decisión se toma con el recorrido autenticado: qué problemas visuales y funcionales impiden más tareas. Ese resultado determina la porción inicial del dashboard y del centro de pedidos, sin sustituir el diagnóstico por preferencias estéticas.

## Avance ODD-09 — primer cierre de cobro POS

- El checkout ahora exige UUID de idempotencia y persiste una solicitud por empresa con huella SHA-256 del cuerpo normalizado, respuesta original y relación a la venta. La restricción única empresa+clave arbitra carreras en la base de datos; una repetición devuelve el mismo resultado y reutilizar la clave con otro contenido devuelve HTTP 409.
- La creación de la clave vive durante el intento de cobro en UI, se conserva ante error/reintento y el botón queda bloqueado durante el envío. Se incluyó `variant_id` en cada línea del checkout para cobrar/descontar la variante seleccionada.
- Se agregó migración `kf2b3c4d5e6f` y pruebas de huella estable ante cambio de clave y distinta ante cambio de intención comercial.
- Verificación: 9 pruebas objetivo backend pasan y `npm run build` pasa. La validación concurrente real con PostgreSQL y la suite integrada de venta/devolución/cierre siguen pendientes; no se marca ODD-09 terminado hasta completar esos recorridos y conciliación de importes.

- **Evidencia PostgreSQL añadida:** `backend/tests/test_pos_idempotency_postgres.py` ejecuta dos reintentos POS simultáneos contra el índice único real en un schema desechable; verifica response idéntico, una solicitud, una venta y un único paso por el límite previo a efectos. `backend/tests/test_pos_checkout_close_race_postgres.py` llama las funciones reales `pos_checkout` y `close_pos_session`: retiene el lock PostgreSQL de la fila de inventario para detener el checkout, cierra la caja, libera el lock y comprueba que el checkout se rechaza (400) sin venta, pago, movimiento, solicitud idempotente persistida ni cambio de stock.
- **Verificación:** ambas pruebas pasan en PostgreSQL 16 aislado (`1 passed` cada una). La segunda prueba cubre la carrera entre un checkout que aún no alcanzó a bloquear la caja y el cierre; no cubre un checkout ya confirmado que se solape con el cierre, devolución POS, pagos mixtos ni un recorrido HTTP autenticado. El test usa únicamente datos sintéticos y schema temporal; el contenedor de prueba fue eliminado. ODD-09 permanece abierto hasta las pruebas y recorridos restantes.
- Ajuste de conciliación: el pago POS ahora guarda el total de venta, no el efectivo recibido antes de entregar cambio, evitando inflar el recaudo/cierre de caja.
- La restricción única se probó bajo PostgreSQL 16 con dos transacciones que intentaron insertar la misma clave: solo quedó un registro. Esto valida el árbitro de base de datos; aún no sustituye la prueba concurrente del endpoint con venta/stock/pago reales.
- Cierre de caja y checkout ahora bloquean la fila de sesión abierta; si compiten, el cobro que ya tomó la sesión termina antes del arqueo, o el cobro que llega después observa la caja cerrada y falla. Falta probar esta intercalación con PostgreSQL, junto con anulaciones y cierres simultáneos.
- Arqueo y reporte de sesión excluyen ventas POS anuladas; antes el pago original seguía sumando efectivo después de restaurar el stock por anulación. Dos pruebas de consulta verifican la condición de estado.
- **Anulación POS corregida:** el endpoint ahora bloquea la venta y la sesión asociada antes de mutar. Solo admite el botón de anulación rápida para efectivo mientras la caja siga abierta; pagos con tarjeta/transferencia y ventas de caja cerrada deben tramitarse como devolución/reembolso, evitando cancelar el ingreso sin revertir el medio de pago ni alterar un cierre ya conciliado. La reposición usa el mismo helper de identidad tenant+sucursal+bodega+producto+variante del checkout, y el movimiento kardex guarda esa bodega. Un test PostgreSQL llama el endpoint real con dos bodegas, compite dos anulaciones de la misma venta, comprueba una sola reposición en la bodega de venta y valida que método no efectivo/caja cerrada no produzcan efectos. La UI explica cuándo usar devoluciones. No prueba todavía el endpoint HTTP autenticado ni la integración con proveedor de reembolso.
- El medio MIXED acepta exactamente dos asignaciones positivas —efectivo y tarjeta— cuya suma coincide con el total; el efectivo recibido debe cubrir el efectivo aplicado. Se persisten dos movimientos `Payment`, la respuesta calcula el cambio y una clave idempotente conserva el resultado de un reintento. El detalle de pago no se admite en CASH/CARD/CREDIT. La UI calcula el saldo restante, bloquea combinaciones incompletas y el ticket presenta ambas asignaciones y el efectivo recibido.
- Una prueba PostgreSQL adicional ejecuta `pos_checkout` mientras el cierre espera la misma fila de caja; confirma dos pagos (COP 10 efectivo + COP 15 tarjeta), cambio COP 10, recaudo esperado de caja COP 110 incluyendo base, y checkout antes de cerrar. La validación también rechaza un importe aplicado distinto del total, y mantiene pruebas de split incompleto, duplicado, desbalanceado o con efectivo insuficiente. No hay integración de autorización/captura de terminal en este cambio: la tarjeta se cobra fuera del sistema y se registra su porción.
- **Verificación vigente al 7 de octubre:** suite Angular completa **58 archivos / 106 pruebas**; `ng lint` pasa y el build de producción pasa con advertencias Sass y presupuestos SCSS ya existentes. Suite backend completa sobre PostgreSQL 16 descartable: **288 aprobadas, 0 omitidas y 12 subtests** (295 warnings, en su mayoría deprecaciones). La cobertura focal POS (helper, idempotencia, cierre concurrente, conciliación mixta) pasa **15 pruebas**. El build y lint del storefront Next también pasan después de retirar los 13 JPEG huérfanos. El contenedor local temporal se eliminó al terminar.
- **Pendiente de ODD-09:** recorrer con sesión autenticada y usuario de caja de prueba venta→recibo→cierre/reporte; observar dispositivos/terminal de tarjeta y confirmar el procedimiento de devolución/reembolso con el proveedor. No hay staging, cuenta sandbox ni dispositivo de cobro disponible en esta sesión.

## Avance ODD-10 — integridad inicial de devoluciones

- La creación bloquea la venta dentro de la transacción para serializar solicitudes concurrentes que compiten por devolver la misma línea. Se rechazan devoluciones sin líneas y se consolidan IDs repetidos antes de validar y persistir.
- El valor a devolver por unidad parte del total capturado en la línea (incluido descuento), no del precio de lista previo al descuento. El formulario consulta devoluciones pendientes/aprobadas y resta esas cantidades antes de mostrar disponibilidad.
- La aprobación bloquea la devolución, venta e inventario; repone en la bodega registrada en la venta y registra la misma ubicación en el movimiento. El saldo del cliente por venta a crédito se modifica con bloqueo.
- El estado de reembolso queda pendiente para ventas pagadas (incluidas ventas POS manuales) y el registro manual acepta referencia/evidencia aunque no exista pedido storefront; en ecommerce requiere que el pago esté aprobado. Sigue siendo un registro manual: no ejecuta un reembolso automático con el proveedor.
- Estados/acciones cubiertos en backend: creación en `PENDING` (líneas no vacías, consolidación de IDs repetidos, límite contra cantidades ya pendientes/aprobadas y valor proporcional al total neto de la línea), aprobación/rechazo solo desde `PENDING`, reposición de inventario al aprobar, ajuste del saldo y asiento de cuenta corriente para venta a crédito, y reembolso manual solo desde aprobación con estado `PENDING` y pago ecommerce aprobado cuando existe orden online.
- Reembolso manual guarda método, referencia, usuario y fecha, genera auditoría/evento de venta, y reintentar tras `REFUNDED` devuelve el registro existente sin repetir transición ni eventos. Añadidos tests focalizados para registro, reintento, devolución aún no aprobada y pago ecommerce pendiente.
- Verificación PostgreSQL adicional (6 de octubre): `tests/test_storefront_late_callback_postgres.py` ejecuta dos aprobaciones tardías mediante el helper real de pago, con una venta cancelada y pedido expirado persistidos en PostgreSQL 16 dentro de un esquema efímero. Ambas respuestas quedan `ignored`; tras ambas llamadas se conserva `payment_status=expired` y `SaleStatus.CANCELLED`, con auditoría y sin notificación de aprobación. El test parchea únicamente escritura de auditoría y correo; no valida el webhook HTTP, su firma ni la conciliación operativa de la excepción.
- Verificación parcial: `tests/test_returns_integrity.py` 4/4 y el test nuevo `tests/test_storefront_late_callback_postgres.py` 1/1 pasan. Las pruebas de devolución existentes siguen usando mocks/validación de esquema e importe proporcional. Pendiente probar creación concurrente de solicitudes y recorrido con pagos ecommerce/proveedor; la cobertura PostgreSQL actual valida aprobación concurrente de una devolución de venta a crédito, un único movimiento de reposición, asiento REFUND y ajuste de saldo 100→60. Faltan casos de pago efectivo, conciliación del saldo con abonos previos y política operativa de devoluciones parciales múltiples. El reembolso sigue siendo registro manual sin llamadas a proveedor; falta conciliación/confirmación automática del proveedor.
- El formulario de devolución ahora conserva el contexto de la venta cuando falla la consulta de devoluciones abiertas, muestra error con reintento en la página y mantiene deshabilitado el envío hasta conocer cantidades pendientes/aprobadas. El estado vacío solo aparece tras una respuesta exitosa. Se alineó el importe mostrado en el formulario con el total neto de la línea (incluye el descuento capturado en venta); pruebas frontend cubren fallo→reintento y cálculo neto. No se habilita más importe de reembolso que el persistido en la línea de venta.
- La suite Angular global posterior a los ajustes de devoluciones y reglas de colección pasa **58 archivos / 106 pruebas**; lint/build de producción pasan. Este avance mejora el operador y reduce riesgo de devolución duplicada, pero no resuelve la política comercial ni el reembolso automático, por lo que ODD-10 sigue parcial.

## Avance ODD-06 — dashboard y siguientes pasos

- Los filtros ahora usan fechas tipadas, devuelven 422 si el rango está invertido y aplican el rango completo de forma consistente en el gráfico semanal y mensual. El gráfico mensual separa año/mes y evita mezclar octubre de distintos años.
- El conteo de pedidos y la lista reciente excluyen borradores, cotizaciones y cancelados. La sección se llama “Ventas recientes”, acorde al dato que representa. Usuarios y catálogo se mantienen como conteos globales y se rotulan como tales.
- Los accesos de preparación se filtran según permiso antes de presentarse; ya no se ofrecen al cajero enlaces de configuración/tienda fuera de su rol.
- Añadidas pruebas backend para límites de fecha, aislamiento por empresa, filtro de sucursal y rango inválido. Aún falta decidir y probar tareas distintas por perfil con usuarios reales.
- El overview ecommerce carga colecciones, pagos, productos, navegación, dominios y readiness de forma independiente. Si falla una fuente, conserva las demás, identifica la sección y el error, y permite reintentar solo esa consulta. Cada carga queda ligada a la generación y tienda seleccionada: una respuesta antigua no sobrescribe una recarga o contexto más reciente. Se conserva el guard `manage_company`.
- Excepciones de operación también distingue el fallo del resultado vacío. Al fallar la consulta muestra error con reintento y conserva las excepciones anteriores; solo una respuesta exitosa vacía muestra “No hay excepciones pendientes”.
- Pruebas focalizadas cubren respuesta parcial con fallo de dominios, persistencia de datos correctos, reintento aislado y error/vacío/reintento en excepciones; verificada junto con la suite frontend y build de producción. Siguen pendientes tareas de dashboard diferenciadas por perfil y QA autenticado descrito en ODD-13.

## Avance ODD-12 — excepciones visibles en ecommerce

- La vista ecommerce ahora lista pedidos con pago aprobado sin stock, pedidos que esperan cotización de envío, aprobaciones tardías registradas en auditoría y ejecuciones de integración fallidas; muestra contador, motivo, monto cuando existe y enlace a pedido/integraciones para resolver con los flujos existentes.
- El endpoint requiere `manage_company`, aplica `company_id` a pedidos, auditoría e integraciones y limita resultados. La vista deduplica avisos repetidos de pago tardío por pedido.
- Las excepciones de aprobación tardía exponen proveedor, referencia de transacción, estado recibido, ID del evento de auditoría y bandera de resolución manual requerida. La interfaz no infiere importe porque el evento no contiene uno verificado. Un operador registra nota y cierra la alerta; esto no cambia el estado del pedido, pago, inventario ni reembolso.
- No hay hoy política aprobada para decidir entre reabrir pedido, cancelar/reembolsar, ajustar stock o dejar constancia de pago aprobado. Por eso no se añade conciliación con efectos financieros o de inventario. **Pendiente de producto:** definir por proveedor estados terminales, verificación de importe/moneda/referencia, disponibilidad de inventario, autoridad del operador, tratamiento contable y repetición; después diseñar operación transaccional idempotente con locks, auditoría, compensación y pruebas de concurrencia. El reintento de sincronizaciones sigue en Integraciones.
- Pruebas unitarias verifican el alcance tenant y la supresión de una alerta resuelta; la prueba PostgreSQL confirma persistencia idempotente, rechazo tenant ajeno y que el evento de pago original no muta.
- Mejora del resumen agregado: una corrida `FAILED`/`ERROR` deja de aparecer como pendiente cuando existe una corrida `SUCCESS` posterior para la misma integración y tipo de sincronización. Se conserva el fallo mientras no haya recuperación exitosa, incluso si se inició un reintento. Esto evita alertas obsoletas sin borrar historial ni alterar el flujo de reintento de Integraciones.
- Verificación focalizada: `tests/test_storefront_operation_exceptions.py` (3 pruebas) y `tests/test_storefront_operation_resolution_postgres.py` (1 integración PostgreSQL más validación de nota); además se conserva cobertura correlacionada de recuperación de integraciones tenant-scoped.
- No se mezclan corridas `QUEUED`/`RUNNING` con `integration_failures`: esa lista del resumen significa fallos accionables, mientras que la vista `/integrations` carga la corrida más reciente por origen/tipo, presenta estado y progreso y continúa polling si sigue activa. El resumen conserva enlace a Integraciones, donde están el estado vivo y las acciones de reintento. Así se evita duplicar estados transitorios en un contrato cuyo nombre/consumidor esperan fallos. No requiere cambio adicional en este paquete.
- Auditoría adicional encontró tres brechas. El enlace de pedido ahora aparece solo a quien tiene `view_sales`; el resto ve el aviso sin un destino prohibido (prueba de componente por permiso). Alertas `PAYMENT_STATUS_IGNORED` aprobadas ahora tienen cierre con nota obligatoria y evento `LATE_PAYMENT_ALERT_RESOLVED` enlazado al original; la repetición devuelve el evento existente, el tenant ajeno recibe 404 y el evento fuente permanece intacto. La cola omite alertas resueltas. La prueba PostgreSQL 16 y pruebas de consulta/componentes verifican este comportamiento.
- El envío se cotiza bajo bloqueo tenant y se persiste junto con impuesto/total y auditoría. El backend devuelve un enlace de pago con token firmado y alcance limitado a tienda/pedido/total, expira en 7 días y no permite reusar un importe distinto. El cliente abre el checkout de continuación; el backend valida token y reserva inventario antes de crear la intención. El worker también expira cotizaciones abandonadas y libera la reserva. Se intenta enviar correo después del commit; `notification_attempted` comunica que el proveedor de correo aceptó la llamada, no confirma entrega, y el panel conserva el enlace/caducidad como vía operativa. Prueba PostgreSQL 16 cubre recálculo, enlace/token, rechazo de doble cotización, aislamiento tenant, persistencia de pago y el intento de notificación; pruebas focalizadas de ODD-12 pasan **6/6**. **Pendiente de ODD-13:** verificar entrega real de correo y checkout sandbox con cuenta de proveedor en staging.
- La conciliación del pago tardío sigue separada: el cierre de alerta no aprueba, reabre, cancela ni reembolsa el pedido. Hace falta una política comercial/financiera aprobada antes de permitir esos efectos.

## Avance ODD-05 — readiness separa prueba y producción

- La comprobación de tienda ya no interpreta una pasarela sandbox activa como preparación para recibir pagos reales. La respuesta distingue pasarelas sandbox y producción; el panel guía al usuario a configurar producción y comunica por separado cuándo puede probar el recorrido en sandbox.
- El estado de “lista para vender” sigue condicionado también a que la tienda esté activa, haya catálogo publicado con disponibilidad y exista bodega de despacho. La presencia de una pasarela productiva solo valida configuración declarada, no una transacción de extremo a extremo; validar credenciales y cobro real requiere prueba sandbox/proveedor antes de salida.
- Se agregaron pruebas unitarias para los tres casos: solo sandbox, producción junto a sandbox y ninguna pasarela. Falta una prueba de endpoint con fixtures reales de bodega/dominio y el onboarding retomable con progreso persistido.
- Hallazgo adicional corregido: el endpoint ahora carga las pasarelas activas, valida cada configuración con el mismo `_validate_gateway_checkout_configuration()` que usa checkout y solo cuenta como operativas las válidas. Una pasarela incompleta genera un bloqueo con nombre visible del método, sin devolver configuración ni secretos. La prueba PostgreSQL 16 opt-in cubre WhatsApp producción incompleto, configuración completa y desactivación; pasó **1/1** sobre esquema efímero. `next build` y `next lint` de storefront también pasan tras las correcciones de ODD-14.

## Avance ODD-07 — transiciones de pedido completas

- El endpoint genérico de estado ya no permite marcar un pedido como entregado ni completado: esos comandos deben pasar por las rutas dedicadas que registran fecha/evidencia, pago contraentrega y validación de pago. Se evita saltar pasos que alteran inventario y dinero sin su auditoría.
- Añadida política de transiciones con pruebas. Falta QA integrado de compra a entrega/devolución y recorrer la matriz de permisos con cuentas reales.

## Avance ODD-08 — primera corrección de recepción de compras

- La recepción parcial/total ahora asigna entradas de inventario y movimientos a la bodega predeterminada activa de la sucursal. Si no existe, falla explícitamente; líneas desconocidas, duplicadas o cantidades inválidas dejan de ignorarse silenciosamente. La operación bloquea la orden de compra y la fila de inventario existente mientras aplica cantidades.
- Tres pruebas de flujo de compra pasan. La creación concurrente de la primera fila de stock aún depende de restricciones/pruebas PostgreSQL; y el traslado de inventario sigue instantáneo, sin estados en tránsito, recepción, faltantes ni cancelación.
- El traslado instantáneo se reemplazó por documentos con ciclo borrador → en tránsito → recepción parcial/total, y cancelación limitada al borrador. El despacho descuenta origen y registra movimiento; cada recepción incrementa solo lo confirmado. Se añadieron controles de tenant/bodegas, locks, validaciones de faltantes/sobrerrecepción, pantalla Angular y rechazo de la ruta legacy `TRF` antes de mutar stock.
- La migración `mh4e5f6a7b8c` fue validada en PostgreSQL 16 desde base vacía y con downgrade/upgrade del tramo; seis pruebas focalizadas pasan. **Pendiente:** pruebas concurrentes y de rollback del endpoint completo, prueba multi-SKU integrada, QA por roles y validar nombres/operación con usuarios.
- **Cobertura PostgreSQL ampliada en curso:** se solicitó una prueba efímera de endpoints reales multi-SKU/concurrencia/rollback; su resultado se incorporará tras la ejecución.

**Estado actualizado ODD-08:** cuatro pruebas PostgreSQL 16 llaman funciones reales de traslados y cubren recepción multi-SKU parcial, aislamiento tenant (404 sin efectos), rollback transaccional al fallar un movimiento de segunda SKU, doble recepción concurrente (un solo commit/movimiento) y listado enriquecido con nombres filtrados por empresa. Con los tests de ciclo de vida, **8 pruebas PostgreSQL pasan**. La migración `mh4e5f6a7b8c` se subió desde base limpia; downgrade/upgrade y recepción quedaron validados. La pantalla presenta sucursal, bodega, producto, variante y estado en etiquetas legibles en vez de fragmentos UUID/enum inglés. Falta QA con usuarios y verificar política de bodega/coste real. Los dos bullets marcados “en curso” arriba son notas del momento inicial y quedan reemplazados por este resultado.

## Avance ODD-11 — renovación trazable

- La acción “Extender suscripción” de la lista SaaS ya dirige a Cartera y renovaciones con la empresa preseleccionada para registrar el cobro en el ledger, en lugar de cambiar la fecha sin registro de pago.
- El formulario propone el periodo desde hoy o desde el vencimiento vigente, según corresponda. Se añadió historial completo por empresa en cartera con periodo, plan, importe, moneda, estado, referencia, comprobante y fecha de verificación.
- Los nuevos registros tienen clave idempotente y huella del contenido. Repetir el mismo intento reusa el registro existente; la clave con otros datos responde 409. El navegador conserva la clave para reintentos y genera otra al cambiar el contenido.
- La prueba opt-in `test_saas_billing_postgres.py` ejecuta los endpoints reales de creación y aprobación con dos sesiones PostgreSQL concurrentes en un esquema efímero: reintentos concurrentes devuelven un único cobro y una sola renovación/auditoría, y la vigencia termina exactamente en el fin del periodo aprobado. No prueba todavía periodo vencido, reintentos con payload alterado ni periodización por zonas horarias.
- La prueba encontró y permitió corregir dos fallos demostrables: `admin.py` llamaba a `log_activity` sin importarlo (la creación fallaba al persistir) y una carrera de reintentos con referencia hacía que la segunda solicitud respondiera 409 aunque debía reproducir el mismo cobro idempotente. El reintento vuelve a consultar la clave antes de reportar conflicto por referencia.
- Migración `lg3c4d5e6f7` agrega clave/huella con backfill de registros existentes. Se mantiene pendiente validar con usuarios del panel que la periodización anticipada/extendida se entiende correctamente.
- Auditoría de esta entrega: periodo inválido (fin anterior o igual al inicio) es rechazado por el esquema; pruebas unitarias verifican que cambios de periodo/moneda alteran la huella. La prueba PostgreSQL aislada pasa en PostgreSQL 16; no usa datos reales ni altera tablas de aplicación.

## Avance ODD-04 — estados de lista y detalle en devoluciones

- La lista ahora distingue explícitamente un error de carga de una colección realmente vacía y ofrece reintento conservando el filtro actual. El estado vacío también explica cuándo no hay resultados para el estado seleccionado.
- El detalle ya no expulsa al usuario del contexto cuando falla la carga: conserva la pantalla, explica el problema y permite reintentar o volver al listado.
- Esta primera porción evidencia una inconsistencia repetida en distintas pantallas del panel (fallos presentados como vacío o redirección inmediata); aún falta inventariar y aplicar el patrón de estados a pedidos, catálogo, facturación y formularios, además de completar revisión responsive/accesible por rol.
- La lista principal de pedidos ya conserva su estado cuando falla la consulta, muestra el error y permite reintentar en la misma página/filtros; un fallo no aparece como catálogo vacío. Falta una prueba de componente dedicada para esta transición y extender el patrón a otras listas/formularios.
- Mi plan/historial de pagos ya separa errores de colección vacía para suscripción e historial, con reintento independiente; un fallo al consultar historial no se presenta como “sin cobros”. La pantalla sigue pendiente de prueba por rol y de una prueba UI específica del error.
- El gestor POS deja de borrar su historial local cuando falla la consulta: muestra error con reintento y conserva los filtros y las filas previas, evitando interpretar un problema de red como ausencia de cajas.
- La lista de productos ahora representa el fallo de carga por separado del vacío real, oculta filas antiguas mientras el resultado nuevo está en error y ofrece reintento conservando búsqueda, página, tamaño de página y vista de archivados. Una consulta fallida ya no se presenta como “Aun no tienes productos cargados”.
- Se añadió una prueba de comportamiento que fuerza fallo y reintento; verifica que se envíen los mismos filtros/contexto y que un resultado vacío solo reemplace las filas al recibir respuesta exitosa.
- Compras distingue error de respuesta vacía y ofrece reintento en la misma lista. Informes identifica qué consultas fallaron, deja visibles los datos parciales exitosos y reintenta conservando periodo, sucursal y pestaña; las respuestas antiguas no sobrescriben una selección más nueva. El selector de sucursal informa el error en vez de fallar en silencio.
- La lista de conteos de inventario ahora separa errores de consulta de la lista vacía; también identifica y permite reintentar el fallo al cargar sucursales, bloqueando crear hasta que se recuperen. Dos pruebas de componente cubren error/vacío y reintento.
- Verificación: `npm run build` aprobado y `npm test -- --watch=false` aprobado (**22 archivos, 35 pruebas**). El build conserva avisos previos de Sass y presupuestos SCSS. No se declara ODD-04 terminado: falta inventariar el resto de listas/formularios y QA visual/accesible por rol.

## Avance ODD-13 — primera cobertura automatizada de permisos

- Se amplió `backend/tests/test_company_access.py` con pruebas directas al `PermissionChecker`: permiso tenant concedido/denegado, el atajo `all` del rol tenant no habilita `manage_saas`, y el superusuario sin contexto de empresa no puede entrar a operaciones tenant pero conserva `manage_saas`.
- Verificación local de permisos backend: `python -m unittest tests.test_company_access tests.test_tenant_isolation` aprobó **21 pruebas**. Los guards frontend ahora tienen pruebas de acceso por URL directa; la suite completa aprobó **21 archivos y 33 pruebas** con build de producción.
- Corte inicial de ODD-13: suite backend **247 passed, 9 skipped, 7 subtests**; desde entonces aumentó cobertura y la verificación PostgreSQL completa más reciente está resumida arriba. Ya se probó una sesión local con roles sintéticos, pero el panel local sin backend conectado no sustituye staging. Siguen pendientes autorización integral por rol/tenant, tamaños móvil y recorridos completos observados.
- **Pendiente para cerrar ODD-13:** QA visual autenticada con cuentas ficticias separadas por rol y dos empresas de prueba; matriz de acceso por URL/acción/API (incluye apps deshabilitadas), viewport 360/390/tablet/escritorio, teclado/foco y recuperación de fallos; pruebas críticas integradas PostgreSQL; evidencia de release y rollback. ODD-13 permanece parcial.

## Avance ODD-03 — enlaces canónicos y compatibilidad

- Los enlaces internos del menú ecommerce, panel de overview, checklist, editores y dashboard inicial usan `/apps/ecommerce/*`; los enlaces internos de preparación usan `/logistics/*`. Se conservan `/commerce/*` y `/inventory/picking*` como rutas legacy protegidas por los mismos guards para no romper enlaces guardados; falta medir tráfico antes de retirar alias.
- Suite Angular completa tras el cambio: **22 archivos, 35 pruebas**. Pendiente comprobar deep links por sesión autenticada y breadcrumbs en el entorno de staging.

## Avance ODD-14 — identidad visible del producto

- Se sustituyeron en el panel, ingreso/registro, navegación, pantalla de apps, integraciones, recibos/PDF y metadatos activos las referencias de interfaz `Jaofy` por `Lumefy`. Se añadieron wordmark, icono y favicon SVG vectoriales; también se actualizaron el nombre instalable, PROJECT_NAME, nombre de remitente predeterminado y copias nuevas de notas de orden.
- Se eliminó el último rótulo visible “JAOFY” de la landing y se conservaron sin cambios el correo `hola@jaofy.com` y el dominio de tienda `jaofy.com` usados como valores por defecto: requieren confirmar si son dominios productivos, ejemplos o infraestructura migrada antes de alterarlos. El servicio PDF ya no inserta dirección, NIT, teléfono o website ficticios cuando faltan datos empresariales; presenta solo la información disponible.
- La búsqueda de logos empresariales se resuelve relativa al repositorio y dejó de depender de `c:\Angular\lumefy`. `tests/test_pdf_header_defaults.py` comprueba datos no inventados y que la ruta de logos funciona en este checkout. El nuevo icono SVG está primero en el manifiesto PWA; los PNG viejos siguen como compatibilidad para instalaciones que no usan SVG y requieren validación antes de retirarlos.
- Se eliminaron el dataset de testimonios y las plantillas de blog huérfanas: no tenían rutas de aplicación ni importadores, y enlazaban a rutas `/blogs/*` inexistentes. `npm run build` y `npm run lint` del storefront pasan después de la limpieza.
- En la auditoría posterior se encontró que `home-data.ts` aún regeneraba testimonios de “Cliente de ejemplo” cuando la configuración estaba vacía. La portada pública ahora devuelve cero testimonios y desactiva esa sección hasta que existan reseñas configuradas, válidas y habilitadas; las reseñas heredadas tipo Lorem/roles de plantilla siguen filtradas. Verificado con build TypeScript/Next y lint de producción.
- Los defaults del esquema público ya no inventan email/teléfono/dirección y la landing de respaldo oculta campos de contacto ausentes. Las vistas previas ecommerce ya no sustituyen un host vacío por `jaofy.com`. Los datos de contacto guardados explícitamente permanecen sin cambios; falta que negocio confirme qué dominio y correo son productivos antes de modificar los valores persistidos/configuración SMTP.
- La auditoría de código encontró correo `admin@jaofy.com` en defaults SMTP y referencias a Jaofy en migración/seed históricos, tests, y un path de logo antiguo de test; los defaults de `LandingContact` con datos ficticios ya se retiraron. No se cambian valores operativos de SMTP ni contactos/dominios guardados sin confirmar propiedad y destino.
- Tras verificar que las 13 imágenes de `public/images/blog` no tenían referencias desde `src` y que sus plantillas/rutas ya se habían retirado, se eliminaron como assets de plantilla huérfanos; build y lint Next pasan después de la limpieza. ODD-14 sigue parcial por la decisión empresarial de confirmar dominio/correo y por QA de marca desplegada.

## Avance ODD-04 — editor visual y panel de apps (7 de octubre)

- La biblioteca multimedia del editor ecommerce diferencia carga, error recuperable y biblioteca vacía. Si ya había imágenes, conserva esa lista al fallar una actualización; deja cargar una imagen aunque la consulta del catálogo falle y ofrece reintentar sin cerrar el modal.
- El detalle de app instalada distingue los fallos de actividad, facturación y estado server-side de su respectivo estado vacío; conserva el último resultado disponible y expone reintento para actividad, facturación y medición. Se evita que un timeout se lea como “aún no hay eventos”.
- Las opciones de filtro de ventas ya no se limpian si falla la API de tiendas o integraciones; la página presenta errores y reintentos, conserva los datos previos y bloquea la exportación a ElegantHome mientras no se pueda verificar la conexión. En colecciones, una lectura fallida de reglas o productos ligados no se presenta como vacío, ofrece reintento y bloquea guardar sobre reglas desconocidas; las respuestas tardías de otra colección se descartan.
- La suite Angular completa pasa **58 archivos / 106 pruebas**, `ng lint` pasa y el build de producción pasa. ODD-04 continúa parcial: faltan inventariar/formalizar todos los componentes restantes y validar móvil, accesibilidad y recorridos operativos completos.

## Evidencia de ejecución ODD (7 de octubre de 2026)

- **Permisos por sesión:** con una empresa sintética y cuentas aisladas de VENTAS_POS y GERENTE, se inició sesión en el panel local. VENTAS_POS conserva el enlace de ventas, no ve controles de creación/importación/edición de catálogo y al abrir `/products/create` directamente es enviado a `/access-denied?forbidden=manage_inventory`. Su onboarding no ofrece crear catálogo, y explica que debe solicitarlo a un usuario con permiso de inventario. GERENTE conserva el menú de inventario y accede al formulario “Nuevo producto” por URL directa. No se creó ni modificó ningún producto. Se apagará la infraestructura local desechable al terminar.
- **Pruebas actuales (7 de octubre):** frontend **33 archivos/55 pruebas**; lint y build Angular pasan. Backend `pytest -q` en PostgreSQL 16 descartable: **273 aprobadas, 0 omitidas y 7 subtests** (293 warnings, principalmente deprecaciones Pydantic/datetime). La migración completa desde base limpia llega a `oj6k7l8m9n0`, baja a `ni5g6h7i8j9` y vuelve a subir. El build Angular conserva avisos Sass y 8 componentes que superan el presupuesto SCSS configurado.
- **Límite de salida:** no hay endpoint/staging real ni usuarios de prueba provistos; por tanto no se certifican DNS/correo reales, pagos sandbox con proveedor, tienda desplegada, dispositivos físicos ni autorización del negocio para cambiar los defaults de contacto/dominio `jaofy.com`. El runbook de ODD-13 deja definidos pasos, matriz, criterios de publicación y rollback; el lanzamiento requiere ejecutar los recorridos en staging tras disponer de esos accesos y decisiones.


## Avance ODD-04 — concurrencia de detalle e inventario

- Ventas y compras invalidan cargas anteriores al cambiar el parámetro de ruta, limpian el detalle previo y permiten reintentar errores sin perder el contexto. Timeline y paquetes de venta también descartan respuestas de otra venta. Las acciones confirmadas usan el ID que el operador confirmó; las respuestas tardías de acciones/facturas no cambian la pantalla actual ni provocan una navegación sorpresa. El modal de entrega y el borrador de recepción se reinician al cambiar de registro.
- Inventario asigna identificadores a stock, valoración y sugerencias. Al cambiar sucursal/bodega, resultados antiguos no reemplazan los del filtro vigente. La interfaz distingue error y vacío y ofrece reintento para consultas de stock, valoración, reabastecimiento, sucursales y bodegas.
- Pruebas Angular: **33 archivos/55 pruebas**; dos nuevos tests de componente reproducen el cambio de ruta A→B y prueban que una respuesta de A no pueda reemplazar B. `npm run lint` pasa. `npm run build` pasa con las advertencias Sass/presupuesto SCSS ya documentadas. Una prueba adicional instancia el módulo de inventario real y resuelve consultas de dos filtros en orden inverso; confirma que stock, valoración y reabastecimiento conserven únicamente el filtro más reciente.

- Resiliencia de cuotas SaaS: una cuota histórica mal formada ahora devuelve `402` con indicación de configuración y soporte, en lugar de `ValueError`/500. Las **7 pruebas focalizadas** pasan. La última suite backend completa en PostgreSQL 16 descartable pasa **273/273**, incluidas las pruebas PostgreSQL de cuotas, inventario, POS, devoluciones y tienda; no se omitió ninguna. `unittest discover` se probó también, pero no es el runner completo porque omite las pruebas declaradas como funciones pytest.

## Avance ODD-01 — permisos específicos del canal ecommerce (7 de octubre)

- Se elimina la dependencia de `manage_company` como único permiso para administrar tienda. La matriz separa `view_storefront`, configuración de tienda/envíos (`manage_storefront`), contenido/diseño (`manage_storefront_content`), cupones/promociones (`manage_storefront_promotions`) y checkout/pasarelas (`manage_storefront_payments`).
- La división es coherente entre navegación, guards por URL, controles de los componentes y permisos de API. Backend y frontend conservan compatibilidad para `manage_company`; el permiso amplio `manage_storefront` concede operación completa del canal, y un rol de capacidad específica solo ve la lectura y administra su ámbito. El resumen de excepciones también queda legible para `view_storefront`; resolver una alerta tardía requiere `manage_storefront` y el control no aparece para otros roles. Las plantillas GERENCIA/GERENTE incluyen sus capacidades y el editor de roles permite asignarlas a perfiles personalizados.
- Pruebas nuevas verifican el ámbito declarado en endpoints, aislamiento de promociones frente a pagos/configuración, acceso de lectura del editor, compatibilidad del rol administrador antiguo, bloqueo de resolución sin permiso y guard de acceso directo en 13 rutas sensibles del canal. Se corrigió además una propiedad `data` duplicada en la ruta `design/search` que impedía compilar Angular.
- **Verificación vigente tras este avance:** frontend **35 archivos/72 pruebas**, `npm run lint` aprobado y `npm run build` aprobado (warnings Sass y budgets SCSS ya documentados). Backend completo en PostgreSQL 16 temporal: **276 aprobadas, 0 omitidas y 12 subtests** (291 warnings existentes, principalmente deprecaciones); tras el ajuste final de la cola de excepciones, la prueba focal `test_company_access.py` pasa **9 pruebas y 5 subtests**. `git diff --check` no reporta errores de whitespace. El contenedor de prueba se eliminó al terminar.
- **Pendiente para cerrar ODD-01:** recorrer la matriz completa de acciones y permisos por dos tenants y perfiles reales en staging; confirmar con comerciantes la nomenclatura/agrupación de capacidades. El acceso a staging y las cuentas aún no están disponibles en esta sesión.

## Avance ODD-05 — onboarding de tienda con acciones seguras (7 de octubre)

- La checklist se recalcula al volver a entrar desde la configuración real guardada de tienda, catálogo, pagos, bodega y navegación. No duplica el estado en una bandera de “paso completado” que pueda quedar desincronizada con los datos operativos.
- Cada paso conoce su permiso requerido. Un usuario de lectura mantiene visibilidad del progreso, recibe un aviso cuando necesita otro perfil y no recibe enlaces que terminen en acceso denegado. Los bloqueos devueltos por readiness ahora llevan al módulo responsable cuando el perfil puede resolverlos; si no, explican que requiere autorización.
- Se incorporó una pantalla de publicación de catálogo para el rol de contenido del canal. La API valida tenant y tienda, muestra únicamente nombre, SKU, precio de venta y estado de publicación, y permite publicar explícitamente productos elegidos. No expone coste ni existencias; el endpoint antiguo de publicación también exige `manage_storefront_content`, y el listado genérico oculta esa acción a quien solo administra inventario.
- Pruebas verifican selección y publicación limitada a la tienda seleccionada, denegación sin permiso, proyección sin costo/stock, mapeo de bloqueos y guard de rutas. **Verificación:** Angular **36 archivos/76 pruebas**; lint y build pasan. Backend completo PostgreSQL 16 temporal **277 aprobadas, 0 omitidas y 12 subtests**; tras añadir el filtro tenant al join, `test_company_access.py` pasa **10 pruebas y 5 subtests**. `git diff --check` pasa; el contenedor temporal se eliminó. Persisten warnings de Sass/deprecation y budgets SCSS documentados.
- **Pendiente:** revisar el recorrido de activación con comerciantes y ejecutar compra sandbox, DNS/TLS y el primer pedido en staging. La checklist y los enlaces se han validado con contratos/pruebas, no en una sesión real por rol.

## Avance ODD-06 — dashboard seguro y útil por rol (7 de octubre)

- El endpoint de inicio ya no entrega la misma información a toda persona con `view_dashboard`: conteo de usuarios requiere `manage_users`; catálogo requiere `view_products` o `manage_inventory`; tarjetas agregadas y gráficos de ventas requieren `view_sales`/`manage_sales` o `view_reports`; pedidos recientes y su historial requieren acceso de lectura de ventas. Sin capacidades de datos, devuelve colecciones vacías y no ejecuta consultas de tenant para métricas.
- El dashboard Angular evita pedir sucursales al endpoint restringido a `manage_settings`; el filtro aparece solo con ese permiso. El acceso rápido a crear ecommerce usa `manage_storefront`, coherente con rutas y APIs. Las secciones de pedidos y ventas se ocultan cuando el rol no puede consultarlas, y un dashboard sin tarjetas informa que hacen falta permisos.
- Pruebas cubren un operador de ventas, un perfil de reportes sin detalle de pedidos y un perfil que solo tiene `view_dashboard`; además verifican que la fecha/sucursal siga filtrando gráficas y que la UI no consulte sucursales para un perfil sin configuración.
- **Verificación:** Angular **37 archivos/78 pruebas**, lint y build aprobados. Backend completo PostgreSQL 16 temporal: **280 aprobadas, 0 omitidas y 12 subtests** (293 warnings, principalmente deprecaciones). El build mantiene warnings existentes de Sass y presupuestos SCSS. El contenedor PostgreSQL de prueba se eliminó.
- **Pendiente:** medir si cada perfil encuentra su tarea objetivo y validar utilidad/nombres de los indicadores con comerciantes. No hay datos de uso ni entrevistas en staging para declarar O1/O5 alcanzados.

## Avance ODD-04 — producción y marcas (7 de octubre)

- Producción ya no agrupa cuatro consultas independientes en un `forkJoin` que vaciaba la pantalla entera ante el fallo de una sola API. Productos, sucursales, BOM y órdenes llevan su propio estado de carga, error, éxito y reintento; los datos de las consultas exitosas siguen disponibles aunque otra falle.
- Los formularios de producción esperan los datos necesarios, bloquean acciones sin productos/listas/sucursales y explican qué prerequisito falta. La pantalla de órdenes diferencia error de carga de una respuesta exitosa sin órdenes.
- Marcas dejó de convertir un fallo silencioso de red en “No hay marcas registradas”; muestra el error y permite reintentar. La lista solo presenta vacío después de una respuesta correcta.
- Pruebas nuevas cubren fallo parcial sin pérdida de otras listas, reintento y vacío real en Producción, además del estado de error/vacío en Marcas. Validación focal: **2 archivos y 3 pruebas aprobados**; `npm run lint` y `npm run build` aprobados. El build mantiene avisos existentes de Sass y presupuestos SCSS.
- **Pendiente ODD-04:** continuar el inventario transversal de listas, formularios y detalle; validar móvil, accesibilidad y tareas por perfil. Este avance no cierra el outcome.

## Avance ODD-04 — auditoría y catálogos auxiliares (7 de octubre)

- Auditoría separa el estado de carga del historial del estado del filtro de usuarios: si falla uno, se identifica y reintenta sin declarar que no hay registros. Los logs solo presentan vacío después de una consulta exitosa.
- Unidades de medida ya muestra el error de carga con reintento y solo presenta la tabla vacía ante una respuesta exitosa.
- Pruebas añadidas para fallo/reintento/vacío en auditoría y unidades. **Verificación frontend total vigente:** 41 archivos y 83 pruebas aprobados; `npm run lint` aprobado; build de producción aprobado. Persisten avisos previos de Sass y budgets SCSS. `git diff --check` sin errores de whitespace (Git muestra avisos de conversión LF/CRLF por configuración local).
- En sucursales, el error antes era silencioso y el template afirmaba que no había resultados; ahora la lista muestra carga/error/vacío por separado y permite reintentar. CRM mantenía un SweetAlert pero, al cerrarlo, el pipeline vacío seguía pareciendo válido; ahora conserva los datos anteriores, marca error explícito y reintenta sin mostrar etapas vacías como resultado exitoso.
- Pruebas nuevas para sucursales y CRM. **Verificación frontend total vigente:** 43 archivos y 85 pruebas aprobados; `npm run lint` y `npm run build` aprobados. Persisten avisos previos de Sass y budgets SCSS. `git diff --check` no reporta errores de whitespace (Git muestra avisos de conversión LF/CRLF por configuración local).
- **Pendiente:** falta corregir y probar otras listas/formularios del panel y completar QA responsive/accesible, por lo que ODD-04 permanece parcial.

## Avance ODD-04 — facturación y despacho (7 de octubre)

- Facturación distingue fallo de lista vacía y permite reintentar conservando filtros. Picking presenta error accionable y bloquea finalizar sin la venta cargada. Empaque separa carga de venta, tipos de empaque y paquetes; si falla la consulta de paquetes no calcula falsamente lo pendiente y bloquea despacho hasta recuperar los datos requeridos.
- Pruebas nuevas para Facturación, Picking y Empaque. **Verificación frontend total vigente:** 46 archivos y 88 pruebas aprobados; `npm run lint` y `npm run build` aprobados. Persisten avisos existentes de Sass y budgets SCSS; `git diff --check` no reporta errores de whitespace (Git muestra avisos LF/CRLF).
- ODD-04 permanece parcial: seguir inventariando listas y formularios, validar flujos logísticos completos y completar QA responsive/accesible.

## Avance ODD-04 — lotes y seriales (7 de octubre)

- El listado de lotes ya diferencia error de resultado vacío, muestra reintento y presenta por separado si no cargaron las sucursales del filtro. Cada petición de cambio de sucursal obtiene una secuencia; una respuesta vieja no reemplaza el resultado de un filtro más nuevo.
- Pruebas cubren error→reintento→vacío correcto y descarte de error tardío. **Verificación frontend total vigente:** 47 archivos y 90 pruebas aprobados; `npm run lint` y `npm run build` aprobados. Se mantienen warnings conocidos de Sass y presupuestos SCSS.
- ODD-04 sigue abierto para revisar el resto de las pantallas y ejecutar QA responsive/accesible de extremo a extremo.

## Avance ODD-04 — administración SaaS (7 de octubre)

- Usuarios globales ya muestran explícitamente error y reintento al consultar por nombre/correo; los resultados vacíos se reservan para una búsqueda exitosa y se conserva el término de búsqueda.
- Planes globales ahora muestran estados separados de carga, error, vacío y reintento. El error ya no depende de un modal que, al cerrar, dejaba la tabla vacía aparentando ausencia de planes.
- Pruebas cubren fallo, reintento y vacío real en ambas listas. **Verificación frontend vigente:** 49 archivos y 92 pruebas aprobados; `npm run lint` y `npm run build` aprobados, con avisos conocidos de Sass y presupuestos SCSS. La tarea global ODD-04 sigue parcial; queda continuar el barrido, más QA responsive/accesible.

## Avance ODD-04 — roles y tipos de empaque (7 de octubre)

- La matriz de roles ya no permite crear/editar permisos mientras falla la consulta del catálogo de roles; el estado de error incluye reintento. El vacío solo se confirma tras carga exitosa.
- Tipos de empaque distingue el error de consulta del catálogo vacío y ofrece reintento visible en la página, sin depender de cerrar un modal.
- Pruebas cubren los dos fallos y sus reintentos. Suite frontend: **51 archivos y 94 pruebas aprobados**; `npm run lint` y `npm run build` aprobados, con los avisos Sass/budgets ya conocidos.
- ODD-04 sigue parcial: completar el inventario restante y el QA responsive/accesible de extremo a extremo.

## Avance ODD-07 — historial y cantidades empacadas (7 de octubre)

- La vista del pedido ya no registra un fallo de historial como “sin eventos”; separa carga, error, vacío y reintento, conserva filtros/venta y descarta respuesta de otro pedido.
- La vista de venta identifica por separado el fallo al recuperar paquetes, muestra cantidades empacadas como no disponibles y ofrece reintento; un error ya no se interpreta como cero unidades empacadas. Hay prueba focal del fallo simultáneo de timeline y paquetes.
- **Verificación frontend vigente:** 51 archivos y 95 pruebas aprobados; `npm run lint` y `npm run build` aprobados (warnings existentes de Sass y budgets SCSS). ODD-07 continúa pendiente de recorrido extremo a extremo y validación real de pagos online/COD en sandbox.

## Avance ODD-07 — tablero logístico (7 de octubre)

- El tablero ya mantiene sus últimas columnas cargadas cuando falla una actualización, identifica que son datos previos y ofrece reintento. El error ya no sustituye la operación por un Kanban aparentemente vacío.
- Las métricas de bodega tienen carga/error/reintento propio y no desaparecen en silencio; reintentar métricas no vuelve a consultar el tablero. Respuestas viejas del tablero o métricas se descartan por secuencia.
- Prueba nueva cubre board exitoso + métricas fallidas y reintento independiente. **Verificación frontend total vigente:** 52 archivos y 96 pruebas aprobados; `npm run lint` y build de producción aprobados (Sass/budgets SCSS existentes). COD y gateway siguen necesitando sandbox real.

## Avance ODD-08 — traslados entre bodegas (7 de octubre)

- Traslados ahora distingue carga/error/vacío para sucursales, bodegas, existencias y traslados. Si falla el catálogo necesario para operar, sus selectores y el borrador quedan deshabilitados; el listado solo reporta vacío tras una respuesta válida.
- Las existencias del origen no admiten una respuesta tardía de una bodega anterior. La cantidad del borrador no puede superar disponible (físico menos reservado) ni usar la misma bodega como origen y destino.
- Botones de despachar/cancelar/recibir se deshabilitan durante la acción para evitar doble envío accidental; se mantiene protección transaccional del backend.
- Se añadió cobertura para prevenir doble dispatch en vuelo y descartar stock tardío de una bodega/sucursal anterior. Suite: **52 archivos y 98 pruebas aprobados**; `npm run lint` y `npm run build` aprobados, con warnings conocidos de Sass/presupuesto. La política final de transferencias y el flujo observado en bodega quedan para validación con operadores.

## Avance ODD-08 — movimientos y conteo físico (7 de octubre)

- Registro manual de movimientos ya separa fallos de catálogo/sucursal de un catálogo exitosamente vacío; los selectores y el envío quedan bloqueados hasta recuperar los datos. La búsqueda de productos descarta respuestas antiguas y reintenta con el término ya escrito.
- Un error de carga de una toma de inventario ya no redirige fuera del trabajo pendiente. El operario ve el error, puede reintentar en contexto y volver explícitamente a la lista.
- Pruebas cubren error/reintento de catálogo y sucursal, además de reintento de toma sin perder la ruta. Suite: **54 archivos y 100 pruebas aprobados**; `npm run lint` y `npm run build` aprobados. Restan recorrido real de conteo/ajuste y validación de política por bodega.

## Avance ODD-04 — formularios seguros y catálogos (7 de octubre)

- Landing CMS ya carga explícitamente la configuración persistida, diferencia error/carga y no fabrica una configuración vacía ni permite guardar hasta recuperar los datos.
- Ediciones de empresa, sucursal y categoría distinguen carga/error/no encontrado de una carga correcta; ofrecen reintento y bloquean actualización si no se cargaron los valores existentes. Clientes/proveedores deshabilitan el registro de abonos cuando falla el estado de cuenta; el error no se confunde con saldo cero. El historial de movimientos separa error y vacío, conserva resultados previos y permite reintento.
- Formulario de compras reemplazó un timeout de tres segundos por resultados reales de proveedores, productos y sucursales; una carga fallida deja visible el error y deshabilita guardar hasta reintentar con éxito. Lista de precios es opcional: al fallar, se explica que se puede continuar usando coste manual.
- Categorías distingue error de catálogo vacío y conserva la tabla previa si falla una actualización. Pruebas de regresión cubren los estados críticos en siete componentes.
- **Verificación:** frontend **65 archivos / 114 pruebas**, `npm run lint`, `npm run build` y `git diff --check` aprobados. Build continúa reportando deprecaciones Sass y avisos de presupuesto SCSS en pantallas de Apps/Editor ya existentes. ODD-04 sigue parcial: falta terminar el inventario, verificar presentación móvil/teclado y observar tareas con roles reales.

## Avance ODD-04 — formularios comerciales y configuración global (7 de octubre)

- Empresas SaaS, proveedores y listas de precios dejaron de ocultar errores de consulta; muestran reintento y reservan el mensaje de lista vacía para una consulta correcta. La actualización fallida conserva registros ya cargados. Categorías recibió el mismo tratamiento y eliminó logs de depuración del recorrido normal.
- Los formularios de venta/cotización hacen explícito el estado de productos, sucursales y clientes; bloquean agregar líneas/guardar durante una carga fallida y permiten reintentar. Una venta existente cuyo detalle no cargó tampoco puede actualizarse con un formulario incompleto.
- La configuración global SaaS bloquea controles y guardado si falla la lectura persistida; presenta reintento y solo habilita edición tras carga válida, evitando sobrescribir valores del proveedor con defaults del formulario.
- **Verificación vigente:** frontend **70 archivos / 119 pruebas**, `npm run lint`, `npm run build` y `git diff --check` aprobados. Los avisos del build siguen limitados a `@import` Sass y presupuestos SCSS excedidos en componentes de Apps/Editor. ODD-04 permanece parcial; siguen pendientes la cobertura sistemática, responsive/teclado y validación por rol con usuarios.
