import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { crossSiteRequest } from "@/server/security/origin";

/**
 * Optimistic routing only (cookie presence, no DB hit).
 * Real authorization happens in requireUser() on the server for every request.
 *
 * «/» is the guest chat for visitors (and sends signed-in people to their chat). Only the account areas need a session; any other
 * address falls through to the 404 page instead of a sign-in screen.
 *
 * API calls pass through here too, for one check only: a POST/PUT/PATCH/DELETE that comes from another website is refused (see origin.ts).
 */
const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password"];
const ACCOUNT_AREAS = ["/chat", "/tasks", "/calendar", "/goals", "/expenses", "/memory", "/usage", "/support", "/settings", "/dashboard", "/admin"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const trusted = [process.env.BETTER_AUTH_URL, ...(process.env.TRUSTED_ORIGINS ?? "").split(",")].map((o) => o?.trim() ?? "").filter(Boolean);
    return crossSiteRequest({ method: request.method, pathname, headers: request.headers, trusted })
      ? NextResponse.json({ error: "BAD_ORIGIN" }, { status: 403 })
      : NextResponse.next();
  }

  const hasSession = Boolean(getSessionCookie(request));
  const isAuthPage = AUTH_PAGES.includes(pathname);
  const isAccountArea = ACCOUNT_AREAS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // A visitor who opens /chat (a link, a bookmark) gets the guest chat — a few free messages, then the invitation to sign up — not a wall.
  if (!hasSession && pathname === "/chat") return NextResponse.rewrite(new URL("/", request.url));
  if (!hasSession && isAccountArea) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  // A leftover cookie of a session that no longer exists sends people to /sign-in?expired=1: let them see it (it clears the cookie) instead of bouncing back.
  if (hasSession && (isAuthPage || pathname === "/") && !request.nextUrl.searchParams.has("expired")) {
    return NextResponse.redirect(new URL("/chat", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Pages and API calls; not Next internals or static files (anything with a file extension).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"], // a plain string: Next reads this field without running the file
};
