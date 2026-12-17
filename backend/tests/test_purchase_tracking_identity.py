from types import SimpleNamespace
from uuid import UUID, uuid4

from app.services.storefront_tracking import enqueue_storefront_purchase_tracking


def test_purchase_identity_is_stable_and_uses_full_sale_id():
    events = []
    db = SimpleNamespace(add=events.append)
    order = SimpleNamespace(storefront_id=uuid4(), tracking_consent_analytics=True,
                            tracking_consent_marketing=False, currency="COP",
                            customer_email=None, customer_phone=None)
    sale = SimpleNamespace(id=UUID("12345678-0000-0000-0000-000000000001"),
                           company_id=uuid4(), total=100, items=[])

    enqueue_storefront_purchase_tracking(db, order, sale, source="callback", transaction_id="a")
    enqueue_storefront_purchase_tracking(db, order, sale, source="retry", transaction_id="a")
    sale.id = UUID("12345678-0000-0000-0000-000000000002")
    enqueue_storefront_purchase_tracking(db, order, sale, source="callback", transaction_id="b")
    order.tracking_consent_analytics = False
    enqueue_storefront_purchase_tracking(db, order, sale, source="callback", transaction_id="b")
    assert len(events) == 3
    assert events[0].idempotency_key == events[1].idempotency_key
    assert events[0].payload["event_id"] == events[1].payload["event_id"]
    assert events[0].payload["event_id"] != events[2].payload["event_id"]
    assert events[0].payload["transaction_id"] == "12345678-0000-0000-0000-000000000001"
