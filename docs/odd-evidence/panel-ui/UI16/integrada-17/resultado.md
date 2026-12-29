# Regresión integrada local

Resultado correcto con la compilación Angular final, API local, PostgreSQL desechable y tienda Next local. El script terminó con código 0. Se usaron empresas y credenciales sintéticas.

- La prueba HTTP comercial con PostgreSQL pasó y Alembic aplicó las migraciones desde una base vacía.
- Los recorridos incluidos cubrieron ventas y cotizaciones, clientes y CRM, variantes y catálogo, inventario y traslados, compras y recepción, POS, devoluciones, facturación, fabricación y logística.
- Se comprobaron permisos de lectura y escritura, aislamiento entre empresas, idempotencia, saldos y reintentos en los escenarios del script.
- Se verificaron perfil de empresa, usuarios y roles, informes y vista previa del editor con la tienda local. La interfaz se midió a 360, 768 y 1440 px.
- La prueba HTTP emitió advertencias de deprecación de `datetime.utcnow()`.

[Capturas de esta ejecución](./)

Para repetir desde la raíz, definir `CHROME_PATH` y `LUMEFY_ANGULAR_DIST` apuntando a Chromium y a la carpeta `browser` de la compilación Angular. Con Docker y la compilación standalone de Next disponibles, definir `LUMEFY_QA_START_STOREFRONT=1` y ejecutar `scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres`. El script elimina el contenedor temporal al terminar.
