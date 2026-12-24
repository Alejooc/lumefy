"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDispatch } from "react-redux";

import { getPublicProductBySlug } from "@/lib/storefront-api";
import { toTemplateProduct } from "@/lib/product-view-model";
import { mergeRecoveredItems } from "@/redux/features/cart-slice";
import type { CartItem } from "@/redux/features/cart-slice";

type RecoveryItem = { slug: string; variant_id?: string | null; quantity: number };

function cartIdForVariant(productId: number, variantId?: string): number {
  if (!variantId) return productId;
  let hash = 2166136261;
  for (const character of `${productId}:${variantId}`) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return Math.abs(hash | 0) || productId;
}

export default function RecoverRejectedOrder({
  storefrontId,
  items,
  incomplete,
}: {
  storefrontId: string;
  items: RecoveryItem[];
  incomplete: boolean;
}) {
  const dispatch = useDispatch();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const recover = async () => {
    setBusy(true);
    setError("");
    try {
      if (incomplete || !items.length) throw new Error("Algunos productos ya no están publicados. Revisa el catálogo para armar de nuevo tu carrito.");
      const recovered: CartItem[] = [];
      for (const item of items) {
        const product = toTemplateProduct(await getPublicProductBySlug(storefrontId, item.slug));
        const variant = item.variant_id ? product.variants?.find((candidate) => candidate.id === item.variant_id) : undefined;
        if ((item.variant_id && !variant) || !Number.isFinite(item.quantity) || item.quantity < 1) {
          throw new Error("Una de las variantes ya no está disponible. Revisa el catálogo antes de volver a comprar.");
        }
        const inStock = variant?.inStock ?? product.inStock;
        const stockQuantity = variant?.stockQuantity ?? product.stockQuantity;
        if (!inStock || (stockQuantity !== undefined && stockQuantity < item.quantity)) {
          throw new Error("La disponibilidad cambió y no alcanza para restaurar todas las unidades. Revisa el catálogo.");
        }
        const currentPrice = variant?.price ?? product.discountedPrice;
        recovered.push({
          ...product,
          id: cartIdForVariant(product.id, variant?.id),
          variantId: variant?.id,
          variantName: variant?.name,
          title: variant ? `${product.title} · ${variant.name}` : product.title,
          price: currentPrice,
          discountedPrice: currentPrice,
          quantity: item.quantity,
          inStock,
          stockQuantity,
        });
      }
      dispatch(mergeRecoveredItems(recovered));
      router.push("/cart");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos reconstruir el carrito. Contacta a la tienda.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-6 max-w-[620px] border-t border-gray-3 pt-5 text-left">
      <h3 className="mb-2 font-semibold text-dark">¿Quieres revisar estos productos en tu carrito?</h3>
      <p className="mb-4 text-sm leading-6 text-body">Se volverá a consultar el catálogo y el precio actual. No se creará otro pedido ni se realizará un pago hasta que confirmes el checkout.</p>
      {error ? <p className="mb-3 text-sm text-red" role="alert">{error}</p> : null}
      <button type="button" onClick={() => void recover()} disabled={busy} className="min-h-11 w-full rounded-md bg-blue px-5 py-3 font-medium text-white hover:bg-blue-dark disabled:cursor-wait disabled:opacity-60 sm:w-auto">
        {busy ? "Revisando catálogo…" : "Revisar productos en el carrito"}
      </button>
    </div>
  );
}
