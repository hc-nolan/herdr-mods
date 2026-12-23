import { test } from "node:test";
import assert from "node:assert/strict";
import { plainTerminals, terminalStatus } from "./terminals.js";

const shell = (address, fg = 1, extra = {}) => ({
  address, state: "live", status: null, pid: 1, foreground: { pid: fg, name: fg === 1 ? "zsh" : "make" },
  program: { name: "zsh", shell: true }, labels: {}, ...extra,
});
const pane = terminal => ({ pane: `p-${terminal}`, terminal, tab: "tb", title: "", name: null, focused: false });
const spaces = [{ id: "s", name: "api", tabs: [{ id: "tb", name: "1" }] }];
const list = (terminals, agents = []) => plainTerminals(terminals, terminals.map(k => pane(k.address)), spaces, agents);

test("a shell at its prompt is idle, one running a command is working", () => {
  assert.equal(terminalStatus(shell("a")), "idle");
  assert.equal(terminalStatus(shell("a", 2)), "working");
});

test("without a foreground report a shell is idle", () => {
  assert.equal(terminalStatus(shell("a", 1, { foreground: null })), "idle");
});

test("a program that isn't a shell is working", () => {
  assert.equal(terminalStatus(shell("a", 1, { program: { name: "nvim", shell: false } })), "working");
});

test("a reported status wins", () => {
  assert.equal(terminalStatus(shell("a", 2, { status: "idle" })), "idle");
  assert.equal(terminalStatus(shell("a", 1, { status: "error" })), "blocked");
});

test("entries are named by their space and what runs in them", () => {
  const [idle, busy] = list([shell("a"), shell("b", 2)]);
  assert.deepEqual([idle.space_name, idle.what, idle.status], ["api", "zsh", "idle"]);
  assert.deepEqual([busy.what, busy.status], ["make", "working"]);
});

test("a pane name, then a tab name someone gave, beats the program", () => {
  const named = [{ id: "s", name: "api", tabs: [{ id: "tb", name: "FFmpeg", named: true }] }];
  const what = p => plainTerminals([shell("a", 2)], [p], named, [])[0].what;
  assert.equal(what(pane("a")), "FFmpeg");
  assert.equal(what({ ...pane("a"), name: "encode" }), "encode");
});

test("agents, finished and hidden terminals are left out", () => {
  assert.deepEqual(list([shell("a"), shell("b", 1, { state: "finished" })], [{ address: "a" }]), []);
  assert.deepEqual(plainTerminals([shell("c")], [], spaces, []), []);
});
