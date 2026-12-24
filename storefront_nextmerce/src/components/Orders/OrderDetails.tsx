"use client";

import React, { useState } from "react";
import { orderStatusLabel } from "@/lib/order-status";
import { formatMoney } from "@/lib/money";

const OrderDetails = ({ orderItem }: { orderItem: {
  orderId: string;
  createdAt: string;
  status: string;
  paymentStatus?: string | null;
  deliveredAt?: string | null;
  total: string | number;
  title: string;
  shippingAddress?: string;
  currency?: string;
  subtotal?: number;
  shipping_amount?: number;
  tax?: number;
  discount?: number;
  lines?: Array<{ product_name: string; variant_name?: string | null; sku?: string | null; quantity: number; unit_price: number; discount: number; total: number }>;
  packages?: Array<{ carrier?: string | null; service_level?: string | null; tracking_number?: string | null }>;
} }) => {
  const [copiedPackage, setCopiedPackage] = useState<number | null>(null);
  const totalLabel = typeof orderItem.total === "number" ? formatMoney(orderItem.total, orderItem.currency || "USD", false) : orderItem.total;
  return (
    <div className="p-5 sm:p-7.5">
      <h3 id="order-details-title" className="mb-5 text-xl font-medium text-dark">Detalle del pedido</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-dark-4">Pedido</p>
          <p className="mt-1 font-medium text-dark">#{orderItem.orderId.slice(-8)}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-dark-4">Fecha</p>
          <p className="mt-1 text-dark">{orderItem.createdAt}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-dark-4">Estado</p>
          <p className="mt-1 text-dark">{orderStatusLabel(orderItem.status)}</p>
        </div>
        {orderItem.paymentStatus ? <div><p className="text-xs uppercase tracking-wide text-dark-4">Pago</p><p className="mt-1 text-dark">{orderItem.paymentStatus}</p></div> : null}
        {orderItem.status === "delivered" && orderItem.deliveredAt ? <div><p className="text-xs uppercase tracking-wide text-dark-4">Entregado el</p><p className="mt-1 text-dark">{orderItem.deliveredAt}</p></div> : null}
        <div>
          <p className="text-xs uppercase tracking-wide text-dark-4">Total</p>
          <p className="mt-1 font-medium text-dark">{orderItem.total}</p>
        </div>
      </div>
      <div className="mt-5 border-t border-gray-3 pt-5">
        <p className="text-xs uppercase tracking-wide text-dark-4">Productos del pedido</p>
          {orderItem.lines?.length ? <div className="mt-3 divide-y divide-gray-3">
          {orderItem.lines.map((line, index) => <div key={`${line.product_name}-${index}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0"><p className="font-medium text-dark">{line.product_name}</p>{line.variant_name ? <p className="text-sm text-body">{line.variant_name}</p> : null}{line.sku ? <p className="text-xs text-body">SKU: {line.sku}</p> : null}<p className="text-sm text-body">Cantidad {line.quantity} · {formatMoney(line.unit_price, orderItem.currency || "USD", false)} c/u</p></div>
            <p className="font-medium text-dark">{formatMoney(line.total, orderItem.currency || "USD", false)}</p>
          </div>)}
          <dl className="ml-auto grid max-w-sm grid-cols-2 gap-x-6 gap-y-2 pt-4 text-sm"><dt>Subtotal</dt><dd className="text-right">{formatMoney(orderItem.subtotal || 0, orderItem.currency || "USD", false)}</dd>{(orderItem.discount || 0) > 0 ? <><dt>Descuento</dt><dd className="text-right">−{formatMoney(orderItem.discount || 0, orderItem.currency || "USD", false)}</dd></> : null}{(orderItem.shipping_amount || 0) > 0 ? <><dt>Envío</dt><dd className="text-right">{formatMoney(orderItem.shipping_amount || 0, orderItem.currency || "USD", false)}</dd></> : null}{(orderItem.tax || 0) > 0 ? <><dt>Impuestos</dt><dd className="text-right">{formatMoney(orderItem.tax || 0, orderItem.currency || "USD", false)}</dd></> : null}<dt className="border-t border-gray-3 pt-2 font-semibold">Total</dt><dd className="border-t border-gray-3 pt-2 text-right font-semibold">{totalLabel}</dd></dl>
        </div> : <p className="mt-1 text-dark">{orderItem.title}</p>}
      </div>
      {orderItem.packages?.length ? <div className="mt-5 border-t border-gray-3 pt-5"><h4 className="font-medium text-dark">Paquetes y seguimiento</h4><div className="mt-3 space-y-3">{orderItem.packages.map((pack, index) => <div key={`${pack.tracking_number || "package"}-${index}`} className="rounded-lg bg-gray-1 p-3"><p className="font-medium text-dark">Paquete {index + 1}{pack.carrier ? ` · ${pack.carrier}` : ""}</p>{pack.service_level ? <p className="mt-1 text-sm text-body">{pack.service_level}</p> : null}{pack.tracking_number ? <div className="mt-2 flex flex-wrap items-center gap-2"><span className="break-all text-sm text-dark">Guía: {pack.tracking_number}</span>{typeof navigator !== "undefined" && navigator.clipboard ? <button type="button" className="rounded-md border border-gray-3 bg-white px-3 py-1.5 text-sm text-blue" onClick={async () => { try { await navigator.clipboard.writeText(pack.tracking_number!); setCopiedPackage(index); } catch { setCopiedPackage(null); } }}>{copiedPackage === index ? "Copiada" : "Copiar guía"}</button> : null}</div> : <p className="mt-1 text-sm text-body">Aún no se registró un número de guía.</p>}</div>)}</div></div> : null}
      {orderItem.shippingAddress ? (
        <div className="mt-5 border-t border-gray-3 pt-5">
          <p className="text-xs uppercase tracking-wide text-dark-4">Dirección de entrega</p>
          <p className="mt-1 text-dark">{orderItem.shippingAddress}</p>
        </div>
      ) : null}
    </div>
  );
};

export default OrderDetails;
