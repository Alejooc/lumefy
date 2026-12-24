# Cierre local PM01–PM15

Validación del 24 de diciembre de 2026 con datos sintéticos y PostgreSQL temporal. Los resultados históricos de cada fila conservan el detalle de las pruebas anteriores.

## Regresión final

- Backend completo sobre PostgreSQL **635 passed y 31 subtests passed**.
- Angular **311 pruebas en 94 archivos**, lint y build correctos. El build conserva advertencias Sass y presupuestos de estilos.
- Storefront Next lint, build y 3 pruebas de compra correctos. El navegador de storefront pasó los recorridos con API simulada registrados en PM14.
- Migración de sandbox desde `a4d5e6f7a8c0` hasta `b5e6f7a8c0d1`, reversión y nueva aplicación verificadas. Una copia sintética se restauró con `pg_dump` y `pg_restore`.

## Piloto conectado

La prueba optativa `LUMEFY_RUN_PM_PILOT=1` en `tests/test_commercial_http_postgres.py` pasó con API, Angular, Next, PostgreSQL y dos proveedores HTTP locales. Verifica compras, recepción parcial, devolución y conciliación de stock, checkout contraentrega de dos variantes, asignación y seguimiento por línea, despacho y entrega. También verifica dos sincronizaciones de ElegantHome sintético con exclusión de Color y preservación de atributos manuales.

El editor probó un catálogo aislado y el ejemplo de cliente, recibió cambios solicitados, presentó otra versión y obtuvo publicación independiente. Dos empresas instalaron la app. Desinstalar A canceló su tarea, la reinstalación mantuvo la conexión pausada y la tarea antigua siguió cancelada. B conservó acceso hasta su propia desinstalación. Los eventos se entregaron a un receptor simulado con firma. Las notificaciones de ciclo de instalación se sustituyeron por un doble local. La retirada y restauración de versiones, junto con la evidencia de pruebas del editor, se verificaron en PostgreSQL.

Capturas conectadas en [360, 768 y 1440 px](../PM14/conectado/). La asociación opcional se muestra en [móvil](../PM14/conectado/compra-fuera-catalogo-360.png), [tableta](../PM14/conectado/compra-fuera-catalogo-768.png) y [escritorio](../PM14/conectado/compra-fuera-catalogo-1440.png). Se comprobó navegación con teclado y reflujo equivalente a 200 % en la ficha pública. Las capturas de los asistentes y del portal con API simulada permanecen en PM14.

## Límites

Los proveedores, el editor, los comercios y los eventos son sintéticos. La aceptación con proveedores reales y políticas de salida del entorno de destino requiere el procedimiento [ODD-13](../../../odd-13-qa-staging-runbook.md). No se realizaron operaciones en producción, pagos reales, envíos externos ni despliegues.
