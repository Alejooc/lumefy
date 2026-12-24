# A05 · Compras

La ficha móvil muestra cantidades recibidas y devueltas, saldo retornable, SKU, variante e importes. La fecha usa la zona de empresa disponible. El formulario identifica el origen del coste durante la edición y conserva costes existentes al cambiar de proveedor. Los históricos no almacenan el origen ni una moneda por orden, por lo que no se infieren.

Angular 16 pruebas dirigidas y build correctos. Chrome con datos sintéticos comprobó ficha y apertura de devolución en [360](compra-360.png), [768](compra-768.png) y [1440](compra-1440.png). La prueba HTTP PostgreSQL comercial verificó dos recepciones, repetición concurrente, devolución y crédito, y rechazo por exceso.
