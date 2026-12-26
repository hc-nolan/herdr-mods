// Run: node --test mods/hyperfix-tasks/view-state.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { loadView, saveView } from "./view-state.js";

function memory() {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)) };
}

test("each tab keeps its own view", () => {
  const storage = memory();
  saveView(storage, { tab: "t1", space: "a" }, { sort: "due" });
  saveView(storage, { tab: "t2", space: "b" }, { sort: "queue" });
  assert.deepEqual(loadView(storage, { tab: "t1", space: "a" }), { sort: "due" });
  assert.deepEqual(loadView(storage, { tab: "t2", space: "b" }), { sort: "queue" });
});

test("a new tab starts from its space's last view", () => {
  const storage = memory();
  saveView(storage, { tab: "t1", space: "a" }, { sort: "due" });
  saveView(storage, { tab: "t2", space: "a" }, { sort: "created" });
  assert.deepEqual(loadView(storage, { tab: "t3", space: "a" }), { sort: "created" });
  assert.deepEqual(loadView(storage, { tab: "t1", space: "a" }), { sort: "due" });
  assert.equal(loadView(storage, { tab: "t3", space: "b" }), null);
});

test("unreadable storage is replaced", () => {
  const storage = memory();
  storage.setItem("views", "not json");
  assert.equal(loadView(storage, { tab: "t1", space: "a" }), null);
  saveView(storage, { tab: "t1", space: "a" }, { sort: "due" });
  assert.deepEqual(loadView(storage, { tab: "t1", space: "a" }), { sort: "due" });
});

test("old tabs are dropped", () => {
  const storage = memory();
  for (let i = 0; i <= 100; i++) saveView(storage, { tab: `t${i}` }, { i });
  assert.equal(loadView(storage, { tab: "t0" }), null);
  assert.deepEqual(loadView(storage, { tab: "t100" }), { i: 100 });
});
