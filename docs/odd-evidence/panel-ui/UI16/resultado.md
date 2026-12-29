# UI16 · Auditoría final local

**Verificada localmente.** La [matriz](../fase-2/matriz.json) distingue acceso, pantalla, tarea y rol. Contiene 1815 filas, sin pendientes ni errores del verificador.

| Panel | Verificadas | Excepciones justificadas | Abiertas |
|---|---:|---:|---:|
| [Comercio](../UI14/resultado.md) | 1588 | 133 | 0 |
| [SaaS](../UI15/resultado.md) | 92 | 2 | 0 |

Los informes de cada panel desglosan módulos y patrones. Las excepciones documentan tareas que no corresponden a la pantalla o al permiso.

## Evidencias

- [Capturas finales](cierre-final/rutas.json) de 135 rutas a 360, 768 y 1440 px, tomadas tras la última compilación. [Mediciones DOM](cierre-final/dom.json) incluyen 540 comprobaciones con el ancho adicional de 720 px.
- [Comparación](comparacion-final.json) con la referencia inicial. Faltan capturas iniciales a 768 px y cuatro rutas cambiaron de identificador de prueba.
- [Zoom real al 200 %](zoom-200/zoom.json) comprobó las 135 rutas únicas en Chrome con DPR 2 y escala visual 1. La [auditoría de zoom](zoom-audit.json) verificó capturas y reflujo sin desbordamientos.
- [Auditoría de objetivos táctiles](touch-audit.json) revisó las 46 rutas señaladas por el último análisis de tamaño. No quedaron controles HTML visibles señalados tras considerar sus etiquetas asociadas. Se excluyeron entradas internas de ng-select y controles ocultos.
- [Regresión](regresion-final.txt) aprobó 645 pruebas de backend y 31 subpruebas con PostgreSQL temporal. Angular aprobó 378 pruebas, lint y build. La regresión integrada usó API y tienda locales con datos sintéticos.
- Chrome verificó recorridos por rol, validación, guardado, cancelación y recuperación. Las pruebas concretas están enlazadas en la matriz.
- La [prueba de catálogo extenso](estres-catalogo/resultado.json) verificó 120 opciones, paginación, selección final y descarte de respuestas obsoletas a 360, 768 y 1440 px. Las capturas del desplegable están en la misma carpeta. Se corrigieron sus coordenadas al desplazar la página y cambiar el tamaño de ventana.

## Auditoría y reproducción

Desde la raíz del repositorio

```powershell
node scripts/build-panel-phase2-matrix.mjs
node scripts/merge-panel-phase2-visual.mjs
node scripts/compare-panel-visual.mjs cierre-final
node scripts/record-panel-phase2-audit.mjs
node scripts/audit-panel-phase2-evidence.mjs --report --complete
node scripts/audit-panel-phase2-touch.mjs
node scripts/audit-panel-phase2-operations.mjs
node scripts/audit-panel-phase2-zoom.mjs
node scripts/audit-panel-design.mjs --strict
.\scripts\verify_integrated_panel.ps1 -SkipBuild -TestPostgres
```

En `frontend_mantis` ejecutar `npm run lint`, `npm test -- --watch=false` y `npm run build`. La regresión completa de backend se ejecutó con una base PostgreSQL desechable mediante `LUMEFY_TEST_DATABASE_URL`.

La [auditoría de operaciones](auditoria-operaciones.json) contrastó 32 asociaciones específicas de planes, conteos, CRM, producción e impresión. Detectó referencias demasiado generales y corrigió su clasificación.

El verificador de integridad es independiente del generador de la matriz. Una copia con un ID duplicado produjo un error, como se esperaba. El análisis visual y las pruebas de interacción complementaron las comprobaciones automáticas. No hubo una segunda revisión humana independiente.

El ancho adicional de 720 px aproxima el reflujo. El zoom real se probó en Chrome local. No se comprobó el teclado virtual ni el contraste en un dispositivo físico. El build conserva advertencias de Sass y de presupuesto de estilos. El backend emitió advertencias de deprecación.
