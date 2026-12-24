# PM05 · contrato inicial reutilizable

- El backend expone `GET /integrations/connectors` con `provider_key`, versión, tipo, auth soportada, capacidades, `app_slug` y endpoints configurables.
- `custom_rest` no exige instalación de app. `eleganthome` conserva la exigencia de instalación activa por empresa. La resolución se consulta desde el catálogo del servidor; altas con claves no registradas reciben 422. Editar una fuente heredada que no cambia `provider_key` sigue permitido.
- La pantalla cambió el tipo fijo ElegantHome por lista del contrato; conserva las conexiones existentes y el adaptador antiguo. El servicio Angular consume la definición del servidor.
- `tests/test_integration_connectors.py`: **2 passed**. Angular lint y build PASS tras cambios de integración, compras y catálogo.

PM05 continúa parcial: no se ha verificado con un segundo servidor REST ficticio con paginación distinta ni con dos conexiones concurrentes en la misma empresa; tampoco se ha cubierto el ciclo de install/uninstall, cursores, horarios y credenciales de extremo a extremo.

PM05/PM06 increment: `IntegrationSource.default_supplier_id` is optional, tenant-validated on create/update, and has a nullable FK with `ON DELETE SET NULL`; it does not merge connection and provider records. The shared connection assistant now lets the admin choose that company's supplier. Migration `y2b3c4d5e6f7` applied to disposable PostgreSQL and is current head. The commercial PostgreSQL test verified contract discovery, custom REST source creation with local supplier, and rejection of another company's supplier. `test_commercial_http_postgres.py`: 1 passed (includes PM02, PM04). Angular product/purchase specs 9/9, lint/build PASS.

## Contrato ampliado · continuación 2026-12-23

El contrato server-driven ahora incluye entidades, rutas base por entidad, modos de paginación, límites (tamaño/peticiones, timeout y reintentos), eventos webhook y esquema inicial de configuración además de versión, autenticación, capacidades e instalación. La UI presenta entidades, auth y paginación del contrato; las credenciales y endpoints existentes siguen en la configuración de cada conexión, y el camino de ElegantHome sigue siendo compatible.

- `tests/test_integration_connectors.py`: **2 passed**, incluidos metadatos de ruta, límite, evento y esquema.
- `npm run lint`: PASS. Build Angular PASS con warnings Sass y presupuestos SCSS existentes.
- La prueba Angular del componente de integraciones no existe en el repositorio (ng test devolvió «No tests found»); queda pendiente añadirla o validar manualmente el contrato en navegador.

PM05 sigue parcial: falta segundo REST ficticio con paginación/formato distinto, conexiones dobles en una empresa y prueba completa del ciclo de instalación/credenciales/horario sin cambiar ElegantHome.

## PM05 · validaciones complementarias

- La prueba `test_custom_rest_vendor_envelope_flows_through_shared_integration_fetch` recorre el fetch compartido con una API REST ficticia `custom_rest`, envelope `results` + `paging.next`, ruta `/v3/items` y cursor `after`, sin código condicional por nombre de proveedor. Los dos formatos cursor del mismo pipeline quedan cubiertos. Suite connector + pagination: **6 passed**.
- El test HTTP PostgreSQL crea dos conexiones REST distintas en la misma empresa con rutas/auth/configuraciones diferentes, confirma que el token no aparece en respuesta y mantiene aislamiento del proveedor. Incluye contrato GET de servidor: entidades, ruta, límites, eventos, schema y paginación. Caso comercial PostgreSQL: **1 passed**.
- Se añadió spec real para el selector del contrato en Angular. **2/2 passed**. Build y lint PASS.

PM05 sigue parcial por el ciclo app-install completo y validación visual con navegador.

## Actualización de validación local

Se probó un segundo proveedor REST mediante HTTP local con paginación por páginas y cursor, y recuperación de 502. El contrato anuncia los modos soportados. Prueba `test_local_provider_contract.py` PASS. El ciclo visual de conexión con proveedor simulado sigue pendiente.

## Cierre local actualizado

El piloto utilizó dos servicios HTTP locales y la instalación por empresa. El contrato y la recuperación HTTP mantienen sus pruebas dirigidas. [Cierre](../PM15/cierre-local.md).
