/**
 * Test helper. The database itself is made by src/test/preload.mjs (an in-memory PostgreSQL, one per test file) before the test file
 * loads; this only sets the rest of the test environment. Call it at the top of a test file, before importing anything of the app.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function setupTestDatabase(): void {
  process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-000";
  (process.env as Record<string, string>).NODE_ENV = "test";
  process.env.UPLOADS_DIR = path.join(mkdtempSync(path.join(tmpdir(), "nova-test-")), "uploads"); // test photos never touch the real .data folder
  if (!process.env.DATABASE_URL?.startsWith("postgresql://postgres:postgres@127.0.0.1")) throw new Error("Run the tests with `npm test` (it starts the throw-away database).");
}
