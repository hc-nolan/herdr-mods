import test from "node:test";
import assert from "node:assert/strict";
import { totals, money, until, elapsed, level, fill } from "./totals.js";

const NOON = new Date(2026, 2, 10, 12).getTime();
const report = (earlier, today, limits = {}) => ({ days: { "2026-03-04": earlier, "2026-03-10": today }, limits });

test("costs add up across machines, limits do not", () => {
  const t = totals([
    report(1, 5, { five_hour: { pct: 20, resets_at: 2e9 }, seven_day: { pct: 50, resets_at: 2e9 } }),
    report(2, 3, { five_hour: { pct: 25, resets_at: 2e9 } }),
  ], NOON);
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

test("open-code go meters merge with Claude limits", () => {
  const go = (resets, pct, limits = {}) => ({ days: {}, limits, go: { rolling: { pct, resets_at: resets }, monthly: { pct: 10, resets_at: 2e9 + 10 } } });
  const t = totals([go(2e9, 90), go(2e9 + 10, 5, { five_hour: { pct: 20, resets_at: 2e9 } })], NOON);
  assert.deepEqual([t.limits.rolling.pct, t.limits.monthly.pct, t.limits.five_hour.pct], [5, 10, 20]);
});

test("a window with no known length has no pace line", () => {
  assert.equal(elapsed("monthly", { resets_at: 3600 }, 0), null);
  assert.equal(elapsed("monthly", { resets_at: null }, 0), null);
});

test("an old report ages out instead of counting as today", () => {
  const old = report(1, 5);
  const dayLater = totals([old], new Date(2026, 2, 11, 12).getTime());
  assert.deepEqual([dayLater.today, dayLater.week, dayLater.days[5]], [0, 5, 5]);
  assert.equal(totals([old], new Date(2026, 2, 20, 12).getTime()).week, 0);
});
