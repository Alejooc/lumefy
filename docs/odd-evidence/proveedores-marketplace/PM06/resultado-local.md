# PM06 · asistente de conexión (estado)

El editor existente de Integraciones ya separa conexión, catálogo e inventario y ofrece pruebas, preview, preflight, mapeo y ejecución simulada desde una fuente guardada. PM05 cambió su selector de proveedor al contrato server-driven y la opción REST personalizada conserva la configuración por empresa. La ruta de ElegantHome instalada ya apunta a `/apps/installed/eleganthome/connections`.

Pendiente: unificar entradas de Proveedor y App Store en este mismo recorrido, permitir vincular/crear proveedor desde el asistente, probar antes de guardar, simular cambios con resolución y cubrir errores/cancelación móvil con API REST ficticia paginada. Por eso no se marca verificado.

PM06 increment: la conexión puede apuntar a un proveedor comercial predeterminado explícito, validado por empresa; queda vacío para apps que no son de proveedor. Se preserva el registro separado de conexión. Prueba API PostgreSQL rechazó un proveedor ajeno y migración temporal avanzó a `y2b3c4d5e6f7`. Aún falta unir también la entrada desde Apps y la resolución completa de discrepancias/confirmación.

PM06 update: el App Store ahora expone la sección Conexiones y navega al mismo editor REST/ElegantHome, conservando default_supplier_id del flujo del proveedor. Falta estado real de prueba/preview antes de guardar, simulación con resolución y validación visual.

Verificación visual local con comercio sintético: formulario Conexiones capturado en 360/768/1440 px; documentElement.scrollWidth coincide con viewport en cada medida. Capturas connection-form-*.png. El formulario muestra proveedor y moneda opcionales. No se guardó la configuración de prueba ni se contactó API externo.

## PM06 · prueba de borrador antes de persistir

`POST /integrations/test-draft` recibe los mismos campos del formulario, valida tenant, proveedor y app requerida, ejecuta la prueba actual del conector y no inserta la conexión ni guarda credenciales. Angular presenta resultado correcto/error y conserva URL, token y configuración para editar/reintentar; al cerrar y reabrir limpia el resultado anterior. No se guarda el token en localStorage.

Validación: test comercial PostgreSQL simula error 502, verifica respuesta recuperable y confirma que no se creó fila para el borrador; forma parte del caso **1 passed**. Angular integration-list spec **2/2 passed** y comprobó que el draft permanece al fallar; lint/build PASS. Rutas de prueba existentes de conexión guardada se conservan.

PM06 continúa parcial: falta walkthrough visual del flujo del App Store al editor, recuperación ante error real del proveedor simulado, preflight/mapping y simulación antes de confirmar sobre datos sintéticos. Sin conexiones externas reales.

## PM06 · ejemplos legibles en la homologación

Las sugerencias ahora devuelven `source_example` y `result_example` para escalares y listas, incluyendo `product.attributes.props/specs`, `variant.attributes` e imágenes. La tabla presenta el valor observado y el destino normalizado para cada campo, mientras mantiene edición y selección de keys existentes. Se recorta la vista de ejemplo a 180 caracteres. Pruebas de mapeo `test_integration_sync.py` + `test_catalog_attribute_provenance.py`: **42 passed**; spec IntegrationList **3/3 passed** incluyendo persistencia del borrador tras error y render de ejemplos. Lint/build PASS (warnings Sass y budgets ajenos).

Aún parcial: no se verificó el asistente de extremo a extremo en navegador. Sigue pendiente simular y confirmar cambios comparados antes de sincronizar.

## Actualización de validación local

Se añadió alta rápida de proveedor con permiso y conservación del formulario. Las pruebas Angular completas pasan. Sigue pendiente el recorrido visual completo de conexión, mapeo y confirmación con el proveedor simulado.

Chrome abrió la nueva conexión en 360, 768 y 1440 px sin desbordamiento horizontal. Capturas [360](../PM14/conexion-360.png), [768](../PM14/conexion-768.png) y [1440](../PM14/conexion-1440.png). El asistente completo con prueba de conexión, simulación y confirmación sigue pendiente de validación visual.

Chrome recorrió con API simulada el fallo 502, recuperación del borrador, prueba exitosa, guardado, sugerencias, confirmación de mapeo y simulación con confirmación. Se repitió en 360, 768 y 1440 px. Las pruebas HTTP de conectores y PostgreSQL verifican el backend por separado.

## Cierre local actualizado

El asistente se verificó en Chrome con API simulada a 360, 768 y 1440 px, incluido error, recuperación y confirmación. [Cierre](../PM15/cierre-local.md).
