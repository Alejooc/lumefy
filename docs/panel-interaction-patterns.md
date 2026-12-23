# Patrones del panel

Usar los componentes y clases existentes. El piloto de facturas muestra etiquetas asociadas, filtros por rol, moneda del comercio y estados de solicitud.

| Elemento | Patrón |
|---|---|
| Tabla | `table-responsive`, encabezados descriptivos, importes alineados a la derecha y estados en español. |
| Detalle | Número y estado visibles, acciones según permiso y estado, enlace de regreso que conserva el contexto. |
| Formulario | Etiquetas vinculadas con `for` e `id`, errores junto al campo y botón deshabilitado durante el envío. |
| Filtros | Etiquetas accesibles, selección conservada al reintentar y opciones limitadas por permisos. |
| Diálogo | Título accesible asociado, confirmación explícita de alcance, foco inicial seguro, Escape y devolución del foco al control de origen. Vincular cada etiqueta con su campo y nombrar cantidades repetidas con el producto correspondiente. |
| Solicitud | `SkeletonComponent` durante carga, `RequestFeedbackComponent` para error o vacío, reintento sin perder filtros. |
| Confirmación | Mensaje del resultado confirmado por el servidor. Tras un error de red, conservar la clave de idempotencia cuando corresponda. |

Validar cada pantalla con teclado y viewport móvil. Comprobar contraste del texto y controles, foco visible y ausencia de desplazamiento horizontal involuntario. La validación del piloto no acredita las demás pantallas.
