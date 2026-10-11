/**
 * CSRF guard for the JSON API: a page on another site must not be able to make a signed-in browser POST to us. Browsers always send
 * `Origin` on a cross-site POST, so a state-changing request whose Origin isn't us (or an address we trust) is refused.
 * No `Origin` at all is a script / curl / same-site navigation → allowed, unless the browser itself says it is cross-site.
 */
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Called by other machines, or handled by their own origin check. */
const EXEMPT = ["/api/cron/", "/api/auth/"];

export function crossSiteRequest(req: { method: string; pathname: string; headers: Headers; trusted?: string[] }): boolean {
  if (!UNSAFE.has(req.method.toUpperCase())) return false;
  if (EXEMPT.some((p) => req.pathname.startsWith(p))) return false;
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "cross-site";
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return true; // «null» (sandboxed iframe, file://) or garbage
  }
  const mine = [req.headers.get("x-forwarded-host"), req.headers.get("host")].filter(Boolean).map((h) => h!.split(",")[0].trim().toLowerCase());
  const trusted = (req.trusted ?? []).flatMap((o) => {
    try {
      return [new URL(o).host.toLowerCase()];
    } catch {
      return [];
    }
  });
  return ![...mine, ...trusted].includes(host.toLowerCase());
}
