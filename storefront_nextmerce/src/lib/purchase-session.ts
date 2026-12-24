const RECEIPT_ACCESS_KEY = "lumefy-pending-purchase-receipt-v1";
const PAYMENT_INSTRUCTIONS_KEY = "lumefy-pending-payment-instructions-v1";

export type PurchaseReceiptAccess = {
  storefrontId: string;
  token: string;
  orderId: string;
};

type StoredPaymentInstructions = {
  orderId: string;
  instructions: string;
};

export function rememberPurchaseReceiptAccess(access: PurchaseReceiptAccess): void {
  if (typeof window === "undefined" || !access.storefrontId || !access.orderId || !access.token) return;
  window.sessionStorage.setItem(RECEIPT_ACCESS_KEY, JSON.stringify(access));
  window.dispatchEvent(new CustomEvent("lumefy-purchase-receipt-ready", { detail: access.orderId }));
}

export function getPurchaseReceiptAccess(orderId: string): PurchaseReceiptAccess | null {
  if (typeof window === "undefined" || !orderId) return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(RECEIPT_ACCESS_KEY) || "null") as Partial<PurchaseReceiptAccess> | null;
    if (value?.orderId !== orderId || typeof value.storefrontId !== "string" || !value.storefrontId
      || typeof value.token !== "string" || !value.token) return null;
    return { storefrontId: value.storefrontId, orderId, token: value.token };
  } catch {
    return null;
  }
}

export function rememberPaymentInstructions(orderId: string, instructions: string): void {
  if (typeof window === "undefined" || !orderId || !instructions.trim()) return;
  const stored: StoredPaymentInstructions = { orderId, instructions: instructions.trim().slice(0, 4000) };
  window.sessionStorage.setItem(PAYMENT_INSTRUCTIONS_KEY, JSON.stringify(stored));
}

export function getPaymentInstructions(orderId: string): string | null {
  if (typeof window === "undefined" || !orderId) return null;
  try {
    const value = JSON.parse(window.sessionStorage.getItem(PAYMENT_INSTRUCTIONS_KEY) || "null") as
      Partial<StoredPaymentInstructions> | null;
    return value?.orderId === orderId && typeof value.instructions === "string" ? value.instructions : null;
  } catch {
    return null;
  }
}

export function clearPaymentInstructions(orderId: string): void {
  if (typeof window === "undefined") return;
  if (getPaymentInstructions(orderId)) window.sessionStorage.removeItem(PAYMENT_INSTRUCTIONS_KEY);
}
