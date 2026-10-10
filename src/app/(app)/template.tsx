import { PageEntered } from "@/components/shell/page-transition";

/** Re-mounts on every navigation → each page fades/slides in softly (the one before it faded out, see PageLeave). */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return (
    <div className="nova-page flex min-w-0 flex-1 flex-col">
      <PageEntered />
      {children}
    </div>
  );
}
