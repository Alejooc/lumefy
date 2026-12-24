# PM14 · piloto local

El navegador Chrome recorrió la creación de borrador del editor, la instalación con consentimiento y el diálogo de devolución a 360, 768 y 1440 px. Se usaron respuestas sintéticas y se bloquearon solicitudes externas. Las capturas posteriores están en esta carpeta bajo `portal`, `borrador`, `app-detalle` y `devolucion`.

Las pruebas PostgreSQL y HTTP cubren ofertas por variante, devolución y saldo, permisos entre empresas, instalación y desinstalación con cola pendiente. Las pruebas de conectores usan un servidor HTTP local con paginación y fallo transitorio. La salida de abastecimiento se prueba con dos fuentes y reintento idempotente.

Queda pendiente ejecutar el piloto completo en una misma sesión con Angular, Next, API y ambos proveedores simulados, incluyendo comprador, seguimiento, revisión de editor, navegación por teclado y zoom al 200 %. Las capturas actuales usan API simulada y no acreditan ese recorrido completo.

Se añadieron capturas de precios y conexión en los tres tamaños. La ficha de app se abrió con Enter y se comprobó el reflujo con un viewport equivalente a 200 % de zoom. Esta comprobación cubre la ficha, y aún falta repetir el piloto completo con teclado y zoom.

El navegador Next pasó además catálogo, búsqueda vacía, variantes, límite de stock, carrito, recuperación de pago rechazado, estados de cuenta, cotización de envío y checkout simulado. Evidencias en [storefront](storefront/). La prueba de compra verificada pasó 3/3.

El asistente Angular recorrió fallo y recuperación, guardado, mapeo y confirmación de simulación con respuestas simuladas en los tres tamaños.

## Cierre local actualizado

El piloto conectado pasó con Angular, Next, API, PostgreSQL y proveedores HTTP locales. [Capturas conectadas](conectado/) y [cierre](../PM15/cierre-local.md) detallan alcance y límites.
