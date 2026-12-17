import uuid
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.pos import _existing_pos_checkout_response, _pos_checkout_payload_hash, _resolve_pos_payment_records
from app.schemas.pos import POSCheckout, POSCartItem, POSPaymentSplit


def _checkout(key: uuid.UUID, *, quantity: float = 1) -> POSCheckout:
    return POSCheckout(
        idempotency_key=key,
        branch_id=uuid.uuid4(),
        items=[POSCartItem(product_id=uuid.uuid4(), quantity=quantity, price=12, discount=0)],
        payment_method="CASH",
        amount_paid=12,
    )


def test_checkout_fingerprint_ignores_idempotency_key():
    branch_id = uuid.uuid4()
    product_id = uuid.uuid4()
    first = POSCheckout(
        idempotency_key=uuid.uuid4(), branch_id=branch_id,
        items=[POSCartItem(product_id=product_id, quantity=1, price=12, discount=0)],
        payment_method="CASH", amount_paid=12,
    )
    retry = first.model_copy(update={"idempotency_key": uuid.uuid4()})

    assert _pos_checkout_payload_hash(first) == _pos_checkout_payload_hash(retry)


def test_checkout_fingerprint_changes_when_sale_intent_changes():
    first = _checkout(uuid.uuid4())
    changed = first.model_copy(update={
        "items": [POSCartItem(product_id=first.items[0].product_id, quantity=2, price=12, discount=0)]
    })

    assert _pos_checkout_payload_hash(first) != _pos_checkout_payload_hash(changed)


def test_checkout_fingerprint_includes_mixed_tender_allocations():
    base = _checkout(uuid.uuid4()).model_copy(update={
        "payment_method": "MIXED",
        "payment_splits": [POSPaymentSplit(method="CASH", amount=30), POSPaymentSplit(method="CARD", amount=70)],
        "cash_received": 40,
    })
    changed = base.model_copy(update={
        "payment_splits": [POSPaymentSplit(method="CASH", amount=40), POSPaymentSplit(method="CARD", amount=60)],
        "cash_received": 50,
    })

    assert _pos_checkout_payload_hash(base) != _pos_checkout_payload_hash(changed)


def test_idempotency_replays_exact_response_and_rejects_key_reuse():
    asyncio.run(_test_idempotency_replays_exact_response_and_rejects_key_reuse())


async def _test_idempotency_replays_exact_response_and_rejects_key_reuse():
    response = {"success": True, "sale_id": str(uuid.uuid4()), "total": 12, "change": 0}
    record = SimpleNamespace(payload_hash="a" * 64, response_payload=response)
    db = SimpleNamespace(scalar=AsyncMock(return_value=record))

    assert await _existing_pos_checkout_response(db, uuid.uuid4(), uuid.uuid4(), "a" * 64) == response
    with pytest.raises(HTTPException) as error:
        await _existing_pos_checkout_response(db, uuid.uuid4(), uuid.uuid4(), "b" * 64)
    assert error.value.status_code == 409


def test_mixed_payment_splits_reconcile_cash_card_and_change():
    records, change = _resolve_pos_payment_records(
        "MIXED", 100, 100,
        [POSPaymentSplit(method="CASH", amount=30), POSPaymentSplit(method="CARD", amount=70)],
        50,
    )

    assert records == [("CASH", 30), ("CARD", 70)]
    assert change == 20


@pytest.mark.parametrize("splits", [
    [],
    [POSPaymentSplit(method="CASH", amount=50)],
    [POSPaymentSplit(method="CASH", amount=50), POSPaymentSplit(method="CASH", amount=50)],
    [POSPaymentSplit(method="CASH", amount=50), POSPaymentSplit(method="CARD", amount=49.99)],
])
def test_mixed_payment_rejects_incomplete_or_unbalanced_splits(splits):
    with pytest.raises(HTTPException) as error:
        _resolve_pos_payment_records("MIXED", 100, 100, splits, 50)
    assert error.value.status_code == 400


def test_mixed_payment_rejects_cash_tender_below_cash_allocation():
    with pytest.raises(HTTPException, match="efectivo recibido"):
        _resolve_pos_payment_records(
            "MIXED", 100, 100,
            [POSPaymentSplit(method="CASH", amount=60), POSPaymentSplit(method="CARD", amount=40)],
            59.99,
        )


def test_mixed_payment_rejects_applied_amount_that_differs_from_sale_total():
    with pytest.raises(HTTPException, match="debe coincidir con el total"):
        _resolve_pos_payment_records(
            "MIXED", 100, 120,
            [POSPaymentSplit(method="CASH", amount=60), POSPaymentSplit(method="CARD", amount=40)],
            60,
        )
