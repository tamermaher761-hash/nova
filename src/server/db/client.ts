import "server-only";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { env } from "@/lib/env";

/**
 * Single PrismaClient per process. In dev, Next.js hot-reload re-evaluates
 * modules, so we cache the instance on globalThis.
 *
 * Database: SQLite through libSQL — the same code talks to a local file (`file:./dev.db`, development and tests) and to a hosted
 * Turso database (`libsql://…` + DATABASE_AUTH_TOKEN, production on Vercel, where there is no disk to keep a file on).
 * Nothing else in the app talks to the driver directly.
 */
const createClient = () =>
  new PrismaClient({
    adapter: new PrismaLibSql({ url: env.DATABASE_URL, authToken: env.DATABASE_AUTH_TOKEN }),
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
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
