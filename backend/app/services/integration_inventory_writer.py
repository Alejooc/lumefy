"""Persist provider stock snapshots while respecting existing reservations."""
from __future__ import annotations

import uuid
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.product import Product
from app.models.product_variant import ProductVariant


class InventorySnapshotWriter:
    def __init__(self, db: AsyncSession, company_id, branch_id, warehouse_id, run):
        self.db = db
        self.company_id = company_id
        self.branch_id = branch_id
        self.warehouse_id = warehouse_id
        self.run = run
        self.cache: dict[tuple, Inventory] = {}

    async def upsert(self, product: Product, variant: ProductVariant | None, quantity: float) -> bool:
        quantity = max(0.0, float(quantity))
        variant_id = variant.id if variant else None
        key = (self.company_id, product.id, self.branch_id, self.warehouse_id, variant_id)
        inventory = self.cache.get(key)
        if inventory is None:
            inventory = (await self.db.execute(
                select(Inventory).where(
                    Inventory.company_id == self.company_id,
                    Inventory.product_id == product.id,
                    Inventory.variant_id == variant_id,
                    Inventory.branch_id == self.branch_id,
                    Inventory.warehouse_id == self.warehouse_id,
                ).with_for_update()
            )).scalars().first()
            if inventory is None:
                inventory = Inventory(
                    id=uuid.uuid4(), company_id=self.company_id, product_id=product.id,
                    variant_id=variant_id, branch_id=self.branch_id, warehouse_id=self.warehouse_id,
                )
                self.db.add(inventory)
                # Sessions may disable autoflush; persist before processing the next record.
                await self.db.flush()
            self.cache[key] = inventory

        previous = float(inventory.quantity or 0)
        if quantity < float(inventory.reserved_quantity or 0):
            return False
        inventory.quantity = quantity
        if abs(quantity - previous) > 1e-9:
            self.db.add(InventoryMovement(
                id=uuid.uuid4(), company_id=self.company_id, product_id=product.id,
                variant_id=variant_id, branch_id=self.branch_id, warehouse_id=self.warehouse_id,
                type=MovementType.ADJ, quantity=quantity - previous, previous_stock=previous,
                new_stock=quantity, reference_id=str(getattr(self.run, "id", "")) or None,
                reason="Sincronización de inventario externa",
            ))
        self.run.inventory_updated += 1
        return True
