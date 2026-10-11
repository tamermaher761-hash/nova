import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { env } from "@/lib/env";

/**
 * Single PrismaClient per process. In dev, Next.js hot-reload re-evaluates
 * modules, so we cache the instance on globalThis.
 *
 * Database: PostgreSQL (Supabase in production; a local container or a Supabase dev project in development). On Vercel every
 * request may run in its own small instance, so each keeps only a few connections — and DATABASE_URL should be Supabase's pooled
 * address (port 6543). Migrations use DIRECT_URL instead (see prisma.config.ts).
 * Nothing else in the app talks to the driver directly.
 */
/**
 * Supabase (like most hosted Postgres) is reached over TLS with a certificate Node doesn't know, so «sslmode=require» in the address
 * would fail with "self-signed certificate". For any host that isn't this machine we turn TLS on ourselves and drop that parameter.
 */
function poolConfig(raw: string) {
  const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(raw);
  if (local) return { connectionString: raw };
  const url = new URL(raw);
  url.searchParams.delete("sslmode");
  url.searchParams.delete("pgbouncer"); // Supabase's snippet adds it for Prisma's own engine; the pg driver doesn't need it
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: false } };
}

const createClient = () =>
  new PrismaClient({
    adapter: new PrismaPg({ ...poolConfig(env.DATABASE_URL), max: Number(process.env.DB_POOL_MAX) || (env.NODE_ENV === "production" ? 5 : 10) }),
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    // A transaction is several round trips; when the database is far from the server (or busy) the default 2 s wait / 5 s limit is too tight.
    transactionOptions: { maxWait: 15_000, timeout: 30_000 },
  });

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient>; prismaModels?: string };

// The cached dev client is thrown away when the schema gained/lost a model (after `prisma generate` the old instance
// lacks the new delegates → "Cannot read properties of undefined (reading 'findMany')" until the server restarts).
// …and when a model gained/lost a column (same error family: "Unknown field …"), so the fingerprint covers the columns too.
const models = Object.keys(Prisma.ModelName).join(",") + JSON.stringify(Object.entries(Prisma).filter(([k]) => k.endsWith("ScalarFieldEnum")).map(([k, v]) => [k, Object.keys(v as object)]));
export const db = globalForPrisma.prisma && globalForPrisma.prismaModels === models ? globalForPrisma.prisma : createClient();

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.prismaModels = models;
}
