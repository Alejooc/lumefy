# Auditoría independiente de Lumefy · Comercio y administración SaaS

[Volver al objetivo ODD](LUMEFY-ODD.md) · Base del panel `b8e3751`. La revisión posterior `a6863dd` solo cambió archivos de storefront. Esta entrega documenta hallazgos y deja la implementación a Luna.

## Tablero activo

Una fila a la vez, de arriba abajo. Sustituye «Pendiente» por «En curso», «Bloqueada» o «Verificada» y completa la última columna con cambios, pruebas y enlaces. P0 afecta la confianza en los datos o la validación. P1 afecta tareas frecuentes. P2 mejora claridad y consistencia. Las prioridades orientan el orden y todas las filas forman parte del objetivo.

| Orden | Tarea | Estado | Resultado y evidencia nueva |
|---|---|---|---|
| 1 | P0 · Control de pruebas | Verificada | `verify_integrated_panel.ps1` modo completo con PostgreSQL temporal y Chrome: recorrido M01–M14/roles/aislamiento PASS. Corregida expectativa de acceso POS: verifica el texto «acceder a caja» y que el código técnico no se exponga. Spec de foco de bodegas usa `vi.waitFor`, 2/2 PASS. La guardia de capturas rechaza ruta/selector equivocados y tiene autoprueba negativa. Capturas nuevas de ficha CRM 360/768/1440 en [`control-pruebas/cliente-detalle`](odd-evidence/revision-implementada/m12-cierre/cliente-detalle). |
| 2 | P0 · M12 Informes y conciliación con M04 | Verificada | `/reports/inventory-value` usa `Inventory.quantity × average_cost`, igual que `/inventory/valuation`. PostgreSQL temporal comprobó 10 × 20 = 200 aunque el producto tenga coste 10/precio 40, suma una segunda bodega con coste cero (13 unidades, mismo total 200) y no expone inventario de otra empresa/sucursal. El flujo completo `verify_integrated_panel.ps1` volvió a pasar M12 (ventas/finanzas/productos/categoría/rotación/valor/CSV y comparación entre APIs). Angular 4/4 incluyó respuesta obsoleta tras cambiar filtro; `npm run lint`, `npm run build` PASS. Chrome midió Informes a 360/768/1440 sin overflow; se inspeccionó el antes/después a 360 y 1440. En móvil los filtros quedan plegados con resumen de periodo/sucursal; rotación muestra fichas de stock/ventas/rotación y exportar no se superpone. Capturas: [antes 360](odd-evidence/revision-b8e3751/M12-360.png), [después 360](odd-evidence/revision-implementada/m12-final/inventario-rotacion-360.png), [después 768](odd-evidence/revision-implementada/m12-final/inventario-rotacion-768.png), [después 1440](odd-evidence/revision-implementada/m12-final/inventario-rotacion-1440.png). |
| 3 | P1 · M01 Ventas | Verificada | Búsqueda por cliente/referencia en API y Angular; filtros plegables con contador, exportación agrupada y tarjetas móviles con datos/acciones; título duplicado retirado. Cotización aclara reserva, moneda unificada. Specs de lista/formulario 21/21. Integración `verify_integrated_panel.ps1` completa PASS (PostgreSQL temporal, Chrome, permisos, aislamiento y sin overflow en 360/768/1440); modo de incorporación (`LUMEFY_CAPTURE_ONBOARDING=1`) PASS VTA: alta rápida cliente+variante, guardado, edición/reapertura, PDF válido y conversión/reserva. Comparación visual inspeccionada: [lista antes 360](odd-evidence/revision-b8e3751/M01-360.png) / [después 360](odd-evidence/revision-implementada/m01-final/listado-cotizacion/pedidos-cliente-360.png), [antes 1440](odd-evidence/revision-b8e3751/M01-1440.png) / [después 1440](odd-evidence/revision-implementada/m01-final/listado-cotizacion/pedidos-cliente-1440.png), formulario [antes](odd-evidence/E1/ventas/v2-cotizacion-editada-360-viewport.png) / [después](odd-evidence/revision-implementada/m01-final/v2-cotizacion-editada-360-viewport.png). Captura 768 también guardada. |
| 4 | P1 · Inicio de comercio | Verificada | Incidencias de stock/cartera y pedidos por atender ahora aparecen debajo del resumen y antes de filtros/configuración; el panel de activación de comercio nuevo conserva su primer paso y la guía. El aviso de pedido abre `/sales?pending=1`; la lista llama API con `actionable_only=true` y (si procede) `branch_id`, excluye borrador/cotización/cancelada/completada y permite limpiar el filtro. POS sigue siendo CTA independiente y conserva su permiso. Pruebas dashboard/ventas 18/18, lint PASS, build PASS. Chrome/PostgreSQL temporal: consulta de pendiente confirmada en sucursal correcta, sucursal ajena vacía, recorrido aviso→lista/banner→regreso y acceso POS; integración completa PASS y medidas a 360/768/1440. Capturas inspeccionadas: [antes 360](odd-evidence/revision-b8e3751/inicio-360.png) / [después 360](odd-evidence/revision-implementada/m01-final/comercio-activo-360.png), [antes 1440](odd-evidence/revision-b8e3751/inicio-1440.png) / [después 1440](odd-evidence/revision-implementada/m01-final/comercio-activo-1440-viewport.png), [después 768](odd-evidence/revision-implementada/m01-final/comercio-activo-768.png). |
| 5 | P1 · M14 Administración SaaS | Verificada | Cartera SaaS a ancho completo; revisión y datos del cobro preceden al registro manual, que queda plegado hasta solicitarlo. Estados de suscripción/cobro traducidos; columnas distinguen plan vigente y del cobro. Chrome+PostgreSQL sintético recorrió resumen→pendientes→dos empresas→historial→aprobación→regreso; importes USD/EUR, comprobante presente/ausente, referencia obligatoria para aprobar sin comprobante, filtros y renovación idempotente. Angular dirigido 7/7; integración completa con `LUMEFY_CAPTURE_SAAS=1` PASS. Capturas inspeccionadas: [antes 360](odd-evidence/revision-b8e3751/M14-360.png) / [después 360](odd-evidence/revision-implementada/m14/cartera-pendiente-360.png), [antes 1440](odd-evidence/revision-b8e3751/M14-1440.png) / [después 1440](odd-evidence/revision-implementada/m14/cartera-pendiente-1440.png), [después 768](odd-evidence/revision-implementada/m14/cartera-pendiente-768.png). |
| 6 | P1 · M07 Facturación y cartera | Verificada | Búsqueda de venta confirmada o compra recibida por documento, cliente/proveedor, sucursal o fecha; selección legible con fecha local, estado e importe; bloqueo visible de origen ya facturado. Corregido el harness: el bloque de integración estaba bajo `if (!captureDir)` y las corridas con capturas de dashboard lo omitían; ahora el filtro responsive permite guardar solo evidencia M07 sin tocar las carpetas históricas. Chrome + API + PostgreSQL temporal: venta confirmada facturada previamente deshabilitada, segunda venta seleccionable y factura creada desde UI; misma secuencia para compra recibida; API confirmó persistencia única. Roles de ventas/inventario y aislamiento tenant se verificaron en la regresión. Angular dirigido 11/11, lint y build PASS; smoke integrado completo exit code 0. Evidencia inspeccionada 360/768/1440: [venta móvil](odd-evidence/revision-implementada/m07/venta-origen-seleccionada-360.png), [venta escritorio](odd-evidence/revision-implementada/m07/venta-origen-seleccionada-1440.png), [compra móvil](odd-evidence/revision-implementada/m07/compra-origen-seleccionada-360.png), [compra escritorio](odd-evidence/revision-implementada/m07/compra-origen-seleccionada-1440.png). Antes: [360](odd-evidence/revision-b8e3751/M07-360.png) / [1440](odd-evidence/revision-b8e3751/M07-1440.png). |
| 7 | P1 · M08 Devoluciones | Verificada | Ventas recientes elegibles por comprobante/cliente/fecha, cantidades disponibles y subtotal/total de reembolso explícitos, motivo obligatorio y reintento seguro. Angular 8/8; backend dirigido 7 passed/2 skipped (las pruebas PostgreSQL aisladas requieren DB, recorrido integrado sí usó PostgreSQL temporal). Chrome+API verificó dos devoluciones parciales de una misma línea, exceso 400, replay idempotente, stock restituido una vez, cancelación sin POST y doble clic con un POST. Exit code 0, permisos/tenant y layouts 360/768/1440 PASS. Capturas nuevas inspeccionadas: [búsqueda móvil](odd-evidence/revision-implementada/m08/venta-origen-lista-360.png), [formulario preparado móvil](odd-evidence/revision-implementada/m08/devolucion-preparada-360.png), [formulario preparado escritorio](odd-evidence/revision-implementada/m08/devolucion-preparada-1440.png); antes [360](odd-evidence/revision-b8e3751/M08-360.png) / [1440](odd-evidence/revision-b8e3751/M08-1440.png). |
| 8 | P1 · M03 Productos | Verificada | Búsqueda/paginación API con 101 productos y búsqueda exacta del SKU 101, sin pérdida. Chrome+API+PostgreSQL temporal recorrió variantes, precio/stock, publicación, edición y reapertura, archivo/restauración y permisos; el smoke completo finalizó sin errores y midió productos/formulario a 360/768/1440 sin overflow. Angular dirigido producto lista/formulario 8/8. Capturas inspeccionadas: [catálogo móvil](odd-evidence/revision-implementada/m03/catalogo-seleccionado-360.png), [variantes móvil](odd-evidence/revision-implementada/m03/formulario-variantes-360.png), [catálogo escritorio](odd-evidence/revision-implementada/m03/catalogo-seleccionado-1440.png), [variantes escritorio](odd-evidence/revision-implementada/m03/formulario-variantes-1440.png); tablet también guardada. Antes: [360](odd-evidence/revision-b8e3751/M03-360.png) / [1440](odd-evidence/revision-b8e3751/M03-1440.png). |
| 9 | P1 · M11 Ecommerce e integraciones | Verificada | Se corrigió el error duplicado de preview: el editor conserva el borrador y muestra un aviso inline único, sin SweetAlert global; sin `PLATFORM_STOREFRONT_DOMAIN` la API reproduce 422. En prueba local se configuró el host sintético `localhost:3100`; Chrome cargó en el iframe el documento Next con HTTP 200 y se inspeccionaron 360/768/1440 con imágenes disponibles. El harness ahora deja pasar únicamente `*.localhost:3100`, espera a que el panel móvil monte el iframe y carga `public`/`.next/static` igual que el Dockerfile; antes esos controles daban falsos fallos. Resumen diferencia tienda habilitada de lista para visitas/cobros; editor móvil alterna estructura/canvas en ancho completo. 6 plantillas, catálogo y pagos navegados/medidos 360/768/1440 sin overflow. Angular Ecommerce 33/33; lint/build PASS. Integración completa Chrome/API/PostgreSQL desechable PASS; `storefront_nextmerce`: npm ci/audit 0 vulnerabilidades, lint/build PASS; `parse5@8.1.1` y override `postcss-selector-parser@6.1.6`. Evidencia comparada/revisada en [`m11`](odd-evidence/revision-implementada/m11), en especial [preview antes](odd-evidence/revision-implementada/m11/preview-sin-dominio-1440.png) y [preview vivo después](odd-evidence/revision-implementada/m11/preview-vivo-1440.png). |
| 10 | P1 · M05 Compras y proveedores | Verificada | Formulario mobile-first: proveedor/destino/lista quedan arriba; fechas, pago, referencia y notas se agrupan; líneas se presentan como fichas móviles con SKU largo, cantidad, costo, descuento total de línea y subtotal. El buscador del proveedor consulta API por nombre/correo/ID fiscal con paginación. API conserva `price_list_id` predeterminado, valida lista PURCHASE activa del tenant y rechaza lista ajena; respuestas lentas de lista de costos ya no pisan selección vigente, al limpiar cambia a costo manual. Chrome + API + PostgreSQL temporal: seleccionó proveedor UI, aplicó lista, buscó dos SKU largos, guardó costos netos 38 y 53,333… con descuento 4/5, recibió parcialmente y completó; inventario cerró con cantidades 2/3 y costo promedio conciliado. Angular compra dirigido 4/4, lint/build PASS, integración global Chrome/API/PostgreSQL exit code 0; medidas 360/768/1440 y captura 360 confirmaron fichas sin barra lateral horizontal. Evidencia comparada: [antes 360](odd-evidence/revision-b8e3751/M05-360.png) / [después 360](odd-evidence/revision-implementada/m05/formulario-compra-360.png), [después con dos líneas móvil](odd-evidence/revision-implementada/m05/orden-compra-lineas-360.png), [antes 1440](odd-evidence/revision-b8e3751/M05-1440.png) / [después 1440](odd-evidence/revision-implementada/m05/orden-compra-lineas-1440.png). |
| 11 | P1 · M02 Clientes y CRM | Verificada | Búsqueda/página se reflejan en URL y regresan intactas tras abrir ficha/editar; guardado conserva teléfono/lista de precio. Lista: tarjetas a 360/768, tabla en 1440, estado traducido, contacto con correo copiable, exportación agrupada en móvil y acciones con nombres accesibles. Se agregó permiso `view_clients`: consulta lista/ficha/saldo/actividad permitida, mientras crear/editar/eliminar/registrar interacción/exportar siguen detrás de `manage_clients`; guardia Angular bloquea rutas de escritura. Usuario sintético de solo lectura: API GET lista/ficha/estado/timeline 200; PUT y POST actividad 403; UI oculta escritura/exportación y niega edición directa. Backend 11 passed + 5 subtests; Angular clientes 14/14. Regresión completa PostgreSQL temporal + Chrome PASS, permisos/aislamiento y medidas sin overflow a 360/768/1440. Capturas inspeccionadas: [antes 360](odd-evidence/revision-b8e3751/M02-360.png) / [después 360](odd-evidence/revision-implementada/m02/lista-clientes-filtrada-360.png), [antes 1440](odd-evidence/revision-b8e3751/M02-1440.png) / [después 1440](odd-evidence/revision-implementada/m02/lista-clientes-filtrada-1440.png), [después tablet 768](odd-evidence/revision-implementada/m02/lista-clientes-filtrada-768.png), fichas 360/768/1440 [`aquí`](odd-evidence/revision-implementada/m02). |
| 12 | P1 · M10 Fabricación | Verificada | Se aclararon rendimiento de receta, consumo por lote, cantidad a producir, SKU y bodega. El preview se consulta antes de reservar y distingue requerido/disponible/faltante; muestra tarjetas completas a 360/768 y tabla a 1440. El selector y cantidad se apilan en móvil y Quitar tiene nombre accesible. Chrome/PostgreSQL sintético recorrió dos componentes de nombres iguales y SKU distintos: faltante 12/10, confirmar con falta no reservó stock y mantuvo borrador; al disponer stock reservó 4+6, produjo 2, consumió 4+6, calculó coste promedio ponderado 19,4 con inventario previo 3 a coste 15 y terminó con reservas cero. Segunda orden confirmada y cancelada: estado terminal CANCELLED y reservas de ambos insumos en cero. Se corrigió el arnés para esperar el estado API de la orden objetivo, no texto de una cancelación previa. Regresión integrada Chrome/API/PostgreSQL temporal PASS, permisos/tenant y layouts 360/768/1440 PASS. Angular dirigido 5/5, lint PASS. Capturas revisadas: [preview móvil 360](odd-evidence/revision-implementada/m10/fabricacion-preview-360.png), [tablet 768](odd-evidence/revision-implementada/m10/fabricacion-preview-768.png), [escritorio 1440](odd-evidence/revision-implementada/m10/fabricacion-preview-1440.png); historial de órdenes/cancelación en [`m10`](odd-evidence/revision-implementada/m10). |
| 13 | P1 · M09 Logística | Verificada | Chrome + API + PostgreSQL temporal recorrieron pedido real de dos líneas, bloqueo de cierre con 0/2 y 1/2, preparación completa, dos paquetes, rechazo de reintentos por exceso, despacho, entrega y conciliación de inventario. La compra/venta se hizo como vendedor; el propietario recuperó existencias y actualizó el pedido. Picking y empaque muestran progreso junto a acciones y bloquean cierre parcial; servicio excluido de unidades físicas. Español unificado: Preparación, Empaque y Crear paquete. Specs picking/packing 12/12, lint/build PASS; suite integrada completa PASS incluyendo M09, M01/VTA, M02, M03–M14 y roles/tenant. Chrome a 360/768/1440; modal móvil inspeccionado con producto, SKU, pendientes y cantidades visibles en tarjetas. Capturas comparables antes/después: [picking incompleto móvil](odd-evidence/revision-implementada/m09/picking-incompleto-360.png), [picking listo escritorio](odd-evidence/revision-implementada/m09/picking-listo-1440.png), [empaque pendiente móvil](odd-evidence/revision-implementada/m09/empaque-pendiente-360.png), [modal móvil](odd-evidence/revision-implementada/m09/empaque-modal-movil-360.png); tablet y demás resoluciones en [`m09`](odd-evidence/revision-implementada/m09). |
| 14 | P2 · M04 Existencias y bodegas | Verificada | Se corrigió la etiqueta móvil a singular/plural («1 unidad disponible») y se agrupó variante/SKU bajo Producto en escritorio, liberando ancho para comparar Disponible, físico y reservado. El valor visible conserva coste promedio ponderado × cantidad y explicita alcance total/sucursal/bodega. Angular: 9 specs, 21 pruebas PASS; lint/build PASS (advertencias Sass y presupuesto SCSS ajenas al módulo). Chrome + PostgreSQL temporal contrastaron cantidad física/reservada/disponible, valor, saldo tras traslado/recepción parcial-final y conteo/ajuste ADJ en la bodega elegida; el panel de M12/valoración filtrada también pasó su comparación API y la prueba de respuestas fuera de orden. El foco de edición de bodega se prueba con espera del control esperado; integrado verificó apertura/cierre. Capturas revisadas tras el cambio a 360/768/1440: [inventario móvil](odd-evidence/revision-implementada/m04/inventario-360.png), [inventario escritorio](odd-evidence/revision-implementada/m04/inventario-1440.png), conteos [lista](odd-evidence/revision-implementada/m04/conteos-lista-360.png) y [detalle](odd-evidence/revision-implementada/m04/conteo-detalle-360.png); tablet y escritorio en [`m04`](odd-evidence/revision-implementada/m04). Smoke integrado completo PostgreSQL/Chrome PASS. |
| 15 | P2 · M06 Punto de venta | Verificada | Los productos con variantes presentan cada opción como artículo vendible con nombre/SKU/precio/existencias, escaneo exacto por SKU repetible y líneas independientes; al cambiar cliente se anuncia recarga y se impide vender con precio/inventario obsoleto. La acción de quitar tiene nombre individual y 44×44 px; vaciar carrito se distingue. Total/Cobrar quedan en el pie mientras el carrito se desplaza, comprobado a 360×640; el vendedor seleccionó cliente, escaneó dos variantes similares, incrementó cantidad, quitó/reagregó una línea, cobró y vio/imprimió (window.print simulado) el comprobante. Backend falló inicialmente al seleccionar cliente por un `import Client` local que ocultaba el import global; quitado el import redundante y verificado el checkout con cliente. Suite backend `test_pos_idempotency.py` 11/11, Angular POS 6/6, lint/build PASS (advertencias Sass/presupuesto existentes). Chrome + API + PostgreSQL temporal recorrieron inventario por variante, cobro y replay idempotente, apertura/cierre conciliado y perfil `create_sales + pos_access + view_clients` sin acceso a la lista de ventas; perfil inventario recibió 403. Capturas revisadas [carrito móvil](odd-evidence/revision-implementada/m06/carrito-caja-abierta-360.png), [carrito escritorio](odd-evidence/revision-implementada/m06/carrito-caja-abierta-1440.png), comprobante [móvil](odd-evidence/revision-implementada/m06/comprobante-pos-360.png) y tablet/escritorio en [`m06`](odd-evidence/revision-implementada/m06). |
| 16 | P2 · M13 Configuración y permisos | Verificada | CRUD de usuarios/roles desde Chrome con datos sintéticos; permisos acumulados comprobados en API y UI, edición de usuario sin sobrescribir contraseña y aislamiento tenant. Perfil guarda/recarga correo, identificación fiscal y zona horaria con fecha protegida de desplazamiento UTC; error reproducible muestra recuperación inline. Angular dirigido 6 specs/8 tests PASS, lint/build PASS e integración Chrome+API+PostgreSQL temporal PASS. Capturas 360/768/1440 revisadas en `odd-evidence/revision-implementada/m13/`, incluyendo [`perfil-error-y-guardar-360.png`](odd-evidence/revision-implementada/m13/perfil-error-y-guardar-360.png) y [`perfil-empresa-movil-corto-360.png`](odd-evidence/revision-implementada/m13/perfil-empresa-movil-corto-360.png). |
| 17 | Cierre · Regresión de ambos paneles | Verificada | Regresión completa: backend sobre PostgreSQL temporal, 581 passed/26 subtests; Angular 294/294, lint/build PASS; storefront `npm ci`, lint/build y `npm audit --omit=dev --audit-level=moderate` PASS (0 vulnerabilidades). Instalación limpia Angular también PASS; `npm ci` muestra 38 vulnerabilidades en el árbol que incluye desarrollo, pero su auditoría de producción `--omit=dev` PASS (0); `npm ci` no falla. Cadena Alembic limpia upgrade→head/current→downgrade -1→upgrade→current PASS. `verify_integrated_panel.ps1` con Chrome, API y PostgreSQL desechable PASS: permisos/tenant, M02/M03, venta/stock/logística, VTA cotización→edición→PDF→conversión/reserva, onboarding, SaaS y Inicio; responsive comercio y SaaS 360/768/1440. Capturas M13 revisadas, incluidas [perfil móvil](odd-evidence/revision-implementada/m13/perfil-empresa-movil-corto-360.png) y [error recuperable](odd-evidence/revision-implementada/m13/perfil-error-y-guardar-360.png); capturas integradas en [`final/inicio`](odd-evidence/revision-implementada/final/inicio/). Una falla inicial del test combinado correspondía a expectativa antigua de precio manual frente a lista de precios del cliente; corregida expectativa para afirmar la lista como fuente, además de ajustar datos esperados al POS por precio vigente, inventario de costo cero y pedido COD accionable. Repetido el test aislado y suite completa PASS. El storefront queda fijado en `parse5@8.1.1`; `npm ci` limpio y auditoría de producción dieron 0 vulnerabilidades. |

## Alcance y lectura de la evidencia

Chrome local con Angular compilado, API real, PostgreSQL temporal y empresas ficticias. Inspección de pantallas a 360 y 1440 px. Los enlaces de cada módulo muestran el estado inicial. Las capturas de esta revisión se guardan en `odd-evidence/revision-b8e3751`. Las referencias complementarias de E1 y E4 se identifican como anteriores. Las variantes de inicio y SaaS incluyen pruebas a 768 px. Falta verificar los cambios futuros en dispositivos físicos, con teclado, zoom y datos representativos. La previsualización pública de la tienda quedó limitada por el subdominio de prueba.

Las medidas indican **ancho disponible / ancho del contenido**, en píxeles CSS. Un desplazamiento interno puede ser válido. Es un problema cuando oculta la información o la acción necesarias para terminar la tarea. Se excluyen encabezados ocultos para lectores de pantalla. Los apartados «Comprobar» son hipótesis o pruebas de aceptación, no fallos de negocio demostrados.

Actualización 2026-12-23: las 17 filas quedan verificadas. Backend PostgreSQL 581/581 + 26 subtests; Angular 294/294, lint/build; storefront lint/build y auditoría de producción; migraciones limpias; smoke final Chrome/API/PostgreSQL y recorridos de comercio, cotización, logística, roles, SaaS e Inicio. Capturas M13 y regresión final conservadas en `odd-evidence/revision-implementada/`. Sin datos reales, commit, push ni despliegue.

## Control de pruebas

- En `scripts/verify-integrated-panel.mjs:2500` el recorrido general se detuvo en `/access-denied`. El rol de inventario ve «acceder a caja» tal como define `core/access-denied.component.ts`. El verificador exige leer `pos_access` en el cuerpo. Conservar la comprobación del parámetro técnico, validar el mensaje humano y el rechazo de la operación. Nunca exponer el código al usuario para pasar la prueba.
- «Panel de inicio y activación» registró `/products` y «Ficha de cliente CRM» registró `/clients` con la confirmación superpuesta. Hay otra captura válida del detalle. Separar las acciones de toma de evidencia. Esperar URL, título, entidad y fin del diálogo. Rechazar una captura de otra ruta y emitir el diagnóstico. Medir también controles internos y visibilidad de acciones. Probar que el verificador falla deliberadamente si se le proporciona una ruta equivocada.
- En la validación previa Angular pasó de 271/272 a 272/272 al repetir. Revisar `inventory-warehouses.component.spec.ts` líneas 27 y 46. Sustituir las esperas fijas de 50 ms por una señal de renderizado o espera del foco esperado. Repetir la prueba con carga y dos ejecuciones de la suite. No ocultar fallos mediante reintentos.
- Ejecutar el verificador versionado en modos general, SaaS y activación con compilación fresca. Registrar por separado qué pasó en cada modo y distinguirlo del ensayo temporal de esta auditoría.

**Resultado de esta auditoría.** SaaS y activación completaron sus recorridos. El general terminó al cambiar únicamente el texto esperado de caja en la copia temporal instrumentada. Confirmó el 403 de API, la denegación por URL, el cobro sin duplicados, el cierre y la devolución con reembolso repetido sin cambios. El verificador del repositorio conserva la expectativa fallida. No marcar esta fila como verificada hasta corregirla allí.

## M12 · Informes

[M12 · 360 px](odd-evidence/revision-b8e3751/M12-360.png) · [M12 · 1440 px](odd-evidence/revision-b8e3751/M12-1440.png)


**Móvil.** Rotación ocupa 390 px en 252 y Resumen 272 en 252. Los filtros desplazan el resultado y el calendario aparece aislado. Mostrar periodo y sucursal resumidos, filtros desplegables y por producto existencias, ventas y rotación visibles juntos.

**Escritorio.** El indicador «Valor en inventario» muestra $0 y 7 unidades. En M04 se ven $110, con otro filtro y momento. Las capturas por sí solas no demuestran una pérdida. En `backend/app/api/v1/endpoints/reports.py`, `get_inventory_value` multiplica por coste de producto y usa el precio como alternativa. En `inventory.py` la valoración usa el coste promedio por existencia. Aclarar también que el valor actual y las ventas del periodo tienen cortes distintos.

**Comprobar primero.** Crear 3 unidades con coste promedio 20, coste de ficha 10 y precio 40. Consultar simultáneamente ambas vistas para la misma empresa y sucursal, sin movimientos. Si ambas representan valoración de existencias, deben coincidir en 60 y reutilizar la misma definición en API, UI y exportación aplicable. Si son magnitudes distintas, explicitar nombres y fórmulas y documentar la decisión antes de cambiar contabilidad. Cubrir nulo, coste cero, varias bodegas, dos empresas y filtros que responden fuera de orden.

## M01 · Ventas, pedidos y cotizaciones

[M01 · 360 px](odd-evidence/revision-b8e3751/M01-360.png) · [M01 · 1440 px](odd-evidence/revision-b8e3751/M01-1440.png)


**Móvil.** La lista ocupa 716 px en 260. Tras cuatro filtros y exportaciones quedan visibles ID y cliente, con estado, total y acciones a la derecha. Priorizar buscar por referencia o cliente y crear venta. Agrupar filtros con contador, mover exportar al menú y usar fichas con fecha, total, pago, despacho y apertura directa.

**Escritorio.** Hay dos títulos para la misma lista. En [cotización anterior](odd-evidence/E1/ventas/v2-cotizacion-editada-1440-viewport.png) conviven USD pegado al importe y $ en el subtotal. Unificar moneda, acercar total y acción a las líneas, plegar notas opcionales. Mantener nombre de variante y SKU legibles en [móvil](odd-evidence/E1/ventas/v2-cotizacion-editada-360-viewport.png).

**Comprobar.** En [orden anterior](odd-evidence/E1/ventas/orden-cliente-360-viewport.png) hay cantidad 1 y disponible 0. Explicar cuándo se guarda sin reservar y cuándo se valida disponibilidad. Conservar borradores permitidos. Probar selección y escaneo del mismo SKU con lista de cliente, cambio de sucursal, alta rápida sin perder líneas y retorno del detalle con filtros intactos. Verificar precio efectivo, stock, descuentos y documento final.

## Inicio del comercio

[inicio · 360 px](odd-evidence/revision-b8e3751/inicio-360.png) · [inicio · 1440 px](odd-evidence/revision-b8e3751/inicio-1440.png)


**Móvil.** Los filtros y la configuración de una empresa ya operativa ocupan casi todo el primer pantallazo. El historial de pedidos requiere 439 px en 292. Mostrar primero la incidencia prioritaria y el resumen del día. Plegar pasos opcionales, conservar la guía completa en empresas nuevas.

**Escritorio.** El aviso de pedidos por atender destaca «Abrir punto de venta». Enlazar el aviso a pedidos pendientes con el filtro correcto y mantener caja como acción independiente si hay permiso.

**Comprobar.** Empresa nueva, activa, sin incidencias y empleado de ventas sin caja. La acción debe corresponder a la alerta, permitir volver y conservar periodo y sucursal.

## M14 · Administración SaaS

[M14 · 360 px](odd-evidence/revision-b8e3751/M14-360.png) · [M14 · 1440 px](odd-evidence/revision-b8e3751/M14-1440.png)

[global · 360 px](odd-evidence/revision-b8e3751/global-360.png) · [global · 1440 px](odd-evidence/revision-b8e3751/global-1440.png)


**Móvil.** Desde «Cobros por revisar» se llega a un formulario manual largo, antes de la cartera filtrada. Abrir primero el pago pendiente y su empresa. Ofrecer registro manual como acción explícita. Mostrar importe, moneda, referencia, comprobante y acción de revisión sin pasar por campos de alta.

**Escritorio.** En `admin/billing/admin-billing.component.html` la distribución 4/8 deja tablas de 703/931 y 703/749. Las acciones y fechas se cortan incluso a 1440. Dar a la cartera el ancho principal, abrir el formulario bajo demanda, traducir ACTIVE y PENDING y corregir «1 registros». Identificar claramente el plan actual y el del cobro en revisión.

**Comprobar.** Resumen global → pendientes → empresa → historial → registro o revisión → regreso. Preservar filtros, botón atrás y foco. Probar dos empresas, comprobante ausente, monedas distintas y doble clic. Revalidar planes, usuarios globales, soporte y separación de roles sin mezclar el contexto global y el de empresa.

## M07 · Facturación y cartera comercial

[M07 · 360 px](odd-evidence/revision-b8e3751/M07-360.png) · [M07 · 1440 px](odd-evidence/revision-b8e3751/M07-1440.png)


**Móvil.** El formulario de alta ocupa la primera pantalla y obliga a conocer el ID de origen. Priorizar documentos, estado, saldo y vencimiento. Abrir la creación bajo demanda.

**Escritorio.** El campo pide ID de venta o compra y la fecha aparece en inglés. Buscar por número, persona o proveedor, sucursal y fecha con resumen de importe y estado. Conservar enlaces desde el origen y resolver el ID internamente.

**Comprobar.** Venta confirmada, compra recibida, origen inelegible, ya facturado, permiso de solo lectura y referencia de otra empresa. Verificar contabilización, pago y saldo sin duplicar documentos ni movimientos.

## M08 · Devoluciones

[M08 · 360 px](odd-evidence/revision-b8e3751/M08-360.png) · [M08 · 1440 px](odd-evidence/revision-b8e3751/M08-1440.png)


**Móvil.** El campo «Ingrese el ID largo…» queda cortado junto a Buscar. Sustituirlo por búsqueda de venta elegible por número de comprobante, cliente o fecha y una lista de resultados identificables.

**Escritorio.** Casi toda la vista inicial queda vacía y una ayuda explica cómo ir a otro módulo. Mostrar ventas recientes permitidas y conservar la entrada desde el detalle. En el [formulario anterior](odd-evidence/E4/devoluciones/formulario-parcial-1440.png) aparece cantidad 1 sin marcar y reembolso cero. Hacer explícita la selección, cantidad aún retornable y efecto sobre el total.

**Comprobar.** Devolución parcial y segunda devolución sobre la misma línea, límites de cantidad, motivo obligatorio, cancelación y doble envío. Verificar reembolso y stock una sola vez según el estado autorizado.

## M03 · Productos y variantes

[M03 · 360 px](odd-evidence/revision-b8e3751/M03-360.png) · [M03 · 1440 px](odd-evidence/revision-b8e3751/M03-1440.png)

[variantes · 360 px](odd-evidence/revision-b8e3751/variantes-360.png) · [variantes · 1440 px](odd-evidence/revision-b8e3751/variantes-1440.png)


**Móvil.** La tabla mide 268/1029. Seis acciones anteceden al buscador y «Vaciar catálogo» compite con la creación. Mostrar buscar y crear primero, fichas con SKU, variante, precio, publicación y edición. Separar acciones masivas y destructivas con alcance y confirmación. En el formulario las pestañas miden 262/366 y la pestaña activa de variantes puede quedar fuera de vista.

**Escritorio.** Se repite el título, el SKU se parte y las acciones por icono se apilan. Priorizar nombre y SKU, alinear moneda e identificar acciones con texto accesible. Comprobar el espacio de la barra lateral al cambiar de ancho con el formulario abierto y tras recarga directa.

**Comprobar.** Buscar entre más de 100 productos, editar la última variante, cambiar de pestaña con teclado, guardar y volver a la misma búsqueda. Verificar precios, stock y publicación por variante. Probar archivo y restauración con datos sintéticos.

## M11 · Ecommerce e integraciones

[M11 · 360 px](odd-evidence/revision-b8e3751/M11-360.png) · [M11 · 1440 px](odd-evidence/revision-b8e3751/M11-1440.png)

[catalogo · 360 px](odd-evidence/revision-b8e3751/catalogo-360.png) · [catalogo · 1440 px](odd-evidence/revision-b8e3751/catalogo-1440.png)

[tienda · 360 px](odd-evidence/revision-b8e3751/tienda-360.png) · [tienda · 1440 px](odd-evidence/revision-b8e3751/tienda-1440.png)


**Móvil.** En diseño, Inicio ocupa 720 px en 281 y Páginas 449 en 281. En Páginas quedan etiquetas en 13 px. Colección tiene una barra de 150/197, Producto un control de 61/164 y Carrito 281/287. Alternar estructura, ajustes y previsualización en un panel a la vez con navegación de regreso y estado del borrador. Revisar también Búsqueda y Promociones. En catálogo, 292/506 ocultan precio y estado. Separar selección masiva de publicación individual y corregir «1 pendientes».

**Escritorio.** Sin subdominio se superponen aviso y diálogo de datos inválidos. Mostrar una sola explicación con acceso a configuración si procede, conservar edición y evitar que parezca que la vista previa funcionó. El resumen indica «Activa» con configuración incompleta y cero métodos de pago. Distinguir publicación, preparación para vender y opciones de cobro según la modalidad del comercio.

**Comprobar.** Recorrer las seis plantillas con y sin subdominio válido local, editar, previsualizar, cambiar de ancho, guardar y reabrir. Probar salir con cambios, error y reintento. Verificar catálogo publicado y oculto, integraciones sin configurar, permisos de lectura y rutas de aplicación desinstalada. Sin publicar tiendas reales ni enviar eventos a terceros.

## M05 · Compras y proveedores

[M05 · 360 px](odd-evidence/revision-b8e3751/M05-360.png) · [M05 · 1440 px](odd-evidence/revision-b8e3751/M05-1440.png)


**Móvil.** Antes de productos hay ocho campos, incluidas notas. La tabla vacía ya mide 260/549. Priorizar proveedor, destino y líneas. Agrupar datos complementarios, conservar validaciones y permitir modificar unidades, coste y descuento en fichas.

**Escritorio.** Aclarar cómo se determina el coste al cambiar lista, cómo se calcula el descuento y qué sucede al guardar un borrador. Acercar el total al detalle y mostrar el proveedor y destino al seleccionar variantes.

**Comprobar.** Alta y búsqueda de proveedor, dos SKU largos, descuento, cambio de lista, recepción parcial y final. Conciliar cantidades, coste neto y bodega. Cancelar la selección debe conservar el pedido.

## M02 · Clientes y CRM

[M02 · 360 px](odd-evidence/revision-b8e3751/M02-360.png) · [M02 · 1440 px](odd-evidence/revision-b8e3751/M02-1440.png)


**Móvil.** La lista mide 252/609. Nombres partidos, contacto y acciones fuera de vista. Presentar nombre, estado, contacto preferente y apertura de ficha. Agrupar exportaciones, dejar visible el alta y permitir copiar un correo largo.

**Escritorio.** Traducir ACTIVE y Email, distinguir contactos con nombres iguales, dar nombre accesible a los iconos y separar eliminar de editar. La confirmación de guardado debe devolver el foco al cliente correcto.

**Comprobar.** Crear, cancelar ante duplicado, confirmar cuando sea válido, editar y volver desde historial con búsqueda y página intactas. Probar usuario sin permiso de edición y validar saldo y actividad.

## M10 · Fabricación

[M10 · 360 px](odd-evidence/revision-b8e3751/M10-360.png) · [M10 · 1440 px](odd-evidence/revision-b8e3751/M10-1440.png)


**Móvil.** El selector del componente queda reducido a «Compone…» junto al número y la X. Apilar selector y cantidad, mostrar unidad y etiquetar el control de eliminación.

**Escritorio.** Lista de materiales y orden presentan valores 1 y 2 sin etiquetas persistentes que distingan rendimiento, consumo y cantidad a producir. Separar crear receta de emitir orden, mostrar SKU, bodega, unidades requeridas y faltantes antes de reservar.

**Comprobar.** Dos componentes con nombres parecidos, cantidades distintas, falta de insumo, reserva, producción y cancelación. Revisar consumo, coste y liberación de reserva sin duplicados.

## M09 · Logística

[M09 · 360 px](odd-evidence/revision-b8e3751/M09-360.png) · [M09 · 1440 px](odd-evidence/revision-b8e3751/M09-1440.png)

[empaque · 360 px](odd-evidence/revision-b8e3751/empaque-360.png) · [empaque · 1440 px](odd-evidence/revision-b8e3751/empaque-1440.png)


**Móvil.** «Finalizar Picking» se presenta con 0 de 1 preparado. Mostrar progreso y faltantes junto a la acción. En empaque, mantener visibles pedido, SKU, cantidades pendientes y total del paquete con teclado abierto.

**Escritorio.** Unificar «Picking», «pickeado» y «preparado», así como «Crear nuevo paquete» y «Crear caja». Usar una denominación por operación y mostrar qué se incluirá en el paquete.

**Comprobar.** La captura no demuestra que se pueda cerrar en cero. Verificar reglas de cierre vacío y parcial en API y UI. Si se permiten parciales, explicar el saldo y confirmar el efecto. Probar varias líneas, dos paquetes, cantidades excesivas, despacho y reintento.

## M04 · Existencias y bodegas

[M04 · 360 px](odd-evidence/revision-b8e3751/M04-360.png) · [M04 · 1440 px](odd-evidence/revision-b8e3751/M04-1440.png)


**Móvil.** Conservar las fichas. Corregir «1 disponibles», destacar SKU, bodega, físico, reservado y disponible. Plegar detalles secundarios sin ocultar lote o caducidad relevantes.

**Escritorio.** Las columnas de producto y variante repiten «Producto base» y el disponible tiene poco espacio. Facilitar identificar la referencia y comparar cantidades. Indicar alcance de la valoración según filtros y aplicar el resultado de M12.

**Comprobar.** Filtrar dos bodegas con el mismo SKU, trasladar, recibir parcialmente, contar y ajustar. Verificar saldo y valoración al cambiar rápidamente de filtro. Validar el foco al abrir y cerrar la edición de bodega.

## M06 · Punto de venta

[M06 · 360 px](odd-evidence/revision-b8e3751/M06-360.png) · [M06 · 1440 px](odd-evidence/revision-b8e3751/M06-1440.png)


**Móvil.** Conservar las pestañas de productos y carrito. Eliminar línea depende de una X pequeña. Darle área táctil suficiente y nombre específico. Comprobar que total y cobro siguen accesibles con teclado, pantalla baja y carrito largo.

**Escritorio.** Las tarjetas truncan nombres similares y en el carrito falta una referencia clara para distinguirlos. Mostrar SKU o variante, conservar el foco del lector y diferenciar quitar una línea de vaciar el carrito.

**Comprobar.** Dos variantes similares, escaneo repetido, cambio de cantidad y cliente, caja cerrada, cobro con reintento, comprobante y cierre. Conservar la idempotencia y el acceso de cajero sin permiso de lista de ventas.

## M13 · Configuración y permisos

[M13 · 360 px](odd-evidence/revision-b8e3751/M13-360.png) · [M13 · 1440 px](odd-evidence/revision-b8e3751/M13-1440.png)


**Móvil.** Acortar etiquetas como «NIT/RUC/Tax ID» según el país con alternativa genérica. Identificar campos editables y datos del plan. Mantener visibles errores y acceso al guardado con teclado abierto.

**Escritorio.** El perfil mezcla «Email» y una fecha de plan en inglés con español y zona de Bogotá. Unificar idioma y formato con la configuración del comercio. Evitar desplazar fechas de calendario al convertir zonas horarias.

**Comprobar.** Guardar y recargar perfil, zona horaria y sucursal. Probar creación y edición de roles y usuarios, pérdida de permiso, acceso por URL y API y aislamiento entre empresas. Mantener las restricciones que ya pasaron en la integración.

## Cierre y evidencia exigida

1. Reproducir cada tarea en la rama actual. Registrar ruta, rol, datos sintéticos, pasos, esperado y observado. Si ya está resuelta, adjuntar prueba actual. Reutilizar patrones compartidos de fichas, búsqueda, moneda y acciones sin sustituir los flujos propios de cada módulo.
2. Tras cada cambio validar 360 × 800, 768 y 1440 × 900, teclado, foco, zoom al 200 %, textos largos, página vacía, carga, error y recuperación. En móvil se debe poder completar la tarea sin arrastrar lateralmente para descubrir una acción esencial. En escritorio revisar también barras internas y diálogos. Distinguir pruebas simuladas de uso en dispositivos reales.
3. Guardar capturas posteriores en `docs/odd-evidence/revision-implementada/<fila>/` sin sobrescribir las iniciales. Enlazar antes y después, prueba de interacción y resultado persistido. Registrar comando, resultado, incidencia restante y siguiente fila en el tablero y resumir en la sección 8 del ODD. Evitar secretos, identificadores reales y llamadas externas.
4. Al final ejecutar compilación, lint, suites completas afectadas, PostgreSQL temporal y los tres recorridos integrados con el script del repositorio. Volver a revisar Inicio del comercio y SaaS tras los cambios compartidos. Mantener pendientes las pruebas que no se hayan ejecutado. No hacer commit, push ni despliegue en este ciclo.
