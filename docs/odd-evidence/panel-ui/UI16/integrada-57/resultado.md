# Regresión integrada local · compilación 57

`scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres` terminó con código 0. Se usaron Angular local, API local, PostgreSQL desechable y tienda Next local.

Las [comprobaciones](verificaciones.txt) incluyen migraciones, permisos, aislamiento, ventas, compras, inventario, caja, devoluciones, fabricación, logística y tienda. La limpieza del perfil temporal de Chrome emitió un aviso. No se realizaron operaciones de producción.

Para reproducir, establecer `LUMEFY_ANGULAR_DIST` en la carpeta `browser` de la compilación y `LUMEFY_QA_START_STOREFRONT=1`.
