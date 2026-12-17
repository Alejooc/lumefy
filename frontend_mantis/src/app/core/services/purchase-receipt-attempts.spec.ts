import { describe, expect, it } from 'vitest';
import { PurchaseReceiptAttempts } from './purchase-receipt-attempts';

describe('PurchaseReceiptAttempts', () => {
  it('recovers the original payload and key after reload until acknowledged', () => {
    const items = [{ item_id: 'line', qty_received: 2, serial_numbers: ['A', 'B'] }];
    const first = new PurchaseReceiptAttempts().start('purchase', items);
    items[0].qty_received = 9;
    const restored = new PurchaseReceiptAttempts();
    expect(restored.get('purchase')).toEqual(first);
    expect(restored.start('purchase', items).items[0].qty_received).toBe(2);
    restored.confirmed('purchase');
    expect(new PurchaseReceiptAttempts().get('purchase')).toBeNull();
    expect(restored.start('purchase', items).key).not.toBe(first.key);
    restored.confirmed('purchase');
  });
});
