import { RequestAttempts } from './payment-attempts';

export interface ReceiptItem {
  item_id: string;
  qty_received: number;
  lot_number?: string;
  serial_numbers?: string[];
  expiry_date?: string;
}

interface ReceiptAttempt {
  key: string;
  items: ReceiptItem[];
}

/** Retain the exact receipt payload until the server acknowledges it. */
export class PurchaseReceiptAttempts {
  private readonly keys = new RequestAttempts('purchase-receipt', 'inventory');
  private readonly pending = new Map<string, ReceiptAttempt>();
  private storageKey(id: string): string { return `lumefy:inventory:receipt-payload:${id}`; }

  get(id: string): ReceiptAttempt | null {
    const cached = this.pending.get(id);
    if (cached) return cached;
    try {
      const raw = globalThis.sessionStorage?.getItem(this.storageKey(id));
      if (!raw) return null;
      const attempt = JSON.parse(raw) as ReceiptAttempt;
      if (!attempt.key || !Array.isArray(attempt.items) || !attempt.items.length) return null;
      this.pending.set(id, attempt);
      return attempt;
    } catch { return null; }
  }

  start(id: string, items: ReceiptItem[]): ReceiptAttempt {
    const existing = this.get(id);
    if (existing) return existing;
    const attempt = { key: this.keys.key(id), items: structuredClone(items) };
    this.pending.set(id, attempt);
    try { globalThis.sessionStorage?.setItem(this.storageKey(id), JSON.stringify(attempt)); } catch { /* Storage may be unavailable. */ }
    return attempt;
  }

  confirmed(id: string): void {
    this.pending.delete(id);
    this.keys.confirmed(id);
    try { globalThis.sessionStorage?.removeItem(this.storageKey(id)); } catch { /* Storage may be unavailable. */ }
  }
}
