import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setupTestDatabase } from "@/test/db";

setupTestDatabase();
// A disk that cannot be written (like a serverless host's): the «folder» sits under a plain file.
const blocker = path.join(mkdtempSync(path.join(tmpdir(), "nova-ro-")), "file");
writeFileSync(blocker, "x");
process.env.UPLOADS_DIR = path.join(blocker, "uploads");
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

let store: typeof import("./store");
let db: typeof import("@/server/db/client").db;
let alice: string;
let bob: string;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

before(async () => {
  store = await import("./store");
  ({ db } = await import("@/server/db/client"));
  alice = (await db.user.create({ data: { name: "A", email: "ua@t.com" } })).id;
  bob = (await db.user.create({ data: { name: "B", email: "ub@t.com" } })).id;
});

describe("photos when there is no disk and no storage bucket", () => {
  test("they are kept in the database instead of failing, and only their owner can read them", async () => {
    const { id, mediaType } = await store.saveImage(alice, JPEG);
    assert.equal(mediaType, "image/jpeg");
    assert.equal(await db.upload.count({ where: { id, userId: alice } }), 1);
    const mine = await store.readImage(alice, id);
    assert.deepEqual([mine?.mediaType, mine?.buf.equals(JPEG)], ["image/jpeg", true]);
    assert.equal(await store.readImage(bob, id), null, "someone else's photo is a 404");
  });
  test("a file that is not a photo is refused as such (a different error from a storage problem)", async () => {
    await assert.rejects(store.saveImage(alice, Buffer.from("not an image at all, just text")), (e) => store.isBadImage(e));
  });
  test("the photos go away with the account", async () => {
    const { id } = await store.saveImage(bob, JPEG);
    await db.user.delete({ where: { id: bob } });
    assert.equal(await db.upload.count({ where: { id } }), 0);
  });
});
