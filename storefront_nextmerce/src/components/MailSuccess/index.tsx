import Link from "next/link";
import type { ReactNode } from "react";

import Breadcrumb from "../Common/Breadcrumb";
import { formatMoney } from "@/lib/money";
import type { VerifiedPurchase } from "@/lib/verified-purchase";

type Props = {
  checking?: boolean;
  verified?: VerifiedPurchase | null;
  paymentInstructions?: string | null;
  onRefresh?: () => void;
  recoveryAction?: ReactNode;
};

function statusCopy(status?: string) {
  switch ((status || "").toLowerCase()) {
    case "approved":
    case "paid":
    case "succeeded":
    case "success":
      return {
        eyebrow: "Pago confirmado",
        heading: "Tu pago fue aprobado",
        description: "La tienda recibió la confirmación del pago. Puedes consultar el pedido y su avance.",
        tone: "text-green",
      };
    case "approved_partial":
      return {
        eyebrow: "Pago parcial registrado",
        heading: "El pago todavía no está completo",
        description: "La tienda debe confirmar el saldo pendiente. Consulta el pedido antes de iniciar otro pago.",
        tone: "text-amber-700",
      };
    case "approved_stock_unavailable":
      return {
        eyebrow: "Pago en revisión",
        heading: "La tienda debe revisar tu pedido",
        description: "El proveedor confirmó el pago, pero la tienda no pudo reservar todas las existencias. Contacta a la tienda antes de volver a pagar.",
        tone: "text-amber-700",
      };
    case "shipping_quote_required":
      return {
        eyebrow: "Envío por cotizar",
        heading: "La tienda debe calcular el envío",
        description: "El costo de envío y el total final todavía no están confirmados. No necesitas pagar hasta recibir la cotización.",
        tone: "text-blue",
      };
    case "quoted":
      return {
        eyebrow: "Envío cotizado",
        heading: "El total ya está actualizado",
        description: "Revisa las instrucciones de pago y consulta el pedido si necesitas ayuda.",
        tone: "text-blue",
      };
    case "declined":
    case "rejected":
    case "cancelled":
    case "canceled":
    case "expired":
    case "error":
    case "voided":
      return {
        eyebrow: "Pago no completado",
        heading: "No se confirmó el pago",
        description: "No vuelvas a pagar desde un enlace anterior. Consulta el pedido o contacta a la tienda para revisar las opciones disponibles.",
        tone: "text-red",
      };
    case "pending":
    case "processing":
    case "in_review":
      return {
        eyebrow: "Pago pendiente",
        heading: "Tu pedido fue recibido",
        description: "El pago aún no está confirmado. La tienda actualizará el estado cuando reciba una respuesta del proveedor.",
        tone: "text-blue",
      };
    default:
      return {
        eyebrow: "Estado pendiente de revisión",
        heading: "Consulta el estado con la tienda",
        description: "No tenemos una confirmación suficiente para indicar que el pago se completó.",
        tone: "text-amber-700",
      };
  }
}

const MailSuccess = ({ checking = false, verified, paymentInstructions, onRefresh, recoveryAction }: Props) => {
  const copy = checking
    ? {
        eyebrow: "Comprobando el pago",
        heading: "Estamos verificando tu pedido",
        description: "El resultado puede tardar unos momentos. Esta pantalla se actualizará cuando tengamos una respuesta segura.",
        tone: "text-blue",
      }
    : verified
      ? statusCopy(verified.status)
      : {
          eyebrow: "Sin confirmación",
          heading: "No pudimos verificar el pedido",
          description: "Los datos de retorno no confirman una compra. Consulta tus pedidos o contacta a la tienda para recibir ayuda.",
          tone: "text-amber-700",
        };
  const orderCode = verified?.orderId.slice(0, 8).toUpperCase();
  const quoteNeedsShipping = verified?.status === "shipping_quote_required";
  const showTotal = !!verified && !quoteNeedsShipping && Number.isFinite(Number(verified.total));
  const showInstructions = !!verified && ["pending", "quoted"].includes(verified.status)
    && !!paymentInstructions?.trim();

  return (
    <>
      <Breadcrumb title="Estado de la compra" pages={["Estado de la compra"]} />
      <section className="overflow-hidden bg-gray-2 py-12 sm:py-16 lg:py-20">
        <div className="mx-auto w-full max-w-[1170px] px-4 sm:px-8 xl:px-0">
          <div className="rounded-xl bg-white px-4 py-8 shadow-1 sm:px-8 sm:py-12 lg:px-12 lg:py-16">
            <div className="mx-auto max-w-[620px] text-center">
              <p className={`mb-3 text-sm font-semibold uppercase tracking-wide ${copy.tone}`} role={checking ? "status" : undefined}>
                {copy.eyebrow}
              </p>
              <h2 className="mb-3 text-2xl font-bold text-dark sm:text-3xl lg:text-4xl">{copy.heading}</h2>
              <p className="mx-auto mb-6 max-w-[520px] text-base leading-7 text-body">{copy.description}</p>

              {verified ? (
                <dl className="mb-6 rounded-xl border border-gray-3 bg-gray-1 p-4 text-left sm:p-5">
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-gray-3 py-2">
                    <dt className="font-medium text-dark">Pedido</dt><dd className="break-all text-body">{orderCode}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-gray-3 py-2">
                    <dt className="font-medium text-dark">Estado del pago</dt><dd className="text-body">{copy.eyebrow}</dd>
                  </div>
                  {showTotal ? (
                    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                      <dt className="font-medium text-dark">Total del pedido</dt>
                      <dd className="font-semibold text-dark">{formatMoney(Number(verified.total), verified.currency, false)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}

              {showInstructions ? (
                <div className="mb-6 rounded-xl border border-blue/20 bg-blue/5 p-4 text-left sm:p-5">
                  <h3 className="mb-2 font-semibold text-dark">Instrucciones de pago</h3>
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-body">{paymentInstructions}</p>
                </div>
              ) : null}

              <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                {onRefresh ? (
                  <button type="button" onClick={onRefresh} className="inline-flex min-h-11 items-center justify-center rounded-md bg-blue px-6 py-3 font-medium text-white duration-200 hover:bg-blue-dark">
                    Consultar de nuevo
                  </button>
                ) : null}
                {verified ? (
                  <Link href="/account" className="inline-flex min-h-11 items-center justify-center rounded-md bg-blue px-6 py-3 font-medium text-white duration-200 hover:bg-blue-dark">
                    Ver mis pedidos
                  </Link>
                ) : null}
                <Link href="/contact" className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-3 px-6 py-3 font-medium text-dark duration-200 hover:border-blue hover:text-blue">
                  Contactar a la tienda
                </Link>
                <Link href="/" className="inline-flex min-h-11 items-center justify-center rounded-md px-6 py-3 font-medium text-dark duration-200 hover:text-blue">
                  Volver a la tienda
                </Link>
              </div>
              {recoveryAction}
            </div>
          </div>
        </div>
      </section>
    </>
  );
};

export default MailSuccess;
