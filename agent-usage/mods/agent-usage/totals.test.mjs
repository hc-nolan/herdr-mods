import test from "node:test";
import assert from "node:assert/strict";
import { totals, money, until, elapsed, level, fill } from "./totals.js";

const report = (earlier, today, limits = {}) => ({ days: [earlier, 0, 0, 0, 0, 0, today], limits });

test("costs add up across machines, limits do not", () => {
  const t = totals([
    report(1, 5, { five_hour: { pct: 20, resets_at: 100 }, seven_day: { pct: 50, resets_at: 900 } }),
    report(2, 3, { five_hour: { pct: 25, resets_at: 100 } }),
  ], 0);
  assert.deepEqual([t.today, t.week, t.days[0], t.limits.five_hour.pct, t.limits.seven_day.pct], [8, 11, 3, 25, 50]);
});

test("a later window wins, and an expired one reads empty", () => {
  const reports = [report(0, 0, { five_hour: { pct: 90, resets_at: 100 } }), report(0, 0, { five_hour: { pct: 5, resets_at: 200 } })];
  assert.equal(totals(reports, 0).limits.five_hour.pct, 5);
  assert.deepEqual(totals(reports, 200_000).limits.five_hour, { pct: 0, resets_at: null });
});

test("wording", () => {
  assert.deepEqual([money(0), money(12.345), money(123.4)], ["$0.00", "$12.35", "$123"]);
  assert.deepEqual([until(30, 0), until(3 * 3600 + 300, 0), until(2 * 86400 + 3600, 0)], ["1m", "3h 5m", "2d 1h"]);
});

test("pace, level and segment fill", () => {
  assert.equal(elapsed("five_hour", { resets_at: 3600 }, 0), 0.8);
  assert.equal(elapsed("five_hour", { resets_at: null }, 0), null);
  assert.deepEqual([level(88, 0.9), level(71, 0.6), level(38, 0.58), level(10, null)], ["high", "ahead", "ok", "ok"]);
  assert.deepEqual([0, 1, 2].map((i) => fill(30, i, 5)), [1, 0.5, 0]);
});
