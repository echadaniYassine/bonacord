import { renderToBuffer } from "@react-pdf/renderer";
import { DICTIONARIES } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { requireUser } from "@/server/auth/current-user";
import { PurchaseOrderPdf } from "@/server/po/purchase-order-pdf";
import { getRequestDetail } from "@/server/requests/queries";

// GET /requests/DA-2026-0054/po -> the purchase order as a PDF.
// Route Handler: it answers with a file instead of a page. The same rule as the
// request page decides who may download it (getRequestDetail returns null when
// the user may not see the request), and a missing PO is the same 404.
export async function GET(_request, { params }) {
  const user = await requireUser();
  const { number } = await params;
  const request = await getRequestDetail(user, decodeURIComponent(number));
  if (!request?.poNumber) return new Response("Not found", { status: 404 });

  const locale = await getLocale();
  const pdf = await renderToBuffer(
    <PurchaseOrderPdf
      request={request}
      labels={DICTIONARIES[locale].purchaseOrder}
      stepNames={DICTIONARIES[locale].requestDetail.steps}
      locale={locale}
    />,
  );

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // inline: opens in the browser's PDF viewer; the name is used when saving.
      "Content-Disposition": `inline; filename="${request.poNumber}.pdf"`,
      // Private document: never stored by a shared cache.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}