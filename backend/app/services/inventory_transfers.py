from fastapi import HTTPException

from app.models.inventory_transfer import InventoryTransfer, InventoryTransferLine


def validate_receipt(transfer: InventoryTransfer, requested: list[tuple[str, float]]) -> list[tuple[InventoryTransferLine, float]]:
    """Validate a receipt atomically before any destination stock is mutated."""
    if len({line_id for line_id, _ in requested}) != len(requested):
        raise HTTPException(status_code=422, detail="No repitas líneas en la recepción")
    lines = {str(line.id): line for line in transfer.lines}
    validated: list[tuple[InventoryTransferLine, float]] = []
    for line_id, quantity in requested:
        line = lines.get(line_id)
        if line is None:
            raise HTTPException(status_code=404, detail="Línea de traslado no encontrada")
        pending = line.quantity - line.received_quantity
        if quantity <= 0:
            raise HTTPException(status_code=422, detail="La cantidad recibida debe ser mayor que cero")
        if quantity > pending:
            raise HTTPException(status_code=409, detail=f"La cantidad supera lo pendiente ({pending:g})")
        validated.append((line, quantity))
    return validated


def receipt_status(lines: list[InventoryTransferLine]):
    from app.models.inventory_transfer import InventoryTransferStatus

    if all(line.received_quantity >= line.quantity for line in lines):
        return InventoryTransferStatus.RECEIVED
    return InventoryTransferStatus.PARTIALLY_RECEIVED
