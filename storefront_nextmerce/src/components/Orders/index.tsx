"use client";

import React, { useEffect, useState } from "react";

import SingleOrder from "./SingleOrder";
import { useStorefrontAuth } from "@/lib/storefront-auth";
import {
  getStorefrontAccountOrders,
  resolveStorefront,
  StorefrontApiError,
} from "@/lib/storefront-api";
import { formatMoney } from "@/lib/money";
import { paymentStatusLabel } from "@/lib/order-status";
import { getStorefrontAccountOrderDetail } from "@/lib/storefront-api";

type OrderRow = {
  id: string;
  orderId: string;
  createdAt: string;
  status: string;
  paymentStatus?: string | null;
  deliveredAt?: string | null;
  total: string;
  title: string;
  shippingAddress: string;
};

const Orders = () => {
  const { session } = useStorefrontAuth();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadOrders() {
      if (!session?.token) {
        if (active) {
          setOrders([]);
          setLoading(false);
        }
        return;
      }

      try {
        const storefront = await resolveStorefront();
        const rows = await getStorefrontAccountOrders(storefront.id, session.token);

        if (!active) {
          return;
        }

        setOrders(
          rows.map((order) => ({
            orderId: order.order_code,
            id: order.order_id,
            createdAt: new Date(order.created_at).toLocaleDateString("es-CO", {
              year: "numeric",
              month: "short",
              day: "numeric",
            }),
            status: order.status,
            paymentStatus: paymentStatusLabel(order.payment_status),
            deliveredAt: order.delivered_at ? new Date(order.delivered_at).toLocaleDateString("es-CO", { year: "numeric", month: "short", day: "numeric" }) : null,
            total: formatMoney(order.total, order.currency, false),
            title: order.title,
            shippingAddress: [
              order.shipping_line1,
              order.shipping_city,
              order.shipping_state,
              order.shipping_postal_code,
              order.shipping_country,
            ].filter(Boolean).join(", "),
          })),
        );
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof StorefrontApiError) {
          setError(err.message);
        } else {
          setError("No pudimos cargar tus pedidos.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadOrders();

    return () => {
      active = false;
    };
  }, [session?.token]);

  if (loading) {
    return <p className="py-9.5 px-4 sm:px-7.5 xl:px-10">Cargando pedidos...</p>;
  }

  if (error) {
    return <p className="py-9.5 px-4 sm:px-7.5 xl:px-10 text-red">{error}</p>;
  }

  return (
      <div className="w-full min-w-0 overflow-x-auto">
      <div className="w-full xl:min-w-[770px]">
        {orders.length > 0 && (
          <div className="items-center justify-between py-4.5 px-7.5 hidden xl:flex ">
            <div className="min-w-[111px]">
              <p className="text-custom-sm text-dark">Pedido</p>
            </div>
            <div className="min-w-[175px]">
              <p className="text-custom-sm text-dark">Fecha</p>
            </div>
            <div className="min-w-[128px]">
              <p className="text-custom-sm text-dark">Estado</p>
            </div>
            <div className="min-w-[213px]">
              <p className="text-custom-sm text-dark">Referencia</p>
            </div>
            <div className="min-w-[113px]">
              <p className="text-custom-sm text-dark">Total</p>
            </div>
            <div className="min-w-[113px]">
              <p className="text-custom-sm text-dark">Accion</p>
            </div>
          </div>
        )}
        {orders.length > 0 ? (
          orders.map((orderItem) => (
            <SingleOrder key={orderItem.orderId} orderItem={orderItem} smallView={false} onLoadDetail={(id: string) => resolveStorefront().then((store) => getStorefrontAccountOrderDetail(store.id, id, session!.token))} />
          ))
        ) : (
          <p className="py-9.5 px-4 sm:px-7.5 xl:px-10">
            Aun no tienes pedidos registrados.
          </p>
        )}
      </div>

      {orders.map((orderItem) => (
        <SingleOrder key={`${orderItem.orderId}-mobile`} orderItem={orderItem} smallView={true} onLoadDetail={(id: string) => resolveStorefront().then((store) => getStorefrontAccountOrderDetail(store.id, id, session!.token))} />
      ))}
    </div>
  );
};

export default Orders;
