/** The pages inside draw their own shell (header, scene, form) — see AuthShell. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return <>{children}</>;
}
