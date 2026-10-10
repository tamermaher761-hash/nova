/**
 * Test preload (see the "test" script): every test file gets its own throw-away PostgreSQL built from the real migrations, so tests
 * exercise exactly the schema production uses. It is PGlite (Postgres compiled to WebAssembly, in memory) behind a local socket —
 * no Docker, no install. It runs before the test file is loaded, so DATABASE_URL is there when the app's modules read it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const pg = new PGlite();
const dir = path.join(process.cwd(), "prisma", "migrations");
for (const name of readdirSync(dir).filter((n) => /^\d/.test(n)).sort()) {
  await pg.exec(readFileSync(path.join(dir, name, "migration.sql"), "utf8"));
}
const port = await freePort();
const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1", maxConnections: 4 });
await server.start();
server.server?.unref?.(); // the socket must not keep the test process alive once the tests are done

process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;
process.env.DB_POOL_MAX = "1"; // one engine behind the socket: one connection keeps transactions apart
delete process.env.DIRECT_URL;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
