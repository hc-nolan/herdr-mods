import { test } from "node:test";
import assert from "node:assert/strict";
import { folderRows, tabsOf, tabTitle } from "./folders.js";
import { folderKey } from "./tree.js";

const homes = { "": "/home/u" };
const tab = (id, folder, extra = {}) => ({ id, space: "s", machine: null, folder, status: null, active: false, ...extra });
const shape = (rows) => rows.map((r) => `${r.depth}:${r.type === "tab" ? r.id : r.label}`);

test("tabs sit under their folder, with shared parents made up", () => {
  const rows = folderRows([tab("a", "/home/u/r/dev/a"), tab("b", "/home/u/r/dev/b"), tab("m", "/home/u/r/gh/x/m")], { homes });
  assert.deepEqual(shape(rows), ["0:dev", "1:a", "2:a", "1:b", "2:b", "0:m", "1:m"]);
});

test("a parent with tabs of its own lists them before its folders", () => {
  const rows = folderRows([tab("sub", "/home/u/r/a"), tab("top", "/home/u/r")], { homes });
  assert.deepEqual(shape(rows), ["0:r", "1:top", "1:a", "2:sub"]);
});

test("folding hides what's inside but keeps its status and selection", () => {
  const tabs = [tab("a", "/home/u/r/a", { status: "blocked" }), tab("b", "/home/u/r/b", { active: true }), tab("z", "/home/u/z")];
  const rows = folderRows(tabs, { homes, folded: new Set([folderKey(null, "/home/u/r")]) });
  assert.deepEqual(shape(rows), ["0:r", "0:z", "1:z"]);
  assert.equal(rows[0].status, "blocked");
  assert.equal(rows[0].active, true);
});

test("pinned folders stay with no tabs", () => {
  assert.deepEqual(shape(folderRows([], { homes, pins: [folderKey(null, "/home/u/r/a")] })), ["0:a"]);
});

test("worktrees sit under their checkout; tabs without a folder go last", () => {
  const git = { [folderKey(null, "/home/u/app")]: { repo: "app" },
    [folderKey(null, "/home/u/app.wt/1")]: { repo: "app", linked: true } };
  const rows = folderRows([tab("mod", ""), tab("w", "/home/u/app.wt/1"), tab("main", "/home/u/app")], { homes, git });
  assert.deepEqual(shape(rows), ["0:app", "1:main", "1:1", "2:w", "0:Other", "1:mod"]);
});

test("a tab takes its first terminal's folder", () => {
  const spaces = [{ id: "s", active: true, tabs: [{ id: "t", name: "1", active: true }] }];
  const [t] = tabsOf(spaces, [{ tab: "t", cwd: null }, { tab: "t", cwd: "/x/", title: "✳ Fix it", terminal: "t1" }]);
  assert.equal(t.folder, "/x");
  assert.equal(t.title, "Fix it");
  assert.equal(t.active, true);
});

test("a shell's folder title gives way to the program's name", () => {
  const program = { name: "zsh", key: "shell" };
  assert.equal(tabTitle({ name: "1" }, { title: "u@dev:~/r", program }), "zsh");
  assert.equal(tabTitle({ name: "api", named: true }, { title: "x", program }), "api");
});

test("the shown tab's folder is marked, folded or not, at any depth", () => {
  const tabs = [tab("a", "/home/u/r/dev/a", { active: true }), tab("b", "/home/u/r/dev/b"), tab("top", "/home/u/r")];
  const here = (folded) => folderRows(tabs, { homes, folded: new Set(folded) })
    .filter((r) => r.here).map((r) => r.label);
  assert.deepEqual(here([]), ["a"]);
  assert.deepEqual(here([folderKey(null, "/home/u/r/dev")]), ["dev"]);
  assert.deepEqual(here([folderKey(null, "/home/u/r")]), ["r"]);
});

test("status marks and paths don't name a tab", () => {
  const program = { name: "zsh", key: "shell" };
  assert.equal(tabTitle({ name: "1" }, { title: "[ ! ] Fix it", program }), "Fix it");
  assert.equal(tabTitle({ name: "1" }, { title: "C:\\Users\\u", program }), "zsh");
});
