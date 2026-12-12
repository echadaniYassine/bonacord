import { Suspense } from "react";
import { PageFallback } from "@/components/app-shell/top-bar";
import { RequestFormPage } from "../form-page";

// /requests/new: an empty request form.
export default function NewRequestPage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <RequestFormPage />
    </Suspense>
  );
}