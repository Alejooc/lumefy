"""Allowed transitions for the generic sale status endpoint.

Delivery and completion have dedicated commands because they persist proof,
timestamps and (for COD) the collected payment alongside the status change.
"""

from app.models.sale import SaleStatus


GENERIC_SALE_TRANSITIONS: dict[SaleStatus, tuple[SaleStatus, ...]] = {
    SaleStatus.DRAFT: (SaleStatus.CONFIRMED, SaleStatus.CANCELLED),
    SaleStatus.QUOTE: (SaleStatus.CONFIRMED, SaleStatus.CANCELLED),
    SaleStatus.CONFIRMED: (SaleStatus.PICKING, SaleStatus.CANCELLED),
    SaleStatus.PICKING: (SaleStatus.PACKING, SaleStatus.CANCELLED),
    SaleStatus.PACKING: (SaleStatus.DISPATCHED, SaleStatus.CANCELLED),
    SaleStatus.DISPATCHED: (),
    SaleStatus.DELIVERED: (),
    SaleStatus.COMPLETED: (),
    SaleStatus.CANCELLED: (),
}


def is_generic_sale_transition_allowed(old_status: SaleStatus, new_status: SaleStatus) -> bool:
    return new_status in GENERIC_SALE_TRANSITIONS.get(old_status, ())
