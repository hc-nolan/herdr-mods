import { test } from "node:test";
import assert from "node:assert/strict";
import { Places } from "./places.js";

const settle = () => new Promise(setImmediate);

test("a folder is called after its repo once git answers, asked once", async () => {
  let asked = 0, changed = 0;
  const places = new Places(async () => { asked++; return { code: 0, stdout: "/r/api/.git\n" }; }, () => changed++);
  assert.equal(places.name(null, "/r/api.wt/x"), "x");
  await settle();
  assert.equal(places.name(null, "/r/api.wt/x"), "api");
  assert.deepEqual([asked, changed], [1, 1]);
});

test("outside git the folder names it; an unreachable machine is asked again", async () => {
  let asked = 0;
  const places = new Places(async (_c, _a, { on }) => {
    asked++;
    if (on) throw new Error("away");
    return { code: 128, stdout: "" };
  }, () => assert.fail("nothing changed"));
  places.name(null, "/tmp/notes");
  places.name("dev", "/tmp/notes");
  await settle();
  assert.equal(places.name(null, "/tmp/notes"), "notes");
  places.name("dev", "/tmp/notes");
  assert.equal(asked, 3);
});
