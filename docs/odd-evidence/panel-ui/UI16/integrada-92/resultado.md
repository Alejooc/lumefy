# Regresión integrada local 92

Se ejecutó `scripts/verify_integrated_panel.ps1 -SkipBuild -TestPostgres` con el build Angular 92, PostgreSQL desechable y storefront local. El proceso terminó con código 0. Se aplicaron las migraciones y pasó la prueba HTTP comercial en PostgreSQL. Las comprobaciones del navegador y API se realizaron con empresas y operaciones sintéticas.

[Resultados de los recorridos](verificaciones.txt)

La exportación CSV de ventas se comprobó con búsqueda, sucursal y filtro operativo. También se verificó la actualización del perfil propio de plataforma y la restricción de edición de otros usuarios. La suite Angular 92 pasó 350 pruebas en 107 archivos, además de lint y build. Las advertencias de estilos existentes permanecen. Los cambios posteriores al build requieren su propia regresión.
