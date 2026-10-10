"use client";
import { createAuthClient } from "better-auth/react";

// Same-origin client: baseURL defaults to the current site.
export const authClient = createAuthClient();
