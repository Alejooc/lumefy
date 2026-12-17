/** Keep a key through network failures and reloads in the current tab. */
export class RequestAttempts {
  private readonly keys = new Map<string, string>();

  constructor(private readonly operation: string, private readonly namespace = 'payment') {}

  key(scope: string): string {
    const storageKey = `lumefy:${this.namespace}:${this.operation}:${scope}`;
    let key = this.keys.get(scope) ?? this.read(storageKey);
    if (!key) {
      key = globalThis.crypto.randomUUID();
      try { globalThis.sessionStorage?.setItem(storageKey, key); } catch { /* Storage may be unavailable. */ }
    }
    this.keys.set(scope, key);
    return key;
  }

  confirmed(scope: string): void {
    this.keys.delete(scope);
    try { globalThis.sessionStorage?.removeItem(`lumefy:${this.namespace}:${this.operation}:${scope}`); } catch { /* Storage may be unavailable. */ }
  }

  private read(key: string): string | null {
    try { return globalThis.sessionStorage?.getItem(key) ?? null; } catch { return null; }
  }
}

export interface AccountPaymentPayload {
  amount: number;
  reference_id?: string;
  description: string;
}

export interface InvoicePaymentPayload {
  amount: number;
  method: string;
  reference?: string;
  notes?: string;
}

export interface PaymentAttempt<T> {
  key: string;
  payload: T;
}

/** Preserve the original payment through an uncertain response and tab reload. */
export class PaymentAttempts<T extends { amount: number } = AccountPaymentPayload> extends RequestAttempts {
  private readonly pending = new Map<string, PaymentAttempt<T>>();

  private readonly paymentOperation: string;

  constructor(operation: string, identity?: string) {
    const scoped = identity ? `${operation}:${identity}` : operation;
    super(scoped);
    this.paymentOperation = scoped;
  }

  private payloadKey(scope: string): string {
    return `lumefy:payment:payload:${this.paymentOperation}:${scope}`;
  }

  pendingScopes(): string[] {
    const scopes = new Set(this.pending.keys());
    const prefix = this.payloadKey('');
    try {
      const storage = globalThis.sessionStorage;
      for (let index = 0; storage && index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.startsWith(prefix)) scopes.add(key.slice(prefix.length));
      }
    } catch { /* Storage may be unavailable. */ }
    return [...scopes].filter(scope => !!this.get(scope));
  }

  get(scope: string): PaymentAttempt<T> | null {
    const cached = this.pending.get(scope);
    if (cached) return cached;
    try {
      const raw = globalThis.sessionStorage?.getItem(this.payloadKey(scope));
      if (!raw) return null;
      const attempt = JSON.parse(raw) as PaymentAttempt<T>;
      if (!attempt.key || !Number.isFinite(attempt.payload?.amount) || attempt.payload.amount <= 0) return null;
      this.pending.set(scope, attempt);
      return attempt;
    } catch { return null; }
  }

  start(scope: string, payload: T): PaymentAttempt<T> {
    const existing = this.get(scope);
    if (existing) return existing;
    const attempt = { key: this.key(scope), payload: structuredClone(payload) };
    this.pending.set(scope, attempt);
    try { globalThis.sessionStorage?.setItem(this.payloadKey(scope), JSON.stringify(attempt)); } catch { /* Storage may be unavailable. */ }
    return attempt;
  }

  override confirmed(scope: string): void {
    this.pending.delete(scope);
    super.confirmed(scope);
    try { globalThis.sessionStorage?.removeItem(this.payloadKey(scope)); } catch { /* Storage may be unavailable. */ }
  }
}


export function paymentIdentity(user?: { id: string; company_id: string } | null): string | undefined {
  return user ? `${user.company_id}:${user.id}` : undefined;
}
