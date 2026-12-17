"""Resolve and assign imported sales and purchase units."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource
from app.models.product import Product


async def apply_product_units(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    mapped: Callable[..., Any],
    sync_unit: Callable[..., Awaitable[Any]],
) -> None:
    unit_name = mapped(
        item, mapping, "product.unit.name",
        "unit_name", "unit_of_measure", "uom", "unidad", "unidad_medida", "unit",
    )
    purchase_unit_name = mapped(
        item, mapping, "product.purchase_unit.name",
        "purchase_unit_name", "purchase_uom", "unidad_compra", "unidad_compra_nombre",
    )
    unit = await sync_unit(db, source, unit_name)
    purchase_unit = await sync_unit(db, source, purchase_unit_name)
    if unit:
        product.unit_of_measure_id = unit.id
    if purchase_unit:
        product.purchase_uom_id = purchase_unit.id
