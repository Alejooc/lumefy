# PM11 · portal del desarrollador

Se añadió un espacio de editor con membresías OWNER, EDITOR y VIEWER independientes de los permisos de empresa. Permite registrar apps, guardar versiones, importar y descargar manifiestos, previsualizar la ficha y enviar versiones inmutables a revisión. Los iconos y capturas se validan como imágenes y se guardan fuera del directorio público; solo se sirven públicamente tras publicar una versión del mismo editor. También se admiten URL HTTPS.

Validación: 3 pruebas de esquema, estados y acceso más un recorrido PostgreSQL de editor→borrador→envío→revisión→publicación→suspensión con imagen privada/pública y rechazo de otro editor: **4 passed**. Migración desde base vacía y downgrade/upgrade de la nueva revisión PASS en PostgreSQL desechable. Angular lint/build PASS antes de los últimos ajustes de ficha.

Pendiente: recorrido visual del portal en 360/768/1440 y prueba Angular dirigida. El runtime de navegador remoto sigue fallando al inicializar sus assets; no se afirma validación visual.

## Actualización de validación local

Chrome verificó portal y edición de borrador en 360/768/1440 con datos sintéticos. Se añadió invitación privada de un solo uso, con vigencia de siete días y vinculación a empresa. Las pruebas PostgreSQL cubren aislamiento e invitación. Capturas en [PM14](../PM14/resultado-local.md). Queda pendiente el recorrido visual completo de revisión.

## Cierre local actualizado

El portal permite probar una versión con un catálogo aislado y token temporal. Se ejecutó el cliente de ejemplo contra la API local. [Guía](../../../marketplace-api-v1.md) y [cierre](../PM15/cierre-local.md).
