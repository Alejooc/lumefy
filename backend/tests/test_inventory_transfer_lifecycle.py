import unittest
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock

from fastapi import HTTPException

from app.models.inventory_transfer import InventoryTransferStatus
from app.services.inventory_transfers import receipt_status, validate_receipt
from app.api.v1.endpoints.inventory import create_movement
from app.schemas.inventory import MovementCreate, MovementType


class InventoryTransferReceiptPolicyTests(unittest.TestCase):
    def setUp(self):
        self.line_id = uuid4()
        self.line = SimpleNamespace(id=self.line_id, quantity=10.0, received_quantity=0.0)
        self.transfer = SimpleNamespace(lines=[self.line])

    def test_partial_receive_reduces_remaining_amount_without_completing_transfer(self):
        validated = validate_receipt(self.transfer, [(str(self.line_id), 4.0)])
        self.assertEqual(validated, [(self.line, 4.0)])
        self.line.received_quantity += validated[0][1]
        self.assertEqual(receipt_status([self.line]), InventoryTransferStatus.PARTIALLY_RECEIVED)
        self.assertEqual(self.line.quantity - self.line.received_quantity, 6.0)

    def test_duplicate_line_in_same_receipt_is_rejected_before_stock_mutation(self):
        with self.assertRaises(HTTPException) as error:
            validate_receipt(self.transfer, [(str(self.line_id), 2.0), (str(self.line_id), 3.0)])
        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(self.line.received_quantity, 0)

    def test_cannot_receive_more_than_pending_even_after_partial_receipt(self):
        self.line.received_quantity = 7
        with self.assertRaises(HTTPException) as error:
            validate_receipt(self.transfer, [(str(self.line_id), 4.0)])
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.line.received_quantity, 7)


class LegacyTransferRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_instant_transfer_endpoint_is_rejected_without_touching_stock(self):
        db = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(), add=unittest.mock.Mock(), commit=AsyncMock())
        payload = MovementCreate(
            product_id=uuid4(), branch_id=uuid4(), type=MovementType.TRF, quantity=2,
            destination_branch_id=uuid4(),
        )
        with self.assertRaises(HTTPException) as error:
            await create_movement(db=db, movement_in=payload, current_user=SimpleNamespace(company_id=uuid4(), id=uuid4()))
        self.assertEqual(error.exception.status_code, 422)
        db.execute.assert_not_awaited()
        db.scalar.assert_not_awaited()
        db.add.assert_not_called()


if __name__ == "__main__":
    unittest.main()
