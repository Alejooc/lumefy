from typing import Any
import re
import unicodedata
import uuid

from app.models.product import Product
from app.models.product_variant import ProductVariant


def _split_variant_tokens(value: str | None) -> list[str]:
    if not value:
        return []
    # Keep hyphens intact in dimension labels (for example,
    # "Doble - 1.40 x 1.90"), while still supporting simple "Rojo - XL"
    # names from integrations.
    # Commas inside decimal dimensions are part of the value (for example,
    # "0,40 X 0,70 Aprox."). Only treat a comma followed by whitespace as a
    # separator used by simpler integrations such as "Rojo, XL".
    normalized = re.sub(r",\s+", "/", value.replace("|", "/"))
    tokens: list[str] = []
    for part in normalized.split("/"):
        compact = part.strip()
        if not compact:
            continue
        if "-" in compact and not re.search(r"\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?", compact):
            hyphen_parts = [item.strip() for item in compact.split("-") if item.strip()]
            if len(hyphen_parts) > 1:
                tokens.extend(hyphen_parts)
                continue
        tokens.append(compact)
    return tokens


def _normalized_variant_attributes(variant: ProductVariant) -> dict[str, Any]:
    attributes = variant.attributes if isinstance(variant.attributes, dict) else {}
    return {str(key).strip().lower(): value for key, value in attributes.items()}


def _is_measure_label(value: str) -> bool:
    normalized = unicodedata.normalize("NFD", value.lower())
    normalized = "".join(char for char in normalized if unicodedata.category(char) != "Mn")
    return bool(
        re.search(r"\b(?:xs|s|m|l|xl|xxl|xxxl|2xl|3xl|4xl|5xl)\b", normalized)
        or re.search(
            r"\b(?:doble|sencilla|queen|king|semidoble|individual|matrimonial|twin|full)\b",
            normalized,
        )
        or re.fullmatch(r"\d+(?:[.,]\d+)?", normalized)
        or re.search(r"\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?", normalized)
    )


def _extract_variant_facets(variants: list[ProductVariant] | None) -> tuple[list[str], list[str]]:
    if not variants:
        return [], []

    sizes: list[str] = []
    colors: list[str] = []
    seen_sizes: set[str] = set()
    seen_colors: set[str] = set()

    for variant in variants:
        attributes = _normalized_variant_attributes(variant)
        explicit_size = next(
            (
                str(attributes[key]).strip()
                for key in ("size", "sizes", "talla", "tallas", "medida", "medidas")
                if attributes.get(key) not in (None, "")
            ),
            None,
        )
        explicit_color = next(
            (
                str(attributes[key]).strip()
                for key in ("color", "colour", "colored")
                if attributes.get(key) not in (None, "")
            ),
            None,
        )

        # Prefer explicit attributes. If an integration only sends a variant
        # name, retain the complete measure instead of splitting its numbers
        # into unrelated color facets.
        name = str(variant.name or "").strip()
        name_tokens = _split_variant_tokens(name)
        measure_tokens = [token for token in name_tokens if _is_measure_label(token)]
        if explicit_size:
            # When the explicit value is only "Doble" but the variant name
            # carries the useful dimensions, expose the complete label.
            matching_name_measure = [
                token
                for token in measure_tokens
                if explicit_size.lower() in token.lower()
            ]
            measure_tokens = matching_name_measure or [explicit_size]
        elif not measure_tokens and _is_measure_label(name):
            measure_tokens = [name]

        for value in measure_tokens:
            if value and value.lower() not in {item.lower() for item in seen_sizes}:
                seen_sizes.add(value)
                sizes.append(value)

        color_tokens = [explicit_color] if explicit_color else []
        if not explicit_color and not _is_measure_label(name):
            color_tokens = name_tokens
        elif not explicit_color:
            color_tokens.extend(token for token in name_tokens if not _is_measure_label(token))
        for token in color_tokens:
            compact = (token or "").strip()
            if not compact or _is_measure_label(compact):
                continue
            title = compact.title()
            if title.lower() not in {item.lower() for item in seen_colors}:
                seen_colors.add(title)
                colors.append(title)

    return sizes, colors


def available_catalog_variants(
    product: Product,
    variant_stock: dict[uuid.UUID, float],
    product_stock: float = 0.0,
) -> list[ProductVariant]:
    variants = getattr(product, "variants", None) or []
    if not product.track_inventory:
        return variants

    if variant_stock:
        available_variants = [
            variant
            for variant in variants
            if variant_stock.get(variant.id, 0.0) > 0
        ]
    elif product_stock > 0:
        # Some catalogs keep stock at product level. In that case stock is
        # shared by its variants, so preserve all defined combinations.
        available_variants = variants
    else:
        available_variants = []
    return available_variants


def _available_variant_facets(
    product: Product, variant_stock: dict[uuid.UUID, float], product_stock: float = 0.0,
) -> tuple[list[str], list[str]]:
    return _extract_variant_facets(available_catalog_variants(product, variant_stock, product_stock))


def _variant_attribute(variant: ProductVariant, *keys: str) -> str | None:
    attributes = variant.attributes if isinstance(variant.attributes, dict) else {}
    normalized = {str(key).strip().lower(): value for key, value in attributes.items()}
    for key in keys:
        value = normalized.get(key)
        if value is not None and str(value).strip():
            return str(value).strip()
    return None
