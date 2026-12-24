# PM07 · identidad de referencias por fuente

Se incorporaron `local_supplier_id` y `local_brand_id` a `integration_record_links` con FK `ON DELETE SET NULL`. La sincronización resuelve marcas y proveedores externos por `source_id + entity_type + external_id`; conserva la adopción del proveedor histórico de ElegantHome y ahora persiste ese vínculo explícito para las siguientes ejecuciones.

Se eliminó la homologación automática de productos/variantes por SKU local. Un SKU coincidente entre dos fuentes ya no basta para sobrescribir ni enlazar registros; se acepta solo el enlace externo persistido para esa fuente. Las pruebas sintéticas cubren IDs iguales en conexiones diferentes, adopción heredada y enlaces de otra empresa.

Validación: `tests/test_integration_reference_data.py`, `test_integration_product_links.py`, `test_integration_product_records.py`, `test_integration_product_references.py`, `test_integration_catalog_product.py` y `test_integration_sync.py`: **50 passed**. PostgreSQL desechable: Alembic `y2b3c4d5e6f7 → z3c4d5e6f7a8 → y2b3c4d5e6f7 → z3c4d5e6f7a8`; columnas e índice de versión comprobados.

Estado parcial: la simulación de cambios y la confirmación de la versión revisada ya están implementadas; faltan homologación manual desde interfaz, reintento de lote fallido, detección de dato ausente/nulo/baja y evidencia visual responsive. Sin llamadas a proveedores reales durante estas validaciones.

Avance adicional: el lector de mapping respeta una exclusión explícita (`enabled: false` o `excluded: true`) y no vuelve a habilitar el campo con rutas fallback del proveedor; el fallback histórico sigue activo cuando no hay exclusión. Al encolar sincronización se registra una huella estable de la configuración; si cambia antes de ejecutar, la prueba integrada confirma que el run falla antes de importar. Al retirar Color se conserva Medida, los valores manuales y las selecciones de atributos no presentes en una muestra posterior.

Preflight busca SKU mapeados que ya tengan enlace a producto/variante en otra conexión del mismo tenant y exige homologación explícita. Se añadió `POST /integrations/sources/{id}/catalog-plan`: recorre las páginas configuradas sin watermark incremental ni escrituras, clasifica crear/actualizar/conservar/conflicto/sin identidad, detecta IDs duplicados y lista productos no devueltos solo si el comerciante declara un snapshot completo. No desvincula registros. `POST /sync/catalog` ahora requiere la huella de simulación y responde 409 si cambió la configuración; el formulario permite declarar snapshot completo.

Avance adicional: la homologación manual desde la vista de conflictos busca productos locales por nombre/SKU, valida tenant en API y vuelve a simular tras guardar el vínculo. Un SKU compartido entre fuentes permite homologación explícita; un ID externo duplicado dentro de una misma respuesta queda bloqueado para homologación y requiere corregir el origen.

Validación actual: **69 passed** en doce archivos backend (plan, API, homologación, preflight, mapping, sync, procedencia, catálogo, variantes, enlaces y HTTP); `test_integration_http.py` valida recuperación de un 502 sintético en el segundo intento; spec IntegrationList **6/6**, lint y build PASS. El build conserva advertencias existentes de Sass y budgets. No se llamó a proveedores reales ni se guardaron datos. Capturas responsive y flujo visual con proveedor simulado siguen pendientes: el runtime remoto falla al crear kernel/assets (OS error 3) y Chrome local no tiene servidor de prueba con sesión de comerciante.

## Actualización de validación local

Se verificaron los escenarios de simulación, huella de configuración y homologación en la suite PostgreSQL. Falta verificar en navegador el asistente completo con exclusiones y recuperación.

Chrome verificó simulación y confirmación del catálogo después del mapeo en 360, 768 y 1440 px con API simulada. La prueba PostgreSQL de sincronización sigue siendo la evidencia del procesamiento real.

## Cierre local actualizado

El piloto repitió la sincronización heredada y verificó identidad, exclusión de Color, conservación de Medida y nota manual. [Cierre](../PM15/cierre-local.md).

### Incidencia posterior de ElegantHome

Actualizar catálogo fallaba al resolver una categoría porque el adaptador enviaba `as_text` y la función receptora no declaraba ese argumento. Se alineó la firma con los demás resolutores y se añadió una prueba del adaptador con categoría existente y nombre vacío. Las seis pruebas dirigidas de referencias pasaron.
