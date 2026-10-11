import { BottomNav, Sidebar } from "@/components/shell/app-nav";
import { Announcement } from "@/components/shell/announcement";
import { AppHeader } from "@/components/shell/app-header";
import { PageGate } from "@/components/shell/page-gate";
import { PageLeave } from "@/components/shell/page-transition";
import { NotificationPoller } from "@/components/notifications/poller";
import { ServiceWorkerRegister } from "@/components/pwa/sw-register";
import { LocationSync } from "@/components/companion/location-sync";
import { MotionTracker } from "@/components/companion/motion-tracker";

/**
 * Authenticated app shell. Deliberately reads NO session here: the shell is
 * static and renders instantly; each page checks the user inside <Suspense>.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="nova-window">
      <Sidebar />
      <div className="nova-pane pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <Announcement />
        <AppHeader />
        <PageGate>{children}</PageGate>
      </div>
      <PageLeave />
      <BottomNav />
      <NotificationPoller />
      <ServiceWorkerRegister />
      <LocationSync />
      <MotionTracker />
    </div>
  );
}
