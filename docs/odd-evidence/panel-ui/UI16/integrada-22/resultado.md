# Regresión integrada local

`scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres` terminó con código 0 sobre la compilación Angular 22. Se usaron API local, PostgreSQL desechable, tienda Next local y empresas sintéticas.

- Pasaron la prueba HTTP comercial y las migraciones Alembic desde una base vacía.
- Los recorridos incluyeron ventas y cotizaciones, clientes y CRM, variantes y catálogo, inventario y traslados, compras y recepción, POS, devoluciones, facturación, fabricación y logística.
- Se comprobaron permisos, aislamiento entre empresas, idempotencia, saldos y reintentos en los escenarios del script.
- Se verificaron perfil de empresa, usuarios y roles, informes y vista previa del editor. La interfaz se midió a 360, 768 y 1440 px.
- La prueba HTTP emitió advertencias de deprecación de `datetime.utcnow()`.

[Capturas de esta ejecución](./)

Para repetir, definir `CHROME_PATH` y `LUMEFY_ANGULAR_DIST` apuntando a Chromium y a la carpeta `browser` de la compilación. Con Docker y la compilación standalone de Next disponibles, definir `LUMEFY_QA_START_STOREFRONT=1` y ejecutar el comando indicado desde la raíz. El script elimina el contenedor temporal al terminar.
