import test from "node:test";
import assert from "node:assert/strict";
import { groupBuilds, pushRows } from "./groups.js";

let n = 0;
const build = (jobName, status, commitHash, minute, rest = {}) => ({
  source: "onedev", path: "a/b", refName: "refs/heads/main", id: `od-${++n}`, number: n,
  jobName, status, commitHash, submitDate: new Date(minute * 60000).toISOString(), ...rest,
});
const summary = (groups) => groups.map((g) => [g.label, g.pushes.map((p) => p.builds.map((b) => b.jobName).join("+"))]);

test("jobs of one push share a row, in the order they started", () => {
  const groups = groupBuilds([
    build("deploy", "SUCCESSFUL", "c1", 3),
    build("check", "SUCCESSFUL", "c1", 2),
    build("build", "SUCCESSFUL", "c1", 1),
    build("build", "SUCCESSFUL", "c1", 1, { refName: "refs/heads/dev" }),
    build("build", "SUCCESSFUL", "c1", 1, { path: "a/other" }),
  ]);
  assert.deepEqual(summary(groups), [["Passed", ["build+check+deploy", "build", "build"]]]);
});

test("a push is listed by its worst job, failures first", () => {
  const groups = groupBuilds([
    build("lint", "CANCELLED", "c5", 9),
    build("test", "RUNNING", "c4", 8.5),
    build("build", "SUCCESSFUL", "c4", 8),
    build("e2e", "TIMED_OUT", "c3", 7),
    build("docs", "RUNNING", "c3", 7),
    build("skip", "SKIPPED", "c2", 6),
  ]);
  assert.deepEqual(summary(groups), [
    ["Failed", ["e2e+docs"]],
    ["Running", ["build+test"]],
    ["Cancelled", ["lint"]],
    ["Other", ["skip"]],
  ]);
});

test("a failure run again on its branch moves out of the way, even when the newer build is filtered out", () => {
  const old = build("test", "FAILED", "c1", 1);
  const again = build("test", "SUCCESSFUL", "c2", 2);
  const elsewhere = build("test", "FAILED", "c1", 1, { refName: "refs/heads/dev" });
  assert.deepEqual(groupBuilds([again, old, elsewhere]).map((g) => [g.label, g.pushes[0].builds[0].id]), [
    ["Failed", elsewhere.id],
    ["Passed", again.id],
    ["Earlier failures", old.id],
  ]);
  assert.deepEqual(groupBuilds([old], [again, old]).map((g) => g.label), ["Earlier failures"]);
});

test("a rerun on the same commit replaces the failure, and builds without a commit stand alone", () => {
  const groups = groupBuilds([
    build("test", "SUCCESSFUL", "c1", 2),
    build("test", "FAILED", "c1", 1),
    build("nightly", "SUCCESSFUL", "", 0),
    build("nightly", "SUCCESSFUL", "", 0),
  ]);
  assert.deepEqual(summary(groups), [["Passed", ["test+test", "nightly", "nightly"]]]);
});

test("push rows are in time order, however each push went", () => {
  const rows = pushRows([
    build("test", "FAILED", "c1", 1),
    build("test", "SUCCESSFUL", "c3", 3),
    build("test", "RUNNING", "c2", 2),
  ]);
  assert.deepEqual(rows.map((p) => p.builds[0].commitHash), ["c3", "c2", "c1"]);
});
