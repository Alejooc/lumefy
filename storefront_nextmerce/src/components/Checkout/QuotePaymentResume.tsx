"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createPaymentIntent } from "@/lib/storefront-api";
import { PaymentIntentResponse } from "@/types/storefront";

type Props = {
  orderId: string;
  storefrontId: string;
  token: string;
  provider: string;
  orderCode: string;
  total: string;
  currency: string;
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
  const [loading, setLoading] = useState(true);
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState("");
  const started = useRef(false);

  const resumePayment = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (typeof window !== "undefined") {
        const current = new URL(window.location.href);
        current.searchParams.delete("quote_resume_token");
        window.history.replaceState({}, "", `${current.pathname}${current.search}${current.hash}`);
      }
      const returnParams = new URLSearchParams({
        order_code: props.orderCode,
        status: "QUOTE",
        total: props.total,
        currency: props.currency,
        payment_provider: props.provider,
        payment_status: "pending",
      });
      const intent = await createPaymentIntent(props.storefrontId, {
        provider: props.provider,
        amount: Number(props.total),
        currency: props.currency,
        order_id: props.orderId,
        quote_resume_token: props.token,
        return_url: `${window.location.origin}/checkout/success?${returnParams.toString()}`,
      });
      if (intent.flow !== "manual" && redirectToPayment(intent)) return;
      setInstructions(intent.checkout_url
        ? `Tu enlace de pago está listo: ${intent.checkout_url}`
        : intent.instructions || "El pedido está listo para continuar. Contacta a la tienda si necesitas ayuda.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos preparar el pago.");
    } finally {
      setLoading(false);
    }
  }, [props]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void resumePayment();
  }, [resumePayment]);

  if (loading) {
    return <p role="status" className="mx-auto mb-5 max-w-[560px] text-center">Preparando el pago con el nuevo total…</p>;
  }
  if (error) {
    return (
      <div className="mx-auto mb-5 max-w-[560px] rounded-lg border border-red-200 bg-red-50 p-4 text-center" role="alert">
        <p className="mb-3">{error}</p>
        <button type="button" className="rounded-md bg-blue px-4 py-2 text-white" onClick={() => void resumePayment()}>
          Intentar de nuevo
        </button>
      </div>
    );
  }
  return <p className="mx-auto mb-5 max-w-[560px] rounded-lg border border-gray-3 bg-gray-1 p-4 text-center">{instructions}</p>;
}
