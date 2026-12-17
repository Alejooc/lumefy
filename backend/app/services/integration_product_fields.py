"""Map provider scalar fields onto an imported product."""

from __future__ import annotations

from typing import Any, Callable


def apply_product_fields(
    product: Any,
    source: Any,
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    mapped: Callable[..., Any],
    as_float: Callable[[Any], float | None],
    as_bool: Callable[[Any], bool | None],
    as_choice: Callable[[Any, set[str]], str | None],
    asset_url: Callable[[Any, Any], str | None],
) -> str | None:
    primary_image_url: str | None = None
    for field, key, *fallbacks in [
        ("description", "product.description", "description", "body_html"),
        ("image_url", "product.image_url", "image_url", "image"),
        ("barcode", "product.barcode", "barcode", "ean"),
        ("internal_reference", "product.internal_reference", "internal_reference", "internal_code", "codigo_interno"),
    ]:
        value = mapped(item, mapping, key, *fallbacks)
        if value not in (None, ""):
            if field == "image_url":
                primary_image_url = asset_url(source, value)
            else:
                setattr(product, field, str(value))

    for field, key, *fallbacks in [
        ("weight", "product.weight", "weight", "weight_kg", "product_weight", "peso", "peso_kg"),
        ("volume", "product.volume", "volume", "volume_l", "product_volume", "volumen", "volumen_l"),
        ("tax_rate", "product.tax_rate", "tax_rate", "tax", "vat", "iva", "impuesto"),
        ("min_stock", "product.min_stock", "min_stock", "minimum_stock", "reorder_point", "stock_minimo"),
    ]:
        value = as_float(mapped(item, mapping, key, *fallbacks))
        if value is not None:
            setattr(product, field, value)

    for field, key, *fallbacks in [
        ("track_inventory", "product.track_inventory", "track_inventory", "manage_stock", "inventory_tracked", "control_inventario"),
        ("sale_ok", "product.sale_ok", "sale_ok", "sellable", "can_sell", "allow_sale"),
        ("purchase_ok", "product.purchase_ok", "purchase_ok", "purchasable", "can_purchase", "allow_purchase"),
    ]:
        value = as_bool(mapped(item, mapping, key, *fallbacks))
        if value is not None:
            setattr(product, field, value)

    product_type = as_choice(
        mapped(item, mapping, "product.product_type", "product_type", "product_kind", "kind", "tipo_producto"),
        {"STORABLE", "CONSUMABLE", "SERVICE"},
    )
    if product_type:
        product.product_type = product_type
    tracking_type = as_choice(
        mapped(item, mapping, "product.tracking_type", "tracking_type", "tracking", "tipo_seguimiento"),
        {"NONE", "LOT", "SERIAL"},
    )
    if tracking_type:
        product.tracking_type = tracking_type
    return primary_image_url
