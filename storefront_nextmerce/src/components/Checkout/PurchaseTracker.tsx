"use client";

import { useEffect } from "react";

import { trackPendingStorefrontPurchase, verifyPendingStorefrontPurchase } from "@/lib/storefront-tracking";

export default function PurchaseTracker({
  orderId,
  paymentStatus,
  total,
  currency,
  providerVerified = false,
}: {
  orderId?: string;
  paymentStatus?: string;
  total?: string;
  currency?: string;
  providerVerified?: boolean;
}) {
  useEffect(() => {
    if (!orderId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const delays = [1000, 2000, 4000, 8000];
    let attempt = 0;
    const check = async () => {
      const result = await verifyPendingStorefrontPurchase(orderId, controller.signal);
      if (controller.signal.aborted || result === "confirmed") return;
      if (result === "pending" && attempt < delays.length) {
        timer = setTimeout(() => { void check(); }, delays[attempt++]);
      } else if (providerVerified) {
        trackPendingStorefrontPurchase(orderId, paymentStatus, {
          currency,
          value: total ? Number(total) : undefined,
        });
      }
    };
    void check();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [currency, orderId, paymentStatus, total, providerVerified]);

  return null;
}
