import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/server/db/client";
import { env } from "@/lib/env";
import { createDefaultPreferences } from "@/server/services/preference.service";

/**
 * On Vercel the site's own addresses are known (production domain, this deployment, this branch), so they are trusted and used as the base
 * URL automatically — forgetting BETTER_AUTH_URL there no longer turns every sign-in into «Invalid origin» (403).
 */
const vercelHosts = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter((h): h is string => Boolean(h)).map((h) => `https://${h}`);
const baseURL = process.env.BETTER_AUTH_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : env.BETTER_AUTH_URL);

/**
 * Better Auth — email/password only (OAuth can be added later as a plugin).
 * Sessions are stored in the `session` table (revocable), cookie is httpOnly.
 */
export const auth = betterAuth({
  appName: "Oplex",
  baseURL,
  trustedOrigins: [...(env.TRUSTED_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean) ?? []), ...vercelHosts],
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true, // sign-up logs the user in immediately
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // refresh expiry at most once a day
  },

  // Brute-force protection on the auth endpoints (in-memory; move to DB/Redis when multi-instance).
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
    },
  },

  databaseHooks: {
    user: {
      create: {
        // Every user gets a preferences row the moment they exist.
        after: async (user) => {
          await createDefaultPreferences(user.id);
        },
      },
    },
  },

  plugins: [nextCookies()], // must stay last: lets server actions set auth cookies
});

export type AuthSession = typeof auth.$Infer.Session;
