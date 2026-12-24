# A01 · Moneda de ofertas

El defecto original etiquetaba 45000 COP como MXN y mostraba MXN para valores sin moneda. El formulario inicializa con la moneda de empresa, permite editar el código y exige declararlo si hay coste. Las fichas muestran el código o «Moneda sin declarar». Compras conserva su coste manual cuando la moneda difiere.

Chrome con API simulada verificó el envío COP y capturas [360](oferta-360.png), [768](oferta-768.png), [1440](oferta-1440.png). Angular 9/9 y prueba HTTP sobre PostgreSQL temporal correctas, incluidos COP, MXN, USD y rechazo sin moneda. La recarga se comprueba por lectura API. La consulta de diagnóstico de solo lectura está en `backend/scripts/diagnose_supplier_offer_currencies.sql`. No se modificaron históricos.
