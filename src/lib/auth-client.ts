"use client";
import { createAuthClient } from "better-auth/react";
import { emailOTPClient, twoFactorClient } from "better-auth/client/plugins";

// Same-origin client: baseURL defaults to the current site.
export const authClient = createAuthClient({ plugins: [emailOTPClient(), twoFactorClient()] });
