import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, twoFactor } from "better-auth/plugins";
import { codeEmail, emailEnabled, sendEmail } from "@/server/email/send";
import { db } from "@/server/db/client";
import { env } from "@/lib/env";
import { createDefaultPreferences } from "@/server/services/preference.service";

/**
 * On Vercel the site's own addresses are known (production domain, this deployment, this branch), so they are trusted and used as the base
 * URL automatically — forgetting BETTER_AUTH_URL there no longer turns every sign-in into «Invalid origin» (403).
 */
const vercelHosts = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter((h): h is string => Boolean(h)).map((h) => `https://${h}`);
const baseURL = process.env.BETTER_AUTH_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : env.BETTER_AUTH_URL);

/** Codes are valid for this long. */
export const OTP_MINUTES = 10;
/** Email verification is ON only when email can actually be sent (RESEND_API_KEY): otherwise nobody could ever get their code. */
const verifyEmail = emailEnabled();

/**
 * Better Auth — email + password, with:
 *  • a 6-digit code by email to confirm a new account (and to reset a forgotten password) — the emailOTP plugin;
 *  • an optional authenticator app (TOTP) as a second step at sign-in, with backup codes — the twoFactor plugin;
 *  • changing the password from the settings page (the built-in changePassword endpoint).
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
    autoSignIn: true, // sign-up logs the user in immediately (when verification is off; with it on, entering the code does)
    requireEmailVerification: verifyEmail,
    revokeSessionsOnPasswordReset: true, // a reset signs the account out everywhere
  },
  emailVerification: { sendOnSignUp: verifyEmail, sendOnSignIn: verifyEmail, autoSignInAfterVerification: true },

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

  plugins: [
    emailOTP({
      overrideDefaultEmailVerification: true, // the verification mail is a code, not a link
      otpLength: 6,
      expiresIn: OTP_MINUTES * 60,
      allowedAttempts: 5,
      storeOTP: "hashed",
      sendVerificationOTP: async ({ email, otp, type }) => {
        await sendEmail(codeEmail(email, otp, type, OTP_MINUTES));
      },
    }),
    twoFactor({ issuer: "Oplex" }),
    nextCookies(), // must stay last: lets server actions set auth cookies
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
