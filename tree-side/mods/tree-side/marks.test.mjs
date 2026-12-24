import { test } from "node:test";
import assert from "node:assert/strict";
import { Marks } from "./marks.js";
import { folderKey } from "./folders.js";

const a = folderKey(null, "/a"), b = folderKey(null, "/b"), far = folderKey("m", "/c");
const git = { [a]: { top: "/a" }, [b]: { top: "/b" }, [far]: { top: "/c" } };

// A Marks whose runs finish when the test says so.
function setup() {
  const clock = { now: 100000 }, reads = [];
  const marks = new Marks((top, folders) => new Promise((resolve) => reads.push({ top,
    finish: (mark) => resolve(new Map(folders.map((f) => [f, { x: mark }]))) })), () => clock.now);
  const due = (keys, extra = {}) => marks.due({ now: clock.now, opened: new Set(keys), git, online: () => true, active: true, ...extra });
  const settle = async (keys, mark = "M", extra) => {
    const runs = due(keys, extra);
    for (const read of reads.splice(0)) read.finish(mark);
    await Promise.all(runs);
    return runs.length;
  };
  return { clock, reads, marks, due, settle };
}

test("one run at a time on a machine, and every worktree gets its turn", async () => {
  const { marks, settle, clock } = setup();
  assert.equal(await settle([a, b, far]), 2); // one here, one there
  clock.now += 1;
  assert.equal(await settle([a, b, far]), 1);
  assert.deepEqual([...marks.byFolder.keys()].sort(), [a, b, far].sort());
});

test("a folder closed and reopened is read again at once", async () => {
  const { marks, settle } = setup();
  await settle([a]);
  assert.equal(await settle([]), 0);
  assert.equal(marks.byFolder.size, 0);
  assert.equal(await settle([a]), 1);
  assert.deepEqual(marks.byFolder.get(a), { x: "M" });
});

test("no second run beside one in flight, and a closed folder gets nothing from it", async () => {
  const { marks, reads, due } = setup();
  const [run] = due([a]);
  assert.equal(due([]).length, 0);
  assert.equal(due([a]).length, 0);
  due([]);
  reads[0].finish("M");
  await run;
  assert.equal(marks.byFolder.size, 0);
});

test("a change during a run is read again", async () => {
  const { marks, reads, due, settle } = setup();
  const [run] = due([a]);
  marks.stale();
  reads.splice(0)[0].finish("M");
  await run;
  assert.equal(await settle([a], "A"), 1);
  assert.deepEqual(marks.byFolder.get(a), { x: "A" });
});

test("marks go when a folder stops being a repo, and stay while its machine is away", async () => {
  const { marks, settle } = setup();
  await settle([a, far]);
  await settle([a, far], "M", { git: { ...git, [a]: null }, online: () => false });
  assert.deepEqual([...marks.byFolder.keys()], [far]);
});

test("marks refresh when old, and a slow repo is asked less often", async () => {
  const { reads, due, settle, clock } = setup();
  await settle([a]);
  clock.now += 5001;
  const [slow] = due([a]);
  clock.now += 4000;
  reads.splice(0)[0].finish("M");
  await slow;
  clock.now += 19000;
  assert.equal(await settle([a]), 0);
  clock.now += 1001;
  assert.equal(await settle([a]), 1);
});
