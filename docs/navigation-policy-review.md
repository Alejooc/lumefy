# Revisión de navegación y permisos

La [matriz](navigation-policy-audit.csv) compara rutas declaradas, incluidas rutas hijas resolubles por importación estática, con permisos heredados del menú. Los permisos separados por `|` son alternativos y los separados por `&` corresponden a niveles sucesivos. La comparación es estructural. Los guards especiales, permisos derivados, menú dinámico y API requieren pruebas adicionales.

## Diferencias revisadas

| Grupo | Motivo y verificación |
|---|---|
| Administración y sistema | Las rutas usan SuperuserGuard y la API exige acceso SaaS. El menú requiere manage_saas. La plantilla de empresa con `all` no concede ese permiso. |
| POS | PosAccessGuard consulta la configuración de POS. El menú combina permisos del grupo de ventas con pos_access. Validar terminal y aplicación habilitada en staging. |
| Ventas, facturas y logística | Los grupos incluyen permisos alternativos; las rutas aplican el permiso específico. Las pruebas de navegación cubren ventas, reportes e inventario. La API de facturas filtra tipos por rol y empresa. |
| Ecommerce | PermissionService deriva view_storefront de permisos de gestión y de manage_company. Las rutas de cobros y promociones conservan sus permisos específicos. La habilitación de la app se verifica con AppAccessGuard. |
| Tienda de apps | La ruta de consulta admite usuarios de empresa; el enlace de administración se muestra a manage_company. Las mutaciones requieren permisos propios en API. |
| Roles | Ruta, menú y API de roles requieren manage_users y manage_company. Solo quien gestiona la empresa puede asignar un rol con all o manage_company y modificar o eliminar usuarios con esos roles. Las cuentas de plataforma quedan protegidas. La asignación rechaza roles ajenos o inactivos. |

Fabricación se muestra en un grupo independiente con manage_inventory, que coincide con su ruta. La prueba de navegador verifica la denegación por URL de inventario a un usuario de ventas.

Chrome verifica las rutas `/commerce` y `/apps/ecommerce` con la aplicación habilitada y deshabilitada mediante una API ficticia. Quedan por validar usuarios con permisos personalizados y aplicaciones deshabilitadas en el recorrido integrado de [staging](odd-13-qa-staging-runbook.md).

El [recorrido de rutas](panel-route-smoke.json) comprueba 57 URL únicas en Chrome a 390 y 1440 px con permisos sintéticos. [La matriz de roles](panel-role-routes.json) comprueba acceso directo con plantillas del backend y roles personalizados. Ambos usan una API ficticia y requieren verificación integrada en staging.

La API rechaza tokens de recuperación, desafío MFA y tienda en rutas del panel. Una sesión de suplantación requiere sus datos de auditoría y versión de sesión.

La matriz API se genera con `scripts/audit_api_permissions.py` y `scripts/audit_role_api_matrix.py` (383 rutas, siete roles). `DENEGADO` incluye ausencia de permiso declarado o de permiso dinámico requerido; `PERMISO + REGLA*` y `AUTENTICADO + REGLA*` indican reglas adicionales de recurso, empresa, aplicación o estado. `CONFIGURABLE*` marca una acción cuyo permiso de gerencia depende de configuración; `PERMISO + CONFIG*` indica que el permiso basta solo cuando esa configuración lo exige. `AUTENTICADO*` y `SIN SESIÓN*` describen el nivel inicial de acceso, no certifican una operación comercial. `PERMISO DECLARADO` solo refleja guardas estáticas. La clasificación dinámica cubre acceso a facturas (`manage_sales`, `manage_inventory` o `manage_company`), reapertura POS (`manage_sales` y configuración habilitada), estadísticas POS (aplicación, sesión y alcance de sucursal/usuario), anulación POS (configuración de permiso de gerencia) y edición de usuarios (`manage_users`, además de comprobar el rol objetivo). No demuestra propiedad del registro, empresa activa ni transición válida. La revisión estática queda sin filas `REVISAR`, pero la validación integrada ODD-13 permanece bloqueada.

El smoke integrado local crea un perfil personalizado `create_sales + pos_access`: obtiene la API de sesiones y abre `/pos`, mientras `/sales` queda denegada por ausencia de `view_sales`. Esto comprueba una combinación real de guard de ruta y permiso API con JWT en PostgreSQL desechable; no cubre todos los perfiles ni sustituye staging.