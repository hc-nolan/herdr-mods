import { test } from "node:test";
import assert from "node:assert/strict";
import { repoName, repoOf, spaceFor } from "./repos.js";

const repo = { key: "/r/api/.git", name: "api" };
const keys = new Map([["/r/api", repo.key], ["/r/api.wt/x", repo.key], ["/r/web", "/r/web/.git"]]);
const space = (id, name, extra = {}) => ({ id, name, machine: null, active: false, ...extra });
const tab = (id, folder) => ({ space: id, folder });

test("a repo is named after the folder holding it", () => {
  assert.equal(repoName("/r/api/.git"), "api");
  assert.equal(repoName("/r/api/.bare"), "api");
  assert.equal(repoName("/r/api.git"), "api");
});

test("a folder outside git, or one git can't be asked about, is its own", async () => {
  const own = { key: "/tmp/notes", name: "notes" };
  assert.deepEqual(await repoOf(async () => ({ code: 128, stdout: "" }), "/tmp/notes", null), own);
  assert.deepEqual(await repoOf(async () => { throw new Error("away"); }, "/tmp/notes", null), own);
  assert.deepEqual(await repoOf(async () => ({ code: 0, stdout: "/r/api/.git\n" }), "/r/api/src", null), repo);
});

test("a space with only that repo's terminals is its space, worktrees and mod tabs included", () => {
  const spaces = [space("a", "web"), space("b", "feature")];
  const tabs = [tab("a", "/r/web"), tab("b", "/r/api.wt/x"), tab("b", "")];
  assert.equal(spaceFor(spaces, tabs, null, repo, keys).id, "b");
});

test("a shared space is not joined unless it is called after the repo", () => {
  const tabs = [tab("a", "/r/api"), tab("a", "/r/web")];
  assert.equal(spaceFor([space("a", "web")], tabs, null, repo, keys), undefined);
  assert.equal(spaceFor([space("a", "api")], tabs, null, repo, keys).id, "a");
});

test("the shown space wins, and another machine's never counts", () => {
  const spaces = [space("a", "api"), space("b", "api", { active: true }), space("c", "api", { machine: "desk" })];
  assert.equal(spaceFor(spaces, [], null, repo, keys).id, "b");
  assert.equal(spaceFor(spaces, [], "vps", repo, keys), undefined);
});
