import { test } from "node:test";
import assert from "node:assert/strict";
import { pinFor, syncPins } from "./pins.js";

const space = (id, folder, extra = {}) => ({ id, folder, name: folder.split("/").pop(), ...extra });
const ready = () => true;
const pin = pinFor(space("a", "/h/a"), "/h/a", "ansi2", 0);

test("a pinned space that closed is kept", () => {
  assert.deepEqual(syncPins([pin], [], ready).closed, [pin]);
});

test("nothing counts as closed while its machine is loading", () => {
  assert.deepEqual(syncPins([pin], [], () => false).closed, []);
});

test("a space made in the folder takes the pin and its color", () => {
  const out = syncPins([pin], [space("b", "/h/a/")], ready);
  assert.equal(out.pins[0].id, "b");
  assert.deepEqual(out.adopted, [{ id: "b", color: "ansi2" }]);
  assert.deepEqual(out.closed, []);
});

test("another machine's folder doesn't take it", () => {
  assert.equal(syncPins([pin], [space("b", "/h/a", { machine: "m" })], ready).closed.length, 1);
});

test("only a name of its own is custom and follows renames", () => {
  assert.equal(pin.custom, false);
  const named = pinFor(space("a", "/h/a", { name: "api" }), "/h/a", "ansi2", 0);
  assert.equal(named.custom, true);
  assert.equal(syncPins([named], [space("a", "/h/a", { name: "web" })], ready).pins[0].name, "web");
});
