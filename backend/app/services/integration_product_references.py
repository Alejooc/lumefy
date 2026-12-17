"""Resolve imported product category, brand and supplier references."""

from __future__ import annotations

from typing import Any, Awaitable, Callable


async def apply_product_references(
    db: Any,
    source: Any,
    product: Any,
    item: dict[str, Any],
    mapping: dict[str, Any],
    attributes: dict[str, Any],
    *,
    mapped: Callable[..., Any],
    as_text: Callable[..., str | None],
    sync_brand: Callable[..., Awaitable[Any]],
    sync_supplier: Callable[..., Awaitable[Any]],
    sync_category: Callable[..., Awaitable[Any]],
) -> dict[str, Any]:
    category_external_id = mapped(item, mapping, "product.category.external_id", "category_id", "category_external_id")
    category_name = mapped(
        item,
        mapping,
        "product.category.name",
        "category_name", "category", "categoria", "nombre_categoria",
    )
    brand_external_id = mapped(
        item,
        mapping,
        "product.brand.external_id",
        "brand_id", "brand_external_id", "brand_code", "manufacturer_id", "marca_id",
    )
    brand_name = mapped(
        item,
        mapping,
        "product.brand.name",
        "brand_name", "brand", "brand_title", "manufacturer", "manufacturer_name", "marca", "nombre_marca",
    )
    supplier_external_id = mapped(item, mapping, "product.supplier.external_id", "provider_id", "supplier_id")
    supplier_name = mapped(item, mapping, "product.supplier.name", "provider_name", "supplier_name")

    brand = await sync_brand(db, source, brand_external_id, brand_name)
    if brand:
        product.brand_id = brand.id
    supplier = await sync_supplier(db, source, supplier_external_id, supplier_name)
    if supplier:
        product.supplier_id = supplier.id

    category_external_text = as_text(category_external_id, "id", "code", "value")
    if category_external_text not in (None, ""):
        attributes["external_category_id"] = category_external_text
    if category_name not in (None, ""):
        category_text = as_text(category_name, "name", "title", "label")
        product.category_id = await sync_category(db, source, category_text)
        if category_text:
            attributes["category_name"] = category_text

    brand_external_text = as_text(brand_external_id, "id", "code", "value")
    brand_name_text = as_text(brand_name, "name", "title", "label", "value")
    if brand_external_text not in (None, ""):
        attributes["external_brand_id"] = brand_external_text
    if brand_name_text not in (None, ""):
        attributes["brand_name"] = brand_name_text

    supplier_external_text = as_text(supplier_external_id, "id", "code", "value")
    supplier_name_text = as_text(supplier_name, "name", "title", "label", "value")
    if supplier_external_text not in (None, ""):
        attributes["external_supplier_id"] = supplier_external_text
    if supplier_name_text not in (None, ""):
        attributes["supplier_name"] = supplier_name_text

    for field, fallback in [("linea_id", "line_id"), ("linea_name", "line_name")]:
        value = mapped(item, mapping, f"product.attributes.{field}", field, fallback)
        if value not in (None, ""):
            attributes[field] = value
    return attributes
