# Regresión integrada · compilación 64

`scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres` terminó con código 0 con Angular 64, API local, PostgreSQL desechable y tienda Next local. [Comprobaciones](verificaciones.txt).

Se verificaron permisos y aislamiento, migraciones, inventario, compras, ventas, devoluciones, caja, fabricación, logística, informes y vista previa de tienda. La prueba HTTP con PostgreSQL pasó. El backend emitió advertencias de deprecación.

Angular completó build, lint y 338 pruebas en 106 archivos. Sass y los presupuestos de estilos emitieron advertencias durante el build.
