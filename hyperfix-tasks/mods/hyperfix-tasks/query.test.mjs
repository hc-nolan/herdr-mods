// Run: node --test hyperfix-tasks/mods/hyperfix-tasks/query.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import * as q from "./query.js";

const spec = q.filterSpec({
  project: ["INBOX", "HF", "STIG"],
  status: ["todo", "in_progress", "done"],
  label: ["bug", "two words", "and"],
  module: ["tasks", "movies"],
});
const state = (values = {}, query) => ({ values: { ...q.emptyValues(spec), ...values }, query });

test("pills become query text", () => {
  const s = state({ project: ["HF"], priority: [3, 4], label: ["bug", "two words", "and"] }, "module != movies");
  assert.equal(
    q.queryFromFilters(s, spec),
    'project = HF and priority in (3, 4) and label = bug and label = "two words" and label = "and" and module != movies',
  );
  assert.equal(q.queryFromFilters(state({ project: ["HF"] }, "p = 4 or p = 3"), spec), "project = HF and (p = 4 or p = 3)");
});

test("query text becomes pills and round-trips", () => {
  const text = 'project in (HF, STIG) and label = "two words" and status != done and due is empty';
  const read = q.filtersFromQuery(text, spec);
  assert.deepEqual(read.values.project, ["HF", "STIG"]);
  assert.deepEqual(read.values.label, ["two words"]);
  assert.equal(read.query, "status != done and due is empty");
  assert.deepEqual(q.excludedValues(read, spec).status, ["done"]);
  assert.equal(q.queryRest(read, spec), "due is empty");
  assert.equal(q.withoutQueryRest(read, spec).query, "status != done");
  assert.equal(q.queryFromFilters(read, spec), text);
});

test("ranges, intersections, unknown values and or", () => {
  assert.deepEqual(q.filtersFromQuery("priority >= 2 and p < 4", spec).values.priority, [2, 3]);
  assert.equal(q.filtersFromQuery("priority >= 3 and priority <= 1", spec).query, "priority <= 1");
  assert.equal(q.filtersFromQuery("project = NOPE", spec).query, "project = NOPE");
  assert.equal(q.filtersFromQuery("project = HF or p = 4", spec).query, "project = HF or p = 4");
  assert.equal(q.filtersFromQuery("PROJECT IN (hf)", spec).values.project[0], "HF");
});

test("every negative spelling reads as an exclusion", () => {
  for (const text of ["project != INBOX", "project <> inbox", "not project = INBOX", "project not in (INBOX)", "not project in (INBOX)"]) {
    assert.deepEqual(q.excludedValues(state({}, text), spec).project, ["INBOX"], text);
  }
  assert.equal(q.queryRest(state({}, "not (project = HF)"), spec), "not (project = HF)");
});

test("setting exclusions rewrites only that field", () => {
  let s = q.setExcluded(state({}, "due is empty and project != HF"), spec, "project", ["INBOX", "STIG"]);
  assert.equal(s.query, "due is empty and project != INBOX and project != STIG");
  s = q.setExcluded(s, spec, "project", []);
  assert.equal(s.query, "due is empty");
  assert.equal(q.setExcluded(state({}, "p = 4 or p = 3"), spec, "module", ["movies"]).query, "(p = 4 or p = 3) and module != movies");
  assert.equal(q.setExcluded(state({}, "text ~ " + "x".repeat(490)), spec, "project", ["HF"]), null);
});

test("status clauses override the completed switch", () => {
  assert.equal(q.queryPicksStatus("status = done", spec), true);
  assert.equal(q.queryPicksStatus("category = closed and p = 4", spec), true);
  assert.equal(q.queryPicksStatus("status != done", spec), false);
  assert.equal(q.queryPicksStatus(undefined, spec), false);
});
