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
  const purchase = verifiedCheckoutFromStatus(status);
  return purchase && CONFIRMED_PURCHASE_STATUSES.has(purchase.status) ? purchase : null;
}

const VERIFIED_CHECKOUT_STATUSES = new Set([
  "pending", "processing", "in_review", "approved", "approved_partial", "approved_stock_unavailable",
  "paid", "succeeded", "success", "declined", "rejected", "cancelled", "canceled", "expired", "error",
  "voided", "shipping_quote_required", "quoted",
]);

export function verifiedCheckoutFromStatus(status: PaymentVerification): VerifiedPurchase | null {
  const normalizedStatus = typeof status.status === "string" ? status.status.trim().toLowerCase() : "";
  if (!status.order_id || status.order_total == null || !Number.isFinite(status.order_total)
    || !status.order_currency || !VERIFIED_CHECKOUT_STATUSES.has(normalizedStatus)) return null;
  return {
    orderId: status.order_id,
    status: normalizedStatus,
    total: String(status.order_total),
    currency: status.order_currency,
  };
}
export const CONFIRMED_PURCHASE_STATUSES = new Set([
  "approved", "paid", "succeeded", "success",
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
  return ["pending", "processing", "in_review", "approved_partial", "shipping_quote_required", "quoted"]
    .includes(status) ? "pending" : "unavailable";
}
