import { test } from "node:test";
import assert from "node:assert/strict";
import { treeRows, tabsOf, tabTitle, folderKey, rootEntry, rootPath } from "./folders.js";

const homes = { "": "/home/u" };
const tab = (id, folder, extra = {}) => ({ id, space: "s", machine: null, folder, status: null, active: false, ...extra });
const dir = (name) => ({ name, dir: true });
const file = (name) => ({ name, dir: false });
const listings = (folders, machine = null) => new Map(Object.entries(folders)
  .map(([path, entries]) => [folderKey(machine, path), entries === null ? { entries: [], missing: true } : { entries }]));
const shape = (rows) => rows.filter((r) => r.type !== "note")
  .map((r) => `${r.depth}:${r.type === "tab" ? r.id : r.type === "file" ? r.name : r.label}`);
const build = (tabs, options) => treeRows(tabs, { homes, ...options });

test("a root shows with no terminals, without its files or folders", () => {
  const { rows, wanted } = build([], { listings: listings({ "/home/u": [file("z.md"), dir("a")] }) });
  assert.deepEqual(shape(rows), ["0:~"]);
  assert.deepEqual([...wanted], [folderKey(null, "/home/u")]);
});

test("files show on request where a terminal is, hidden ones out", () => {
  const list = listings({ "/home/u": [file("z.md"), dir("b"), dir(".config"), dir("a"), file(".rc")] });
  const here = [tab("t", "/home/u")];
  const closed = build(here, { listings: list }).rows;
  assert.deepEqual(closed.slice(2).map((r) => [r.type, r.count, r.folded]), [["files", 1, true]]);
  const open = { [closed.at(-1).id]: true };
  assert.deepEqual(shape(build(here, { listings: list, open }).rows.filter((r) => r.type !== "files")), ["0:~", "1:t", "1:z.md"]);
  assert.deepEqual(shape(build(here, { listings: list, open, hidden: true }).rows.filter((r) => r.type !== "files")),
    ["0:~", "1:t", "1:.rc", "1:z.md"]);
});

test("a folder that couldn't be listed says so", () => {
  const list = new Map([[folderKey(null, "/home/u"), { entries: [], failed: true }]]);
  const { rows } = build([tab("t", "/home/u")], { listings: list });
  assert.equal(rows.at(-1).text, "Couldn't list files");
});

test("the way to a terminal opens, listed or not, through hidden folders", () => {
  const { rows, wanted } = build([tab("t", "/home/u/.config/app")], { listings: listings({ "/home/u": [] }) });
  assert.deepEqual(shape(rows), ["0:~", "1:.config", "2:app", "3:t"]);
  assert.ok(wanted.has(folderKey(null, "/home/u/.config/app")));
});

test("a folder the person closed stays closed and keeps status and selection", () => {
  const tabs = [tab("t", "/home/u/a/b", { status: "blocked", active: true })];
  const open = { [JSON.stringify([null, "/home/u", "/home/u/a"])]: false };
  const { rows } = build(tabs, { open });
  assert.deepEqual(shape(rows), ["0:~", "1:a"]);
  assert.deepEqual([rows[1].status, rows[1].active, rows[1].count], ["blocked", true, 1]);
});

test("a root inside another has the terminals", () => {
  const list = listings({ "/home/u": [dir("repos")], "/home/u/repos": [dir("x")] });
  const { rows } = build([tab("t", "/home/u/repos/x")], { roots: ["~", "~/repos"], listings: list });
  assert.deepEqual(shape(rows), ["0:~", "0:~/repos", "1:x", "2:t"]);
});

test("folders outside every root show while they have a terminal", () => {
  const tabs = [tab("a", "/srv/app"), tab("b", "/srv/app/sub"), tab("c", "/opt")];
  const { rows } = build(tabs, {});
  assert.deepEqual(shape(rows), ["0:~", "0:/opt", "1:c", "0:/srv/app", "1:a", "1:sub", "2:b"]);
});

test("a terminal above home doesn't swallow other folders", () => {
  const { rows } = build([tab("top", "/"), tab("s", "/srv")], { roots: [] });
  assert.deepEqual(shape(rows), ["0:/", "1:top", "0:/srv", "1:s"]);
});

test("a missing root is hidden unless a terminal is there", () => {
  const list = listings({ "/home/u/gone": null });
  const gone = build([], { roots: ["~/gone"], listings: list });
  assert.deepEqual(shape(gone.rows), []);
  assert.deepEqual([...gone.wanted], [folderKey(null, "/home/u/gone")]);
  assert.deepEqual(shape(build([tab("t", "/home/u/gone")], { roots: ["~/gone"], listings: list }).rows), ["0:~/gone", "1:t"]);
});

test("machines don't mix, and tabs without a folder go last", () => {
  const { rows } = build([tab("mod", ""), tab("r", "/h/r/p", { machine: "m" })],
    { machines: [null, "m"], homes: { "": "/home/u", m: "/h/r" } });
  assert.deepEqual(shape(rows), ["0:~", "0:Other", "1:mod", "0:~", "1:p", "2:r"]);
});

test("roots are kept relative to home", () => {
  assert.equal(rootEntry("/home/u/repos", "/home/u"), "~/repos");
  assert.equal(rootEntry("/home/user2", "/home/u"), "/home/user2");
  assert.equal(rootPath("~", "/home/u"), "/home/u");
  assert.equal(rootPath("~/x", null), null);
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

test("status marks and paths don't name a tab", () => {
  const program = { name: "zsh", key: "shell" };
  assert.equal(tabTitle({ name: "1" }, { title: "[ ! ] Fix it", program }), "Fix it");
  assert.equal(tabTitle({ name: "1" }, { title: "C:\\Users\\u", program }), "zsh");
});

test("files carry git marks, and a deleted one keeps its row", () => {
  const list = listings({ "/home/u": [file("a"), file("b")] });
  const marks = new Map([[folderKey(null, "/home/u"), { a: "M", c: "D", ".d": "D" }]]);
  const here = [tab("t", "/home/u")];
  const closed = build(here, { listings: list, marks });
  assert.deepEqual([...closed.opened], [folderKey(null, "/home/u")]);
  assert.equal(closed.rows.at(-1).count, 3);
  const { rows } = build(here, { listings: list, marks, open: { [closed.rows.at(-1).id]: true } });
  assert.deepEqual(rows.filter((r) => r.type === "file").map((r) => [r.name, r.mark, r.gone]),
    [["a", "M", false], ["b", null, false], ["c", "D", true]]);
});
