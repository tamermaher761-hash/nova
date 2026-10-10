import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic routing only (cookie presence, no DB hit).
 * Real authorization happens in requireUser() on the server for every request.
 *
 * «/» is the guest chat for visitors (and sends signed-in people to their chat). Only the account areas need a session; any other
 * address falls through to the 404 page instead of a sign-in screen.
 */
const AUTH_PAGES = ["/sign-in", "/sign-up"];
const ACCOUNT_AREAS = ["/chat", "/tasks", "/calendar", "/goals", "/memory", "/usage", "/settings", "/dashboard", "/admin"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = Boolean(getSessionCookie(request));
  const isAuthPage = AUTH_PAGES.includes(pathname);
  const isAccountArea = ACCOUNT_AREAS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!hasSession && isAccountArea) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  if (hasSession && (isAuthPage || pathname === "/")) {
    return NextResponse.redirect(new URL("/chat", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except API routes, Next internals and static files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\.[\w]+$).*)"],
};
