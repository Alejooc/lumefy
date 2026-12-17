import { describe, expect, it, vi } from 'vitest';
import { PaymentAttempts, RequestAttempts } from './payment-attempts';

describe('PaymentAttempts', () => {
  it('isolates inventory receipts from payment attempts', () => {
    const receipts = new RequestAttempts('purchase-receipt', 'inventory');
    const payment = new PaymentAttempts('purchase-receipt');
    const key = receipts.key('purchase');
    expect(receipts.key('purchase')).toBe(key);
    expect(payment.key('purchase')).not.toBe(key);
    receipts.confirmed('purchase');
    expect(receipts.key('purchase')).not.toBe(key);
    payment.confirmed('purchase');
    receipts.confirmed('purchase');
  });
  it('reuses keys until confirmation and separates targets', () => {
    const attempts = new PaymentAttempts('invoice');
    const first = attempts.key('a');
    expect(attempts.key('a')).toBe(first);
    expect(attempts.key('b')).not.toBe(first);
    attempts.confirmed('a');
    expect(attempts.key('a')).not.toBe(first);
  });

  it('recovers a pending key after a reload and clears it on confirmation', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    });
    try {
      const first = new PaymentAttempts('client').key('reload-test');
      const restored = new PaymentAttempts('client');
      expect(restored.key('reload-test')).toBe(first);
      expect(new PaymentAttempts('supplier').key('reload-test')).not.toBe(first);
      restored.confirmed('reload-test');
      expect(new PaymentAttempts('client').key('reload-test')).not.toBe(first);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Payment payload recovery', () => {
  it('restores the original payload after reload and isolates users and companies', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      get length() { return storage.size; },
      key: (index: number) => [...storage.keys()][index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    });
    try {
      const original = { amount: 42, description: 'Abono', reference_id: 'R1' };
      const first = new PaymentAttempts('client', 'company-a:user-a').start('client-1', original);
      original.amount = 99;
      const restored = new PaymentAttempts('client', 'company-a:user-a');
      expect(restored.get('client-1')).toEqual(first);
      expect(restored.pendingScopes()).toEqual(['client-1']);
      expect(new PaymentAttempts('client', 'company-b:user-a').pendingScopes()).toEqual([]);
      expect(restored.start('client-1', original).payload.amount).toBe(42);
      expect(new PaymentAttempts('client', 'company-b:user-a').get('client-1')).toBeNull();
      expect(new PaymentAttempts('client', 'company-a:user-b').get('client-1')).toBeNull();
      expect(new PaymentAttempts('supplier', 'company-a:user-a').get('client-1')).toBeNull();
      restored.confirmed('client-1');
      expect(new PaymentAttempts('client', 'company-a:user-a').get('client-1')).toBeNull();
      expect(restored.pendingScopes()).toEqual([]);
      expect(restored.start('client-1', original).key).not.toBe(first.key);
    } finally { vi.unstubAllGlobals(); }
  });
});
