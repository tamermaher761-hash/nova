/**
 * A local PostgreSQL for development with nothing to install (no Docker): PGlite — Postgres compiled to WebAssembly — keeping its
 * data in .data/pgdata and listening on a local port. Leave it running in its own terminal:  npm run dev:db
 *
 * It applies the SQL files of prisma/migrations itself (each once), so a fresh checkout is ready after the first start.
 * .env:  DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres"   DB_POOL_MAX=1
 * (PGlite is one engine: with a single app connection, transactions can never interleave.)
 */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const dataDir = path.join(process.cwd(), ".data", "pgdata");
mkdirSync(path.dirname(dataDir), { recursive: true });

const db = new PGlite(dataDir);
await db.exec("CREATE TABLE IF NOT EXISTS _nova_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
const done = new Set((await db.query("SELECT name FROM _nova_migrations")).rows.map((r) => r.name));
const dir = path.join(process.cwd(), "prisma", "migrations");
for (const name of readdirSync(dir).filter((n) => /^\d/.test(n) && statSync(path.join(dir, n)).isDirectory()).sort()) {
  if (done.has(name)) continue;
  console.log(`[dev-db] applying ${name}`);
  await db.exec(readFileSync(path.join(dir, name, "migration.sql"), "utf8"));
  await db.query("INSERT INTO _nova_migrations (name) VALUES ($1)", [name]);
}

const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 4 });
await server.start();
console.log(`[dev-db] ready on postgresql://postgres:postgres@127.0.0.1:${port}/postgres  (data: .data/pgdata)`);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
