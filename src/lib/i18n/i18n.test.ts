import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { EN } from "./en";
import { translate } from "./translate";
import { dirOf, pickLocale } from "./locales";

const ARABIC = /[؀-ۿ]/;

function sources(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!/admin|generated|node_modules/.test(p)) sources(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !/i18n[\\/]en\.ts$/.test(p)) out.push(p);
  }
  return out;
}

describe("the language dictionary", () => {
  test("every Arabic sentence passed to t(\"…\") has an English version", () => {
    const missing: string[] = [];
    for (const file of sources(path.join(process.cwd(), "src"))) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/\bt[x]?\(\s*("(?:[^"\\\n]|\\.)*")/g)) {
        let key: string;
        try {
          key = (JSON.parse(m[1]) as string).replace(/\s+/g, " ").trim();
        } catch {
          continue;
        }
        if (ARABIC.test(key) && EN[key] === undefined) missing.push(`${path.relative(process.cwd(), file)}: ${key}`);
      }
    }
    assert.deepEqual(missing, [], `Add these to en.ts:\n${missing.join("\n")}`);
  });

  test("an English version keeps every {placeholder} of its Arabic sentence", () => {
    const bad = Object.entries(EN).filter(([ar, en]) => {
      const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
      return names(ar) !== names(en);
    });
    assert.deepEqual(bad.map(([ar]) => ar), []);
  });
});

describe("translating", () => {
  test("Arabic shows as written, English comes from the dictionary, and placeholders are filled in both", () => {
    assert.equal(translate("ar", "المهام"), "المهام");
    assert.equal(translate("en", "المهام"), "Tasks");
    assert.equal(translate("en", "حتى {n}", { n: 5 }), "Up to 5");
    assert.equal(translate("ar", "حتى {n}", { n: 5 }), "حتى 5");
    assert.equal(translate("en", "جملة ما إلها ترجمة"), "جملة ما إلها ترجمة", "no translation yet → the Arabic stays");
  });

  test("a sentence the server already filled in is matched to its template", () => {
    assert.equal(translate("en", "أضفت مهمة: شراء حليب"), "Added a task: شراء حليب");
    assert.equal(translate("en", "⏳ باقي 3 يوم"), "⏳ 3 days left");
    assert.equal(translate("en", "إنجاز: x"), "Complete: x");
  });

  test("a loose «a: b» pattern never swallows unrelated text", () => {
    assert.equal(translate("en", "اسم: أحمد"), "اسم: أحمد");
  });
});

describe("locale choice", () => {
  test("the saved choice wins, then the browser language, and Arabic is the default", () => {
    assert.equal(pickLocale("en", "ar-JO"), "en");
    assert.equal(pickLocale(undefined, "ar-JO,ar;q=0.9"), "ar");
    assert.equal(pickLocale(undefined, "en-US,en;q=0.9"), "en");
    assert.equal(pickLocale(undefined, null), "ar");
    assert.equal(pickLocale("xx", null), "ar");
    assert.equal(dirOf("ar"), "rtl");
    assert.equal(dirOf("en"), "ltr");
  });
});
