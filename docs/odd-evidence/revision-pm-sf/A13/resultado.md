# A13 · Colecciones y filtros

Los filtros combinados exigen que talla y color coincidan en una variante disponible. Las facetas se calculan con las variantes compatibles. La cuadrícula cancela solicitudes antiguas al cambiar filtros y conserva la URL ante errores.

El piloto PostgreSQL consulta combinaciones de variantes y stock reservado. Chrome con catálogo sintético recorre 100 opciones, selección múltiple, historial y reintento. Capturas [360](filtros-360.png), [768](filtros-768.png) y [1440](filtros-1440.png).

La prueba rápida de dos cambios consecutivos detectó una pérdida de selección. Se conserva la última consulta de forma síncrona y se restaura al navegar por el historial. El recorrido completo de Chrome pasó con respuestas lentas, recarga y recuperación de error.
