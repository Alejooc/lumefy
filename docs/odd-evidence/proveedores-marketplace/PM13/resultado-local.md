# PM13 · API externa y eventos

La API v1 ofrece lectura paginada de productos por instalación. OAuth client credentials emite tokens de diez minutos con permisos limitados. Cada petición comprueba instalación, versión publicada, permisos y generación de credenciales. La rotación invalida tokens anteriores.

Los cambios de productos desde la API del catálogo generan eventos en el outbox. El relay crea entregas por empresa e instalación autorizada, firma el cuerpo y reintenta hasta cinco veces conservando el ID del evento. Las URL de salida pasan por la política de red del proyecto.

Prueba HTTP y PostgreSQL desechable: lectura de una empresa, rechazo de permiso, revocación y entrega repetida tras 502 con el mismo ID. Suite dirigida de marketplace y API externa **9 passed**.

Quedan pendientes eventos de cambios realizados por importadores y operaciones fuera de los endpoints de productos, además de validar el piloto remoto y la regresión completa.

## Actualización de validación local

Los eventos incluyen cambios desde importadores. La entrega y API resuelven capacidades y URL según la versión instalada, y descartan entregas pendientes tras cambiar de versión. Pruebas PostgreSQL de OAuth, aislamiento, reintentos y versiones PASS. Falta el piloto con aplicación remota y la política de salida en un entorno representativo.

## Cierre local actualizado

El piloto ejecutó OAuth y lectura aislada con una app de prueba. Los eventos firmados se entregaron a un receptor simulado. [Guía](../../../marketplace-api-v1.md) y [cierre](../PM15/cierre-local.md).
