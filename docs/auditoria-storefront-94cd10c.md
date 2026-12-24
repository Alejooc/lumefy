# Storefront · Auditoría del recorrido de compra

> **Cierre local.** La [auditoría independiente A01–A15](auditoria-proveedores-integraciones-marketplace-sf.md) verificó SF07, SF04, SF01 y SF13. La aceptación externa se mantiene en [ODD-13](odd-13-qa-staging-runbook.md).

[Plan de Lumefy](LUMEFY-ODD.md) · Referencia de producción [94cd10c](https://github.com/Alejooc/lumefy/commit/94cd10cc8e4dfe640121d9982157ccc0c0439d8d) · 23 de diciembre de 2026

## Decisión y alcance

Primero corregir lo que cambia la interpretación de un pedido, un cobro o una entrega. Después reducir los pasos y mejorar la presentación de la compra. Mantener la marca, la configuración por tienda y el comportamiento de los módulos internos ya verificados.

**Prueba de navegador.** Next.js compilado localmente y Chrome con ventanas de 360 × 800 y 1440 × 900. API simulada a partir de `storefront_nextmerce/scripts/measure-storefront.mjs` y `verify-purchase-browser.mjs`. Una tienda ficticia COP, un producto destacado, blanco 160 con 3 unidades a $100.000 y azul 190 agotado a $110.000. Se probó el buscador, se abrieron las rutas de resultados y colección directamente, se aplicó talla 160 y se abrió la ficha. Se cambió de color, se recargó la ficha y se agregó el blanco mediante el botón real. El carrito persistió al navegar. En cada ancho se completó el formulario, con una creación de pedido y un intento manual registrados por el simulador. Se vació el carrito y se vio la confirmación. Se usaron rutas directas entre algunas pantallas, sin medir conversión ni tiempo de compra.

**Posventa.** Se abrió el enlace para invitados y se probó aparte una sesión ficticia de cliente. Se representaron los estados públicos en la cuenta, sin ejecutar un despacho físico. Rechazo, flete pendiente y flete cotizado se visualizaron mediante parámetros controlados de retorno. La prueba de rechazo partió de un carrito vacío. El escenario de cotización no incluía enlace firmado. Se leyó el código de API, modelos, logística y trabajador de correos. Quedan por probar en conjunto un pedido persistido, el transportista, la pasarela, el buzón y los dispositivos físicos. No se enviaron pedidos, eventos comerciales ni correos a producción.

**Evidencia.** 23 pares de capturas y [medidas de pantalla y posición de acciones](odd-evidence/storefront-94cd10c/medidas.csv). Los PNG muestran la página completa. La posición vertical se midió desde el comienzo del documento en píxeles CSS. Las medidas describen este tema y catálogo. El contenido simulado no permite concluir que un importe, una imagen, una marca o el recuento de un filtro sea incorrecto en el catálogo real.

**Pruebas independientes.** PostgreSQL 15 desechable, 45 pruebas y 5 subpruebas aprobadas. En `backend/tests` se ejecutaron los nueve archivos `test_storefront_reservation_postgres.py`, `test_storefront_shipping_quote_postgres.py`, `test_storefront_fulfillment.py`, `test_storefront_payment_flows.py`, `test_storefront_payment_notifications.py`, `test_storefront_validations.py`, `test_storefront_late_callback_postgres.py`, `test_sale_lifecycle_policy.py` y `test_storefront_checkout_response.py`. Se invocó además el mapeo real para los nueve estados de venta. Aprobar esas pruebas conserva comportamientos antiguos, incluido el de cancelación.

## Tablero de ejecución para Luna

Orden obligatorio de esta fase. P0 indica información comercial incorrecta o riesgo de duplicar una operación. P1 indica una barrera de compra o seguimiento. P2 indica claridad y presentación. El orden de los apartados siguientes sigue el viaje del cliente. Actualizar **esta tabla** por orden de ejecución y continuar sin parar al cerrar una fila. En cada fila registrar cambios, comandos, resultado, enlaces y bloqueo concreto si lo hay.

| Orden | ID | Resultado | Estado | Evidencia posterior |
|---|---|---|---|---|
| 1 | [SF08](#sf08) | P0 · Mensajes de pago y flete fiables | Verificada local | [antes](odd-evidence/storefront-94cd10c/por-cotizar-360.png) · [después 360](odd-evidence/storefront-implementado/SF08/despues/confirmacion-360.png) · [768](odd-evidence/storefront-implementado/SF08/despues/confirmacion-768.png) · [1440](odd-evidence/storefront-implementado/SF08/despues/confirmacion-1440.png) |
| 2 | [SF11](#sf11) | P0 · Estado de pedido coherente con logística | Verificada local | [móvil 360](odd-evidence/storefront-implementado/SF11/despues/pedidos-360.png) · [768](odd-evidence/storefront-implementado/SF11/despues/pedidos-768.png) · [escritorio 1440](odd-evidence/storefront-implementado/SF11/despues/pedidos-1440.png) |
| 3 | [SF03](#sf03) | P0 · Eliminar valoraciones inventadas | Verificada local | [catálogo 360](odd-evidence/storefront-implementado/SF03/despues/catalogo-360.png) · [768](odd-evidence/storefront-implementado/SF03/despues/catalogo-768.png) · [1440](odd-evidence/storefront-implementado/SF03/despues/catalogo-1440.png) |
| 4 | [SF09](#sf09) | P0 · Recuperar pagos sin duplicar compras | Verificada local | [fallo 360](odd-evidence/storefront-implementado/SF09/despues/fallo-360.png) · [carrito restaurado 360](odd-evidence/storefront-implementado/SF09/despues/carrito-restaurado-360.png) · [768](odd-evidence/storefront-implementado/SF09/despues/carrito-restaurado-768.png) · [1440](odd-evidence/storefront-implementado/SF09/despues/carrito-restaurado-1440.png) |
| 5 | [SF10](#sf10) | P1 · Abrir el pedido como invitado o cliente | Verificada local | [pedidos 360](odd-evidence/storefront-implementado/SF10/despues/pedidos-360.png) · [detalle 360](odd-evidence/storefront-implementado/SF10/despues/detalle-360.png) · [768](odd-evidence/storefront-implementado/SF10/despues/detalle-768.png) · [1440](odd-evidence/storefront-implementado/SF10/despues/detalle-1440.png) |
| 6 | [SF12](#sf12) | P1 · Seguimiento de paquetes y entrega | Verificada local | [detalle 360](odd-evidence/storefront-implementado/SF12/despues/detalle-360.png) · [768](odd-evidence/storefront-implementado/SF12/despues/detalle-768.png) · [1440](odd-evidence/storefront-implementado/SF12/despues/detalle-1440.png) |
| 7 | [SF07](#sf07) | P1 · Checkout comprensible y accesible | Verificada local | [A12](odd-evidence/revision-pm-sf/A12/resultado.md) |
| 8 | [SF06](#sf06) | P1 · Carrito y resumen sin fricción | Verificada local · síntesis | [360](odd-evidence/storefront-implementado/SF06/despues/carrito-360.png) · [768](odd-evidence/storefront-implementado/SF06/despues/carrito-768.png) · [1440](odd-evidence/storefront-implementado/SF06/despues/carrito-1440.png) · [vacío](odd-evidence/storefront-implementado/SF06/despues/carrito-vacio-360.png) |
| 9 | [SF05](#sf05) | P1 · Variante, disponibilidad y acción de compra | Verificada local · síntesis | [producto 360](odd-evidence/storefront-implementado/SF05/despues/producto-360.png) · [agotado 360](odd-evidence/storefront-implementado/SF05/despues/producto-agotado-360.png) · [768](odd-evidence/storefront-implementado/SF05/despues/producto-768.png) · [1440](odd-evidence/storefront-implementado/SF05/despues/producto-1440.png) |
| 10 | [SF02](#sf02) | P1 · Resultados y recuperación de búsquedas | Verificada local · síntesis | [búsqueda vacía 360](odd-evidence/storefront-implementado/SF02/despues/busqueda-vacia-360.png) · [768](odd-evidence/storefront-implementado/SF02/despues/busqueda-vacia-768.png) · [1440](odd-evidence/storefront-implementado/SF02/despues/busqueda-vacia-1440.png) |
| 11 | [SF04](#sf04) | P1 · Colección y filtros | Verificada local | [A13](odd-evidence/revision-pm-sf/A13/resultado.md) |
| 12 | [SF01](#sf01) | P2 · Buscador y sugerencias | Verificada local | [A14](odd-evidence/revision-pm-sf/A14/resultado.md) |
| 13 | [SF13](#sf13) | P1 · Regresión local y aceptación externa separadas | Verificada local | [A15](odd-evidence/revision-pm-sf/A15/resultado.md) |

## SF01

**Verificada local en A14.** [Resultados](odd-evidence/revision-pm-sf/A14/resultado.md) y [capturas posteriores](odd-evidence/storefront-implementado/SF01/revision-auditada/).

### Buscar desde la cabecera

[sugerencias 360](odd-evidence/storefront-94cd10c/sugerencias-360.png) · [sugerencias 1440](odd-evidence/storefront-94cd10c/sugerencias-1440.png)

**Observado.** Al escribir «sabanas» aparecen sugerencias en ambos tamaños. En móvil el encabezado ocupa varias líneas. La tarjeta repite el título cuando la descripción es idéntica y ofrece poca información para elegir. En escritorio, un bloque de marcas vacío resta espacio a los productos y la acción para ver todo queda en la columna secundaria.

**Hacer y comprobar.** Priorizar nombre, foto, precio según variante y disponibilidad real. Evitar repetir la descripción y ocultar grupos vacíos. Situar «Ver resultados» al alcance con el teclado virtual abierto. Comprobar Enter, flechas, Escape, retorno de foco, borrar búsqueda reciente, acentos, SKU, búsqueda vacía y respuestas invertidas por latencia. Cubrir selección de sugerencia y envío de consulta desde la cabecera sin navegación directa en la prueba final. Revisar `src/components/Header/SearchModal.tsx` y `Header/index.tsx`.

## SF02

### Resultados y búsqueda sin coincidencias

[buscar 360](odd-evidence/storefront-94cd10c/buscar-360.png) · [buscar 1440](odd-evidence/storefront-94cd10c/buscar-1440.png) · [vacio 360](odd-evidence/storefront-94cd10c/vacio-360.png) · [vacio 1440](odd-evidence/storefront-94cd10c/vacio-1440.png)

**Observado.** La búsqueda directa por URL deja el campo con su texto de ejemplo. El espacio superior y «Home / Productos» empujan la cuadrícula hacia abajo. Se leen «Mas recientes», «1 resultados» y «Mostrando 0-0 de 0 resultados». El vacío recomienda cambiar filtros sin ofrecer una acción en ese bloque. En móvil «Elegir opciones» cubre parte de la imagen.

**Hacer y comprobar.** Respetar la decisión de mantener solo el orden y la cuadrícula, sin reintroducir dos encabezados de búsqueda. Conservar la consulta en el buscador. Compactar la cabecera, traducir «Inicio», corregir tildes y pluralización y presentar un único estado vacío. Ofrecer editar consulta, limpiar filtros si existen o explorar catálogo. Asegurar acceso táctil a la ficha sin depender de hover. Probar 0, 1 y más de una página, nombre largo, lista y cuadrícula, volver desde la ficha conservando orden, consulta y desplazamiento. Revisar `ShopWithSidebar`, `Shop` y el componente de migas de navegación.

**Ejecución local · síntesis.** La barra de búsqueda refleja `q` al abrir o navegar por una URL de resultados. Se corrigieron «Búsqueda», tildes de ordenamiento y el conteo/plural (0-0 de 0 productos), y el estado vacío anuncia resultados y permite explorar el catálogo o editar la búsqueda conservando la consulta. Chrome probó URL directa `?q=sin-coincidencias`, persistencia en el campo, contador, estado vacío y salida accesible; 360/768/1440 sin overflow. `npm run lint`, `npm run build` y `node scripts/verify-purchase-browser.mjs` PASS. Capturas inspeccionadas en `odd-evidence/storefront-implementado/SF02/despues/busqueda-vacia-{360,768,1440}.png`. La API es simulada: paginación extensa, nombre largo y persistencia de posición tras abrir ficha requieren una corrida dedicada con backend de prueba.

## SF03

### Valoraciones y confianza

[buscar 360](odd-evidence/storefront-94cd10c/buscar-360.png) · [buscar 1440](odd-evidence/storefront-94cd10c/buscar-1440.png)

**Confirmado en código y pantalla.** El artículo de prueba sin opiniones muestra cinco estrellas y «(24)». En `src/lib/product-view-model.ts:42`, `reviews: product.is_featured ? 24 : 12` asigna cantidades por promoción. La presentación también se reutiliza en vista rápida, lista e inicio.

**Ejecución SF03 · 2026-12-23.** Eliminé el conteo sintético de productos destacados/no destacados y los datos `reviews` de tarjetas/demo/estado inicial. Quité estrellas de grid, lista, mejores vendidos y testimonios configurables (no existe fuente de puntuación). Vista rápida mantiene solo disponibilidad real. El JSON-LD de producto ya no tenía `aggregateRating` ni `reviewCount`, y sigue sin publicarlos. `npm run lint`, `npm run build` PASS. Browser con 1 producto destacado y otro normal confirma cero iconos de estrellas y cero texto de reseñas en catálogo/vista rápida; tres anchos, overflow de recorrido PASS. Capturas `docs/odd-evidence/storefront-implementado/SF03/despues/`. No se creó un sistema de reseñas.

**Hacer y comprobar.** Eliminar las cantidades inventadas y las estrellas estáticas de `Shop/SingleGridItem`, `Shop/SingleListItem`, `Common/QuickViewModal` y `Home/BestSeller/SingleItem`. Revisar datos estructurados. Si no existe una fuente fiable, ocultar la valoración completa sin crear un nuevo sistema de reseñas. Probar con y sin destacado, sin datos y con cero opiniones. Si ya existe una fuente, mostrar únicamente promedios y recuentos reales del producto.

## SF04

**Verificada local en A13.** [Resultados](odd-evidence/revision-pm-sf/A13/resultado.md) y [capturas posteriores](odd-evidence/storefront-implementado/SF04/revision-auditada/).

### Colección y filtros

[coleccion 360](odd-evidence/storefront-94cd10c/coleccion-360.png) · [coleccion 1440](odd-evidence/storefront-94cd10c/coleccion-1440.png) · [filtros 360](odd-evidence/storefront-94cd10c/filtros-360.png) · [filtros 1440](odd-evidence/storefront-94cd10c/filtros-1440.png) · [filtrado 360](odd-evidence/storefront-94cd10c/filtrado-360.png) · [filtrado 1440](odd-evidence/storefront-94cd10c/filtrado-1440.png)

**Observado.** La talla 160 actualizó `?size=160` y apareció como filtro activo en ambos tamaños. A 360 el panel repite «Filtros» y parte de la cabecera y del botón flotante permanecen visibles detrás. En escritorio se mantienen secciones sin opciones útiles. La etiqueta «Talla» del listado cambia a «Medida» en la ficha.

**Hacer y comprobar.** Respetar la configuración del atributo. Evitar controles redundantes y grupos vacíos, limitar listas largas con desplazamiento interno y asegurar un único panel activo, cierre por Escape, foco y restauración del scroll. Conservar filtros inmediatos y limitar el indicador de carga a productos. Probar con 100 opciones, cambios rápidos, atrás/adelante, fallo de red y reintento. Con datos reales de prueba, exigir que color y medida coincidan en una misma variante con existencia vendible. El simulador de esta auditoría solo acredita interacción y URL.

**Ejecución local · parcial.** Se quitó el rótulo redundante dentro del drawer, «Limpiar filtros» queda como acción única, y el panel móvil ahora se expone como diálogo accesible, bloquea el scroll de fondo, cierra con Escape y restaura el foco al botón de apertura; el cierre conserva el overflow anterior. El harness Chrome probó abrir/cerrar por teclado a 360 px junto con el recorrido SF02/SF05 y lint/build PASS. Captura del panel: `odd-evidence/storefront-implementado/SF04/despues/filtros-panel-360.png`. Sin prueba de 100 facetas, selección rápida, atrás/adelante o error/reintento; falta probar filtros y disponibilidad de variante contra API/PostgreSQL.

## SF05

### Ficha y elección de variante

[producto 360](odd-evidence/storefront-94cd10c/producto-360.png) · [producto 1440](odd-evidence/storefront-94cd10c/producto-1440.png) · [agotado 360](odd-evidence/storefront-94cd10c/agotado-360.png) · [agotado 1440](odd-evidence/storefront-94cd10c/agotado-1440.png) · [agregar 360](odd-evidence/storefront-94cd10c/agregar-360.png) · [agregar 1440](odd-evidence/storefront-94cd10c/agregar-1440.png)

**Observado.** Blanco 160 muestra SKU-1, 3 unidades y $100.000. Azul actualiza SKU-2, $110.000 y «Agotado» e impide agregar. Preservar esa protección. La ficha mantiene medidas incompatibles en gris tenue y el indicador de agotado sigue verde. La miniatura repite la única imagen. «Agregar al carrito» comienza en y=1362 en móvil y 985 en escritorio. El aviso de agregado trunca el nombre.

**Hacer y comprobar.** Reducir espacio anterior a la compra, omitir miniatura redundante y mantener precio, estado, variante y acción juntos. Probar una barra de compra compacta en móvil cuando la acción quede fuera de vista, sin tapar contenido ni chat. Distinguir agotado por texto y color. Mostrar las medidas comprables del color elegido y explicar si no hay ninguna. Mantener borde tenue para blanco y financiación antes del SKU si está habilitada. Asegurar que ficha, vista rápida, aviso y carrito comparten variante y precio. Probar producto simple, tres colores, dos medidas, inventario agotado entre selección y pago y cantidades superiores a disponibilidad. Revisar `ShopDetails`, `QuickViewModal` y Redux.

**Ejecución local · sintética.** El catálogo deja de crear una segunda miniatura ficticia cuando el producto no tiene galería. En la ficha, la disponibilidad de variante usa inventario vendible, la medida incompatible se deshabilita y el agotado se distingue en rojo; se añadió barra móvil de compra que aparece al salir el CTA principal de la vista y conserva variante/precio. Chrome recorrió blanco 160 (SKU, $100.000, 3 unidades), azul 160 agotado ($110.000), medida 190 agotada, límite de cantidad 3 y agregado desde la barra al carrito; la línea persistida conserva `v-white-160`, precio $100.000 y cantidad 3. Capturas posteriores inspeccionadas a 360/768/1440 y agotado a 360. `npm run lint`, `npm run build` y `node scripts/verify-purchase-browser.mjs` PASS. La API y el inventario fueron simulados; falta repetir compra concurrente contra backend/PostgreSQL de prueba.

## SF06

### Carrito

[carrito 360](odd-evidence/storefront-94cd10c/carrito-360.png) · [carrito 1440](odd-evidence/storefront-94cd10c/carrito-1440.png) · [pospago 360](odd-evidence/storefront-94cd10c/pospago-360.png) · [pospago 1440](odd-evidence/storefront-94cd10c/pospago-1440.png)

**Observado.** Se conserva «Blanco · 160» en la línea. En móvil se repiten «Carrito» y «Tu carrito». El nombre queda pegado al subtotal en el resumen. En escritorio el resumen se apila abajo a la izquierda con espacio libre a la derecha. «Ir al checkout» comienza en y=1022 y 936 respectivamente. Al quedar vacío aún aparece «Vaciar carrito».

**Hacer y comprobar.** Mostrar «Continuar al pago» con subtotal visible, aclarar envío pendiente de cálculo y dar separación a nombres, cantidades e importes. Alinear el resumen junto a las líneas en escritorio cuando haya ancho. Ocultar acciones sin efecto en vacío. Verificar dos variantes del mismo producto, eliminación y recuperación, recarga, cambio de tienda, precio actualizado y límite de stock. No borrar líneas nuevas al regresar de un pago anterior. Revisar `Cart`, resumen y carrito lateral.

**Ejecución local · sintética.** El resumen ahora distingue subtotal de precio final y avisa que precios finales/envío se confirman en checkout; el CTA dice «Continuar al pago». En escritorio el resumen se alinea a la derecha; el carrito elimina el control de vaciado cuando está vacío y desactiva disminuir en cantidad 1. Chrome probó dos variantes del mismo producto, tope de stock, eliminación de una línea, recarga/persistencia, vaciado y estado vacío. Una cesta con $100 local recibió $125 en preview y la pasarela sandbox sintética recibió 125 desde la orden. Sin overflow a 360/768/1440; `npm run lint`, `npm run build` y `node scripts/verify-purchase-browser.mjs` PASS. Capturas posteriores arriba. La API fue simulada; la integración real/PostgreSQL sigue pendiente junto con SF07 porque no está configurado `LUMEFY_TEST_DATABASE_URL`.

## SF07

**Verificada local en A12.** [Resultados](odd-evidence/revision-pm-sf/A12/resultado.md) y [capturas posteriores](odd-evidence/storefront-implementado/SF07/revision-auditada/).

### Dirección, envío y compra

[checkout 360](odd-evidence/storefront-94cd10c/checkout-360.png) · [checkout 1440](odd-evidence/storefront-94cd10c/checkout-1440.png) · [datos 360](odd-evidence/storefront-94cd10c/datos-360.png) · [datos 1440](odd-evidence/storefront-94cd10c/datos-1440.png)

**Observado.** Con una sola línea se midieron 3458 px de documento en móvil. «Actualizar resumen» aparece en y=2622 y «Finalizar compra» en y=2684. En escritorio ambos empiezan en y=1286. Notas y cupón ocupan espacio antes de la decisión. El formulario llama «Datos de facturación» al bloque que recoge la dirección de entrega. La respuesta ficticia de envío a cero sin indicadores de cotización muestra «Gratis». Esto requiere comprobar la respuesta de la API para cada destino.

**Hacer y comprobar.** Diferenciar contacto, destino, envío y pago. Plegar notas y cupón, mejorar autocompletado y tildes. Mantener el total y una única acción principal accesibles, con foco en el primer error. Explicar cuándo se recalcula el resumen. Verificar que solo se indique «Gratis» si está confirmado. Probar sin cobertura, retiro si está habilitado, flete fijo, cotización, cambio de dirección durante cálculo, cupón expirado, impuestos, teclado abierto y error recuperable. Comparar variante, unidades, moneda y redondeos entre carrito, preview, orden y pasarela con la API real de prueba. Revisar `Checkout/index.tsx`.

**Ejecución local · parcial.** Se cambió el encabezado a «Contacto y dirección de entrega», se agregaron autocompletado y restricciones HTML para los datos requeridos, notas/cupón plegables, una sola acción y foco al aviso de error. El resumen deja «Pendiente de confirmar» si el preview no trae método de envío; muestra «Gratis» solo cuando el servidor devuelve método seleccionado y costo 0. Chrome con datos sintéticos completó checkout manual a 360/768/1440 sin overflow; verificó el estado de flete sin método, cambio de dirección reflejado en preview, campos/tabulación, una CTA y consistencia de cantidad entre preview y pedido. Capturas posteriores enlazadas arriba. `npm run lint`, `npm run build` y `node scripts/verify-purchase-browser.mjs` PASS. No se verificaron aquí retiro, cobertura, tarifa fija, cambio durante una respuesta lenta, cupón vencido, impuestos ni teclado virtual. No hay PostgreSQL de prueba configurado (`LUMEFY_TEST_DATABASE_URL` vacío y sin cliente/servicio local), así que falta comparar preview/pedido/pasarela contra la API real de pruebas. SF07 permanece abierto; se avanza a SF06 mientras ese entorno externo siga faltando.

## SF08

### Resultado de pago y cotización de envío

[confirmacion 360](odd-evidence/storefront-94cd10c/confirmacion-360.png) · [confirmacion 1440](odd-evidence/storefront-94cd10c/confirmacion-1440.png) · [por-cotizar 360](odd-evidence/storefront-94cd10c/por-cotizar-360.png) · [por-cotizar 1440](odd-evidence/storefront-94cd10c/por-cotizar-1440.png) · [cotizado 360](odd-evidence/storefront-94cd10c/cotizado-360.png) · [cotizado 1440](odd-evidence/storefront-94cd10c/cotizado-1440.png) · [rechazo 360](odd-evidence/storefront-94cd10c/rechazo-360.png) · [rechazo 1440](odd-evidence/storefront-94cd10c/rechazo-1440.png)

**Confirmado.** El encabezado fijo «Pedido confirmado» aparece junto a «En confirmación» y también con «Pago no completado». Se muestran `pending`, `manual_transfer` y `shipping_quote_required`. Con este último valor la página dice que espera la confirmación del pago cuando todavía falta calcular el envío. El backend devuelve ese valor en `backend/app/api/v1/endpoints/storefront.py`. En la vista de flete cotizado sin enlace válido se invita a continuar sin una acción de pago disponible.

**Código.** Revisar `src/app/(site)/checkout/success/page.tsx`, `MailSuccess/index.tsx`, `QuotePaymentResume` y `storefront_checkout_response.py`. La página inicializa datos de presentación desde la URL y consulta al proveedor en el caso Wompi con identificador. El componente agrupa `approved_partial` con pagos completos. Separar la presentación del estado verificado y de los eventos de analítica. Esto no demuestra que se haya cobrado ni modificado una venta en el servidor.

| Estado verificado | Qué debe entender el comprador | Acción |
|---|---|---|
| Sin verificación o consulta fallida | Se está comprobando el resultado | Consultar otra vez de forma acotada y ofrecer ayuda |
| Flete por cotizar | La tienda debe calcular el envío y el total puede cambiar | Indicar el canal previsto y cómo consultar la cotización |
| Flete cotizado | Coste, total actualizado y vigencia | Reanudar con enlace válido o solicitar ayuda si expiró |
| Transferencia pendiente | Pedido recibido, pago pendiente | Instrucciones fiables, importe y referencia |
| Contraentrega | Importe a pagar al recibir | Consultar el pedido |
| Aprobación parcial | Solo se ha aprobado una parte | Mostrar saldo únicamente si está verificado y seguir la política existente |
| Rechazado o vencido | El pago no se completó | Recuperar según SF09 |
| Aprobado | Pago confirmado por fuente autorizada | Abrir el pedido y explicar el siguiente paso |

**Cierre.** Título, mensaje, total y acción deben concordar. No presentar una aprobación solo por los parámetros de retorno. No exponer mensajes privados ni instrucciones sensibles en URLs, historial o analítica. Probar retornos incompletos, recarga, comprobante tardío, enlace vencido, estado desconocido y navegación atrás. Mantener una única conversión por compra verificada. Revisar que un acceso directo sin referencia válida no afirme que se creó un pedido.

**Ejecución SF08 · 2026-12-23.** El estado y el total ahora se presentan solo desde respuesta Wompi validada por servidor o desde el recibo con token de capacidad ligado a tienda y pedido. Estados pendientes, pago parcial, rechazo, flete por cotizar y cotizado tienen mensajes distintos; parcial no dispara conversión. Checkout conserva el acceso al recibo antes de redirigir o limpiar el carrito. Se quitaron importe/estado/instrucciones del retorno; las instrucciones manuales viven en `sessionStorage`. La reanudación de cotización recibe su token en el fragmento, lo elimina de la barra antes de llamar a la API y el backend deriva importe/moneda del pedido y entrega un token de recibo solo después de validar la firma de reanudación. Una URL con `payment_status=approved` sin recibo no confirma ni registra compra. `node scripts/test-purchase-verification.mjs` 3/3; `node scripts/verify-purchase-browser.mjs` PASS con API simulada, checkout, quote token, una sola conversión, URL manipulada/recarga y overflow 360/768/1440; `npm run lint` sin errores; `npm run build` PASS; prueba PostgreSQL temporal `test_storefront_shipping_quote_postgres.py` 1/1. Capturas de checkout anterior/posterior y confirmación posterior en `docs/odd-evidence/storefront-implementado/SF08/`. Revisadas visualmente a 360 y 1440; prueba automatizada de overflow también a 768. Proveedores reales y entrega externa siguen sin probarse.

## SF09

### Recuperación tras un pago interrumpido

[rechazo 360](odd-evidence/storefront-94cd10c/rechazo-360.png) · [rechazo 1440](odd-evidence/storefront-94cd10c/rechazo-1440.png) · [reintento 360](odd-evidence/storefront-94cd10c/reintento-360.png) · [reintento 1440](odd-evidence/storefront-94cd10c/reintento-1440.png)

**Observado y riesgo por comprobar.** La pantalla de rechazo enlaza a `/cart`. Con un carrito vacío se termina en «Tu carrito está vacío». `Checkout/index.tsx` limpia Redux antes de salir hacia la pasarela y renueva la clave de idempotencia. La creación de orden y el intento de pago son operaciones distintas. No se demostró ningún cargo duplicado. El riesgo es perder la recuperación o volver a crear el pedido.

**Hacer y comprobar.** Dar prioridad a consultar y reanudar la orden autorizada, reutilizando mecanismos existentes. Si no se puede reanudar, ofrecer reconstruir las líneas tras verificar disponibilidad e importe, con confirmación y sin sobreescribir otro carrito. Probar interrupción tras crear la orden, fallo del intento, doble clic, retorno rechazado, abandono, recarga, aprobación tardía y reintento desde dos pestañas. Afirmar en PostgreSQL un solo pedido efectivo, cobro, consumo de inventario y conversión. No guardar credenciales ni datos de pago. Respetar reglas existentes de reserva y expiración.

**Ejecución SF09 · 2026-12-23.** El recibo autorizado incluye solo identificadores públicos recuperables de productos publicados, variante y cantidad para una venta rechazada/cancelada. Al restaurar, el storefront vuelve a consultar el catálogo actual y exige producto/variante disponibles y cantidad completa; reconstruye con precio vigente y no aplica líneas parcialmente. Se conservan líneas ajenas existentes mediante merge por producto/variante. La recuperación no crea pedido ni pago, y no se reutiliza el enlace fallido. La clave idempotente de checkout persiste por tienda entre recarga/pestañas y solo se rota tras una respuesta que crea correctamente la nueva intención/orden. Browser sintético probó rechazo, precio cambiado ($125→$150), SKU/producto no disponible, carrito recuperado y un único POST de orden; comprobó overflow y capturó rechazo/carrito a 360/768/1440. Backend PostgreSQL temporal: prueba de recibo tras rechazo 1/1. `npm run lint`, `npm run build` PASS. Evidencia en `docs/odd-evidence/storefront-implementado/SF09/despues/`. La prueba no simula dos procesos de pago ni la pasarela externa/aprobación tardía; la idempotencia del proveedor y su webhook quedan fuera del entorno local.

## SF10

### Acceso del invitado y del cliente

[invitado 360](odd-evidence/storefront-94cd10c/invitado-360.png) · [invitado 1440](odd-evidence/storefront-94cd10c/invitado-1440.png) · [entrega 360](odd-evidence/storefront-94cd10c/entrega-360.png) · [entrega 1440](odd-evidence/storefront-94cd10c/entrega-1440.png)

**Confirmado.** «Ver mis pedidos» dirige a `/account`. El invitado acabó en `/login` con el mensaje de continuar la compra. El cliente autenticado entra por defecto en Resumen. En móvil, antes del pedido se ven perfil y navegación. En escritorio la tabla ocupa 883 px en un contenedor de 770 a 1440, de modo que la acción de detalle queda fuera del área inicialmente visible. El ensayo consiguió activarla por selector, lo que no garantiza que sea visible para el cliente.

**Hacer y comprobar.** Para una sesión válida abrir el pedido correcto y conservar la ubicación al volver o recargar. Con invitado, explicar cómo consultar el pedido y ofrecer una vía autorizada que ya exista. Si hace falta un acceso nuevo, documentar la decisión y mantener una alternativa segura de ayuda. Nunca entregar una dirección solo con un número de pedido o correo. No reutilizar tokens de medición como autorización. Verificar dos tiendas y dos cuentas, sesión caducada, acceso ajeno denegado, vuelta desde login y salida. Ajustar `MyAccount`, `Orders/index.tsx`, `SingleOrder` y `OrderModal` para mantener estado, total y detalle visibles, diálogo con nombre, Escape, foco contenido y retorno al disparador.

**Ejecución SF10 · 2026-12-23.** La ruta `/account?tab=orders` abre directamente Mis pedidos; si la sesión no existe o caduca, redirige al login preservando un destino interno permitido y login/registro regresan al tab solicitado. No se añadió consulta pública por número/correo: los pedidos siguen viniendo de `/account/orders` con bearer de cliente y aislamiento de tienda. Se amplió la presentación compacta hasta 1024 px para evitar que la acción de detalle quede fuera de pantalla en tablet, manteniendo fila en escritorio amplio y tarjeta en móvil/tablet. El detalle ahora es un diálogo con nombre accesible, cierra con Escape/fondo/botón, enfoca el cierre al abrir y devuelve foco al disparador. Browser con ocho estados sintéticos verificó ruta directa, estado/importe/pago/fecha real, semántica dialog, Escape y retorno de foco; capturas visuales pedidos y detalle a 360/768/1440 en `docs/odd-evidence/storefront-implementado/SF10/despues/`. `npm run lint`, `npm run build` PASS. No se probó una tienda real; el invitado no obtiene información con identificador/correo y sigue la alternativa segura de iniciar sesión/ayuda.

## SF11

### Preparación, despacho, cancelación y entrega

[despacho 360](odd-evidence/storefront-94cd10c/despacho-360.png) · [despacho 1440](odd-evidence/storefront-94cd10c/despacho-1440.png) · [cancelado 360](odd-evidence/storefront-94cd10c/cancelado-360.png) · [cancelado 1440](odd-evidence/storefront-94cd10c/cancelado-1440.png) · [entrega 360](odd-evidence/storefront-94cd10c/entrega-360.png) · [entrega 1440](odd-evidence/storefront-94cd10c/entrega-1440.png)

**Confirmado en Python y reproducido en la interfaz.** `backend/app/services/storefront_order_status.py` agrupa estados distintos. `backend/tests/test_storefront_validations.py` exige que cancelar signifique espera. Ese test debe cambiar junto con el contrato. La API de cuenta usa el mapeo tanto para pedidos vinculados como para ventas históricas. Las capturas representan la respuesta actual mediante una sesión de prueba.

**Ejecución SF11 · 2026-12-23.** El mapeo conserva QUOTE, DRAFT, CONFIRMED, PICKING, PACKING, DISPATCHED, CANCELLED, DELIVERED y COMPLETED como estados públicos distintos (`shipped` para despacho); COMPLETED ya no implica entrega física. En pedidos de cuenta se informa el estado de pago por separado y la fecha de entrega real solo cuando el campo existe. UI muestra etiquetas traducidas, tonos diferenciados y estado de pago bajo el estado logístico, en escritorio y móvil. `backend .venv python -m pytest -q tests/test_storefront_validations.py -k sale_status_maps_to_customer_order_status`: 1 test y 10 subcasos PASS. Browser sintético con ocho pedidos cubrió los nueve estados, pago por cotizar/pendiente/aprobado/cancelado, fecha entregada, detalle y capturas a 360/768/1440; comprobación de overflow global PASS. El backend responde el recurso solo para la cuenta autenticada; no se modificaron transiciones de venta. Capturas en `docs/odd-evidence/storefront-implementado/SF11/despues/`. La API de proveedor y cuentas de comercios reales no se probaron.

| Estado de venta | Se muestra hoy | Resultado esperado |
|---|---|---|
| QUOTE, DRAFT | En preparación | Distinguir cotización y borrador. Revisar qué registros deben ser visibles |
| CONFIRMED | En preparación | Pedido confirmado. Informar el pago por separado |
| PICKING, PACKING | En preparación | Preparando o empaquetando según la información disponible |
| DISPATCHED | En preparación | Despachado con sus paquetes |
| CANCELLED | En espera | Cancelado. Indicar reembolso solo cuando corresponda |
| DELIVERED | Entregado | Conservar y mostrar fecha real de entrega si existe |
| COMPLETED | Entregado | Verificar si hay entrega acreditada. Distinguir cierre comercial, retiro y entrega física |

**Hacer y comprobar.** Definir estados públicos compatibles y un único traductor en frontend para lista y detalle. Revisar `backend/app/api/v1/endpoints/storefront.py` en `account/orders`, esquemas, tipos y pruebas. No modificar el ciclo interno de ventas para cambiar una etiqueta. Crear una orden sintética persistida y observar la misma referencia desde caja de tienda, panel de logística, cuenta y notificación al cambiar cada estado permitido. Probar cancelación aparte, orden antigua, pago pendiente y dos empresas. Una venta despachada no puede volver visualmente a preparación tras refrescar.

## SF12

### Paquetes, notificaciones y recepción

[detalle 360](odd-evidence/storefront-94cd10c/detalle-360.png) · [detalle 1440](odd-evidence/storefront-94cd10c/detalle-1440.png)

**Confirmado.** El detalle muestra fecha de creación, total, dirección y un producto principal. `PublicStorefrontAccountOrder` resume el primer artículo y carece de líneas, guía, transportista e instante de entrega. Logística ya guarda `SalePackage.tracking_number` y `carrier` y la venta dispone de `delivered_at`. El trabajador `backend/app/workers/operations_consumer.py` prepara correos para despacho y entrega. Los textos revisados indican el número de pedido sin guía o enlace al detalle.

**Hacer y comprobar.** Reutilizar datos existentes con permisos y aislamiento. Mantener la lista ligera y cargar el detalle autorizado con productos, variante, unidades, importes, envío, referencia, estado de pago y paquetes. Mostrar guía copiable y transportista por paquete. Ofrecer seguimiento externo solo si existe una URL fiable. Admitir envío sin guía, retiro y entrega sin fecha conocida. Separar fecha de pedido de fecha efectiva de entrega y mostrar la zona horaria correcta. Incluir ayuda para «No recibí mi pedido» utilizando el canal configurado. Evitar inventar fecha estimada, ubicación en tiempo real o eventos ausentes.

**Cierre.** Verificar pedido de dos líneas y dos paquetes, entrega normal, retiro si aplica y cancelación. Contrastar guía y estado entre Logística, cuenta y correos capturados en buzón de pruebas. Repetir el evento de cola sin duplicar notificaciones. No enviar correos reales. Si falta buzón externo comprobar cola y contenidos localmente y dejar el envío externo pendiente.

**Ejecución SF12 · 2026-12-23.** Añadí GET autenticado `account/orders/{sale_id}` limitado por tienda, empresa y cuenta/correo asociado; ventas históricas solo se admiten con notas que identifiquen tienda/correo. Lista ligera y carga bajo demanda con líneas, variante/SKU/cantidad/precios, subtotal/envío/impuestos/descuentos, estado de pago y fechas reales, dirección y paquetes con transportista/servicio/guía opcional. El frontend permite copiar guías y muestra explícitamente que una guía aún no está registrada; no publica etiqueta URL ni inventa eventos/ETA. Browser simulado verificó dos líneas, dos paquetes (uno sin guía), estado/fecha/dirección y detalle a 360/768/1440. Suite integrada con PostgreSQL temporal `test_commercial_http_postgres.py` 1/1; insertó/consultó dos líneas y dos paquetes con token de cuenta, rechazó pedido ajeno (404), retiró la línea de fixture para preservar otros asserts. Unitarias dirigidas: detalle 1 + mapeo 1 (10 subcasos) PASS. `npm run lint`, `npm run build` PASS. Capturas revisadas en `docs/odd-evidence/storefront-implementado/SF12/despues/`. No se conectó transportista ni buzón; el correo externo no se envió.

## SF13

**Verificada local en A15.** [Regresión y rendimiento](odd-evidence/revision-pm-sf/A15/resultado.md) y [captura posterior](odd-evidence/storefront-implementado/SF13/revision-auditada/). La aceptación externa sigue en ODD-13.

### Regresión, evidencia y entrega

1. Antes de editar comprobar rama, estado y revisión. Preservar cambios ajenos y capturas iniciales. Reutilizar el proyecto actual y la marca de cada comercio. Trabajar por fila en el orden del tablero. Ejecutar pruebas dirigidas al terminar cada una.
2. Convertir los casos críticos en pruebas repetibles. Extender los scripts existentes con salida configurable. La prueba de compra actual precarga el carrito. Añadir una que empiece vacío y use los controles reales desde la búsqueda, filtros, ficha y carrito hasta la cuenta. Confirmar URL, contenido, estado y visibilidad de la acción antes de cada captura. No usar solo clics programáticos sobre controles fuera de vista.
3. Validar 360 × 800, 768 y 1440 × 900, teclado y zoom al 200 %, foco, lector de pantalla cuando esté disponible, carga lenta, errores y recuperación. Probar tienda con tema personalizado, nombres largos y varias líneas. Revisar recortes internos, no solo el ancho de la página. Comparar LCP y estabilidad visual en las mismas condiciones de laboratorio y evitar regresión de la imagen principal.
4. Separar el ensayo local con Next, FastAPI y PostgreSQL desechable de los dobles de pasarela y correo. Cubrir la última unidad simultánea POS y tienda, reintentos, actualización de inventario, entrega e historial de cuenta con la misma orden. Verificar permisos entre tiendas, stock, redondeo y analítica sin eventos externos.
5. Ejecutar en `storefront_nextmerce` instalación reproducible cuando proceda, `npm run lint`, `npm run build`, `node scripts/test-purchase-verification.mjs`, `node scripts/verify-purchase-browser.mjs` y el recorrido nuevo. Ejecutar pruebas backend afectadas y regresión con PostgreSQL. Si se toca el panel validar también Angular. Evitar sobrescribir resultados iniciales al medir rendimiento. Registrar comandos y fallos reales.
6. Guardar capturas comparables en `docs/odd-evidence/storefront-implementado/SFxx/`. Actualizar la tabla y resumir en la sección 8 del ODD. Marcar «Verificada local» únicamente con evidencia. Registrar por separado «Pendiente externo» para dispositivos físicos, proveedor, cola, buzón, DNS o staging que no existan. Usar [ODD-13](odd-13-qa-staging-runbook.md) para esa aceptación. Avanzar con toda tarea independiente y volver a las bloqueadas antes del informe final. Sin commit, push ni despliegue.
