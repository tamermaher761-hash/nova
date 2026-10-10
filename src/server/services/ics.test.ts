import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { buildIcs, fold } from "./ics";

const now = new Date("2026-10-08T09:00:00Z");

describe("calendar export", () => {
  test("a timed event, an all-day event and a recurring one", () => {
    const ics = buildIcs(
      [
        { id: "a1", title: "موعد الدكتور", startAt: new Date("2026-10-11T11:00:00Z"), endAt: new Date("2026-10-11T12:00:00Z"), allDay: false, location: "عيادة, عمان", description: "سطر1\nسطر2; نقطة" },
        { id: "a2", title: "عيد ميلاد", startAt: new Date("2026-10-12T21:00:00Z"), endAt: null, allDay: true, timezone: "Asia/Amman" },
        { id: "a3", title: "جيم", startAt: new Date("2026-10-11T13:00:00Z"), endAt: null, allDay: false, rrule: "RRULE:FREQ=WEEKLY;BYDAY=SU" },
      ],
      { now },
    );
    assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
    assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
    assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
    assert.match(ics, /DTSTART:20261011T110000Z\r\nDTEND:20261011T120000Z/);
    assert.ok(ics.includes("LOCATION:عيادة\\, عمان"));
    assert.ok(ics.includes("DESCRIPTION:سطر1\\nسطر2\\; نقطة"));
    assert.match(ics, /DTSTART;VALUE=DATE:20261013\r\nDTEND;VALUE=DATE:20261014/, "21:00Z = 00:00 Amman on the 13th; an all-day event ends the next day (exclusive)");
    assert.match(ics, /DTEND:20261011T140000Z/, "no end → one hour");
    assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=SU\r\n/);
  });

  test("long lines are folded at 75 bytes and never split a character", () => {
    const parts = fold("SUMMARY:" + "عنوان طويل جدا ".repeat(12));
    assert.ok(parts.length > 1);
    for (const l of parts) assert.ok(new TextEncoder().encode(l).length <= 76, `${new TextEncoder().encode(l).length}`);
    assert.equal(parts.map((l, i) => (i ? l.slice(1) : l)).join(""), "SUMMARY:" + "عنوان طويل جدا ".repeat(12));
  });
});
