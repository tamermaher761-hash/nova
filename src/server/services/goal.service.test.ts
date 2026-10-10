import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setupTestDatabase } from "@/test/db";
import { NotFoundError } from "@/server/errors";
import type { ServiceContext as Ctx } from "./context";

setupTestDatabase();
let db: typeof import("@/server/db/client").db;
let svc: typeof import("./goal.service");
let tasks: typeof import("./task.service");
const NOW = new Date("2026-10-07T15:00:00Z");
let alice: Ctx;
let bob: Ctx;

before(async () => {
  ({ db } = await import("@/server/db/client"));
  svc = await import("./goal.service");
  tasks = await import("./task.service");
  const a = await db.user.create({ data: { name: "Alice", email: "ga@test.com" } });
  const b = await db.user.create({ data: { name: "Bob", email: "gb@test.com" } });
  alice = { userId: a.id, timezone: "Asia/Amman", actor: "AI", now: NOW };
  bob = { userId: b.id, timezone: "Asia/Amman", actor: "USER", now: NOW };
});

describe("goals", () => {
  test("computeProgress weighs milestones 60% and tasks 40%", () => {
    assert.equal(svc.computeProgress({ total: 4, done: 2 }, { total: 0, done: 0 }), 50);
    assert.equal(svc.computeProgress({ total: 2, done: 1 }, { total: 4, done: 4 }), 70);
    assert.equal(svc.computeProgress({ total: 0, done: 0 }, { total: 0, done: 0 }), 0);
  });

  test("create → milestones + linked first tasks; progress moves as they finish; other users can't touch it", async () => {
    const g = await svc.createGoal(alice, {
      title: "أتعلم سباحة",
      why: "بدي أسبح بالصيف",
      targetDate: "2026-12-07",
      milestones: [{ title: "أسجّل بنادي", dueDate: "2026-10-14" }, { title: "أطفو لحالي" }, { title: "أسبح 25 متر" }, { title: "أسبح 100 متر" }],
      firstTasks: [{ title: "دوّر على نادي قريب", due: { date: "2026-10-08", time: "18:00" }, estimatedMinutes: 30, milestoneIndex: 0 }],
    });
    assert.equal(g.milestones.length, 4);
    assert.equal(g.daysLeft, 61);
    assert.equal(g.tasks.total, 1);
    assert.equal(g.progress, 0);
    const t = await db.task.findFirstOrThrow({ where: { goalId: g.id } });
    assert.equal(t.milestoneId, g.milestones[0].id);

    const after = await svc.setMilestoneDone(alice, g.milestones[0].id, true);
    assert.equal(after.progress, 15); // 1/4 * 60
    await tasks.setTaskCompleted(alice, t.id, true);
    assert.equal((await svc.getGoal(alice, g.id)).progress, 55); // 15 + 40
    assert.equal(after.nextMilestone, "أطفو لحالي");

    await assert.rejects(svc.getGoal(bob, g.id), NotFoundError);
    await assert.rejects(svc.setMilestoneDone(bob, g.milestones[1].id, true), NotFoundError);
    assert.equal((await svc.listGoals(bob)).length, 0);
  });
});
