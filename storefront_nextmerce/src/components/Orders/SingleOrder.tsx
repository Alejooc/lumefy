import React, { useCallback, useRef, useState } from "react";
import OrderActions from "./OrderActions";
import OrderModal from "./OrderModal";
import { orderStatusLabel, orderStatusTone } from "@/lib/order-status";

const SingleOrder = ({ orderItem, smallView, onLoadDetail }: any) => {
  const [showDetails, setShowDetails] = useState(false);
  const detailsTrigger = useRef<HTMLButtonElement | null>(null);

  const toggleDetails = (trigger?: HTMLButtonElement) => {
    if (trigger) detailsTrigger.current = trigger;
    setShowDetails(true);
  };

  const toggleModal = (status: boolean) => {
    setShowDetails(status);
  };

  const statusClass = orderStatusTone(orderItem.status);
  const loadOrderDetail = useCallback(() => onLoadDetail(orderItem.id), [onLoadDetail, orderItem.id]);

  return (
    <>
      {!smallView && (
          <div className="items-center justify-between border-t border-gray-3 py-5 px-7.5 hidden xl:flex">
          <div className="min-w-[111px]">
            <p className="text-custom-sm text-red">
              #{orderItem.orderId.slice(-8)}
            </p>
          </div>
          <div className="min-w-[175px]">
            <p className="text-custom-sm text-dark">{orderItem.createdAt}</p>
          </div>

          <div className="min-w-[150px]">
            <p
              className={`inline-block text-custom-sm py-0.5 px-2.5 rounded-[30px] capitalize ${statusClass}`}
            >
              {orderStatusLabel(orderItem.status)}
            </p>
            {orderItem.paymentStatus ? <p className="mt-1 text-xs text-body">{orderItem.paymentStatus}</p> : null}
          </div>

          <div className="min-w-[213px]">
            <p className="text-custom-sm text-dark">{orderItem.title}</p>
          </div>
          {orderItem.paymentStatus ? <div className="min-w-[130px] text-custom-sm text-dark">{orderItem.paymentStatus}</div> : null}

          <div className="min-w-[113px]">
            <p className="text-custom-sm text-dark">{orderItem.total}</p>
          </div>

          <div className="flex gap-5 items-center">
            <OrderActions
              toggleDetails={toggleDetails}
              expanded={showDetails}
            />
          </div>
        </div>
      )}

      {smallView && (
        <div className="block xl:hidden">
          <div className="py-4.5 px-7.5">
            <div className="">
              <p className="text-custom-sm text-dark">
                <span className="font-bold pr-2">Pedido:</span> #
                {orderItem.orderId.slice(-8)}
              </p>
            </div>
            <div className="">
              <p className="text-custom-sm text-dark">
                <span className="font-bold pr-2">Fecha:</span>{" "}
                {orderItem.createdAt}
              </p>
            </div>

            <div className="">
              <p className="text-custom-sm text-dark">
                <span className="font-bold pr-2">Estado:</span>{" "}
                <span
                  className={`inline-block text-custom-sm py-0.5 px-2.5 rounded-[30px] capitalize ${statusClass}`}
                >
                  {orderStatusLabel(orderItem.status)}
                </span>
              </p>
            </div>
            {orderItem.paymentStatus ? <p className="text-custom-sm text-dark"><span className="font-bold pr-2">Pago:</span>{orderItem.paymentStatus}</p> : null}

            <div className="">
              <p className="text-custom-sm text-dark">
                <span className="font-bold pr-2">Referencia:</span> {orderItem.title}
              </p>
            </div>

            <div className="">
              <p className="text-custom-sm text-dark">
                <span className="font-bold pr-2">Total:</span>
                {orderItem.total}
              </p>
            </div>

            <div className="">
              <p className="text-custom-sm text-dark flex items-center">
                <span className="font-bold pr-2">Acciones:</span>{" "}
                <OrderActions
                  toggleDetails={toggleDetails}
                  expanded={showDetails}
                />
              </p>
            </div>
          </div>
        </div>
      )}

      <OrderModal
        showDetails={showDetails}
        toggleModal={toggleModal}
        order={orderItem}
        onClose={() => detailsTrigger.current?.focus()}
        loadDetail={loadOrderDetail}
      />
    </>
  );
};

export default SingleOrder;
