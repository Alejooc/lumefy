# PM15 · regresión local

Se usó PostgreSQL temporal con esquemas aislados y datos sintéticos. Se verificaron migración desde vacío, downgrade/upgrade y restauración con `pg_dump` y `pg_restore`, conservando una instalación heredada de prueba.

Angular pasó lint, build y 310 pruebas en 94 archivos. Next pasó lint y build. El navegador local verificó el portal, el detalle de app y la devolución en 360, 768 y 1440 px con API simulada. Las advertencias Sass y los presupuestos de estilos existentes siguen visibles en el build.

Guías [comercio y recuperación](../../../proveedores-marketplace-guia.md) y [API externa](../../../marketplace-api-v1.md). El piloto completo con servicios de proveedor y tienda conectados conserva trabajo pendiente descrito en PM14.

Regresión backend PostgreSQL **634 passed, 31 subtests passed**. Las pruebas dirigidas posteriores de seguimiento por línea y precio publicado pasaron. Chrome verificó activación de la ficha mediante teclado y reflujo equivalente a 200 % de zoom. Se conserva evidencia en PM14.

Medición PostgreSQL local con 1000 productos sintéticos y 500 precios vigentes. La carga de contexto ejecutó 5 consultas en 0,055 s en esta ejecución. Es una medición local sin garantía de latencia en producción.

## Cierre local actualizado

Regresión final de 635 pruebas backend y 31 subpruebas, 311 pruebas Angular, lint y builds correctos. Se verificaron migración y restauración sintética. [Cierre completo](cierre-local.md).
