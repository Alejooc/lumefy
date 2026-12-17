import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy.orm import configure_mappers

from app.api.v1.endpoints.purchases import _validate_purchase_status_transition, receive_purchase
from app.models.purchase import PurchaseStatus
from app.schemas.purchase import ReceiveInput, ReceiveItemInput


class PurchaseWorkflowTests(unittest.TestCase):
    def test_purchase_administrative_transitions_are_limited(self):
        _validate_purchase_status_transition(PurchaseStatus.DRAFT, PurchaseStatus.VALIDATION)
        _validate_purchase_status_transition(PurchaseStatus.VALIDATION, PurchaseStatus.CONFIRMED)

        with self.assertRaisesRegex(HTTPException, "Recibir productos"):
            _validate_purchase_status_transition(PurchaseStatus.CONFIRMED, PurchaseStatus.RECEIVED)

        with self.assertRaisesRegex(HTTPException, "No se puede cambiar"):
            _validate_purchase_status_transition(PurchaseStatus.PARTIAL, PurchaseStatus.CANCELLED)


class PurchaseReceiptTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        configure_mappers()

    async def test_partial_receipt_uses_branch_default_warehouse_for_stock_and_ledger(self):
        purchase_id, company_id, branch_id, warehouse_id = (uuid4() for _ in range(4))
        item_id, product_id = uuid4(), uuid4()
        item = SimpleNamespace(
            id=item_id, product_id=product_id, variant_id=None, quantity=10,
            received_qty=0, unit_cost=12.5,
            product=SimpleNamespace(tracking_type="NONE", variants=[]),
        )
        purchase = SimpleNamespace(
            id=purchase_id, company_id=company_id, branch_id=branch_id,
            status=PurchaseStatus.CONFIRMED, items=[item],
        )
        warehouse = SimpleNamespace(id=warehouse_id)
        result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: purchase))
        empty_result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: None))
        db = SimpleNamespace(
            execute=AsyncMock(side_effect=[result, empty_result, result]), scalar=AsyncMock(return_value=warehouse),
            add=unittest.mock.Mock(), commit=AsyncMock(),
        )
        payload = ReceiveInput(items=[ReceiveItemInput(item_id=item_id, qty_received=3)])

        with patch("app.api.v1.endpoints.purchases.log_activity", new=AsyncMock()):
            await receive_purchase(
                purchase_id=purchase_id, db=db, receive_in=payload,
                current_user=SimpleNamespace(company_id=company_id, id=uuid4()),
            )

        inventory_lookup = db.execute.await_args_list[1].args[0]
        self.assertIn(warehouse_id, inventory_lookup.compile().params.values())
        added_rows = [call.args[0] for call in db.add.call_args_list]
        inventory_row = next(row for row in added_rows if row.__class__.__name__ == "Inventory")
        movement_row = next(row for row in added_rows if row.__class__.__name__ == "InventoryMovement")
        self.assertEqual(inventory_row.warehouse_id, warehouse_id)
        self.assertEqual(movement_row.warehouse_id, warehouse_id)
        self.assertEqual(item.received_qty, 3)
        self.assertEqual(purchase.status, PurchaseStatus.PARTIAL)

    async def test_receipt_rejects_unknown_lines_instead_of_silently_succeeding(self):
        company_id, branch_id, item_id = uuid4(), uuid4(), uuid4()
        purchase = SimpleNamespace(
            id=uuid4(), company_id=company_id, branch_id=branch_id,
            status=PurchaseStatus.CONFIRMED, items=[],
        )
        result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: purchase))
        db = SimpleNamespace(execute=AsyncMock(return_value=result), scalar=AsyncMock())

        with self.assertRaisesRegex(HTTPException, "no pertenecen"):
            await receive_purchase(
                purchase_id=purchase.id, db=db,
                receive_in=ReceiveInput(items=[ReceiveItemInput(item_id=item_id, qty_received=1)]),
                current_user=SimpleNamespace(company_id=company_id, id=uuid4()),
            )
        db.scalar.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
