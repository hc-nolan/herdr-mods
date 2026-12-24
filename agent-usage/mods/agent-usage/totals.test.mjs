import test from "node:test";
import assert from "node:assert/strict";
import { totals, tile, money, PROVIDERS } from "./totals.js";

const NOON = new Date(2026, 2, 10, 12).getTime();
const report = (earlier, today, limits = {}) => ({ recording: true, days: { "2026-03-04": earlier, "2026-03-10": today }, limits });
const [[fiveHour, week], [, , month]] = PROVIDERS.map((p) => p.windows);
const HOUR = 3600;
const DAY = 24 * HOUR;

test("costs add up across machines, limits do not", () => {
  const { limits, spend } = totals([
    report(1, 5, { five_hour: { pct: 20, resets_at: 2e9 }, seven_day: { pct: 50, resets_at: 2e9 } }),
    report(2, 3, { five_hour: { pct: 25, resets_at: 2e9 } }),
  ], NOON).claude;
  assert.deepEqual([spend.today, spend.week, spend.days[0], limits.five_hour.pct, limits.seven_day.pct], [8, 11, 3, 25, 50]);
});

test("each provider keeps its own spend and limits", () => {
  const { claude, opencode } = totals([
    { ...report(0, 5), go_recording: true, go_days: { "2026-03-10": 2 }, go: { rolling: { pct: 5, resets_at: 2e9 } } },
    report(0, 1),
  ], NOON);
  assert.deepEqual([claude.spend.today, opencode.spend.today, opencode.limits.rolling.pct], [6, 2, 5]);
  assert.equal(totals([report(0, 1)], NOON).opencode.spend.recorded, false);
});

test("a later window wins, and an expired one reads empty", () => {
  const reports = [report(0, 0, { five_hour: { pct: 90, resets_at: 100 } }), report(0, 0, { five_hour: { pct: 5, resets_at: 200 } })];
  assert.equal(totals(reports, 0).claude.limits.five_hour.pct, 5);
  assert.deepEqual(totals(reports, 200_000).claude.limits.five_hour, { pct: 0, resets_at: null });
});

test("an expired OpenCode window is no data, not 0%", () => {
  const { limits } = totals([{ days: {}, limits: {}, go: { rolling: { pct: 9, resets_at: 100 } } }], 200_000).opencode;
  assert.deepEqual(limits, {});
});

test("an old report ages out instead of counting as today", () => {
  const old = report(1, 5);
  const { spend } = totals([old], new Date(2026, 2, 11, 12).getTime()).claude;
  assert.deepEqual([spend.today, spend.week, spend.days[5]], [0, 5, 5]);
  const gone = totals([old], new Date(2026, 2, 20, 12).getTime()).claude.spend;
  assert.deepEqual([gone.week, gone.recorded], [0, false]);
});

test("money", () => {
  assert.deepEqual([money(0), money(12.345), money(123.4)], ["$0.00", "$12.35", "$123"]);
});

test("a tile on pace, ahead of it, used up, untouched and without data", () => {
  const at = (w, pct, left) => {
    const { state, value, lasts, resets } = tile(w, { pct, resets_at: left }, 0);
    return [state, value, lasts, resets];
  };
  assert.deepEqual(at(week, 55, 2 * DAY + 4 * HOUR), ["under", "55%", null, "resets 2d 4h"]);
  assert.deepEqual(at(week, 55, 4 * DAY + HOUR), ["over", "55%", "lasts 2d 10h", "resets 4d 1h"]);
  assert.deepEqual(at(fiveHour, 100, 72 * 60), ["out", "used up", null, "resets 1h 12m"]);
  assert.deepEqual(at(fiveHour, 0, 143 * 60), ["under", "0%", null, "resets 2h 23m"]);
  assert.equal(at(fiveHour, 99.7, 60)[1], "99%");
  const none = tile(week, undefined, 0);
  assert.deepEqual([none.state, none.value, none.pace], ["none", "no data", null]);
  assert.deepEqual([tile(fiveHour, { pct: 0, resets_at: null }, 0).pace, tile(fiveHour, { pct: 0, resets_at: HOUR }, 0).pace], [null, 0.8]);
});

test("the color follows the use projected at the reset", () => {
  // Half of the 5 hours has passed, so use doubles by the reset.
  const at = (pct) => { const { state, lasts } = tile(fiveHour, { pct, resets_at: 2.5 * HOUR }, 0); return [state, lasts !== null]; };
  assert.deepEqual([45, 46, 50, 54, 55, 99].map(at),
    [["under", false], ["close", false], ["close", false], ["close", true], ["over", true], ["over", true]]);
  assert.equal(tile(fiveHour, { pct: 0, resets_at: 5 * HOUR }, 0).state, "under");
});

test("an unreachable machine's OpenCode limits go stale, its spend does not", () => {
  const r = { ...report(0, 5), at: NOON, go: { rolling: { pct: 5, resets_at: 2e9 } } };
  assert.equal(totals([r], NOON + 5 * 60000).opencode.limits.rolling.pct, 5);
  const later = totals([r], NOON + 11 * 60000);
  assert.deepEqual([later.opencode.limits, later.claude.spend.today], [{}, 5]);
});

test("a monthly window is the calendar month before its reset", () => {
  const seconds = (iso) => month.seconds(Date.parse(iso) / 1000) / DAY;
  assert.deepEqual([seconds("2027-01-08T12:00:00Z"), seconds("2026-03-31T00:00:00Z"), seconds("2026-03-01T00:00:00Z")], [31, 31, 28]);
});
