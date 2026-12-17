import assert from "node:assert/strict";
import test from "node:test";
import { verifiedPurchaseFromStatus } from "../src/lib/verified-purchase.ts";

test("requires a confirmed response linked to an order and its amount", () => {
  const status = { status: "APPROVED", order_id: "sale", order_total: 125, order_currency: "COP" };
  assert.deepEqual(verifiedPurchaseFromStatus(status), { orderId: "sale", status: "APPROVED", total: "125", currency: "COP" });
  assert.equal(verifiedPurchaseFromStatus({ ...status, order_id: null }), null);
  assert.equal(verifiedPurchaseFromStatus({ ...status, order_total: NaN }), null);
  assert.equal(verifiedPurchaseFromStatus({ ...status, order_currency: null }), null);
  assert.equal(verifiedPurchaseFromStatus({ ...status, status: "PENDING" }), null);
  assert.equal(verifiedPurchaseFromStatus({ ...status, status: "RECONCILIATION_REQUIRED" }), null);
});

import { purchaseReceiptDecision } from "../src/lib/verified-purchase.ts";

test("polls only matching pending receipts and accepts verified amounts", () => {
  const receipt = { order_id: "sale", status: "pending", total: 125, currency: "COP" };
  assert.equal(purchaseReceiptDecision(receipt, "sale"), "pending");
  assert.equal(purchaseReceiptDecision({ ...receipt, status: "approved" }, "sale"), "confirmed");
  assert.equal(purchaseReceiptDecision({ ...receipt, status: "approved" }, "other"), "unavailable");
  assert.equal(purchaseReceiptDecision({ ...receipt, status: "declined" }, "sale"), "unavailable");
  assert.equal(purchaseReceiptDecision({ ...receipt, status: "approved", total: NaN }, "sale"), "unavailable");
});
