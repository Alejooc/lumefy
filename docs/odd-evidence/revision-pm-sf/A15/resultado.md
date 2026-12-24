# A15 · Regresión integrada local

El piloto conectado usó FastAPI, Angular, Next, PostgreSQL desechable y proveedores HTTP simulados. Una referencia sincronizada y recibida pasó por publicación, búsqueda, cotización, pedido, preparación, empaque, despacho, entrega y cuenta. Se comprobaron devolución idempotente, reposición de existencias, competencia por la última unidad entre POS y tienda, aislamiento y conservación de referencias al desinstalar. Las notificaciones y pasarelas usaron dobles locales.

## Pruebas

- Backend completo con `LUMEFY_TEST_DATABASE_URL` temporal: 642 passed y 31 subtests passed.
- `LUMEFY_RUN_PM_PILOT=1 python -m pytest tests/test_commercial_http_postgres.py`: 1 passed, sin omisiones.
- Alembic en una base separada hasta `b5e6f7a8c0d1`, con verificación de revisión actual.
- Angular 315 pruebas en 94 archivos, lint y build correctos. El build conserva advertencias Sass y de presupuesto de estilos.
- Next lint, build, `node scripts/test-purchase-verification.mjs` y `LUMEFY_AUDIT_BROWSER=1 node scripts/verify-purchase-browser.mjs` correctos. Chrome recorrió búsqueda, filtro, ficha, carrito vacío, compra y recuperación con controles visibles. Se verificaron anchos 360, 768 y 1440.
- [Compra desde carrito vacío](compra-desde-carrito-vacio.png). Las evidencias específicas se enlazan desde A12, A13 y A14.
- Chrome verificó tema personalizado y nombre largo a 360, 768 y 1440 px, además del reflujo a 720 px equivalente a un escritorio de 1440 px al 200 %. [Móvil](tema-personalizado-360.png) · [Tableta](tema-personalizado-768.png) · [Escritorio](tema-personalizado-1440.png) · [Reflujo](tema-personalizado-720.png).

## Rendimiento de laboratorio

Se compararon tres cargas por ancho con caché deshabilitada, Chrome local y la misma API simulada. La referencia se compiló desde `HEAD` en una copia aislada, por lo que excluye cambios locales previos. Las medianas LCP fueron 152 → 104 ms a 360 px y 124 → 104 ms a 1440 px. CLS fue 0 → 0 y 0,000671 → 0,000421 respectivamente. Son mediciones locales sensibles a la carga del equipo.

[Datos HEAD](rendimiento-head.json) · [Datos locales](rendimiento-local.json)

## Alcance externo

Dispositivos físicos, lector de pantalla real, proveedor, pasarela, correo y entorno de staging quedan sujetos a [ODD-13](../../../odd-13-qa-staging-runbook.md). No se realizaron operaciones reales ni despliegues.
