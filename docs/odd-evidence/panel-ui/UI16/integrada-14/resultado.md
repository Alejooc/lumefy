# Regresión integrada local

Resultado correcto con la compilación Angular de cierre, API local, PostgreSQL desechable y tienda Next local. El script terminó con código 0. Se usaron empresas y credenciales sintéticas.

- PostgreSQL temporal y prueba de concurrencia y aislamiento aprobados.
- Ventas, clientes y CRM, variantes y catálogo, inventario y traslados, compras y recepción, POS, devoluciones, facturación, fabricación y logística aprobados.
- Permisos de lectura y escritura, aislamiento entre empresas, idempotencia, saldos y reintentos comprobados en los escenarios del script.
- Perfil de empresa, usuarios y roles, informes y vista previa del editor comprobados. La tienda local se inició para la vista previa.
- [Capturas integradas](./) · [Resultados de navegador](panel-ui/)

Reproducción desde la raíz, con `CHROME_PATH` apuntando a Chromium y `LUMEFY_ANGULAR_DIST` a la carpeta `browser` de la compilación. Definir `LUMEFY_QA_START_STOREFRONT=1` y ejecutar `scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres`. El script prepara y elimina su entorno de prueba.
