import { Suspense } from "react";
import { BottomTabs, MobileHeader } from "@/components/app-shell/mobile-header";
import { Sidebar, SidebarFallback } from "@/components/app-shell/sidebar";

// Layout of every signed-in page. "(app)" is a route group: the folder name is
// not part of the URL, so this page tree still serves "/" and "/requests".
// The parts that read the session sit in <Suspense> (Cache Components): the
// frame is sent at once and they stream in.
export default function AppLayout({ children }) {
  return (
    <div className="flex min-h-dvh">
      <Suspense fallback={<SidebarFallback />}>
        <Sidebar />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<div aria-hidden="true" className="h-15 border-b border-line bg-surface lg:hidden" />}>
          <MobileHeader />
        </Suspense>
        <div className="flex flex-1 flex-col pb-20 lg:pb-0">{children}</div>
        <Suspense fallback={null}>
          <BottomTabs />
        </Suspense>
      </div>
    </div>
  );
}