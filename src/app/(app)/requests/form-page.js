import { notFound, redirect } from "next/navigation";
import { TopBar } from "@/components/app-shell/top-bar";
import { DICTIONARIES } from "@/i18n";
import { getT } from "@/i18n/server";
import { canCreateRequest } from "@/server/auth/rbac";
import { getEditableRequest, getRequestFormContext } from "@/server/requests/queries";
import { getShellData } from "@/server/shell";
import { RequestForm } from "./request-form";

// Shared by /requests/new and /requests/[number]/edit (Server Component).
// It loads everything the form needs on the server and hands plain data to the
// Client Component: labels in the user's language, the budget left, the approval path.
export async function RequestFormPage({ number, saved = false }) {
  const [{ user }, { locale, t }] = await Promise.all([getShellData(), getT()]);
  if (!canCreateRequest(user)) redirect("/");

  const [context, initial] = await Promise.all([
    getRequestFormContext(user),
    number ? getEditableRequest(user, number) : null,
  ]);
  // Not yours, not editable any more, or no such number: the same 404,
  // so the page never reveals whether someone else's request exists.
  if (number && !initial) notFound();

  const department = user.departmentName;
  return (
    <>
      <TopBar
        title={initial ? t("requestForm.editTitle", { number: initial.number }) : t("requestForm.newTitle")}
        subtitle={
          initial
            ? t("requestForm.editSubtitle", { department, status: t(`status.${initial.status}`) })
            : t("requestForm.newSubtitle", { department })
        }
      />
      <main className="flex flex-col gap-lg px-lg py-lg lg:px-2xl lg:py-xl">
        {initial?.status === "RETURNED" && initial.returnComment && (
          <p className="flex items-start gap-sm rounded-md bg-warning-soft p-md text-warning">
            {t("requestForm.returnedBanner", { name: initial.returnedBy, comment: initial.returnComment })}
          </p>
        )}
        <RequestForm
          labels={{ ...DICTIONARIES[locale].requestForm, categories: DICTIONARIES[locale].categories }}
          locale={locale}
          department={department}
          initial={initial}
          context={context}
          saved={saved}
        />
      </main>
    </>
  );
}