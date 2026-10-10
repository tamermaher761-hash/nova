import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";

import { NotFoundError, ValidationError } from "@/server/errors";
import type { ServiceContext as Ctx } from "./context";

// DB must exist before the Prisma client module is loaded → dynamic imports.
setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./task.service");

// Wednesday 2026-10-07 18:00 in Amman (15:00 UTC)
const NOW = new Date("2026-10-07T15:00:00Z");
let alice: Ctx;
let bob: Ctx;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./task.service");
  const a = await db.user.create({ data: { name: "Alice", email: "alice@test.com" } });
  const b = await db.user.create({ data: { name: "Bob", email: "bob@test.com" } });
  alice = { userId: a.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
  bob = { userId: b.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
});

describe("createTask", () => {
  test("converts a local due time (Amman) to UTC", async () => {
    const t = await svc.createTask(alice, { title: "اشتري هدية لأمي", due: { date: "2026-10-08", time: "17:00" } });
    assert.equal(t.dueAt, "2026-10-08T14:00:00.000Z");
    assert.deepEqual(t.dueLocal, { date: "2026-10-08", time: "17:00" });
    assert.equal(t.effectiveStatus, "TODO");
  });

  test("date-only due means end of that local day", async () => {
    const t = await svc.createTask(alice, { title: "Send file", due: { date: "2026-10-08", time: null } });
    assert.equal(t.dueAt, "2026-10-08T20:59:59.999Z");
    assert.equal(t.dueHasTime, false);
    assert.deepEqual(t.dueLocal, { date: "2026-10-08", time: null });
  });

  test("rejects invalid input with field errors", async () => {
    await assert.rejects(svc.createTask(alice, { title: "   " }), (e: unknown) => {
      assert.ok(e instanceof ValidationError);
      assert.ok(e.fieldErrors.title);
      return true;
    });
    await assert.rejects(svc.createTask(alice, { title: "x", due: { date: "2026-02-30", time: null } }), ValidationError);
  });

  test("writes an activity row", async () => {
    const t = await svc.createTask(alice, { title: "Logged task" });
    const log = await db.activity.findFirst({ where: { entityId: t.id } });
    assert.equal(log?.action, "task.created");
    assert.equal(log?.userId, alice.userId);
  });
});

describe("overdue is derived", () => {
  test("open task past its deadline is OVERDUE, completed one is not", async () => {
    const t = await svc.createTask(alice, { title: "Late", due: { date: "2026-10-06", time: "09:00" } });
    assert.equal(t.effectiveStatus, "OVERDUE");
    const done = await svc.setTaskCompleted(alice, t.id, true);
    assert.equal(done.effectiveStatus, "COMPLETED");
    assert.ok(done.completedAt);
    const reopened = await svc.setTaskCompleted(alice, t.id, false);
    assert.equal(reopened.effectiveStatus, "OVERDUE");
    assert.equal(reopened.completedAt, null);
  });
});

describe("views", () => {
  test("today = overdue + due today; upcoming = later; sorted by due", async () => {
    const ctx: Ctx = { ...alice, userId: (await db.user.create({ data: { name: "C", email: "c@test.com" } })).id };
    await svc.createTask(ctx, { title: "overdue", due: { date: "2026-10-05", time: null } });
    await svc.createTask(ctx, { title: "tonight", due: { date: "2026-10-07", time: "22:00" } });
    await svc.createTask(ctx, { title: "tomorrow", due: { date: "2026-10-08", time: null } });
    await svc.createTask(ctx, { title: "no date" });

    assert.deepEqual((await svc.listTasks(ctx, "today")).map((t) => t.title), ["overdue", "tonight"]);
    assert.deepEqual((await svc.listTasks(ctx, "upcoming")).map((t) => t.title), ["tomorrow"]);
    assert.deepEqual((await svc.listTasks(ctx, "all")).map((t) => t.title), ["overdue", "tonight", "tomorrow", "no date"]);
    assert.deepEqual(await svc.countTasks(ctx), { overdue: 1, dueToday: 1, open: 4 });
  });
});

describe("user isolation", () => {
  test("Bob can't read, update, complete or delete Alice's task", async () => {
    const t = await svc.createTask(alice, { title: "Alice private" });
    await assert.rejects(svc.getTask(bob, t.id), NotFoundError);
    await assert.rejects(svc.updateTask(bob, t.id, { title: "hacked" }), NotFoundError);
    await assert.rejects(svc.setTaskCompleted(bob, t.id, true), NotFoundError);
    await assert.rejects(svc.deleteTask(bob, t.id), NotFoundError);
    assert.equal((await svc.listTasks(bob, "all")).some((x) => x.id === t.id), false);
    assert.equal((await svc.getTask(alice, t.id)).title, "Alice private");
  });
});

describe("delete / restore", () => {
  test("soft delete hides the task; restore brings it back", async () => {
    const t = await svc.createTask(alice, { title: "Temp" });
    await svc.deleteTask(alice, t.id);
    await assert.rejects(svc.getTask(alice, t.id), NotFoundError);
    await svc.restoreTask(alice, t.id);
    assert.equal((await svc.getTask(alice, t.id)).title, "Temp");
  });
});

describe("update", () => {
  test("rescheduling logs a task.rescheduled activity with from/to", async () => {
    const t = await svc.createTask(alice, { title: "Move me", due: { date: "2026-10-09", time: "10:00" } });
    await svc.updateTask(alice, t.id, { due: { date: "2026-10-09", time: "12:00" } });
    const log = await db.activity.findFirst({ where: { entityId: t.id, action: "task.rescheduled" } });
    assert.ok(log);
    assert.deepEqual(Object.keys(log.changes as object), ["dueAt"]);
  });

  test("no-op update writes nothing", async () => {
    const t = await svc.createTask(alice, { title: "Same" });
    await svc.updateTask(alice, t.id, { title: "Same" });
    assert.equal(await db.activity.count({ where: { entityId: t.id } }), 1);
  });
});

describe("partial update keeps other fields", () => {
  test("changing only status does not wipe due date / priority / tags", async () => {
    const t = await svc.createTask(alice, {
      title: "Keep",
      priority: "HIGH",
      due: { date: "2026-10-10", time: "09:00" },
      tags: ["uni"],
      estimatedMinutes: 30,
    });
    const u = await svc.updateTask(alice, t.id, { status: "IN_PROGRESS" });
    assert.equal(u.dueAt, t.dueAt);
    assert.equal(u.priority, "HIGH");
    assert.deepEqual(u.tags, ["uni"]);
    assert.equal(u.estimatedMinutes, 30);
  });
});
