import test from "node:test";
import assert from "node:assert/strict";
import { groupPulls, inTab, mergeable } from "./groups.js";

const pr = (id, rest = {}) => ({ id, author: "sam", ...rest });

test("open pulls sit under one heading each, in order, without empty ones", () => {
  const groups = groupPulls([
    pr(1, { workInProgress: true, autoMerge: { enabled: true } }),
    pr(2, { author: "dependabot" }),
    pr(3),
    pr(4, { author: "renovate[bot]", autoMerge: { enabled: true } }),
    pr(5, { author: "dependabotfan" }),
    pr(6, { author: null, autoMerge: { enabled: false } }),
  ], "open", "Open");
  assert.deepEqual(groups.map((g) => [g.label, g.pulls.map((p) => p.id)]), [
    ["Ready", [3, 5, 6]],
    ["Auto-merging", [4]],
    ["Dependencies", [2]],
    ["Drafts", [1]],
  ]);
});

test("merged and closed pulls stay in one list", () => {
  const pulls = [pr(1, { workInProgress: true }), pr(2)];
  assert.deepEqual(groupPulls(pulls, "merged", "Merged"), [{ key: "merged", label: "Merged", pulls }]);
  assert.deepEqual(groupPulls([], "merged", "Merged"), []);
});

test("merge is offered for open pulls you may merge", () => {
  const open = { status: "OPEN" };
  assert.deepEqual(
    [open, { ...open, canMerge: true }, { ...open, canMerge: false }, { ...open, workInProgress: true }, { status: "MERGED" }].map(mergeable),
    [true, true, false, false, false],
  );
});

test("open pulls quiet for over 30 days are in Stale instead of Open", () => {
  const now = Date.parse("2026-12-31T00:00:00Z");
  const pulls = [
    pr(1, { lastActivity: { date: "2026-12-01T00:00:00Z" } }),
    pr(2, { lastActivity: { date: "2026-11-30T23:59:59Z" } }),
    pr(3, { submitDate: "2026-01-01T00:00:00Z" }),
    pr(4, { submitDate: "2026-01-01T00:00:00Z", lastActivity: { date: "2026-12-30T00:00:00Z" } }),
    pr(5),
  ];
  const ids = (status) => inTab(pulls, status, now).map((p) => p.id);
  assert.deepEqual([ids("open"), ids("stale")], [[1, 4, 5], [2, 3]]);
  assert.deepEqual(ids("merged"), [1, 2, 3, 4, 5]);
});

test("exactly 30 days, or an unreadable date, is not stale", () => {
  const now = Date.parse("2026-12-31T00:00:00Z");
  const pulls = [pr(1, { submitDate: "2026-12-01T00:00:00Z" }), pr(2, { lastActivity: { date: "garbage" } })];
  assert.deepEqual(inTab(pulls, "stale", now), []);
  assert.deepEqual(inTab(pulls, "open", now), pulls);
});
