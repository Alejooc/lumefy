import type { InventoryItem } from '../inventory.service';

export function availableInventoryQuantity(item: Pick<InventoryItem, 'quantity' | 'reserved_quantity'>): number {
    return Math.max(0, Number(item.quantity || 0) - Number(item.reserved_quantity || 0));
}

export function inventoryStockBadgeClass(item: Pick<InventoryItem, 'quantity' | 'reserved_quantity'>): string {
    const available = availableInventoryQuantity(item);
    if (available > 10) return 'bg-success';
    if (available > 0) return 'bg-warning text-dark';
    return 'bg-danger';
}
