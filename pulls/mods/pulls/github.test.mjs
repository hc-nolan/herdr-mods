import test from "node:test";
import assert from "node:assert/strict";
import { pullsArgs, parsePulls } from "./github.js";

const node = (id, more = {}) => ({
  id, number: 1, title: "t", url: "u", state: "OPEN", updatedAt: "2026-12-01T00:00:00Z",
  headRefName: "h", baseRefName: "main", author: { login: "me" },
  repository: { nameWithOwner: "me/r" }, headRepository: { nameWithOwner: "me/r" },
  comments: { totalCount: 2 }, ...more,
});
const ok = (data, more = {}) => ({ code: 0, stdout: JSON.stringify({ data, ...more }), stderr: "" });
const search = (...nodes) => ({ issueCount: nodes.length, nodes });

test("each status asks for its own state", () => {
  assert.ok(pullsArgs("open", 5).includes("own=is:pr is:open user:@me sort:updated-desc"));
  assert.ok(pullsArgs("discarded", 5).includes("review=is:pr is:closed is:unmerged review-requested:@me sort:updated-desc"));
});

test("a pull found twice is listed once, newest first", () => {
  const b = node("b", { updatedAt: "2026-12-02T00:00:00Z" });
  const r = parsePulls(ok({ own: search(node("a"), b), involved: search(b), review: search() }), "open", 10);
  assert.deepEqual(r.pulls.map((p) => p.id), ["gh-b", "gh-a"]);
  assert.equal(r.error, null);
  assert.equal(r.capped, false);
});

test("closed, deleted fork and deleted author", () => {
  const n = node("a", { state: "CLOSED", headRepository: null, author: null });
  const [p] = parsePulls(ok({ own: search(n) }), "discarded", 10).pulls;
  assert.deepEqual([p.status, p.sourcePath, p.author], ["DISCARDED", "me/r", "ghost"]);
});

test("the list is cut at the limit and says so", () => {
  const r = parsePulls(ok({ own: search(node("a"), node("b")) }), "open", 1);
  assert.equal(r.pulls.length, 1);
  assert.equal(r.capped, true);
});

test("signed out, offline and partial results", () => {
  assert.match(parsePulls({ code: 4, stdout: "", stderr: "x" }, "open", 1).error, /gh auth login/);
  const offline = parsePulls({ code: 1, stdout: "", stderr: "error connecting\n" }, "open", 1);
  assert.deepEqual([offline.failed, offline.error], [true, "error connecting"]);
  const partial = parsePulls({ ...ok({ own: search(node("a")), involved: null }, { errors: [{ message: "SAML" }] }), code: 1 }, "open", 5);
  assert.deepEqual([partial.failed, partial.error, partial.pulls.length], [false, "SAML", 1]);
});

test("a pull whose state moved on since GitHub indexed it is left out", () => {
  const r = parsePulls(ok({ own: search(node("a"), node("b", { state: "MERGED" })) }), "open", 5);
  assert.deepEqual(r.pulls.map((p) => p.id), ["gh-a"]);
});

test("the last commit's check rollup is the badge", () => {
  const rolled = (id, state) => node(id, { commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] } });
  const r = parsePulls(ok({ own: search(rolled("a", "FAILURE"), rolled("b", null)) }), "open", 5);
  assert.deepEqual(r.pulls.map((p) => p.checks), ["failed", null]);
});
