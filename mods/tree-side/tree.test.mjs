import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange, sharedParents, folderKey } from "./tree.js";

const homes = { "": "/home/u" };
const space = (id, folder, extra = {}) => ({ id, machine: null, folder, repo: null, linked: false, ...extra });
const shape = (list) => arrange(list, homes).map((e) => `${e.depth}:${e.id}`);
const wanted = (list) => [...sharedParents(list, homes).values()].filter((g) => !g.exists).map((g) => g.folder);

test("nests spaces by folder, keeping sibling order", () => {
  assert.deepEqual(
    shape([space("b", "/home/u/r/dev/b"), space("x", "/home/u/x"), space("dev", "/home/u/r/dev"), space("a", "/home/u/r/dev/a/")]),
    ["0:x", "0:dev", "1:b", "1:a"],
  );
});

test("home never holds other spaces", () => {
  assert.deepEqual(shape([space("home", "/home/u"), space("a", "/home/u/a")]), ["0:home", "0:a"]);
});

test("asks for a shared parent once it has two folders", () => {
  assert.deepEqual(wanted([space("a", "/home/u/r/dev/a")]), []);
  assert.deepEqual(wanted([space("a", "/home/u/r/dev/a"), space("a2", "/home/u/r/dev/a")]), []);
  assert.deepEqual(wanted([space("a", "/home/u/r/dev/a"), space("b", "/home/u/r/dev/b")]), ["/home/u/r/dev"]);
});

test("asks again one level up, and not for a parent that exists", () => {
  const list = [space("dev", "/home/u/r/dev"), space("apps", "/home/u/r/apps"),
    space("a", "/home/u/r/dev/a"), space("b", "/home/u/r/dev/b")];
  assert.deepEqual(wanted(list), ["/home/u/r"]);
  assert.equal(sharedParents(list, homes).get(folderKey(null, "/home/u/r/dev")).exists, true);
});

test("never asks for home or above, or without knowing home", () => {
  assert.deepEqual(wanted([space("a", "/home/u/a"), space("b", "/home/u/b")]), []);
  assert.deepEqual(wanted([space("a", "/home/u"), space("b", "/home/v")]), []);
  assert.equal(sharedParents([space("a", "/s/a", { machine: "m" }), space("b", "/s/b", { machine: "m" })], homes).size, 0);
});

test("worktrees sit under their checkout and don't ask for a parent", () => {
  const list = [space("w1", "/home/u/r/app.wt/1", { repo: "app", linked: true }),
    space("app", "/home/u/r/app", { repo: "app" }),
    space("w2", "/home/u/r/app.wt/2", { repo: "app", linked: true })];
  assert.deepEqual(shape(list), ["0:app", "1:w1", "1:w2"]);
  assert.deepEqual(wanted(list), []);
});

test("machines don't mix", () => {
  assert.deepEqual(shape([space("dev", "/home/u/r"), space("a", "/home/u/r/a", { machine: "m" })]), ["0:dev", "0:a"]);
});
