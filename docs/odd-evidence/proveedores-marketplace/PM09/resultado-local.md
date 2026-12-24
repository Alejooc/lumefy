# PM09 · órdenes importadas desde conexiones

El backend ya distingue `IntegrationOrderLink` inbound/outbound, conserva estado/ID externo y evita duplicar una orden inbound ya importada. Las líneas externas pendientes requieren homologación por vínculo de la conexión. Se retiró el fallback que asociaba SKU externo con producto/variante local de la empresa: una línea sin `IntegrationRecordLink` queda pendiente para revisión, incluso si existe un SKU idéntico.

Pruebas: `test_integration_order_homologation.py` valida línea sin link, vínculo explícito y SKU proveedor ambiguo. Se ajustó la resolución para priorizar ID externo de la fuente y aceptar SKU solo si el mapping es inequívoco; antes se elegía el vínculo más reciente y podía asociar la línea a una variante equivocada. Test dirigido: **3 passed**.

PM09 sigue parcial. Faltan API/UI para resolver y reenviar pedidos pendientes, flujo saliente genérico de compra al proveedor, partición de una venta por varias fuentes, estados/paquetes y errores tardíos. No se llamó a proveedores externos; no se creó ni envió una orden real.

## Actualización de validación local

Se implementaron plan por fuente, envío de prueba con clave idempotente, reintento, consulta de estado y paquetes con rechazo de revisiones obsoletas y retrocesos. La revisión de órdenes entrantes permite reintentar después de homologar y volver a consultar el detalle. Pruebas PostgreSQL y HTTP comercial PASS, con proveedores simulados. La consulta no modifica inventario ni pagos. Falta el piloto visual completo y conciliación por línea de paquetes.

Los paquetes admiten líneas y cantidades verificadas contra la orden enviada. Se rechazan referencias ajenas, cantidades excedidas y revisiones antiguas. La información recibida no ejecuta movimientos ni reembolsos.

## Cierre local actualizado

El piloto conectó dos proveedores, reintento idempotente, paquetes por línea, despacho y entrega. [Capturas](../PM14/conectado/) y [cierre](../PM15/cierre-local.md).
