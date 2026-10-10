import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const req = (path: string, signedIn = false) => new NextRequest(`http://localhost:3000${path}`, { headers: signedIn ? { cookie: "better-auth.session_token=x.y" } : {} });
const go = (path: string, signedIn = false) => {
  const r = proxy(req(path, signedIn));
  return r.headers.get("location") ? new URL(r.headers.get("location")!).pathname : null;
};

describe("who gets where", () => {
  test("the front door is the guest chat; signed-in people go to their chat", () => {
    assert.equal(go("/"), null);
    assert.equal(go("/", true), "/chat");
  });
  test("the account areas need a session", () => {
    for (const p of ["/admin", "/chat", "/chat/abc", "/tasks", "/calendar", "/goals", "/memory", "/usage", "/settings", "/dashboard"]) {
      assert.equal(go(p), "/sign-in", p);
      assert.equal(go(p, true), null, p);
    }
  });
  test("sign-in / sign-up are for visitors; an unknown address is a 404, not a sign-in screen", () => {
    assert.equal(go("/sign-in"), null);
    assert.equal(go("/sign-up"), null);
    assert.equal(go("/sign-in", true), "/chat");
    assert.equal(go("/no-such-page"), null);
  });
});
