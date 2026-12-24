# PM02 · Abastecimiento por producto y variante

**Estado:** verificada localmente en backend y PostgreSQL temporal.

- Nueva tabla `supplier_product_links`, con empresa, producto, variante opcional, proveedor, SKU/ID externo, coste ofertado, moneda, mínimo, plazo, preferencia, actividad y origen.
- Índices parciales impiden duplicar proveedor/producto o proveedor/variante y limitan a una preferencia activa por ámbito.
- Migración copia cada `Product.supplier_id` válido a una oferta general preferida. IDs antiguos se conservan; referencias sin correspondencia/empresa compatible se registran en `supplier_product_migration_issues` sin reescribir el catálogo.
- CRUD autenticado limita lecturas y escrituras a la empresa activa, valida proveedor/producto/variante y mantiene la proyección heredada `Product.supplier_id`. Se corrigió el orden de flush antes de excluir el ID al cambiar preferencia.
- Pruebas: `tests/test_storefront_collections.py` y `tests/test_commercial_http_postgres.py`: **7 passed**. El recorrido HTTP creó dos ofertas generales y una específica de variante; verificó costes, preferencia única y rechazo de proveedor y producto ajenos.
- Migración Alembic en PostgreSQL 15 temporal: `upgrade head`, `downgrade wx4y5z6a7b8c`, carga sintética local/ajena, `upgrade head`; comprobó una oferta heredada, una incidencia huérfana y ambos `supplier_id` originales preservados.

La asociación ya puede usarse por API y por reglas de colección. Los formularios visuales del catálogo quedan para PM03. No se ejecutaron compras reales ni se tocó producción.
