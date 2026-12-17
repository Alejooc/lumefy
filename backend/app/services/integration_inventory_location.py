"""Resolve configured, tenant-owned branch and warehouse for an integration."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.branch import Branch
from app.models.integration import IntegrationSource
from app.models.warehouse import Warehouse

async def resolve_inventory_location(
    db: AsyncSession, source: IntegrationSource
) -> tuple[Branch | None, Warehouse | None]:
    configuration = source.configuration or {}
    branch_id = configuration.get("inventory_branch_id")
    warehouse_id = configuration.get("inventory_warehouse_id")

    branch_query = select(Branch).where(Branch.company_id == source.company_id, Branch.is_active.is_(True))
    if branch_id:
        branch_query = branch_query.where(Branch.id == branch_id)
    branch = (await db.execute(branch_query.order_by(Branch.created_at.asc()))).scalars().first()
    if not branch:
        return None, None

    warehouse_query = select(Warehouse).where(Warehouse.branch_id == branch.id, Warehouse.is_active.is_(True))
    if warehouse_id:
        warehouse_query = warehouse_query.where(Warehouse.id == warehouse_id)
    else:
        warehouse_query = warehouse_query.order_by(Warehouse.is_default.desc(), Warehouse.created_at.asc())
    warehouse = (await db.execute(warehouse_query)).scalars().first()
    return branch, warehouse
