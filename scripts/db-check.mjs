/**
 * Checks that the database in an env file (default .env.supabase) can be reached and shows its state — without printing any secret.
 *   npm run db:supabase:check
 */
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import pg from "pg";

const file = process.argv[2] ?? ".env.supabase";
if (!existsSync(file)) {
  console.error(`✗ ${file} not found. Copy .env.supabase.example to ${file} and fill in DATABASE_URL and DIRECT_URL.`);
  process.exit(2);
}
const vars = parse(readFileSync(file));

const describe = (raw) => {
  try {
    const u = new URL(raw);
    return { host: u.hostname, port: u.port || "5432", user: decodeURIComponent(u.username), db: u.pathname.slice(1), hasPassword: Boolean(u.password) };
  } catch {
    return null;
  }
};
const hints = (name, d, wantPort) => {
  const out = [];
  if (!d) return [`${name} isn't a valid address (a special character in the password? write it URL-encoded: @ → %40, : → %3A, / → %2F, # → %23)`];
  if (!d.hasPassword) out.push(`${name} has no password in it (still the [YOUR-PASSWORD] placeholder?)`);
  if (/\[|\]|PASSWORD|PROJECTREF|REGION/.test(JSON.stringify(d)) || /\[YOUR-PASSWORD\]/.test(vars[name] ?? "")) out.push(`${name} still contains a placeholder from the example`);
  if (!d.user.includes(".") && /pooler\.supabase\.com$/.test(d.host)) out.push(`${name}: through the pooler the user must be  postgres.<project-ref>  (it is "${d.user}")`);
  if (/^db\..+\.supabase\.co$/.test(d.host)) out.push(`${name}: this is the "Direct connection" host (IPv6 only) — use the pooler address instead`);
  if (wantPort && d.port !== wantPort) out.push(`${name}: expected port ${wantPort} (it is ${d.port})`);
  return out;
};

let bad = false;
for (const [name, port] of [["DATABASE_URL", "6543"], ["DIRECT_URL", "5432"]]) {
  const raw = vars[name];
  if (!raw) {
    console.error(`✗ ${name} is missing in ${file}`);
    bad = true;
    continue;
  }
  const d = describe(raw);
  const problems = hints(name, d, port);
  console.log(`${name}: ${d ? `${d.user}@${d.host}:${d.port}/${d.db}` : "(unreadable)"}`);
  for (const p of problems) console.warn(`  ⚠ ${p}`);
  if (problems.length && !d?.hasPassword) bad = true;
}
if (bad) process.exit(1);

const connect = async (name) => {
  const u = new URL(vars[name]);
  u.searchParams.delete("sslmode");
  u.searchParams.delete("pgbouncer");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  const c = new pg.Client({ connectionString: u.toString(), ssl: local ? undefined : { rejectUnauthorized: false }, connectionTimeoutMillis: 12_000 });
  const t = Date.now();
  await c.connect();
  return { c, ms: Date.now() - t };
};

for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
  try {
    const { c, ms } = await connect(name);
    const v = (await c.query("select version()")).rows[0].version.split(" ").slice(0, 2).join(" ");
    console.log(`✓ ${name} connects (${ms} ms) — ${v}`);
    if (name === "DIRECT_URL") {
      const tables = (await c.query("select count(*)::int n from information_schema.tables where table_schema='public'")).rows[0].n;
      const mig = await c.query("select to_regclass('public._prisma_migrations') as t");
      let applied = "none (empty database — run  npm run db:supabase:migrate )";
      if (mig.rows[0].t) {
        const r = await c.query("select migration_name from _prisma_migrations where finished_at is not null order by migration_name");
        applied = `${r.rowCount}: ${r.rows.map((x) => x.migration_name).join(", ")}`;
      }
      console.log(`  tables in public: ${tables} · migrations applied: ${applied}`);
    }
    await c.end();
  } catch (e) {
    bad = true;
    const m = String(e.message ?? e);
    console.error(`✗ ${name} failed: ${m.replace(/postgres(ql)?:\/\/[^@\s]*@/g, "postgresql://***@")}`);
    if (/password authentication failed|28P01/i.test(m)) console.error("  → wrong password, or the user isn't postgres.<project-ref> (or the password has an unencoded special character).");
    else if (/Tenant or user not found/i.test(m)) console.error("  → wrong project-ref in the user name, or wrong region host (copy the address again from Supabase → Connect).");
    else if (/ENOTFOUND|EAI_AGAIN/i.test(m)) console.error("  → the host name doesn't exist: check the address, and your internet.");
    else if (/timeout|ETIMEDOUT|ECONNREFUSED/i.test(m)) console.error("  → can't reach it: wrong port, or a firewall / the project is paused (Supabase pauses free projects after a week).");
  }
}
process.exit(bad ? 1 : 0);
