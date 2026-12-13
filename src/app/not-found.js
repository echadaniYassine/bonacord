import { Suspense } from "react";
import { HomeLink, StatusPage } from "@/components/status-page";
import { getT } from "@/i18n/server";

// 404 for a URL that matches no page, and for notFound() in a page (the request
// pages call it for a number that does not exist or that the user may not see:
// the same answer in both cases, so a page never reveals what exists).

export async function generateMetadata() {
  const { t } = await getT();
  return { title: `${t("errors.notFoundTitle")} · Bonacord` };
}

export default function NotFound() {
  return (
    <Suspense fallback={null}>
      <NotFoundContent />
    </Suspense>
  );
}

async function NotFoundContent() {
  const { t } = await getT();
  return (
    <StatusPage icon="search" title={t("errors.notFoundTitle")} text={t("errors.notFoundText")}>
      <HomeLink label={t("errors.backHome")} />
    </StatusPage>
  );
}
