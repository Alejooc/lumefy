# PM08 · moneda, precio y publicación

Revisado el almacenamiento de `IntegrationProductPrice` y la resolución de listas comerciales. La sincronización conserva snapshots de proveedor aparte del precio interno; productos existentes no cambian su precio/costo ya establecido. La moneda ya no se presume COP al faltar configuración: queda nula. Se agregó la moneda declarada al formulario de conexión y la regla de precio solo consume el snapshot si la moneda de origen y la lista coinciden exactamente; no se hace conversión implícita.

Validación dirigida adicional: precios/moneda/sync: **52 passed, 1 skipped**. Se añadió cobertura que comprueba dos snapshots de fuentes distintas para un mismo producto local sin mezclar valor ni coste. El test PostgreSQL de persistencia se omite porque `LUMEFY_TEST_DATABASE_URL` no está configurada en este entorno. Angular lint/build PASS (confirmado durante PM07); el build mantiene warnings existentes Sass `@import` y budgets de estilos. Sin prueba visual 360/768/1440 ni flujo tienda/POS concurrente; PM08 sigue parcial.

## Actualización de validación local

Se añadió la consulta de fuentes de precio, coste medio ponderado, margen sobre venta y recargo sobre coste, con moneda y vigencia. La ficha muestra valores por fuente y publicación. `test_product_pricing_sources.py` PASS. Falta la prueba concurrente de última unidad POS/tienda y la revisión visual de esta ficha.

## Verificación posterior

La prueba HTTP con PostgreSQL compite por una unidad entre POS y checkout de tienda. Solo una operación resulta exitosa y el disponible final es cero. La ficha resuelve el precio regular con la lista de la tienda y conserva la prioridad del precio explícito. Pruebas dirigidas PASS.

Chrome verificó la ficha de precios en 360, 768 y 1440 px con datos simulados. Capturas [360](../PM14/precios-360.png), [768](../PM14/precios-768.png) y [1440](../PM14/precios-1440.png). Queda pendiente verificar la política de fuentes desactualizadas en el flujo completo.

La conexión permite definir vigencia máxima de precios en minutos. Una fuente vencida queda excluida de las listas que consultan valores externos y se identifica en la ficha. Sin límite configurado se conserva el comportamiento anterior. Las pruebas cubren fecha ausente, futura, límite y exclusión de snapshots vencidos.

## Cierre local actualizado

Se conservan las pruebas de concurrencia, vigencia y precio publicado. El piloto conectó carrito, checkout y conciliación de existencias. [Cierre](../PM15/cierre-local.md).
