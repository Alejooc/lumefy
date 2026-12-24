# PM04 · compras (avance)

Al cambiar proveedor, la orden consulta sus referencias. Al elegir una variante se propone primero la oferta específica y luego la general preferida. SKU y costo ofertado quedan visibles; el precio de la línea sigue editable. Si la oferta usa otra moneda, se conserva el costo existente y se avisa que falta una conversión configurada. Cambiar de proveedor no modifica importes guardados en las líneas; muestra un aviso para revisarlos. El flujo ya tenía proveedor, sucursal, línea, recepción y saldo; esta entrega conecta la asociación de PM02.

**Estado:** implementación parcial. Pendiente validar compras a dos proveedores, conversión, recepción parcial/completa, devolución, bodega y saldo integrados en PostgreSQL. Sin operaciones reales.
## Validación PM04 añadida

La spec `purchase-form.component.spec.ts` verifica que una oferta de variante en moneda de la empresa se proponga como costo (SKU visible) y que una oferta en otra moneda no se convierta implícitamente; se conserva el costo base más extra y aparece el aviso. Resultado: **5/5**. `npm run lint` y `npm run build` ejecutados tras conectar las ofertas; build exitoso con advertencias Sass y presupuestos SCSS preexistentes. La recepción, devolución y conciliación de existencias aún no se han cerrado.

PostgreSQL temporal: `test_commercial_http_postgres.py` pasó (**1 passed** en 20.2 s) tras extenderlo: la misma variante se compró a Norte (SKU externo `N-ROJO`, coste 10) y Sur (`S-ROJO`, coste 12), con recepción parcial de 1 + final de 2 para Norte, recepción completa para Sur, idempotencia de recepción y stock final 5. Se preserva proveedor por orden. La prueba de catálogo/proveedor y cambio de preferida también pasó previamente (**7 passed** combinadas con reglas de colección). La API aún no contiene devolución de compra, por lo que el requisito de devolución sigue abierto.

## PM04 · devolución trazable (implementación en verificación)

Se añadió `POST /purchases/{id}/return` y el campo aditivo `purchase_order_items.returned_qty` (migración `a4d5e6f7a8b9`). La operación es por empresa e idempotente; bloquea la compra, limita a cantidades recibidas no devueltas, descuenta existencias no reservadas de la bodega predeterminada, crea movimiento OUT auditado, gestiona lote o serial y crea un crédito `REFUND` en el saldo del proveedor por el costo de compra. La ficha de orden incluye formulario para razón y cantidades, controles de máximo y captura de lote/serial.

Validación local: el test comercial de PostgreSQL comprueba recepción a dos proveedores, retorno de una unidad, decremento de stock 5→4, crédito por 10, repetición idempotente y rechazo de cantidad superior. Suite Angular de orden + detalle: **8 pruebas** (compra 5, ficha 3; validación previa 7 antes de añadir un caso de devolución). Lint/build pasaron antes del último test de devolución dirigido; repetir después de cerrar los ajustes.

Pendiente para cerrar PM04: verificar con navegador real los tamaños 360/768/1440 y capturar el antes/después del formulario de devolución; ejecutar downgrade/upgrade de la migración en PostgreSQL desechable; probar casos de lote/serial y reserva insuficiente; comprobar el saldo y la compra en la UI tras el retorno. No marcar PM04 como terminada hasta esas verificaciones.

### PM04 · validación posterior a los últimos cambios

- Angular dirigida: `purchase-form.component.spec.ts` + `purchase-view.component.spec.ts`: **8/8 PASS**. Incluye envío del retorno con idempotency key y actualización de la orden.
- `npm run lint`: PASS. `npm run build`: PASS; muestra advertencias existentes de Sass `@import` y presupuestos de SCSS en módulos ajenos a PM04.
- `tests/test_commercial_http_postgres.py`: **1 passed**; comprueba retorno, saldo de proveedor en -10, ledger REFUND por 10, stock reducido, idempotencia y sobredevolución rechazada.
- PostgreSQL temporal: migration `a4d5e6f7a8b9` pasó downgrade → upgrade. La columna usa default 0, preservando órdenes existentes.
- La ejecución de Chrome headless solicitada por este entorno fue rechazada por la política de ejecución del proceso. No hay captura de la pantalla de devolución ni inspección visual tras el cambio; no declarar PM04 terminada y retomar intentando una ruta alternativa de navegador.

## Actualización de validación local

Validación adicional · PostgreSQL comercial pasó con recepción y devolución de lotes/seriales, stock reservado y reintento idempotente. El formulario muestra plazo y mínimo informados y evita aplicar costes de moneda desconocida. Chrome verificó la devolución en 360/768/1440 con API simulada. Evidencia en [PM14](../PM14/resultado-local.md). Sigue pendiente verificar visualmente el ciclo completo de compra con dos proveedores.

## Cierre local actualizado

El piloto conectado comprobó dos proveedores para una variante, recepción parcial y devolución con conciliación. La asociación opcional conserva el coste manual y requiere permiso de inventario. [Capturas](../PM14/conectado/) y [cierre](../PM15/cierre-local.md).
