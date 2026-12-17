import { RequestAttempts } from './payment-attempts';

export interface StoredAttempt<T> { key: string; payload: T; }

/** Preserve a request's exact payload and key until its outcome is known. */
export class StoredRequestAttempts<T> {
  private readonly keys: RequestAttempts;
  private readonly pending = new Map<string, StoredAttempt<T>>();
  constructor(private readonly namespace: string, private readonly operation: string) {
    this.keys = new RequestAttempts(operation, namespace);
  }
  private storageKey(scope: string): string { return `lumefy:${this.namespace}:${this.operation}:payload:${scope}`; }
  get(scope: string): StoredAttempt<T> | null {
    const cached = this.pending.get(scope);
    if (cached) return cached;
    try {
      const raw = globalThis.sessionStorage?.getItem(this.storageKey(scope));
      if (!raw) return null;
      const attempt = JSON.parse(raw) as StoredAttempt<T>;
      if (!attempt.key || !attempt.payload) return null;
      this.pending.set(scope, attempt);
      return attempt;
    } catch { return null; }
  }
  start(scope: string, payload: T): StoredAttempt<T> {
    const existing = this.get(scope);
    if (existing) return existing;
    const attempt = { key: this.keys.key(scope), payload: structuredClone(payload) };
    this.pending.set(scope, attempt);
    try { globalThis.sessionStorage?.setItem(this.storageKey(scope), JSON.stringify(attempt)); } catch { /* Storage may be unavailable. */ }
    return attempt;
  }
  confirmed(scope: string): void {
    this.pending.delete(scope);
    this.keys.confirmed(scope);
    try { globalThis.sessionStorage?.removeItem(this.storageKey(scope)); } catch { /* Storage may be unavailable. */ }
  }
}
