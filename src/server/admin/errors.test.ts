import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let errs: typeof import("./errors");

before(async () => {
  ({ db } = await import("@/server/db/client"));
  errs = await import("./errors");
});

/** logError writes in the background: wait until the row is there (or the counter moved). */
async function settle(check: () => Promise<boolean>) {
  for (let i = 0; i < 50; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail("the log entry was never written");
}
const quiet = <T>(fn: () => T): T => {
  const e = console.error;
  const w = console.warn;
  console.error = console.warn = () => undefined;
  try {
    return fn();
  } finally {
    console.error = e;
    console.warn = w;
  }
};

describe("what must never be stored", () => {
  test("keys, tokens, database addresses with a password and e-mail addresses are removed", () => {
    const out = errs.redact("auth failed Bearer abc.def-123 key gsk_abcdefghijklmnop1234 url postgresql://postgres:s3cret@db.host:5432/x mail maher@example.com");
    assert.doesNotMatch(out, /abc\.def|gsk_abcdef|s3cret|maher@example/);
    assert.match(out, /<token>/);
    assert.match(out, /<key>/);
    assert.match(out, /<db-url>@/);
    assert.match(out, /<email>/);
  });
});

describe("one problem is one row", () => {
  test("the same message with different numbers is one entry with a counter; a different message is another", async () => {
    quiet(() => errs.logError({ source: "AI", message: "provider 429: limit 8000, used 6157, requested 1905", detail: { status: 429 } }));
    await settle(async () => (await db.errorLog.count({ where: { source: "AI" } })) === 1);
    await new Promise((r) => setTimeout(r, 2100)); // the flood guard: one write per 2 s per problem
    quiet(() => errs.logError({ source: "AI", message: "provider 429: limit 8000, used 7001, requested 1000", detail: { status: 429 } }));
    await settle(async () => (await db.errorLog.findFirst({ where: { source: "AI" } }))?.count === 2);
    quiet(() => errs.logError({ source: "AI", message: "model error: TimeoutError" }));
    await settle(async () => (await db.errorLog.count({ where: { source: "AI" } })) === 2);
    assert.equal(errs.fingerprintOf("AI", "ERROR", "took 31s"), errs.fingerprintOf("AI", "ERROR", "took 45s"));
    assert.notEqual(errs.fingerprintOf("AI", "ERROR", "x"), errs.fingerprintOf("SERVER", "ERROR", "x"));
  });
  test("a burst of the same error writes once and still counts them all", async () => {
    await db.errorLog.deleteMany();
    await new Promise((r) => setTimeout(r, 2100));
    for (let i = 0; i < 6; i++) quiet(() => errs.logError({ source: "SERVER", message: "burst problem" }));
    await settle(async () => (await db.errorLog.count()) === 1);
    await new Promise((r) => setTimeout(r, 2100));
    quiet(() => errs.logError({ source: "SERVER", message: "burst problem" })); // flushes the 5 that were skipped
    await settle(async () => (await db.errorLog.findFirst())?.count === 7);
  });
});

describe("what the admin sees", () => {
  test("list filters by source, hides solved ones until asked, searches the text; stats count open problems", async () => {
    await db.errorLog.deleteMany();
    const make = (source: string, message: string, extra: Record<string, unknown> = {}) => db.errorLog.create({ data: { fingerprint: errs.fingerprintOf(source, "ERROR", message), source, message, ...extra } });
    const a = await make("AI", "model error: timeout", { path: "/api/chat", count: 4 });
    await make("SERVER", "unhandled error: bad thing", { path: "/api/tasks" });
    const solved = await make("CLIENT", "TypeError in menu", { resolvedAt: new Date() });
    assert.deepEqual((await errs.listErrors()).map((r) => r.id).sort(), [a.id, (await errs.listErrors({ source: "SERVER" }))[0].id].sort());
    assert.equal((await errs.listErrors({ show: "all" })).length, 3);
    assert.deepEqual((await errs.listErrors({ show: "all", source: "CLIENT" })).map((r) => r.id), [solved.id]);
    assert.equal((await errs.listErrors({ q: "api/chat" })).length, 1, "found by the path");
    assert.equal((await errs.listErrors({ q: "TIMEOUT" })).length, 1, "found by the text, any case");
    const st = await errs.errorStats();
    assert.equal(st.open, 2);
    assert.deepEqual(st.bySource.AI, { problems: 1, times: 4 });
  });
  test("solved reopens by itself when it happens again; delete and clear work", async () => {
    await db.errorLog.deleteMany();
    quiet(() => errs.logError({ source: "SYSTEM", level: "WARN", message: "reopen me" }));
    await settle(async () => (await db.errorLog.count()) === 1);
    const row = (await db.errorLog.findFirst())!;
    await errs.resolveError(row.id, true);
    assert.equal((await errs.listErrors()).length, 0);
    await new Promise((r) => setTimeout(r, 2100));
    quiet(() => errs.logError({ source: "SYSTEM", level: "WARN", message: "reopen me" }));
    await settle(async () => (await errs.listErrors()).length === 1);
    await errs.resolveError(row.id, true);
    assert.equal((await errs.clearErrors("resolved")).count, 1);
    assert.equal(await db.errorLog.count(), 0);
  });
  test("old entries are purged: 30 days, or 7 once solved", async () => {
    await db.errorLog.deleteMany();
    const day = 86_400_000;
    const at = (d: number) => new Date(Date.now() - d * day);
    const row = (m: string, d: number, solved = false) => db.errorLog.create({ data: { fingerprint: m, source: "SERVER", message: m, lastAt: at(d), ...(solved ? { resolvedAt: at(d) } : {}) } });
    await row("fresh", 1);
    await row("old", 31);
    await row("solved-old", 8, true);
    await row("solved-recent", 3, true);
    assert.equal(await errs.purgeOldErrors(), 2);
    assert.deepEqual((await db.errorLog.findMany({ orderBy: { message: "asc" } })).map((r) => r.message), ["fresh", "solved-recent"]);
  });
});

describe("errors from the browser", () => {
  test("the endpoint stores them (as text), refuses junk, and never trusts what it is sent", async () => {
    await db.errorLog.deleteMany();
    const { POST } = await import("@/app/api/client-error/route");
    const call = (body: unknown, ip = "203.0.113.5") => quiet(() => POST(new NextRequest("http://localhost/api/client-error", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) })));
    const ok = await call({ message: "Cannot read properties of undefined (reading 'x')", stack: "at menu.js:1:1 token Bearer abc.def", path: "/tasks", kind: "error" });
    assert.equal((await ok).status, 200);
    await settle(async () => (await db.errorLog.count({ where: { source: "CLIENT" } })) === 1);
    const row = (await db.errorLog.findFirst())!;
    assert.equal(row.path, "/tasks");
    assert.doesNotMatch(row.stack ?? "", /abc\.def/, "secrets are removed from what a browser sends");
    assert.equal((await (await call({ message: "" })).status), 400);
    assert.equal((await (await call({ nope: 1 })).status), 400);
  });
});
