import pytest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from pydantic import ValidationError
from fastapi import HTTPException
from uuid import uuid4

from app.api.v1.endpoints.returns import _return_line_amount, register_manual_refund, reject_return
from app.models.return_order import ReturnStatus
from app.schemas.return_order import RefundConfirmation, ReturnOrderCreate


def test_return_amount_uses_captured_net_line_value():
    unit_amount, subtotal = _return_line_amount(line_total=90, line_quantity=3, quantity_returned=2)

    assert unit_amount == 30
    assert subtotal == 60


def test_return_creation_requires_at_least_one_item():
    with pytest.raises(ValidationError):
        ReturnOrderCreate(sale_id="12e77d25-4f0b-4425-92b8-fbb0e8e8422f", reason="Defectuoso", items=[])


def test_return_creation_requires_a_descriptive_reason():
    base = {"sale_id": "12e77d25-4f0b-4425-92b8-fbb0e8e8422f", "items": [{
        "sale_item_id": "12e77d25-4f0b-4425-92b8-fbb0e8e8422f", "quantity": 1
    }]}
    with pytest.raises(ValidationError):
        ReturnOrderCreate(**base)
    with pytest.raises(ValidationError):
        ReturnOrderCreate(**base, reason=" ")
    assert ReturnOrderCreate(**base, reason="Producto defectuoso").reason == "Producto defectuoso"


@pytest.mark.asyncio
async def test_reject_return_is_terminal_and_does_not_change_inventory_or_ledger():
    ret = SimpleNamespace(id=uuid4(), status=ReturnStatus.PENDING, company_id=uuid4())
    db = _db_with_return(ret)
    actor = SimpleNamespace(company_id=ret.company_id)
    result = await reject_return(ret.id, db=db, current_user=actor)
    assert result is ret
    assert ret.status == ReturnStatus.REJECTED
    db.commit.assert_awaited_once()
    with pytest.raises(HTTPException) as error:
        await reject_return(ret.id, db=db, current_user=actor)
    assert error.value.status_code == 400
    assert db.commit.await_count == 1


def _db_with_return(ret, storefront=None):
    result = Mock()
    result.scalars.return_value.first.return_value = ret
    db = SimpleNamespace(
        scalar=AsyncMock(side_effect=[ret, storefront]),
        execute=AsyncMock(return_value=result),
        add=Mock(),
        commit=AsyncMock(),
        refresh=AsyncMock(),
    )
    return db


@pytest.mark.asyncio
async def test_manual_refund_records_reference_and_is_idempotent():
    ret_id, sale_id, user_id, company_id = uuid4(), uuid4(), uuid4(), uuid4()
    ret = SimpleNamespace(
        id=ret_id, sale_id=sale_id, company_id=company_id,
        status=ReturnStatus.APPROVED, refund_status="PENDING", refund_reference=None,
        refund_method=None, refund_processed_at=None, refund_processed_by=None,
        total_refund=24.5, notes=None,
    )
    storefront = SimpleNamespace(customer_email=None, payment_status="approved", currency="USD")
    db = _db_with_return(ret, storefront)
    user = SimpleNamespace(id=user_id, company_id=company_id)
    confirmation = RefundConfirmation(method="MANUAL", reference=" caja-123 ")

    with patch("app.api.v1.endpoints.returns.log_activity", new=AsyncMock()), patch(
        "app.api.v1.endpoints.returns.log_sale_event", new=AsyncMock()
    ):
        await register_manual_refund(ret_id, confirmation, db, user)

    assert ret.refund_status == "REFUNDED"
    assert ret.refund_reference == "caja-123"
    assert ret.refund_method == "MANUAL"
    assert ret.refund_processed_by == user_id
    db.commit.assert_awaited_once()

    # A retried request after a durable commit returns the existing record and
    # does not repeat audit writes or the financial state transition.
    retry_db = _db_with_return(ret)
    with patch("app.api.v1.endpoints.returns.log_activity", new=AsyncMock()) as activity, patch(
        "app.api.v1.endpoints.returns.log_sale_event", new=AsyncMock()
    ) as sale_event:
        await register_manual_refund(ret_id, RefundConfirmation(reference="otro-ref"), retry_db, user)
    retry_db.commit.assert_not_awaited()
    activity.assert_not_awaited()
    sale_event.assert_not_awaited()


@pytest.mark.asyncio
async def test_manual_refund_of_non_storefront_sale_does_not_require_customer_email():
    ret_id, sale_id, user_id, company_id = uuid4(), uuid4(), uuid4(), uuid4()
    ret = SimpleNamespace(
        id=ret_id, sale_id=sale_id, company_id=company_id,
        status=ReturnStatus.APPROVED, refund_status="PENDING", refund_reference=None,
        refund_method=None, refund_processed_at=None, refund_processed_by=None,
        total_refund=24.5, notes=None,
    )
    db = _db_with_return(ret, storefront=None)
    user = SimpleNamespace(id=user_id, company_id=company_id)

    with patch("app.api.v1.endpoints.returns.log_activity", new=AsyncMock()), patch(
        "app.api.v1.endpoints.returns.log_sale_event", new=AsyncMock()
    ):
        result = await register_manual_refund(
            ret_id, RefundConfirmation(reference="POS-REFUND-123"), db, user
        )

    assert result is ret
    assert ret.refund_status == "REFUNDED"
    assert ret.refund_reference == "POS-REFUND-123"
    db.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_manual_refund_rejects_unapproved_return_and_unpaid_storefront():
    company_id = uuid4()
    user = SimpleNamespace(id=uuid4(), company_id=company_id)
    pending = SimpleNamespace(
        id=uuid4(), company_id=company_id, status=ReturnStatus.PENDING, refund_status="PENDING"
    )
    db = _db_with_return(pending)
    with pytest.raises(HTTPException) as exc:
        await register_manual_refund(pending.id, RefundConfirmation(reference="ref-123"), db, user)
    assert exc.value.status_code == 400

    approved = SimpleNamespace(
        id=uuid4(), sale_id=uuid4(), company_id=company_id, status=ReturnStatus.APPROVED,
        refund_status="PENDING", refund_reference=None,
    )
    db = _db_with_return(approved, SimpleNamespace(payment_status="pending"))
    with pytest.raises(HTTPException) as exc:
        await register_manual_refund(approved.id, RefundConfirmation(reference="ref-123"), db, user)
    assert exc.value.status_code == 409
    db.commit.assert_not_awaited()
