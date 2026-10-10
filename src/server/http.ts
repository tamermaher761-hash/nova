import "server-only";
import { NextResponse } from "next/server";
import { getUserContext } from "@/server/auth/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext } from "@/server/services/context";

/**
 * Wraps a route handler: authenticates, runs it, and maps domain errors to
 * consistent JSON responses. Unknown errors are logged and returned as 500
 * without internal details.
 */
export function withUser<A extends unknown[]>(
  handler: (ctx: ServiceContext, ...args: A) => Promise<Response>,
) {
  return async (...args: A): Promise<Response> => {
    const ctx = await getUserContext();
    if (!ctx) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
    try {
      return await handler(ctx, ...args);
    } catch (error) {
      if (error instanceof ValidationError)
        return NextResponse.json({ error: "VALIDATION", fieldErrors: error.fieldErrors }, { status: 400 });
      if (error instanceof NotFoundError) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
      if (error instanceof SyntaxError) return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
      console.error("[api] unhandled error", error);
      return NextResponse.json({ error: "INTERNAL" }, { status: 500 });
    }
  };
}
