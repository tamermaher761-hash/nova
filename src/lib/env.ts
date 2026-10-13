import { z } from "zod";

/**
 * Validated server environment. Import `env` instead of touching process.env
 * directly — the app fails fast at boot if something is missing.
 * Server-only: never import this from a client component.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1), // postgresql://… (Supabase: the pooled address, port 6543)
  SUPABASE_URL: z.url().optional(), // https://xxxx.supabase.co — with the key below, photos live in a private Supabase Storage bucket (without them: the .data folder)
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(), // server-only secret; never in the browser
  SUPABASE_BUCKET: z.string().default("uploads"),
  // Auth (Better Auth). Generate the secret with: npx @better-auth/cli secret
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 chars"),
  BETTER_AUTH_URL: z.url().default("http://localhost:3000"),
  // AI provider. google has a free tier (aistudio.google.com/apikey).
  AI_PROVIDER: z.enum(["google", "openai", "anthropic", "groq"]).default("google"),
  AI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(), // with AI_PROVIDER=google: a Groq key (free) for voice (speech-to-text + neural voice) and as the last fallback when Gemini is busy
  AI_MODEL: z.string().optional(), // override the default model id
  LEARN_MODEL: z.string().optional(), // small model for background learning (Groq default: qwen/qwen3.8-27b → gpt-oss-20b)
  AI_VISION_MODEL: z.string().optional(), // reads the user's photos (Groq default: qwen/qwen3.8-27b — gpt-oss can't see images)
  AI_TRANSCRIBE_MODEL: z.string().optional(), // speech-to-text for video sound (Groq default: whisper-large-v3-turbo; OpenAI: whisper-1)
  AI_TOOLS: z.enum(["smart", "all"]).default("smart"), // "smart" = each message gets only the instructions/tools it needs (≈ 70–90% fewer input tokens); "all" = every tool, every time
  AI_LEAN: z.enum(["on", "off"]).optional(), // "on" = fewer tools/history per message (tiny free tiers only; it breaks the cached prefix). Default: off
  AI_FALLBACK_MODELS: z.string().optional(), // comma list tried when the main model is rate-limited
  AI_REASONING: z.enum(["low", "medium", "high"]).default("low"), // thinking effort (reasoning models)
  GOOGLE_MAPS_API_KEY: z.string().optional(), // Places API (New): real Google Maps results for "nearest …" (without it: OpenStreetMap data + Google Maps links)
  WEB_SEARCH: z.enum(["on", "off"]).default("on"), // live web search when the model supports it (Groq gpt-oss)
  DEFAULT_TIMEZONE: z.string().default("Asia/Amman"),
  // Protects /api/cron/tick (the proactive engine's heartbeat).
  CRON_SECRET: z.string().min(16).optional(),
  SCHEDULER: z.enum(["on", "off"]).default("on"), // built-in 30s ticker (dev / single server)
  // Web Push (phone notifications). Generate once: npm run push:keys
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:nova@localhost"),
  // Money. Plans, prices and limits are numbers you can change without touching code (USD; credits ≈ messages).
  ADMIN_EMAILS: z.string().optional(), // comma list: who can open /admin (approve payments, grant Pro / credits, see revenue vs. cost)
  CREDIT_WINDOW_HOURS: z.coerce.number().int().refine((h) => [1, 2, 3, 4, 6, 8, 12, 24].includes(h), "must divide 24").default(4), // credits come back every this many hours (the «daily» numbers below are per window)
  FREE_DAILY_CREDITS: z.coerce.number().int().min(1).default(30), // per window
  PRO_DAILY_CREDITS: z.coerce.number().int().min(1).default(200), // per window
  PRO_PRICE_USD: z.coerce.number().min(0).default(7),
  PACK_S_CREDITS: z.coerce.number().int().min(1).default(200),
  PACK_S_PRICE_USD: z.coerce.number().min(0).default(3),
  PACK_L_CREDITS: z.coerce.number().int().min(1).default(1000),
  PACK_L_PRICE_USD: z.coerce.number().min(0).default(12),
  PAYMENT_INSTRUCTIONS: z.string().optional(), // shown after «I want Pro»: where to send the money (CliQ alias, wallet number, bank…)
  PAYMENT_URL: z.string().url().optional(), // the site where customers pay; they come back with the invoice number and a photo of it
  PAYMENT_CONTACT: z.string().optional(), // e.g. https://wa.me/9627XXXXXXXX — where people send the transfer receipt
  COST_IN_PER_MTOK: z.coerce.number().min(0).default(0.15), // what one million input tokens cost you (the admin page estimates profit with it)
  COST_OUT_PER_MTOK: z.coerce.number().min(0).default(0.6),
  SAFE_BROWSING_API_KEY: z.string().optional(), // Google Safe Browsing: when set, links people send are also checked against Google's list of dangerous sites
  // Extra origins allowed to sign in (e.g. an https tunnel to test on your phone), comma-separated.
  TRUSTED_ORIGINS: z.string().optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:", z.treeifyError(parsed.error));
  throw new Error("Invalid environment variables");
}

export const env = parsed.data;
