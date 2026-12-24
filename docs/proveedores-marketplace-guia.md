# Guía de proveedores y marketplace

## Comercio

Registra la marca en el catálogo y añade los proveedores desde la pestaña Proveedores del producto. Cada oferta identifica su SKU, moneda, coste y variante. Selecciona una oferta preferida cuando existan varias. La tienda conserva al comercio como vendedor.

En Apps instala el conector autorizado y abre Conexiones. Configura el proveedor, la moneda y los campos. Prueba la conexión, revisa la simulación y confirma la versión de mapeo revisada. Consulta los conflictos antes de homologar. Una referencia coincidente por sí sola no identifica un producto.

Una app externa con acceso de lectura al catálogo o recepción de eventos utiliza la API de aplicaciones y los permisos aprobados. Su publicación no registra un conector de importación. La acción Conectar proveedor aparece cuando Lumefy dispone de un conector registrado para esa app. Para otras fuentes compatibles, un administrador puede configurar la conexión REST genérica. Desactivar una app detiene sus conexiones y conserva las referencias y el historial.

En Compras selecciona el proveedor y revisa las referencias y costes propuestos. Recibe en la bodega configurada. Una devolución exige motivo, cantidades y, cuando corresponda, lote o serial. Recupera los intentos pendientes antes de registrar otro.

Desde una venta confirmada, Preparar abastecimiento agrupa las líneas por conexión. Las líneas sin oferta o referencia quedan pendientes. La salida genérica está limitada a conexiones configuradas para pruebas con idempotencia declarada.

## Administración de plataforma

La cola de revisión permite consultar diferencias, solicitar cambios, aprobar y publicar por separado. La suspensión corta las instalaciones afectadas y conserva el historial. Restaurar una versión publicada cambia la versión ofrecida en el catálogo. Las instalaciones suspendidas requieren reactivación explícita.

## Desarrollo

En Apps → Desarrolladores crea un editor y registra una aplicación. Prepara un borrador con URLs HTTPS, permisos y capturas. Descarga la plantilla para reutilizar el manifiesto. Envía la versión a revisión y crea una nueva versión para cambios posteriores al envío.

Las aplicaciones privadas publicadas admiten códigos de invitación de un solo uso con vigencia de siete días. El administrador del comercio canjea el código en la tienda de apps y acepta los permisos al instalar. Guarda las credenciales emitidas una sola vez en un gestor de secretos.

El contrato y los ejemplos de autorización se encuentran en [API de aplicaciones v1](marketplace-api-v1.md). Los servicios remotos se alojan fuera de Lumefy.

## Recuperación

Antes de migrar, conserva una copia verificada de PostgreSQL y del directorio privado de recursos de editores. Registra la revisión de Alembic y conserva las claves de cifrado mediante el procedimiento seguro del entorno.

Ensaya la restauración en una base aislada con credenciales independientes. Comprueba la revisión, las referencias de catálogo, los recursos y las instalaciones con datos de prueba. Una reversión de esquema puede retirar tablas nuevas. Exporta y verifica sus datos antes de revertir. Evita reactivar automáticamente conexiones o tareas pendientes tras recuperar un entorno.

Las pruebas con proveedores reales requieren el procedimiento separado de [ODD-13](odd-13-qa-staging-runbook.md).

## Vigencia de precios de proveedor

En la conexión se puede definir la vigencia máxima de precios en minutos. Al vencer, las listas dejan de usar el valor externo y aplican su resolución interna. Si se deja vacío, no se aplica vencimiento automático. La ficha muestra la fecha de sincronización y señala los precios vencidos.

El seguimiento de abastecimiento de prueba consulta el estado y los paquetes declarados por el proveedor. Configura una ruta con {id}. La respuesta debe incluir status y revision, y puede incluir packages con id, tracking y líneas con item_id y quantity. Una revisión anterior o una cantidad inválida no modifica el pedido ni el inventario.

## Pruebas y retirada de aplicaciones

El editor puede abrir **Probar catálogo aislado** desde una versión con lectura de productos. El token dura diez minutos y permite consultar únicamente el catálogo sintético de prueba. El [ejemplo de API](marketplace-api-v1.md) explica cómo usarlo.

Desde la revisión de plataforma, retirar una versión corta el acceso de sus instalaciones y conserva el historial. Para recuperar una oferta anterior, restaura una versión publicada compatible. Las instalaciones afectadas requieren una reactivación explícita.
