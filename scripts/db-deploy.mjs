/**
 * Applies the SQL files in prisma/migrations to a hosted libSQL / Turso database (what `prisma migrate deploy` does for a local
 * file). Runs on every Vercel build (see "vercel-build"), so a deploy never meets an out-of-date schema.
 *
 * - Each migration runs once; the names are kept in the table `_nova_migrations`.
 * - A local `file:` database is left alone (development uses `prisma migrate dev`), unless FORCE_DB_DEPLOY=1.
 * - A migration that fails stops the build before anything is shipped.
 */
import "dotenv/config";
import { createClient } from "@libsql/client";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[db-deploy] DATABASE_URL is not set.");
  process.exit(1);
}
if (url.startsWith("file:") && process.env.FORCE_DB_DEPLOY !== "1") {
  console.log("[db-deploy] local file database: skipped (use `npm run db:migrate`).");
  process.exit(0);
}

const db = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
const dir = path.join(process.cwd(), "prisma", "migrations");
const names = readdirSync(dir)
  .filter((n) => /^\d/.test(n) && statSync(path.join(dir, n)).isDirectory())
  .sort();

await db.execute("CREATE TABLE IF NOT EXISTS _nova_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
const done = new Set((await db.execute("SELECT name FROM _nova_migrations")).rows.map((r) => String(r.name)));

let applied = 0;
for (const name of names) {
  if (done.has(name)) continue;
  const sql = readFileSync(path.join(dir, name, "migration.sql"), "utf8");
  console.log(`[db-deploy] applying ${name}`);
  try {
    await db.executeMultiple(sql);
    await db.execute({ sql: "INSERT INTO _nova_migrations (name, applied_at) VALUES (?, ?)", args: [name, new Date().toISOString()] });
    applied++;
  } catch (e) {
    console.error(`[db-deploy] ${name} failed:`, e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
console.log(applied ? `[db-deploy] ${applied} migration(s) applied.` : "[db-deploy] schema is up to date.");
db.close();
