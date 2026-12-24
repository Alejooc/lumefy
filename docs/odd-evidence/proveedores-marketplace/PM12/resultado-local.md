# PM12 · revisión y publicación

La cola de plataforma muestra editor, identificador, versión, permisos y diferencias con la publicación vigente. Revisión, solicitud de cambios, aprobación, publicación y suspensión son transiciones registradas con actor, fecha y motivo. El editor no puede revisar su propia app. Publicar exige versión posterior; una suspensión deshabilita instalaciones, revoca credenciales y pausa conexiones y trabajos en cola, sin borrar historial.

Validación PostgreSQL sintética: publicación aprobada, acceso entre editores denegado, suspensión y cancelación de cola verificadas en `test_developer_marketplace_postgres.py`. Pruebas de transiciones y validación en `test_developer_marketplace.py`: **4 passed** en conjunto.

Pendiente: validar actualización con ampliación de permisos, rechazo y nueva versión, retorno a versión compatible y recorrido visual del administrador.

## Actualización de validación local

Se verificaron invitación privada y retorno a versión publicada en PostgreSQL. La prueba dirigida exige aceptación completa de permisos ampliados. Sigue pendiente la revisión visual del administrador y un ciclo integrado de cambios solicitados y reenvío.

Se verificaron solicitud de cambios, inmutabilidad de la versión enviada y publicación de una nueva versión. La prueba PostgreSQL pasó. La aceptación de permisos ampliados se comprobó en la validación de instalación. Sigue pendiente la revisión visual del administrador.

Chrome recorrió revisión, aprobación y publicación con administrador sintético a 360, 768 y 1440 px. Capturas [360](../PM14/revision-360.png), [768](../PM14/revision-768.png) y [1440](../PM14/revision-1440.png). La prueba PostgreSQL independiente cubre las transiciones y la separación de roles.

## Cierre local actualizado

Se añadió retirada con corte de acceso y registro del actor. PostgreSQL verificó suspensión, retirada y restauración de una versión publicada compatible. [Cierre](../PM15/cierre-local.md).
