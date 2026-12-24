# Lumefy · Proveedores, catálogo, conexiones y tienda de apps

> **Continuidad activa.** Seguir la [auditoría independiente A01–A15](auditoria-proveedores-integraciones-marketplace-sf.md). PM01–PM15 son la referencia local ya validada. Empezar por A01.

[Objetivo general](LUMEFY-ODD.md) · [Antecedentes del App Store](plan-appstore-integraciones.md) · [Trabajo del storefront](auditoria-storefront-94cd10c.md)

## Resultado que debe poder demostrar Luna

Una empresa abre su tienda y puede vender productos de marca propia o de otras marcas. Registra un proveedor a mano o lo conecta desde una app. Puede comprar la misma variante a dos proveedores sin duplicar productos ni mezclar inventarios. Decide qué publica, a qué precio y quién prepara el pedido. Una segunda empresa usa el mismo conector con otras credenciales y reglas. Un desarrollador independiente registra su app, sube una versión para revisión y la instala en una empresa de prueba autorizada. El administrador de Lumefy revisa y publica esa versión para que otros comercios puedan decidir si instalarla.

**El proveedor comercial, la marca, la app y la conexión son registros distintos.** Crear un proveedor manual no requiere instalar nada. Cuando hay API, las dos entradas «Conectar proveedor» y «Instalar desde la tienda de apps» llevan al mismo asistente y reutilizan la misma instalación. Una app puede servir a muchos comercios y tener varias conexiones por empresa. Una conexión de analítica no necesita proveedor.

## Flujo de trabajo

| Persona | Entrada | Recorrido | Resultado verificable |
|---|---|---|---|
| Comerciante con catálogo manual | Catálogo → Productos | Crear producto, elegir marca, crear variantes y asociar proveedores | Una ficha y varios orígenes de compra |
| Compras | Compras → Proveedores | Crear o elegir proveedor, abrir sus referencias y preparar compra | La recepción actualiza la bodega y conserva proveedor y coste históricos |
| Comerciante con API | Proveedor → Conectar | Elegir conector, instalar si hace falta, autenticar, probar, mapear, simular, resolver y sincronizar | Catálogo revisable con historial y posibilidad de pausar |
| Comerciante desde Apps | Apps → Explorar → Instalar | Revisar editor, permisos y precio, confirmar, vincular proveedor existente o crear uno y completar el mismo asistente | Una instalación y una conexión operativa, sin duplicados |
| Responsable de tienda | Tienda online → Catálogo | Revisar margen, disponibilidad vendible y campos públicos. Publicar los productos elegidos | Los compradores ven marca, precio, variantes y vendedor correctos |
| Operaciones | Ventas → Pedido | Revisar asignación, preparar localmente o enviar al proveedor autorizado y recibir estados | Una venta y una reserva coherentes con paquetes, guía y entrega |
| Desarrollador | Portal de desarrolladores | Registrar organización, crear app, configurar, probar, subir versión y remitir a revisión | Una versión privada probada sin acceso automático a clientes |
| Administrador SaaS | Plataforma → Aplicaciones | Revisar editor, versión, permisos y pruebas. Pedir cambios, aprobar, publicar o suspender | Catálogo gobernado y trazabilidad por versión |
| Comprador | Tienda de su comercio | Buscar marca, escoger variante y consultar pedido | No ve proveedor interno, costes, credenciales ni datos de otros comercios |

Los nombres de navegación son una propuesta. Reutilizar páginas y enlaces existentes, mantener URL antiguas con redirección y evitar duplicar menús. Para activar Comercio electrónico, conservar la regla actual de una tienda activa por empresa. Varias empresas sí pueden instalar las mismas apps.

## Diagnóstico de la revisión

- **Empresa y tienda.** La creación en `backend/app/api/v1/endpoints/storefront.py` comprueba la tienda activa por empresa y devuelve 409 si ya existe. La publicación se relaciona con tienda y producto. Conservar la separación entre catálogo interno, publicación, dominio y apps.
- **Productos.** `backend/app/models/product.py` tiene `brand_id` y `supplier_id` opcionales e independientes. La API comprueba pertenencia a la empresa en `endpoints/products.py`. Actualmente hay un proveedor directo por producto. El formulario de Angular en `modules/products/product-form` expone marca y omite proveedor. La compra sí tiene su propio proveedor. No deducir de una compra que esa es la única fuente del producto.
- **Qué ve el comprador.** `services/storefront_catalog.py` y `storefront_catalog_context.py` leen la marca. `storefront_nextmerce/src/lib/shop-data.ts` usa el nombre de tienda en «Vendido por». El problema reproducido está en `services/storefront_collections.py`, función `product_rule_facts`. La regla `vendor` concatena proveedor y marca. Angular la presenta como «Proveedor» en `modules/apps/ecommerce/ecommerce-collections.component.ts`.
- **Prueba directa reproducida.** Con proveedor Distribuidora Norte y marca Casa Azul, `vendor` resulta «Distribuidora Norte / Casa Azul». Igualar al proveedor devuelve falso. Buscar una coincidencia parcial con la marca devuelve verdadero, incluso sin proveedor. La comparación por marca sí funcionó. Se probaron objetos sintéticos, sin leer datos de Varyago. Falta auditar si hay registros reales mal mapeados, evitando deducirlo por el nombre.
- **Integraciones.** `services/integration_product_references.py` resuelve marca y proveedor por separado. `integration_reference_data.py` busca proveedor por empresa e ID externo o nombre. `integration_product_records.py` busca enlace y después SKU de empresa. Entre fuentes distintas eso puede sugerir coincidencias equivocadas. `integration_field_map.py` usa campos alternativos. Probar expresamente el caso de un mapeo eliminado. Una exclusión intencional debe sobrevivir a la autodetección.
- **Base reutilizable.** `models/integration.py` contiene conexión, ejecución, vínculos, precios externos, órdenes y eventos. Ya existen credenciales cifradas, paginación, previsualización, selección de ubicación y mapeo. `integration-list.component.ts` envía la clave fija `eleganthome`. `endpoints/integrations.py` especializa la instalación en ese proveedor. `integration_endpoints.py` tiene rutas heredadas para sus órdenes. Generalizar esas decisiones conservando compatibilidad.
- **Apps actuales.** `backend/app/core/app_registry.py` declara ElegantHome, Ecommerce, Google Analytics, Tag Manager, Meta Pixel, TikTok Pixel y POS. `/apps/admin` permite al superusuario registrar fichas. `/apps/store` permite explorar e instalar. El frontend usa `installWithSimulation` antes de la solicitud. La instalación real se guarda en `CompanyAppInstall`, única por empresa y app. Ya hay permisos, versiones, eventos, configuración, rotación de credenciales y operaciones de webhooks. Desinstalar deshabilita la instalación. Validar el corte efectivo de accesos y tareas.
- **Límite actual.** Crear una ficha no genera por sí solo una integración funcional. No se encontró un ciclo completo de editor externo, carga de versión, prueba, revisión, publicación y API remota general. La API de instalación toma la versión solicitada o la de la definición. Distinguir visibilidad de autorización y validar versiones en servidor.
- **Validación inicial.** 70 pruebas y 5 subpruebas aprobadas en `backend/tests` con `test_app_scopes.py`, `test_storefront_collections.py`, `test_integration_product_references.py`, `test_integration_sync.py`, `test_company_access.py`, `test_storefront_catalog_context.py` y `test_storefront_catalog_filters.py`. La combinación de marca y proveedor se reprodujo aparte. Esta línea base no acredita el nuevo flujo.

## Modelo propuesto y reglas

1. **Empresa → catálogo → tienda.** Producto y variante pertenecen al catálogo interno de la empresa. La marca identifica el producto comercialmente. La tienda es el vendedor visible. Categoría organiza la ficha y colección organiza la navegación pública. El fabricante se trata por separado cuando el origen lo distinga. No asignar automáticamente la empresa integradora como marca.
2. **Abastecimiento.** Introducir una asociación de proveedor con producto y variante opcional. Almacenar empresa, proveedor, SKU del proveedor, coste y moneda de compra, unidad y conversión existentes, mínimo, plazo, vigencia y preferencia cuando apliquen. Si la referencia de variante existe prevalece sobre la general para esa variante. Como máximo una preferida activa por ámbito. La orden de compra conserva condiciones históricas. El coste ofertado no reemplaza el coste promedio del inventario.
3. **Identidad externa.** Conservar `IntegrationRecordLink` para productos y variantes. Extender lo necesario para homologaciones de proveedores y marcas por empresa, conexión, entidad e ID externo. Conservar el SKU interno y las referencias de cada fuente. Un SKU o nombre coincidente genera una sugerencia. Solo vincular automáticamente con identidad inequívoca o regla explícita revisada. Evitar nuevas restricciones que impidan registrar el mismo código externo en dos conexiones distintas.
4. **Conector.** Un conector describe cómo hablar con un sistema. Una instalación concede permisos en una empresa. Una conexión identifica cuenta y configuración concreta. Admitir proveedor predeterminado por conexión y, si el origen agrupa varios, una tabla de equivalencias autorizada. No mezclar contactos de proveedores de diferentes empresas. Para una fuente con un único proveedor usar su vínculo explícito como valor predeterminado y presentar discrepancias.
5. **Autoridad por dato.** Permitir por campo conservar el local, importar al crear, sincronizar, transformar u omitir. Registrar procedencia, último valor aplicado y conflicto. Un comercio puede delegar stock a una fuente, descripción a otra y mantener el precio manual. Evitar que el último proceso en terminar gane por accidente.
6. **Stock y precios.** Existencia propia, reservas y disponibilidad informada por proveedor son conceptos separados. Por defecto la disponibilidad externa es informativa, salvo una política ya configurada. Conservar comportamiento de tiendas existentes hasta migración explícita. Habilitar venta de stock externo solo con reglas de ubicación, vigencia, margen de seguridad y reserva definidas. Nunca sumar dos veces la misma existencia ni convertir una compra a proveedor en una venta de cliente.
7. **Tipos de app.** Mantener módulos nativos de Lumefy. Admitir conectores declarativos reutilizables y apps remotas de terceros. El desarrollador publica una versión con manifiesto, iconos, documentos y configuración. Su servicio remoto se aloja fuera de Lumefy. No ejecutar paquetes arbitrarios de terceros en los servidores del SaaS. La primera versión del marketplace permitirá apps gratuitas, privadas y públicas revisadas. Respetar los planes y precios actuales. Los repartos de ingresos y nuevas comisiones requieren una política comercial posterior.

## Tablero único de implementación

| ID | Entrega | Estado | Evidencia y siguiente paso |
|---|---|---|---|
| [PM01](#pm01) | Marca y proveedor separados en reglas, filtros y sincronización | Verificada local · conversión, API y tienda pública | [prueba visual, API y límites](odd-evidence/proveedores-marketplace/PM01/resultado-local.md) |
| [PM02](#pm02) | Relación de abastecimiento por producto y variante | Verificada local · API + PostgreSQL | [prueba y migración](odd-evidence/proveedores-marketplace/PM02/resultado-local.md) |
| [PM03](#pm03) | Fichas de proveedor, marca y producto conectadas | Verificada local · recorridos y permisos | [pruebas UI/API](odd-evidence/proveedores-marketplace/PM03/resultado-local.md) |
| [PM04](#pm04) | Compras y recepción con proveedor y coste correctos | Verificada local · compras conectadas, recepción parcial y devolución | [estado local](odd-evidence/proveedores-marketplace/PM04/resultado-local.md) |
| [PM05](#pm05) | Contrato común de conexión e instalación | Verificada local · contrato e instalación con dos proveedores locales | [evidencia local](odd-evidence/proveedores-marketplace/PM05/resultado-local.md) |
| [PM06](#pm06) | Asistente de conexión y mapeo para el comercio | Verificada local · asistente responsive y recuperación con API simulada | [estado local](odd-evidence/proveedores-marketplace/PM06/resultado-local.md) |
| [PM07](#pm07) | Identidad, conflictos y sincronización de catálogo | Verificada local · homologación, simulación y sincronización repetida | [evidencia local](odd-evidence/proveedores-marketplace/PM07/resultado-local.md) |
| [PM08](#pm08) | Precios, disponibilidad y publicación por empresa | Verificada local · precios vigentes, concurrencia y publicación | [evidencia local](odd-evidence/proveedores-marketplace/PM08/resultado-local.md) |
| [PM09](#pm09) | Pedidos, paquetes y seguimiento del proveedor | Verificada local · despacho y seguimiento conectados por línea | [evidencia local](odd-evidence/proveedores-marketplace/PM09/resultado-local.md) |
| [PM10](#pm10) | Tienda de apps y ciclo de instalación | Verificada local · instalación, revocación y reactivación verificadas | [evidencia local](odd-evidence/proveedores-marketplace/PM10/resultado-local.md) |
| [PM11](#pm11) | Portal del desarrollador y carga de versiones | Verificada local · portal, invitación y catálogo aislado de prueba | [evidencia local](odd-evidence/proveedores-marketplace/PM11/resultado-local.md) |
| [PM12](#pm12) | Revisión y publicación desde el admin SaaS | Verificada local · revisión, retirada y restauración verificadas | [evidencia local](odd-evidence/proveedores-marketplace/PM12/resultado-local.md) |
| [PM13](#pm13) | API para aplicaciones remotas y eventos | Verificada local · OAuth, aislamiento y eventos firmados de prueba | [evidencia local](odd-evidence/proveedores-marketplace/PM13/resultado-local.md) |
| [PM14](#pm14) | Piloto de punta a punta con dos proveedores y una app externa | Verificada local · piloto conectado con dos empresas y proveedores | [evidencia local](odd-evidence/proveedores-marketplace/PM14/resultado-local.md) |
| [PM15](#pm15) | Regresión, migración, recuperación y entrega | Verificada local · regresión, migración y restauración locales | [evidencia local](odd-evidence/proveedores-marketplace/PM15/resultado-local.md) |

## PM01

**Corregir la confusión demostrada.** Crear primero pruebas de la regla. Para nuevas colecciones ofrecer campos distintos de marca y proveedor. Una regla de proveedor exacto debe evaluar cada proveedor activo asociado, incluso si hay varios. Si no hay proveedor, una marca nunca satisface la regla. Revisar comparaciones negativas, edición y previsualización. Mantener la semántica anterior para las reglas guardadas como «Proveedor o marca (heredado)». Mostrar antes y después por colección y ofrecer conversión explícita con recuentos y diferencias. No convertir masivamente ni cambiar el catálogo publicado sin revisión. Comprobar buscador, filtros, vendedor, mapeo de fabricante y ficha pública sin exponer información de compras.

## PM02

**Migración compatible.** Crear esquema y servicios de abastecimiento según el modelo anterior con validación de pertenencia y unicidad, incluida la variante nula. Migrar `Product.supplier_id` válido una sola vez a relación preferida general, preservar identificadores y registrar huérfanos para revisión. No completar marcas o proveedores por similitud de nombre. Mantener temporalmente el campo antiguo como proyección de la preferida general para clientes previos. Probar lecturas y escrituras antiguas y nuevas, cambio concurrente de preferida, inactivación, restricciones entre empresas, migración repetible y recuperación sobre copia desechable. No borrar relaciones nuevas al ensayar una reversión.

## PM03

**Formularios relacionados.** En Producto mostrar «Marca» y sección «Proveedores y compras» con alta rápida, buscador remoto, filas por variante, preferido y procedencia manual o sincronizada. En Proveedor añadir pestañas Resumen, Productos y referencias, Compras, Saldos y Conexiones. Desde el proveedor permitir asociar un producto existente o crear uno con proveedor precargado. En Marca listar y filtrar sus productos sin datos contables. Incluir permisos por acción y enlaces de regreso con filtros. Verificar más de 100 productos, variante inactiva, proveedor sin productos y usuario de ventas sin acceso a costes.

## PM04

**Compras.** Con proveedor elegido sugerir sus referencias, buscar por nombre, SKU interno, SKU externo o código de barras. Permitir elegir fuera del catálogo con aviso y opción de asociar, sin imponer asociación automática. Mostrar coste propuesto, moneda, conversión y plazo antes de confirmar. Al cambiar proveedor señalar líneas incompatibles y no reemplazar importes sin avisar. Probar dos compras de una misma variante a proveedores diferentes, una recepción parcial y otra completa, devolución, conciliación de bodega y saldo, conservación de la marca y del precio de venta.

## PM05

**Extraer el contrato reutilizable.** Reutilizar tablas y servicios actuales. Definir por versión identidad del conector, capacidades, entidades, autenticación, rutas, paginación, límites, imágenes, eventos, mapeos y configuración. Sustituir la clave fija del formulario y la especialización del control de instalación por resolución de app y capacidades en servidor. Conservar el adaptador y rutas heredadas de ElegantHome. Inventariar fuentes `custom_rest` y enlaces existentes. Solo adoptar las que correspondan inequívocamente. Mantener credenciales, historial, vínculos, configuración, cursores y horarios. Probar una empresa sin app y otra con dos conexiones al mismo conector. Crear un segundo proveedor REST ficticio con campos y paginación distintos sin copiar la interfaz ni añadir condiciones por nombre en el núcleo.

## PM06

**Asistente compartido.** Elegir proveedor y conector → instalar o reutilizar → autenticar → probar conexión → elegir entidades y sentido → mapear → definir precios, bodega y frecuencia → simular → confirmar. Guardar borrador sin secretos en navegador. Mostrar ejemplos de origen y resultado para marca, proveedor, SKU, referencia externa, variante, fotos, precios, stock, medidas y atributos. Permitir exclusiones individuales en `props`, `specs` y otras listas clave/valor para producto y variante. Mostrar qué pasará al retirar un campo. Añadir prueba fallida recuperable sin perder el resto del formulario. Nunca exigir al comerciante escribir JSON para la configuración normal.

## PM07

**Importación y cambios.** Mostrar antes de ejecutar cuántos productos se crean, actualizan, conservan, desvinculan o quedan en conflicto. Ejecutar usando la misma versión de mapeo revisada. Al desmapear un valor retirarlo únicamente si esa conexión lo escribió y sigue sin edición local. No aplicar rutas alternativas a un campo expresamente excluido. Distinguir dato ausente en página parcial, nulo, campo omitido y baja explícita. Si un producto desaparece, informar y conservar el historial. Probar que dos sincronizaciones idénticas no duplican nada, que reintentar un lote fallido es seguro y que dos fuentes con ID externo 42 y SKU idéntico no sobrescriben productos sin homologación. Incluir un ejemplo donde se quita Color de props sin perder Medida ni atributos propios.

## PM08

**Precio, inventario y publicación.** Reutilizar `IntegrationProductPrice`, políticas por bodega y servicios de inventario. Mostrar coste de proveedor, coste promedio, precio del comercio, precio publicado, margen y vigencia con fuente visible. Diferenciar margen sobre venta y recargo sobre coste. No convertir monedas sin tasa declarada. Los productos nuevos quedan en revisión antes de publicación salvo regla explícita de esa empresa. Aplicar cambios de disponibilidad de forma consistente en colecciones, ficha, carrito y checkout. Probar dos fuentes de una misma unidad, stock local reservado, fuente desactualizada, catálogo paginado, última unidad concurrente POS/tienda, precios manuales y filtros de color y medida en la misma variante.

## PM09

**Órdenes y entrega.** Identificar para cada conexión si importa ventas externas, envía pedidos de abastecimiento o solo consulta catálogo. Conservar los contratos existentes de ElegantHome y distinguir pedido a proveedor, venta y orden de compra. Empezar con envío manual en entorno de prueba. La automatización requiere política configurada por empresa, evento disparador y correspondencia de SKU. Separar por proveedor cuando una venta tenga líneas de varias fuentes. Mantener referencias, intentos y estados por línea y paquete. Los pedidos sin vínculo permanecen pendientes. Comprobar reintentos, respuesta tardía, eventos repetidos o fuera de orden, cancelaciones, entrega parcial y reembolso sin duplicar cobro, venta, reserva ni movimiento. El cliente recibe el seguimiento autorizado del comercio. Compartir el contrato de estados de SF11 y SF12, sin sustituir los cambios en curso.

## PM10

**Apps para el comercio.** Ofrecer Explorar, Instaladas y Conexiones. Ficha con editor identificado como Lumefy o tercero, finalidad, compatibilidad, permisos explicados, precio, soporte, privacidad y versión. Reemplazar el progreso simulado por respuestas reales. Separar «Instalada», «Falta configurar», «Operativa», «Requiere atención», «En pausa» y «Desinstalada». Validar plan, empresa, versión autorizada, visibilidad, permiso de gestión y consentimiento en servidor. Impedir instalaciones duplicadas y controlar reactivaciones. Una actualización que amplía permisos requiere aceptación previa. Al desinstalar, mostrar impacto, impedir nuevos accesos, invalidar credenciales activas, cancelar tareas pendientes con trazabilidad y preservar datos de negocio. Revisar API, webhooks, programador, cola y ejecución al consumir cada tarea. Reinstalar sin duplicar ni reactivar automatizaciones inadvertidamente. Regresión de las siete apps nativas, incluida instalación de Ecommerce y creación de una sola tienda activa.

## PM11

**Portal y subida de versiones.** Separar al desarrollador del administrador de empresa y del superusuario. Permitir crear editor y colaboradores con permisos mínimos, registrar app, guardar borrador, previsualizar ficha, subir manifiesto versionado, icono y capturas, indicar URLs de soporte, privacidad, configuración y eventos. Validar formatos, tamaño, identidad, versión y permisos con mensajes por campo. Proporcionar plantilla descargable, ejemplo funcional, documentación de API y empresa de prueba aislada. Permitir instalación privada solo por invitación y autorización del comercio. Enviar una versión a revisión y consultar estado y comentarios. Una versión enviada es inmutable. Crear una nueva para cambios. El desarrollador no obtiene acceso al resto de empresas ni puede aprobar su propia publicación.

## PM12

**Gobierno del marketplace.** Ampliar el catálogo de administración actual. Cola por editor, app y versión con diferencias respecto a la anterior, permisos, evidencias de prueba, URLs, soporte y cambios de precio. Flujo borrador → pruebas → enviada → en revisión → cambios solicitados o aprobada → publicada → suspendida o retirada. Distinguir aprobación de publicación. Guardar actor, fecha, motivo y versión. Separar del listado público las privadas, borradores y versiones no autorizadas. La suspensión debe cortar el acceso operativo y preservar el historial. Probar rechazo, corrección, publicación, actualización compatible, permiso nuevo no aceptado, retirada y vuelta a una versión aprobada compatible. Una ficha de administración incompleta no debe anunciar una integración operativa.

## PM13

**API para terceros y eventos.** Implementar contrato versionado y documentado para una app remota de prueba. Empezar con lectura de catálogo y un evento de cambio de producto. Dar permisos de escritura únicamente a flujos definidos y probados. Usar mecanismos de autorización estándar con bibliotecas mantenidas, consentimiento por empresa y credenciales vinculadas a la instalación. Validar empresa, versión y permisos por operación. Cubrir rotación, expiración, revocación, límites, paginación, trazabilidad, idempotencia y reintentos de webhooks. Reutilizar el módulo de entregas actual. Evitar secretos en logs, navegador y respuestas posteriores. Las URLs externas deberán pasar por la política de conexiones salientes del proyecto. Probar lectura permitida, operación denegada por permiso, otra empresa denegada, instalación suspendida y entrega repetida con efecto único. Documentar ejemplo de configuración, prueba local y actualización para que un tercero pueda integrar sin modificar Lumefy.

## PM14

**Demostración completa con datos ficticios.** Ejecutar en local, con Angular, Next, API, PostgreSQL temporal y servicios de proveedor simulados. Probar a 360, 768 y 1440 px. Repetir los pasos clave con teclado y zoom al 200 %. No confundir dobles de proveedor con aceptación externa.

| Caso | Acción | Resultado obligatorio |
|---|---|---|
| A · Comercio Hogar | Crear tienda, marca Casa Azul, producto Sábana con variantes 160 y 190 y proveedor Distribuidora Norte | Marca filtrable, vendedor Hogar, proveedor privado. La regla exacta de proveedor encuentra ambas variantes sin duplicar la publicación |
| A · Segundo proveedor | Instalar conector de ensayo desde Apps y vincular Distribuidora Sur a 160 con SKU externo diferente | Un producto, dos variantes, dos ofertas para 160. 190 permanece con Norte. Las compras usan la referencia del proveedor elegido |
| A · ElegantHome | Migrar una conexión sintética heredada y ejecutar dos veces catálogo, inventario y exclusión de color | Se conservan histórico, medidas, enlaces y cambios manuales. Una ejecución idéntica no duplica registros |
| B · Otro comercio | Instalar la misma app con la misma referencia externa, otros costes, bodega y credenciales | Empresa A no cambia. Nada de B aparece en las consultas, informes, tienda o eventos de A |
| A · Pedido | Comprar dos variantes en la tienda, reservar, asignar, despachar y consultar la entrega | Venta única, paquetes correctos, conciliación de stock. El comprador no accede a costes internos |
| Editor independiente | Subir versión, probar en privado, recibir observación, reenviar y obtener publicación del SaaS | Otra empresa la descubre e instala con consentimiento. La app recibe solo su evento autorizado |
| A · Desinstalación | Desinstalar con una tarea pendiente y comprobar B | A pierde acceso operativo y conserva histórico. B sigue operativa. La tarea antigua no sincroniza al reactivar |

## PM15

**Cierre técnico y de producto.** Comprobar migración desde datos previos y restauración de una copia. Ejecutar lint, build, pruebas backend sobre PostgreSQL, suites Angular y de tienda afectadas, rutas directas, API y recorridos del piloto. Verificar ausencia de cambios involuntarios en precios, publicación, existencias, conexiones y pedidos históricos. Revisar costes de consultas en catálogo grande, concurrencia, tiempos de sincronización, límites y registros operativos. Presentar guía breve de comerciante, administrador y desarrollador y procedimiento de recuperación. Registrar por separado pruebas de proveedores reales pendientes en [ODD-13](odd-13-qa-staging-runbook.md).

## Reglas de ejecución y cierre por fila

- **Una sola prioridad.** En esta fase manda la tabla PM. El tablero SF conserva su progreso. No reabrir trabajo cerrado ni eliminar cambios en curso. Si otro proceso edita un archivo, volver a leerlo antes de intervenir. Trabajar en tareas independientes para evitar sobrescribirlo. El plan original de apps aporta contratos y contexto histórico.
- **Avance continuo.** Primera fila abierta → prueba de caracterización o reproducción → implementación mínima completa de datos, API e interfaz según corresponda → pruebas dirigidas → evidencia → siguiente fila. Registrar «En curso», «Verificada local», «Parcial» o «Bloqueada» con motivo. Si algo ya funciona, demostrarlo y no reconstruirlo. Si se necesita una decisión externa, conservar la opción existente y avanzar en lo independiente.
- **Evidencia.** En cada fila enlazar pruebas, resultado, archivos y capturas en `docs/odd-evidence/proveedores-marketplace/PMxx/`. Mantener el tablero legible con enlaces breves. Para UI comprobar escritorio, móvil, carga, vacío, error, recuperación y permisos. Para backend aportar prueba automatizada reproducible. Ejecutar regresiones completas por bloque PM01–04, PM05–09, PM10–13 y cierre PM14–15. No esperar confirmación entre filas.
- **Límites.** Usar datos y servicios ficticios. No cambiar configuración real de Varyago, sincronizar proveedores reales, enviar órdenes a terceros, cobrar, publicar apps reales ni operar en producción. Sin commit, push o despliegue. No asumir decisiones sobre reparto de ingresos, dropshipping, precios, reembolsos o límites de planes. Dejar funciones nuevas que puedan afectar operaciones reales desactivadas hasta configuración explícita por comercio.
- **Referencia de producto.** Inspirarse en la separación entre [distribución privada y pública](https://shopify.dev/docs/apps/launch/distribution) y [revisión del catálogo](https://shopify.dev/docs/apps/launch/app-store-review). El contrato de Lumefy y la interfaz siguen siendo propios.

## Goal listo para copiar

> /goal Lee las secciones 1 y 2 de docs/LUMEFY-ODD.md y ejecuta docs/auditoria-proveedores-integraciones-marketplace-sf.md. Empieza por A01 y continúa por orden hasta A15, incluidos SF07, SF04, SF01 y SF13. Reproduce, implementa y verifica cada fila en móvil y escritorio. Actualiza la evidencia y avanza sin esperar confirmación. Preserva cambios locales, permisos, aislamiento y datos históricos. Usa PostgreSQL desechable y servicios simulados. Si algo se bloquea, sigue con lo independiente y vuelve al bloqueo al final. Sin producción, envíos reales, commit, push ni despliegue.
