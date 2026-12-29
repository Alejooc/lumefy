# Ventas integrada · compilación 59

La regresión ampliada terminó con código 0 contra la API y PostgreSQL desechables. Se creó una cotización con cliente rápido y variante, se reabrió y editó, se consultó el comprobante y la orden y se convirtió en pedido con reserva de variante. También se verificó el aviso y reintento de precios conservando los importes.

Las capturas se tomaron en Chromium a 360, 768 y 1440 px. [Edición en móvil](../../UI14/ventas-integrada-61/v2-cotizacion-editada-360-viewport.png) · [Recuperación de precios en escritorio](../../UI14/ventas-integrada-61/v2-error-preview-precios-1440-viewport.png) · [Comprobante en móvil](../../UI14/ventas-integrada-61/v2-comprobante-venta-360-viewport.png).

La ejecución utiliza `LUMEFY_CAPTURE_ONBOARDING=1`, `LUMEFY_QA_START_STOREFRONT=0` y `scripts/verify_integrated_panel.ps1 -SkipBuild` con la compilación Angular 59. La regresión con tienda local se registró por separado en [integrada-59](../integrada-59/resultado.md).
