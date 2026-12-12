import { Suspense } from "react";
import { PageFallback } from "@/components/app-shell/top-bar";
import { RequestFormPage } from "../../form-page";

// /requests/DA-2026-0063/edit: the same form, filled with a draft or a returned request.
// params and searchParams are Promises in this Next.js version: they are awaited
// inside the Suspense boundary.
export default function EditRequestPage({ params, searchParams }) {
  return (
    <Suspense fallback={<PageFallback />}>
      <EditRequest params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditRequest({ params, searchParams }) {
  const [{ number }, query] = await Promise.all([params, searchParams]);
  return <RequestFormPage number={decodeURIComponent(number)} saved={query.saved === "1"} />;
}