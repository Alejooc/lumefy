# PM03 · formularios conectados

**Estado:** parcial, con pruebas unitarias y compilación local.

- Producto mantiene Marca independiente y ahora permite buscar proveedores en el servidor, listar ofertas, asociar referencias generales o por variante y quitar una asociación. Expone SKU proveedor, coste ofertado y preferencia, sin llevar esos datos a la vista pública.
- Vista de proveedor muestra pestaña de productos y referencias para usuarios con `manage_inventory`, con enlace a producto y manejo de carga/error/vacío. La API enriquece filas con nombre de producto/variante.
- La lista de Marcas enlaza al catálogo filtrado por `brand_id`; el filtro se conserva en URL y puede quitarse. El backend ya admitía ese filtro.
- Angular: spec de Producto **4/4**; `npm run lint` y `npm run build` PASS.
- Backend: `tests/test_storefront_collections.py` + `tests/test_commercial_http_postgres.py`: **7 passed** en PostgreSQL temporal.

Pendiente antes de cerrar PM03: experiencia visual real a 360/768/1440, asociación desde el formulario de Proveedor, creación rápida de proveedor desde Producto, pestañas completas de Compras/Conexiones y prueba de permisos sin acceso a costos. No se declara verificada.

## Continuación · 2026-12-23

- La revisión funcional en Chrome reprodujo un error en Proveedores: `SupplierService` llama `/suppliers` y la API redirigía a `/suppliers/`; la solicitud redirigida terminaba 401 porque el navegador quitaba Authorization. Se añadieron alias de ruta sin barra final para proveedores, marcas, categorías, unidades y productos; las rutas con barra se conservan.
- PostgreSQL: `backend/tests/test_commercial_http_postgres.py` → **1 passed** (esquema temporal por prueba), incluyendo GET/POST `/suppliers` y GET `/brands`, `/categories`, `/units-of-measure`, `/products` sin slash. La alta de producto POST no se incluyó en este test porque el fixture de empresa no configura plan y el guard de negocio responde 402. Antes se verificó la causa: GET slashless = 307 seguido de 401; GET con slash = 200.
- Chrome con comercio sintético confirmó carga del listado y apertura del proveedor. La vista incluye General, Estado de cuenta, Productos y referencias; 360/768/1440 px midieron `scrollWidth == viewport`. Capturas: [listado](suppliers-list-1440.png), [vista 360](supplier-view-360.png), [768](supplier-view-768.png), [1440](supplier-view-1440.png).
- Sigue parcial: falta revisar asociación/creación de producto desde proveedor, alta rápida desde ficha de producto, pestañas de compras/conexiones y ocultamiento de costes para rol limitado. Las capturas actuales prueban layout y navegación, no esos flujos.

- Se verificó el formulario real de producto en Chrome con los alias activos: cargaron marca y pestaña de proveedores sin errores de API ni JS. La pestaña muestra coste/SKU como datos internos y una oferta asociada; 360/768/1440 px sin overflow. Capturas: [formulario 1440](product-form-1440.png), [ofertas 360](product-suppliers-360.png), [768](product-suppliers-768.png), [1440](product-suppliers-1440.png).

## Cierre local PM03 · continuación 2026-12-23

- Chrome con comercio sintético: desde proveedor se pudo abrir alta de producto con proveedor precargado, o buscar producto existente y añadir oferta. La API confirmó asociación a producto existente con SKU `PM03-REF-QA` y coste 41.25. Alta rápida de proveedor desde el formulario conservó el producto en edición y seleccionó el proveedor nuevo.
- Ficha de proveedor ofrece Productos, Compras y Conexiones. Compras se filtra por proveedor y tiene estado vacío honesto; Conexiones solo muestra orígenes cuyo `default_supplier_id` coincide y no expone secretos. Capturas 360/768/1440 en `compras-*` y `conexiones-*`.
- Marca conserva un enlace al catálogo filtrado por `brand_id`; capturas `brand-filter-360.png` y `brand-filter-1440.png`. En las pantallas probadas `scrollWidth` coincide con viewport a 360/768/1440.
- Se probó un rol sintético con solo `view_products`: abrió información general del proveedor, sin saldo, costos, compras ni conexiones; después se restauró `all=true`. Evidencia `supplier-limited-role-{360,1440}.png`.
- Se cerró la protección de variantes inactivas: el endpoint rechaza una oferta sobre variante archivada (404 en el caso PostgreSQL) y el selector no presenta variantes archivadas. La suite Angular dirigida cubre formulario y ficha; `npm run lint` PASS, `npm run build` PASS con advertencias Sass/presupuestos. `test_commercial_http_postgres.py`: 1 passed con schema temporal.
- Compatibilidad: ruta raíz y con slash siguen disponibles; empresa y permisos se aplican en API. Paginación del catálogo de más de 100 productos tiene evidencia previa en `docs/odd-evidence/odd12/`.

**Resultado:** PM03 verificada localmente. Sin datos reales ni despliegue.
