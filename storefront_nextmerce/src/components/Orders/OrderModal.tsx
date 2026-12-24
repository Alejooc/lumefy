"use client";

import { useEffect, useRef, useState } from "react";
import OrderDetails from "./OrderDetails";
import { paymentStatusLabel } from "@/lib/order-status";

const OrderModal = ({ showDetails, toggleModal, order, onClose, loadDetail }: any) => {
  const closeButton = useRef<HTMLButtonElement>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  useEffect(() => {
    if (!showDetails) return;
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        toggleModal(false);
        onClose?.();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, showDetails, toggleModal]);
  useEffect(() => {
    if (!showDetails) return;
    let active = true;
    setLoadingDetail(true);
    setDetailError(null);
    loadDetail().then((value: any) => { if (active) setDetail(value); })
      .catch(() => { if (active) setDetailError("No pudimos cargar el detalle del pedido. Inténtalo de nuevo."); })
      .finally(() => { if (active) setLoadingDetail(false); });
    return () => { active = false; };
  }, [loadDetail, showDetails]);
  if (!showDetails) {
    return null;
  }

  const detailOrder = detail ? {
    ...detail,
    orderId: detail.order_code,
    createdAt: new Date(detail.created_at).toLocaleDateString("es-CO", { year: "numeric", month: "short", day: "numeric" }),
    paymentStatus: paymentStatusLabel(detail.payment_status),
    deliveredAt: detail.delivered_at ? new Date(detail.delivered_at).toLocaleDateString("es-CO", { year: "numeric", month: "short", day: "numeric" }) : null,
    shippingAddress: [detail.shipping_line1, detail.shipping_city, detail.shipping_state, detail.shipping_postal_code, detail.shipping_country].filter(Boolean).join(", "),
  } : order;

  return (
    <>
      <div
        className="backdrop-filter-sm visible fixed inset-0 z-[99999] flex min-h-screen w-full justify-center items-center bg-[#000]/40 px-4 py-8 sm:px-8"
        onMouseDown={(event) => { if (event.target === event.currentTarget) { toggleModal(false); onClose?.(); } }}
      >
        <div role="dialog" aria-modal="true" aria-labelledby="order-details-title" className="shadow-7 relative w-full max-w-[600px] max-h-[calc(100vh-4rem)] overflow-y-auto scale-100 transform rounded-[15px] bg-white transition-all">
          <button
            ref={closeButton}
            type="button"
            aria-label="Cerrar detalle del pedido"
            onClick={() => { toggleModal(false); onClose?.(); }}
            className="text-body absolute right-3 top-3 z-[9999] flex h-10 w-10 items-center justify-center rounded-full border border-gray-3 bg-white hover:text-dark"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 25 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M12.9983 10.586L17.9483 5.63603L19.3623 7.05003L14.4123 12L19.3623 16.95L17.9483 18.364L12.9983 13.414L8.04828 18.364L6.63428 16.95L11.5843 12L6.63428 7.05003L8.04828 5.63603L12.9983 10.586Z"
                fill="currentColor"
              ></path>
            </svg>
          </button>

          {loadingDetail ? <p className="px-5 py-16 text-center text-body" role="status">Cargando detalle del pedido…</p> : null}
          {detailError ? <div className="px-5 py-12 text-center"><p role="alert" className="text-red">{detailError}</p><button type="button" className="mt-4 rounded-lg bg-blue px-4 py-2 text-white" onClick={() => { setDetailError(null); setLoadingDetail(true); loadDetail().then(setDetail).catch(() => setDetailError("No pudimos cargar el detalle del pedido. Inténtalo de nuevo.")).finally(() => setLoadingDetail(false)); }}>Reintentar</button></div> : null}
          {!loadingDetail && !detailError ? <OrderDetails orderItem={detailOrder} /> : null}
        </div>
      </div>
    </>
  );
};

export default OrderModal;
