import test from "node:test";
import assert from "node:assert/strict";
import {
  COLORS,
  DEFAULTS,
  analyse,
  buildGroups,
  changedKeys,
  colorOf,
  filterGraph,
  matchesView,
  parseSettings,
  parseViews,
  saveView,
  sideOf,
  weightOf,
  withOpacity,
} from "./display.js";

const nodes = [
  { id: "p", label: "Project" },
  { id: "s", label: "Session", at: "2026-01-01T00:00:00Z" },
  { id: "e", label: "Episode", at: "2026-01-02T00:00:00Z" },
  { id: "old", label: "Fact", closed: true, at: "2026-01-03T00:00:00Z" },
  { id: "new", label: "Fact", at: "2026-02-01T00:00:00Z" },
  { id: "x", label: "Entity" },
];
const edge = (source, type, target) => ({ source, type, target });
const edges = [
  edge("s", "IN_PROJECT", "p"),
  edge("s", "HAS_EPISODE", "e"),
  edge("e", "MENTIONS", "x"),
  edge("new", "ABOUT", "x"),
  edge("new", "IN_SESSION", "s"),
  edge("new", "IN_PROJECT", "p"),
  edge("new", "SUPERSEDES", "old"),
];
const settings = (change) => ({ ...parseSettings(null), ...change });

test("saved settings are checked and clamped, and bad text gives the defaults", () => {
  assert.deepEqual(parseSettings("not json"), { ...DEFAULTS });
  const read = parseSettings(
    JSON.stringify({ sizeMax: 900, colorBy: "mood", hiddenNodes: ["Fact", 3], hideSuperseded: "yes", minEdges: 2 }),
  );
  assert.equal(read.sizeMax, 30);
  assert.equal(read.colorBy, "type");
  assert.deepEqual(read.hiddenNodes, ["Fact"]);
  assert.equal(read.hideSuperseded, false);
  assert.equal(read.minEdges, 2);
});

test("filters drop hidden types, superseded nodes and their edges", () => {
  const shown = filterGraph(nodes, edges, settings({ hiddenNodes: ["Episode"], hideSuperseded: true }));
  assert.deepEqual([...shown.ids], ["p", "s", "new", "x"]);
  assert.ok(shown.edges.every((item) => shown.ids.has(item.source) && shown.ids.has(item.target)));
  const noAbout = filterGraph(nodes, edges, settings({ hiddenEdges: ["ABOUT"] }));
  assert.equal(noAbout.edges.length, edges.length - 1);
  assert.equal(noAbout.ids.size, nodes.length);
});

test("the minimum edge count applies once", () => {
  const shown = filterGraph(nodes, edges, settings({ minEdges: 3 }));
  assert.deepEqual([...shown.ids], ["s", "new"]);
  assert.equal(shown.degree.get("s"), 1);
});

test("size follows edges, mentions, type or a fixed weight", () => {
  const stats = analyse(nodes, edges);
  const shown = filterGraph(nodes, edges, settings());
  const weight = (node, sizeBy) => weightOf(node, settings({ sizeBy }), stats, shown);
  assert.equal(weight(nodes[4], "edges"), 1);
  assert.equal(weight(nodes[5], "mentions"), Math.sqrt(2 / 40));
  assert.equal(weight(nodes[4], "mentions"), 0);
  assert.equal(weight(nodes[4], "fixed"), 0.15);
  assert.equal(weight(nodes[0], "type"), 1);
  assert.equal(weight(nodes[4], "type"), 0.08);
});

test("a square stays between its floor and the grid step", () => {
  const set = settings();
  assert.equal(sideOf(nodes[4], 0, settings({ sizeMin: 1 }), 9, 1), 2.6);
  assert.equal(sideOf(nodes[4], 1, set, 4, 1), 4);
  assert.equal(sideOf(nodes[5], 1, set, 4, 1), 7.6);
  assert.equal(sideOf(nodes[4], 1, set, 0.5, 1), 3);
});

test("cells are projects, with sessions kept together, or types", () => {
  const stats = analyse(nodes, edges);
  const bySession = buildGroups(nodes, stats, "session");
  assert.deepEqual(bySession.map((group) => [group.name, group.nodes.length]), [["p", 6]]);
  assert.equal(bySession[0].nodes.find((node) => node.id === "new").cluster, "s");
  assert.equal(bySession[0].nodes.find((node) => node.id === "p").rank, 2);
  assert.equal(buildGroups(nodes, stats, "project")[0].nodes[4].cluster, "p");
  assert.equal(buildGroups(nodes, stats, "type").length, 5);
});

test("an entity shared between projects sits with the one that mentions it most", () => {
  const list = ["a", "b", "c"].map((id) => ({ id, label: "Fact" })).concat({ id: "x", label: "Entity" });
  const links = [
    edge("a", "IN_PROJECT", "one"),
    edge("b", "IN_PROJECT", "two"),
    edge("c", "IN_PROJECT", "two"),
    ...["a", "b", "c"].map((id) => edge(id, "ABOUT", "x")),
  ];
  const stats = analyse(list.concat({ id: "one", label: "Project" }, { id: "two", label: "Project" }), links);
  assert.equal(stats.info.get("x").home, "two");
});

test("changed settings are the ones that differ from the defaults", () => {
  assert.deepEqual(changedKeys(settings()), []);
  assert.deepEqual(changedKeys(settings({ colorBy: "age", hiddenEdges: ["ABOUT"], hiddenNodes: [] })), ["colorBy", "hiddenEdges"]);
});

test("projects, sessions and times reach the nodes that have none of their own", () => {
  const stats = analyse(nodes, edges);
  assert.equal(stats.info.get("e").project, "p");
  assert.equal(stats.info.get("x").project, "p");
  assert.equal(stats.info.get("x").session, "s");
  assert.equal(stats.info.get("x").time, Date.parse("2026-01-02T00:00:00Z"));
  assert.notEqual(colorOf(nodes[5], settings({ colorBy: "project" }), stats), COLORS.none);
});

test("age runs from the oldest to the newest, and undated nodes are grey", () => {
  const byAge = settings({ colorBy: "age" });
  const stats = analyse(nodes, edges);
  assert.notEqual(colorOf(nodes[1], byAge, stats), colorOf(nodes[4], byAge, stats));
  // By order, so a long quiet stretch does not squash the rest together.
  assert.equal(stats.info.get("e").age, 0.4);
  assert.equal(stats.info.get("new").age, 1);
  const undated = analyse([{ id: "a", label: "Fact" }], []);
  assert.equal(colorOf({ id: "a", label: "Fact" }, byAge, undated), COLORS.none);
});

test("opacity scales and stays in range", () => {
  assert.equal(withOpacity("#000000", 0.5, 4), "#000000ff");
  assert.equal(withOpacity("#000000", 0.5), "#00000080");
});

test("views save by name, match their settings and survive storage", () => {
  let views = saveView([], "wide", settings({ spacing: 2 }));
  views = saveView(views, "types", settings({ groupBy: "type" }));
  views = saveView(views, "wide", settings({ spacing: 3 }));
  assert.deepEqual(views.map((view) => view.name), ["wide", "types"]);
  const read = parseViews(JSON.stringify(views));
  assert.deepEqual(read, views);
  assert.ok(matchesView(read[0], settings({ spacing: 3 })));
  assert.ok(!matchesView(read[0], settings()));
  assert.deepEqual(parseViews("not json"), []);
  assert.deepEqual(parseViews('{"name":"x"}'), []);
  const old = parseViews('[{"name":"x","settings":{"groupBy":"mood"}}, {}]')[0];
  assert.equal(old.settings.groupBy, "session");
  assert.ok(matchesView(old, settings(), "/some/project"));
  // Settings from before the side panel became a menu kept whether it was open.
  assert.equal("open" in parseSettings('{"open":false}'), false);
  const kept = saveView([], "one", settings(), "/a")[0];
  assert.ok(matchesView(kept, settings(), "/a"));
  assert.ok(!matchesView(kept, settings(), ""));
});
