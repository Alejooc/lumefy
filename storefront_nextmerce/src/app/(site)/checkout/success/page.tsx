import MailSuccess from "@/components/MailSuccess";
import { getPaymentStatus, resolveStorefront } from "@/lib/storefront-api";
import { buildStorefrontPageMetadata } from "@/lib/seo";
import { verifiedPurchaseFromStatus, type VerifiedPurchase } from "@/lib/verified-purchase";
import PurchaseTracker from "@/components/Checkout/PurchaseTracker";
import QuotePaymentResume from "@/components/Checkout/QuotePaymentResume";

export async function generateMetadata() {
  return buildStorefrontPageMetadata({
    title: "Compra confirmada",
    description: "Revisa el estado final de tu pedido.",
    path: "/checkout/success",
    index: false,
  });
}

const CheckoutSuccessPage = async ({
  searchParams,
}: {
  searchParams: Promise<{
    order_code?: string;
    status?: string;
    total?: string;
    currency?: string;
    payment_provider?: string;
    payment_status?: string;
    payment_message?: string;
    id?: string;
    order_id?: string;
    storefront_id?: string;
    quote_resume_token?: string;
  }>;
}) => {
  const params = await searchParams;
  let paymentStatus = params.payment_status;
  let paymentMessage = params.payment_message;
  let orderCode = params.order_code;
  let verifiedPurchase: VerifiedPurchase | null = null;

  if (params.id && (params.payment_provider || "").toLowerCase() === "wompi") {
    try {
      const storefront = await resolveStorefront();
      const status = await getPaymentStatus(storefront.id, {
        provider: "wompi",
        transaction_id: params.id,
      });
      paymentStatus = status.status || paymentStatus;
      paymentMessage = status.status_message || paymentMessage;
      orderCode = status.order_code || orderCode;
      // Query parameters are display hints and cannot confirm a purchase.
      verifiedPurchase = verifiedPurchaseFromStatus(status);
    } catch {
      paymentMessage = paymentMessage || "No pudimos verificar el estado del pago automaticamente.";
    }
  }

  return (
    <main>
      <PurchaseTracker
        orderId={verifiedPurchase?.orderId || params.order_id}
        paymentStatus={verifiedPurchase?.status}
        total={verifiedPurchase?.total}
        currency={verifiedPurchase?.currency}
        providerVerified={!!verifiedPurchase}
      />
      {params.order_id && params.storefront_id && params.quote_resume_token && params.payment_provider ? (
        <QuotePaymentResume
          orderId={params.order_id}
          storefrontId={params.storefront_id}
          token={params.quote_resume_token}
          provider={params.payment_provider}
          orderCode={orderCode || params.order_id.slice(0, 8).toUpperCase()}
          total={params.total || "0"}
          currency={params.currency || "USD"}
        />
      ) : null}
      <MailSuccess
        orderCode={orderCode}
        status={params.status}
        total={params.total}
        currency={params.currency}
        paymentProvider={params.payment_provider}
        paymentStatus={paymentStatus}
        paymentMessage={paymentMessage}
      />
    </main>
  );
};

export default CheckoutSuccessPage;
