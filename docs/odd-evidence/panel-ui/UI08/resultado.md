# UI08 · Auditoría de cierre

La auditoría automatizada independiente de los componentes inspecciona las declaraciones de rutas Angular y clasifica las excepciones públicas y los contenedores. Detectó 119 declaraciones, 109 con cabecera compartida y 10 excepciones justificadas, sin rutas sin clasificar. Véase [inventario](inventario-rutas.json).

Chrome local con API sintética comprobó 57 rutas de menú y sus interacciones, incluidos diálogos y restitución de foco en POS. La pasada final no detectó controles sin nombre ni objetivos táctiles pequeños según el umbral del auditor. La matriz de permisos ejecutó 220 casos de acceso directo sin fallos. Véanse [rutas](panel-route-smoke.json) y [roles](panel-role-routes.json).

La regresión integrada pasó con PostgreSQL desechable, Angular y una tienda Next local. Cubrió operaciones comerciales, inventario, permisos, aislamiento, recuperación y conciliación. La prueba de navegador adicional verificó errores, reintentos, pagos, recepción y devoluciones. Las pruebas Angular pasaron 318/318, lint y compilación finalizaron correctamente.

Las revisiones visuales utilizaron 360, 768 y 1440 px. Se comprobó también el reflujo equivalente a 200 % mediante un viewport de 720 px. La revisión utiliza emulación de Chromium. No incluye dispositivos físicos ni una revisión humana externa.

La compilación emite advertencias de Sass y presupuestos de estilos. El entorno de pruebas Angular también registra mensajes de análisis de hojas CSS, con las 318 pruebas aprobadas.

## Reproducción

Desde la raíz, ejecutar `node scripts/audit-panel-design.mjs --strict`. Para las comprobaciones de navegador, definir `CHROME_PATH` con un Chromium local y ejecutar `scripts/verify-invoice-panel.mjs` con `PANEL_ROUTE_AUDIT=1` y `PANEL_ROUTE_AUDIT_STRICT=1`, o con `PANEL_ROLE_AUDIT=1`. `PANEL_AUDIT_OUTPUT_DIR` permite conservar la salida fuera del repositorio.

La regresión integrada se ejecuta con `scripts/verify_integrated_panel.ps1` y `LUMEFY_QA_START_STOREFRONT=1`. Usar `-SkipBuild` después de compilar. Angular se valida desde `frontend_mantis` con `npm test -- --watch=false`, `npm run lint` y `npm run build`.
