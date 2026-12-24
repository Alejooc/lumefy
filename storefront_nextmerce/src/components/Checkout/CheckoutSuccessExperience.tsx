"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import MailSuccess from "@/components/MailSuccess";
import QuotePaymentResume from "@/components/Checkout/QuotePaymentResume";
import RecoverRejectedOrder from "@/components/Checkout/RecoverRejectedOrder";
import { getPurchaseReceipt } from "@/lib/storefront-api";
import { clearPaymentInstructions, getPaymentInstructions, getPurchaseReceiptAccess } from "@/lib/purchase-session";
import { verifiedCheckoutFromStatus, type VerifiedPurchase } from "@/lib/verified-purchase";
import type { PublicPurchaseReceipt } from "@/types/storefront";

type QuoteResume = {
  orderId: string;
  storefrontId: string;
  provider: string;
  token?: string;
};

type Props = {
  orderId?: string;
  verified?: VerifiedPurchase | null;
  quoteResume?: QuoteResume;
};

function verifiedReceipt(receipt: PublicPurchaseReceipt, expectedOrderId: string): VerifiedPurchase | null {
  if (receipt.order_id !== expectedOrderId) return null;
  return verifiedCheckoutFromStatus({
    order_id: receipt.order_id,
    order_total: receipt.total,
    order_currency: receipt.currency,
    status: receipt.status,
  });
}

export default function CheckoutSuccessExperience({ orderId, verified, quoteResume }: Props) {
  const targetOrderId = verified?.orderId || orderId;
  const [result, setResult] = useState<VerifiedPurchase | null>(verified || null);
  const [checking, setChecking] = useState(!verified);
  const [canRefresh, setCanRefresh] = useState(false);
  const [recoveryItems, setRecoveryItems] = useState<PublicPurchaseReceipt["recovery_items"]>([]);
  const [recoveryIncomplete, setRecoveryIncomplete] = useState(false);
  const requestRef = useRef(0);

  const refreshReceipt = useCallback(async () => {
    if (!targetOrderId) {
      setChecking(false);
      setCanRefresh(false);
      return;
    }
    const access = getPurchaseReceiptAccess(targetOrderId);
    if (!access) {
      if (!verified && !quoteResume) setChecking(false);
      return;
    }

    const requestId = ++requestRef.current;
    setChecking(true);
    setCanRefresh(false);
    const delays = [0, 1000, 2500, 5000];
    try {
      for (let attempt = 0; attempt < delays.length; attempt += 1) {
        if (delays[attempt]) await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        if (requestId !== requestRef.current) return;
        const receipt = await getPurchaseReceipt(access.storefrontId, access.token);
        if (requestId !== requestRef.current) return;
        const next = verifiedReceipt(receipt, targetOrderId);
        if (!next) {
          setResult(null);
          setChecking(false);
          return;
        }
        setRecoveryItems(receipt.recovery_items || []);
        setRecoveryIncomplete(receipt.recovery_incomplete === true);
        setResult({
          ...next,
          status: next.status,
        });
        if (!["pending", "processing", "in_review"].includes(next.status) || attempt === delays.length - 1) {
          if (!["pending", "processing", "in_review", "quoted", "shipping_quote_required"].includes(next.status)) {
            clearPaymentInstructions(targetOrderId);
          }
          setChecking(false);
          setCanRefresh(["pending", "processing", "in_review"].includes(next.status));
          return;
        }
      }
    } catch {
      if (requestId !== requestRef.current) return;
      setChecking(false);
      setCanRefresh(!!getPurchaseReceiptAccess(targetOrderId));
      if (!verified) setResult(null);
    }
  }, [quoteResume, targetOrderId, verified]);

  useEffect(() => {
    if (verified) setResult(verified);
    void refreshReceipt();
    const handleReceiptReady = (event: Event) => {
      const order = (event as CustomEvent<string>).detail;
      if (order === targetOrderId) void refreshReceipt();
    };
    window.addEventListener("lumefy-purchase-receipt-ready", handleReceiptReady);
    return () => {
      requestRef.current += 1;
      window.removeEventListener("lumefy-purchase-receipt-ready", handleReceiptReady);
    };
  }, [refreshReceipt, targetOrderId, verified]);

  const handleResumeFailure = useCallback(() => {
    if (!result) {
      setChecking(false);
      setCanRefresh(false);
    }
  }, [result]);

  return (
    <>
      <MailSuccess
        checking={checking}
        verified={result}
        paymentInstructions={targetOrderId ? getPaymentInstructions(targetOrderId) : null}
        onRefresh={canRefresh ? () => void refreshReceipt() : undefined}
        recoveryAction={result && ["declined", "rejected", "expired", "error", "voided", "cancelled", "canceled"].includes(result.status)
          && targetOrderId && getPurchaseReceiptAccess(targetOrderId) ? (
            <RecoverRejectedOrder
              storefrontId={getPurchaseReceiptAccess(targetOrderId)!.storefrontId}
              items={recoveryItems || []}
              incomplete={recoveryIncomplete}
            />
          ) : null}
      />
      {quoteResume ? (
        <QuotePaymentResume
          {...quoteResume}
          onReceiptAccessReady={() => void refreshReceipt()}
          onResumeFailure={handleResumeFailure}
        />
      ) : null}
    </>
  );
}
