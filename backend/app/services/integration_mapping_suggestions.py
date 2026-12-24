"""Infer canonical catalog mappings from provider samples."""

from __future__ import annotations

from typing import Any
import json

from app.services.catalog_attributes import _normal_key
from app.services.integration_paths import _value


def _sample_example(value: Any) -> str | None:
    if value is None or value == "":
        return None
    try:
        rendered = json.dumps(value, ensure_ascii=False, default=str) if isinstance(value, (dict, list)) else str(value)
    except (TypeError, ValueError):
        rendered = str(value)
    return rendered[:180] + ("…" if len(rendered) > 180 else "")


def _sample_at_path(payload: dict[str, Any], path: str | None) -> Any:
    if not path or "[]" not in path:
        return _value(payload, path)
    parent_path, suffix = path.split("[]", 1)
    rows = _value(payload, parent_path.rstrip("."))
    if not isinstance(rows, list) or not rows:
        return None
    return _value(rows[0], suffix.lstrip(".")) if suffix.strip(".") else rows

def _path_candidates(payload: Any, aliases: tuple[str, ...], prefix: str = "") -> list[tuple[str, int]]:
    if not isinstance(payload, dict):
        return []
    normalized_aliases = {_normal_key(alias) for alias in aliases}
    candidates: list[tuple[str, int]] = []
    for key, value in payload.items():
        path = f"{prefix}.{key}" if prefix else str(key)
        key_normalized = _normal_key(key)
        score = 0
        if key_normalized in normalized_aliases:
            score = 100
        elif any(alias and alias in key_normalized for alias in normalized_aliases):
            score = 75
        if score:
            candidates.append((path, score))
        if isinstance(value, dict) and prefix.count(".") < 1:
            candidates.extend(_path_candidates(value, aliases, path))
    return sorted(candidates, key=lambda candidate: (-candidate[1], candidate[0]))


def _list_key(payload: Any, aliases: tuple[str, ...]) -> str | None:
    if not isinstance(payload, dict):
        return None
    normalized_aliases = {_normal_key(alias) for alias in aliases}
    for key, value in payload.items():
        if isinstance(value, list) and _normal_key(key) in normalized_aliases:
            return str(key)
    return None


def _paths_in_payload(payload: Any, prefix: str = "") -> list[str]:
    paths: list[str] = []
    if isinstance(payload, dict):
        for key, value in payload.items():
            path = f"{prefix}.{key}" if prefix else str(key)
            paths.append(path)
            paths.extend(_paths_in_payload(value, path))
    elif isinstance(payload, list):
        array_path = f"{prefix}[]" if prefix else "[]"
        paths.append(array_path)
        if payload and isinstance(payload[0], dict):
            paths.extend(_paths_in_payload(payload[0], array_path))
    return paths


def _suggestion(
    canonical: str,
    candidates: list[tuple[str, int]],
    *,
    required: bool = False,
    kind: str = "scalar",
    reason: str | None = None,
) -> tuple[dict[str, Any], str | None]:
    paths = [path for path, _ in candidates]
    source_path = candidates[0][0] if candidates else None
    confidence = candidates[0][1] if candidates else 0
    if source_path and "[]" in source_path:
        confidence = min(confidence, 95)
    return (
        {
            "canonical": canonical,
            "source_path": source_path,
            "confidence": confidence,
            "required": required,
            "kind": kind,
            "reason": reason,
            "candidates": paths[:5],
        },
        source_path,
    )


def _suggest_mapping_from_sample(
    sample: dict[str, Any], samples: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    sample_rows = samples or [sample]
    mapping: dict[str, Any] = {}
    suggestions: list[dict[str, Any]] = []

    def add(canonical: str, aliases: tuple[str, ...], **kwargs: Any) -> None:
        suggestion, source_path = _suggestion(canonical, _path_candidates(sample, aliases), **kwargs)
        suggestion["source_example"] = _sample_example(_sample_at_path(sample, source_path)) if source_path else None
        suggestion["result_example"] = (
            f"{canonical}: {suggestion['source_example']}" if suggestion["source_example"] else None
        )
        suggestions.append(suggestion)
        if source_path:
            mapping[canonical] = source_path

    add("product.external_id", ("product_id", "external_id", "id", "uuid"), required=True)
    add("product.name", ("product_name", "name", "title"), required=True)
    add("product.description", ("description", "body", "body_html"))
    add("product.sku", ("product_sku", "sku", "reference", "code"))
    add("product.internal_reference", ("internal_reference", "internal_code", "codigo_interno"))
    add("product.barcode", ("barcode", "ean", "upc", "gtin"))
    add("product.price", ("sale_price", "selling_price", "price"))
    add("product.cost", ("purchase_price", "cost"))
    add("product.category.external_id", ("category_id",))
    add("product.category.name", ("category_name", "category", "categoria", "nombre_categoria"))
    add(
        "product.brand.external_id",
        ("brand_id", "brand_external_id", "brand_code", "brand_uuid", "manufacturer_id", "marca_id"),
    )
    add(
        "product.brand.name",
        ("brand_name", "brand", "brand_title", "manufacturer", "manufacturer_name", "marca", "nombre_marca"),
    )
    add("product.supplier.external_id", ("provider_id", "supplier_id", "vendor_id"))
    add("product.supplier.name", ("provider_name", "supplier_name", "vendor_name"))
    add("product.weight", ("weight", "weight_kg", "product_weight", "peso", "peso_kg"))
    add("product.volume", ("volume", "volume_l", "product_volume", "volumen", "volumen_l"))
    add("product.tax_rate", ("tax_rate", "tax", "vat", "iva", "impuesto"))
    add("product.min_stock", ("min_stock", "minimum_stock", "reorder_point", "stock_minimo"))
    add("product.product_type", ("product_type", "product_kind", "kind", "tipo_producto"))
    add("product.track_inventory", ("track_inventory", "manage_stock", "inventory_tracked", "control_inventario"))
    add("product.tracking_type", ("tracking_type", "tracking", "tipo_seguimiento"))
    add("product.sale_ok", ("sale_ok", "sellable", "can_sell", "allow_sale"))
    add("product.purchase_ok", ("purchase_ok", "purchasable", "can_purchase", "allow_purchase"))
    add(
        "product.unit.name",
        ("unit_name", "unit_of_measure", "uom", "unidad", "unidad_medida", "unit"),
    )
    add(
        "product.purchase_unit.name",
        ("purchase_unit_name", "purchase_uom", "unidad_compra", "unidad_compra_nombre"),
    )
    add("product.attributes.material", ("material",))

    images_key = _list_key(sample, ("images", "pictures", "photos", "media"))
    if images_key:
        suggestion, _ = _suggestion(
            "product.images", [(f"{images_key}[]", 95)], kind="collection", reason="Lista de imágenes del producto."
        )
        suggestion["source_example"] = _sample_example(_sample_at_path(sample, f"{images_key}[]"))
        suggestion["result_example"] = (
            f"product.images: {suggestion['source_example']}" if suggestion["source_example"] else None
        )
        suggestions.append(suggestion)
        mapping["product.images"] = f"{images_key}[]"

    product_attribute_paths: list[str] = []
    for aliases, label in [(("specs", "specifications"), "Especificaciones"), (("props", "properties"), "Propiedades")]:
        key = next((key for row in sample_rows if (key := _list_key(row, aliases))), None)
        if key:
            path = f"{key}[]"
            product_attribute_paths.append(path)
            attribute_keys = list(dict.fromkeys(
                attribute_key
                for row in sample_rows
                for attribute_key in _attribute_key_names(row.get(key))
            ))
            suggestion, _ = _suggestion(
                f"product.attributes.{key}", [(path, 90)], kind="attributes", reason=f"{label} en formato clave/valor."
            )
            suggestion["source_example"] = _sample_example(_sample_at_path(sample, path))
            suggestion["result_example"] = (
                f"product.attributes.{key}: {suggestion['source_example']}" if suggestion["source_example"] else None
            )
            suggestion["attribute_keys"] = attribute_keys
            suggestions.append(suggestion)
            mapping[f"product.attributes.{key}"] = path

    variants_key = _list_key(sample, ("variants", "variations", "options", "skus"))
    variant_attribute_key = None
    if variants_key:
        variants = sample.get(variants_key) or []
        first_variant = variants[0] if variants and isinstance(variants[0], dict) else {}
        prefix = f"{variants_key}[]"

        def add_variant(canonical: str, aliases: tuple[str, ...], **kwargs: Any) -> None:
            candidates = [(f"{prefix}.{path}", score) for path, score in _path_candidates(first_variant, aliases)]
            suggestion, source_path = _suggestion(canonical, candidates, **kwargs)
            suggestion["source_example"] = _sample_example(_sample_at_path(sample, source_path)) if source_path else None
            suggestion["result_example"] = (
                f"{canonical}: {suggestion['source_example']}" if suggestion["source_example"] else None
            )
            suggestions.append(suggestion)
            if source_path:
                mapping[canonical] = source_path

        add_variant("variant.external_id", ("variant_id", "external_id", "id", "uuid"), required=True)
        add_variant("variant.sku", ("sku", "code", "reference"), required=True)
        add_variant("variant.name", ("variant_name", "name", "title", "medida", "size", "color"), required=True)
        add_variant("variant.barcode", ("barcode", "ean", "upc", "gtin", "item_code"))
        add_variant("variant.price", ("price", "sale_price", "selling_price"))
        add_variant("variant.cost", ("cost", "purchase_price"))
        add_variant("variant.stock", ("stock", "quantity", "available", "inventory"))
        add_variant("variant.stock_temp", ("stock_temp", "temporary_stock", "reserved"))
        # Flat catalogs generate an attributes object, while nested catalogs
        # may provide a list of key/value pairs. Inspect the full sample.
        variant_rows = [
            variant for row in sample_rows for variant in (row.get(variants_key) or [])
            if isinstance(variant, dict)
        ]
        variant_attribute_key = next((
            key for alias in ("attributes", "properties", "options", "props", "specs")
            for variant in variant_rows for key, value in variant.items()
            if _normal_key(key) == alias
            and isinstance(value, (list, dict)) and value
        ), _list_key(first_variant, ("properties", "attributes", "options")))
        if variant_attribute_key:
            suffix = "" if any(isinstance(row.get(variant_attribute_key), dict) for row in variant_rows) else "[]"
            path = f"{prefix}.{variant_attribute_key}{suffix}"
            attribute_keys = list(dict.fromkeys(
                attribute_key
                for row_variant in variant_rows
                for attribute_key in _attribute_key_names(row_variant.get(variant_attribute_key))
            ))
            suggestion, _ = _suggestion(
                "variant.attributes", [(path, 90)], kind="attributes", reason="Atributos propios de la variante."
            )
            suggestion["source_example"] = _sample_example(_sample_at_path(sample, path))
            suggestion["result_example"] = (
                f"variant.attributes: {suggestion['source_example']}" if suggestion["source_example"] else None
            )
            suggestion["attribute_keys"] = attribute_keys
            suggestions.append(suggestion)
            mapping["variant.attributes"] = path

    collections = {
        "variants_path": f"{variants_key}[]" if variants_key else None,
        "images_path": f"{images_key}[]" if images_key else None,
        "product_attribute_paths": product_attribute_paths,
        "variant_attributes_path": mapping.get("variant.attributes"),
    }
    detected_shape = "variants" if variants_key else "simple"
    warnings: list[str] = []
    if not mapping.get("product.external_id"):
        warnings.append("No se encontró un identificador externo claro para el producto.")
    if not mapping.get("product.name"):
        warnings.append("No se encontró un nombre claro para el producto.")
    if variants_key and not mapping.get("variant.sku"):
        warnings.append("Se detectaron variantes, pero no se encontró un SKU de variante.")
    if mapping.get("product.supplier.external_id") or mapping.get("product.supplier.name"):
        warnings.append("El proveedor se homologará automáticamente: se reutiliza si existe y se crea si no existe.")
    return {
        "mapping": mapping,
        "collections": collections,
        "suggestions": suggestions,
        "detected_paths": _paths_in_payload(sample),
        "detected_shape": detected_shape,
        "warnings": warnings,
    }


def _attribute_key_names(value: Any) -> list[str]:
    if isinstance(value, dict):
        return [str(key).strip() for key in value if str(key).strip()]
    if not isinstance(value, list):
        return []
    keys: list[str] = []
    for item in value:
        if not isinstance(item, dict):
            continue
        key = item.get("spec") or item.get("property") or item.get("name") or item.get("key")
        if key not in (None, "") and str(key).strip():
            keys.append(str(key).strip())
    return list(dict.fromkeys(keys))
