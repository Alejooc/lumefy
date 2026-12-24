const ORDER_STATUS_LABELS: Record<string, string> = {
  quote: "Cotización",
  draft: "Borrador",
  confirmed: "Pedido confirmado",
  processing: "Pedido en proceso",
  picking: "En preparación",
  packing: "Empacando",
  shipped: "Despachado",
  delivered: "Entregado",
  completed: "Completado",
  cancelled: "Cancelado",
  "on-hold": "En espera",
};

export function orderStatusLabel(status: string): string {
  const key = (status || "").trim().toLowerCase();
  return ORDER_STATUS_LABELS[key] || "Estado actualizado";
}

export function orderStatusTone(status: string): string {
  switch ((status || "").trim().toLowerCase()) {
    case "delivered":
      return "text-green bg-green-light-6";
    case "completed":
    case "confirmed":
      return "text-blue bg-blue-light-5";
    case "cancelled":
    case "on-hold":
      return "text-red bg-red-light-6";
    case "shipped":
    case "packing":
    case "picking":
      return "text-blue bg-blue-light-5";
    default:
      return "text-yellow bg-yellow-light-4";
  }
}

export function paymentStatusLabel(status?: string | null): string | null {
  if (!status) return null;
  const labels: Record<string, string> = {
    pending: "Pago pendiente",
    processing: "Pago en proceso",
    in_review: "Pago en revisión",
    approved: "Pago aprobado",
    paid: "Pago aprobado",
    succeeded: "Pago aprobado",
    success: "Pago aprobado",
    approved_partial: "Pago parcial",
    approved_stock_unavailable: "Pago en revisión",
    shipping_quote_required: "Envío por cotizar",
    quoted: "Envío cotizado",
    declined: "Pago rechazado",
    rejected: "Pago rechazado",
    cancelled: "Pago cancelado",
    canceled: "Pago cancelado",
    expired: "Pago vencido",
  };
  return labels[status.trim().toLowerCase()] || "Pago en revisión";
}
