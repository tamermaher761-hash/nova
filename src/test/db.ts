/**
 * Test helper: a fresh SQLite file built from the real migrations, so tests
 * exercise exactly the schema production uses. Must run BEFORE importing
 * anything that touches `@/server/db/client` (env is read at import time).
 */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

export function setupTestDatabase(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "nova-test-"));
  const file = path.join(dir, "test.db");
  const sqlite = new Database(file);
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  for (const name of readdirSync(migrationsDir).filter((n) => /^\d/.test(n)).sort()) {
    sqlite.exec(readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8"));
  }
  sqlite.close();

  process.env.DATABASE_URL = `file:${file}`;
  process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-000";
  (process.env as Record<string, string>).NODE_ENV = "test";
  process.env.UPLOADS_DIR = path.join(dir, "uploads"); // test photos never touch the real .data folder
  return file;
}
