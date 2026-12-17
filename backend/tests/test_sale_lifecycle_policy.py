from app.models.sale import SaleStatus
from app.services.sale_lifecycle import is_generic_sale_transition_allowed


def test_generic_order_flow_stops_at_dispatch():
    assert is_generic_sale_transition_allowed(SaleStatus.DRAFT, SaleStatus.CONFIRMED)
    assert is_generic_sale_transition_allowed(SaleStatus.CONFIRMED, SaleStatus.PICKING)
    assert is_generic_sale_transition_allowed(SaleStatus.PICKING, SaleStatus.PACKING)
    assert is_generic_sale_transition_allowed(SaleStatus.PACKING, SaleStatus.DISPATCHED)
    assert not is_generic_sale_transition_allowed(SaleStatus.DISPATCHED, SaleStatus.DELIVERED)


def test_delivery_and_completion_must_use_dedicated_commands():
    assert not is_generic_sale_transition_allowed(SaleStatus.DELIVERED, SaleStatus.COMPLETED)
    assert not is_generic_sale_transition_allowed(SaleStatus.COMPLETED, SaleStatus.CANCELLED)
    assert not is_generic_sale_transition_allowed(SaleStatus.CANCELLED, SaleStatus.CONFIRMED)
