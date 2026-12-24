import { RequestAttempts } from './payment-attempts';

export interface ReturnItem {
  item_id: string;
  qty_returned: number;
  lot_number?: string;
  serial_numbers?: string[];
}

interface ReturnAttempt { key: string; reason: string; items: ReturnItem[]; }

export class PurchaseReturnAttempts {
  private readonly keys = new RequestAttempts('purchase-return', 'inventory');
  private readonly pending = new Map<string, ReturnAttempt>();
  private storageKey(id: string) { return `lumefy:inventory:return-payload:${id}`; }
  get(id: string): ReturnAttempt | null {
    if (this.pending.has(id)) return this.pending.get(id)!;
    try {
      const raw = globalThis.sessionStorage?.getItem(this.storageKey(id));
      if (!raw) return null;
      const value = JSON.parse(raw) as ReturnAttempt;
      if (!value.key || !value.reason || !Array.isArray(value.items) || !value.items.length) return null;
      this.pending.set(id, value); return value;
    } catch { return null; }
  }
  start(id: string, reason: string, items: ReturnItem[]): ReturnAttempt {
    const existing = this.get(id);
    if (existing) return existing;
    const value = { key: this.keys.key(id), reason, items: structuredClone(items) };
    this.pending.set(id, value);
    try { globalThis.sessionStorage?.setItem(this.storageKey(id), JSON.stringify(value)); } catch { /* Storage unavailable */ }
    return value;
  }
  confirmed(id: string) {
    this.pending.delete(id); this.keys.confirmed(id);
    try { globalThis.sessionStorage?.removeItem(this.storageKey(id)); } catch { /* Storage unavailable */ }
  }
}
