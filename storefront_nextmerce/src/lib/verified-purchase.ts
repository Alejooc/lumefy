export type VerifiedPurchase = {
  orderId: string;
  status: string;
  total: string;
  currency: string;
};

type PaymentVerification = {
  order_id?: string | null;
  order_total?: number | null;
  order_currency?: string | null;
  status: string;
};

export function verifiedPurchaseFromStatus(status: PaymentVerification): VerifiedPurchase | null {
  if (!status.order_id || status.order_total == null || !Number.isFinite(status.order_total)
    || !status.order_currency || !CONFIRMED_PURCHASE_STATUSES.has(status.status.toLowerCase())) return null;
  return {
    orderId: status.order_id,
    status: status.status,
    total: String(status.order_total),
    currency: status.order_currency,
  };
}
export const CONFIRMED_PURCHASE_STATUSES = new Set([
  "approved", "approved_partial", "paid", "succeeded", "success",
]);

export function purchaseReceiptDecision(
  receipt: { order_id: string; status: string; total: number; currency: string },
  orderId: string,
): "confirmed" | "pending" | "unavailable" {
  if (receipt.order_id !== orderId || !Number.isFinite(receipt.total) || receipt.total < 0 || !receipt.currency) {
    return "unavailable";
  }
  const status = receipt.status.toLowerCase();
  if (CONFIRMED_PURCHASE_STATUSES.has(status)) return "confirmed";
  return ["pending", "processing", "in_review"].includes(status) ? "pending" : "unavailable";
}
