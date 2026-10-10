import "server-only";
import type { ActorType } from "@/generated/prisma/enums";

/**
 * Who is acting, for whom, and in which timezone. Every service function takes
 * one. Built server-side from the session (UI) or the agent run (AI) — never
 * from client input — so `userId` is always trustworthy.
 */
export type ServiceContext = {
  userId: string;
  timezone: string;
  actor: ActorType;
  /** The language of the person (for the texts the server writes for them). Missing = Arabic. */
  locale?: "ar" | "en";
  now?: Date; // injectable clock for tests
};

export const clock = (ctx: ServiceContext) => ctx.now ?? new Date();
