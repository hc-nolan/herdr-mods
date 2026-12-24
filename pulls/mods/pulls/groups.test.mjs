import test from "node:test";
import assert from "node:assert/strict";
import { groupPulls, mergeable } from "./groups.js";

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
