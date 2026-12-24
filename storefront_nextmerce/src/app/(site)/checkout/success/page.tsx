import CheckoutSuccessExperience from "@/components/Checkout/CheckoutSuccessExperience";
import PurchaseTracker from "@/components/Checkout/PurchaseTracker";
import { getPaymentStatus, resolveStorefront } from "@/lib/storefront-api";
import { buildStorefrontPageMetadata } from "@/lib/seo";
import { verifiedCheckoutFromStatus, verifiedPurchaseFromStatus } from "@/lib/verified-purchase";
import type { VerifiedPurchase } from "@/lib/verified-purchase";

export async function generateMetadata() {
  return buildStorefrontPageMetadata({
    title: "Estado de la compra",
    description: "Consulta el estado verificado de tu pedido.",
    path: "/checkout/success",
    index: false,
  });
}

const CheckoutSuccessPage = async ({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    order_id?: string;
    storefront_id?: string;
    resume_quote?: string;
    payment_provider?: string;
    quote_resume_token?: string;
  }>;
}) => {
  const params = await searchParams;
  let verifiedCheckout: VerifiedPurchase | null = null;
  let verifiedPurchase: VerifiedPurchase | null = null;

  if (params.id && (params.payment_provider || "").toLowerCase() === "wompi") {
    try {
      const storefront = await resolveStorefront();
      const status = await getPaymentStatus(storefront.id, {
        provider: "wompi",
        transaction_id: params.id,
      });
      verifiedCheckout = verifiedCheckoutFromStatus(status);
      verifiedPurchase = verifiedPurchaseFromStatus(status);
    } catch {
      // A provider return URL is only a hint. The client may still verify the
      // order with its scoped receipt token kept in sessionStorage.
    }
  }

  const quoteResume = params.resume_quote === "1" && params.order_id && params.storefront_id
    && params.payment_provider
    ? {
        orderId: params.order_id,
        storefrontId: params.storefront_id,
        provider: params.payment_provider,
        token: params.quote_resume_token,
      }
    : undefined;

  return (
    <main>
      <PurchaseTracker
        orderId={verifiedCheckout?.orderId || params.order_id}
        paymentStatus={verifiedPurchase?.status}
        total={verifiedPurchase?.total}
        currency={verifiedPurchase?.currency}
        providerVerified={!!verifiedPurchase}
      />
      <CheckoutSuccessExperience
        orderId={verifiedCheckout?.orderId || params.order_id}
        verified={verifiedCheckout}
        quoteResume={quoteResume}
      />
    </main>
  );
};

export default CheckoutSuccessPage;
