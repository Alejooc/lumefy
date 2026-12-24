"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createPaymentIntent } from "@/lib/storefront-api";
import { rememberPaymentInstructions, rememberPurchaseReceiptAccess } from "@/lib/purchase-session";
import { PaymentIntentResponse } from "@/types/storefront";

type Props = {
  orderId: string;
  storefrontId: string;
  token?: string;
  provider: string;
  onReceiptAccessReady?: () => void;
  onResumeFailure?: () => void;
};

function redirectToPayment(intent: PaymentIntentResponse): boolean {
  const payload = intent.provider_payload || {};
  const action = typeof payload.action === "string" ? payload.action : intent.checkout_url || "";
  if (!action || typeof window === "undefined") return false;

  const method = typeof payload.method === "string" ? payload.method.toUpperCase() : "GET";
  const fields = payload.fields && typeof payload.fields === "object"
    ? payload.fields as Record<string, unknown>
    : {};
  if (method === "GET" && Object.keys(fields).length === 0) {
    window.location.assign(action);
    return true;
  }

  const form = document.createElement("form");
  form.method = method;
  form.action = action;
  form.style.display = "none";
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = key;
    input.value = String(value);
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  return true;
}

export default function QuotePaymentResume(props: Props) {
  const { orderId, storefrontId, provider, token, onReceiptAccessReady, onResumeFailure } = props;
  const [loading, setLoading] = useState(true);
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState("");
  const started = useRef(false);
  const resumeToken = useRef<string | null>(token || null);

  const resumePayment = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (typeof window !== "undefined") {
        const current = new URL(window.location.href);
        if (!resumeToken.current) {
          const fragment = new URLSearchParams(current.hash.replace(/^#/, ""));
          resumeToken.current = fragment.get("quote_resume_token")
            || current.searchParams.get("quote_resume_token");
        }
        current.searchParams.delete("quote_resume_token");
        current.hash = "";
        window.history.replaceState({}, "", `${current.pathname}${current.search}${current.hash}`);
      }
      if (!resumeToken.current) throw new Error("Missing quote resume token");
      const returnUrl = new URL("/checkout/success", window.location.origin);
      returnUrl.searchParams.set("order_id", orderId);
      returnUrl.searchParams.set("storefront_id", storefrontId);
      returnUrl.searchParams.set("payment_provider", provider);
      const intent = await createPaymentIntent(storefrontId, {
        provider,
        order_id: orderId,
        quote_resume_token: resumeToken.current,
        return_url: returnUrl.toString(),
      });
      const paymentInstructions = intent.checkout_url
        ? `Continúa el pago en este enlace: ${intent.checkout_url}`
        : intent.instructions || "El pago está preparado. Consulta el estado del pedido o contacta a la tienda si necesitas ayuda.";
      rememberPaymentInstructions(orderId, paymentInstructions);
      setInstructions(paymentInstructions);
      if (intent.purchase_tracking_token) {
        rememberPurchaseReceiptAccess({ storefrontId, orderId, token: intent.purchase_tracking_token });
        onReceiptAccessReady?.();
      }
      if (intent.flow !== "manual" && redirectToPayment(intent)) return;
    } catch (cause) {
      setError("No pudimos preparar el pago. La cotización puede haber vencido o cambiado. Contacta a la tienda antes de volver a pagar.");
      onResumeFailure?.();
    } finally {
      setLoading(false);
    }
  }, [orderId, provider, storefrontId, onReceiptAccessReady, onResumeFailure]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void resumePayment();
  }, [resumePayment]);

  if (loading) {
    return <p role="status" className="mx-auto mb-5 max-w-[560px] text-center">Validando la cotización y preparando el pago…</p>;
  }
  if (error) {
    return (
      <div className="mx-auto mb-5 max-w-[560px] rounded-lg border border-red-200 bg-red-50 p-4 text-center" role="alert">
        <p className="mb-3">{error}</p>
        <button type="button" className="min-h-11 rounded-md bg-blue px-4 py-2 text-white" onClick={() => void resumePayment()}>
          Intentar de nuevo
        </button>
      </div>
    );
  }
  return instructions ? <p role="status" className="sr-only">El pago quedó preparado. Revisa las instrucciones del pedido.</p> : null;
}
