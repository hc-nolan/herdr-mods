// What the side panel controls, as plain functions of the graph: which nodes
// and edges are shown, how nodes group into cells, how big and what colour each
// square is, and the saved views of all that.

export const NODE_TYPES = ["Fact", "Procedure", "Doctrine", "Episode", "Entity", "Session", "Project"];
// The default colours, which `theme()` overrides in the view. Red is kept for
// superseded memories.
export const COLORS = {
  types: {
    Fact: "#6c99bb",
    Procedure: "#8fa15b",
    Doctrine: "#e5b567",
    Episode: "#b86a9f",
    Entity: "#808080",
    Session: "#d0d0d0",
    Project: "#7dd6cf",
  },
  palette: ["#6c99bb", "#e5b567", "#8fa15b", "#b86a9f", "#7dd6cf", "#d0d0d0", "#c98a5a", "#808080"],
  // Oldest first, for few enough shades that a large graph batches by colour.
  age: ["#3b4f5e", "#4d6e87", "#6c99bb", "#a9c4d8", "#d9e6ef"],
  none: "#808080",
};
// How big each type is, from 0 to 1, when size follows the type.
const TYPE_WEIGHT = { Entity: 0.12, Session: 0.7, Project: 1, Episode: 0.05 };
export const SHAPES = ["tiles", "circles"];
export const GROUP_MODES = ["session", "project", "type"];
export const SIZE_MODES = ["type", "fixed", "edges", "mentions"];
export const COLOR_MODES = ["type", "project", "session", "age"];
export const LABEL_MODES = ["auto", "always", "off"];
export const RANGES = {
  spacing: { min: 0.5, max: 3, step: 0.25 },
  sizeMin: { min: 1, max: 20, step: 0.5 },
  sizeMax: { min: 2, max: 30, step: 0.5 },
  minEdges: { min: 0, max: 20, step: 1 },
  edgeWidth: { min: 0.25, max: 4, step: 0.25 },
  edgeOpacity: { min: 0.1, max: 3, step: 0.1 },
  labelZoom: { min: 30, max: 400, step: 10 },
};
export const DEFAULTS = Object.freeze({
  open: true,
  shape: "tiles",
  groupBy: "session",
  spacing: 1,
  sizeBy: "edges",
  sizeMin: 3,
  sizeMax: 18,
  colorBy: "type",
  hiddenNodes: [],
  hiddenEdges: [],
  minEdges: 0,
  hideSuperseded: false,
  edgeWidth: 1,
  edgeOpacity: 1,
  labels: "auto",
  labelZoom: 120,
});

/** Settings from their saved text. Anything missing or invalid takes its default. */
export function parseSettings(text) {
  let saved = {};
  try {
    saved = JSON.parse(text) || {};
  } catch {
    // Nothing saved yet, or not ours.
  }
  const out = { ...DEFAULTS, hiddenNodes: [], hiddenEdges: [] };
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = saved[key];
    if (Array.isArray(fallback)) {
      if (Array.isArray(value)) out[key] = value.filter((item) => typeof item === "string");
    } else if (RANGES[key]) {
      if (Number.isFinite(value)) out[key] = Math.min(RANGES[key].max, Math.max(RANGES[key].min, value));
    } else if (typeof value === typeof fallback) {
      out[key] = value;
    }
  }
  if (!SIZE_MODES.includes(out.sizeBy)) out.sizeBy = DEFAULTS.sizeBy;
  if (!COLOR_MODES.includes(out.colorBy)) out.colorBy = DEFAULTS.colorBy;
  if (!LABEL_MODES.includes(out.labels)) out.labels = DEFAULTS.labels;
  if (!SHAPES.includes(out.shape)) out.shape = DEFAULTS.shape;
  if (!GROUP_MODES.includes(out.groupBy)) out.groupBy = DEFAULTS.groupBy;
  return out;
}

/** Settings that move nodes, so changing one lays the graph out again. */
export const LAYOUT_KEYS = ["shape", "groupBy", "spacing"];

// A view is every setting but whether the panel is open, plus the project: ""
// for all of them. Views saved before projects were kept have none.
function viewOf(settings, project) {
  const { open, ...view } = settings;
  return typeof project === "string" ? { ...view, project } : view;
}

const readView = (saved) => viewOf(parseSettings(JSON.stringify(saved ?? {})), saved?.project);

/** Saved views ({ name, settings }) from their stored text. */
export function parseViews(text) {
  let saved = [];
  try {
    saved = JSON.parse(text);
  } catch {
    // Nothing saved yet, or not ours.
  }
  if (!Array.isArray(saved)) return [];
  return saved
    .filter((item) => item && typeof item.name === "string" && item.name)
    .map((item) => ({ name: item.name, settings: readView(item.settings) }));
}

/** The views with this one saved under `name`, replacing any of that name. */
export function saveView(views, name, settings, project) {
  const view = { name, settings: readView({ ...settings, project }) };
  const at = views.findIndex((item) => item.name === name);
  return at < 0 ? [...views, view] : views.map((item, i) => (i === at ? view : item));
}

/** Whether the settings and project are exactly what the view saved. */
export function matchesView(view, settings, project) {
  const kept = view.settings.project === undefined ? undefined : project;
  return JSON.stringify(view.settings) === JSON.stringify(readView({ ...settings, project: kept }));
}

function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// The one value every neighbour agrees on, else null.
function only(values) {
  let found = null;
  for (const value of values) {
    if (!value) continue;
    if (found && found !== value) return null;
    found = value;
  }
  return found;
}

/** Facts about each node that the panel sizes and colours by. They come from the
 *  whole graph, so filtering never changes a node's colour. */
export function analyse(nodes, edges) {
  const info = new Map(
    nodes.map((node) => {
      const at = Date.parse(node.at || "");
      return [
        node.id,
        {
          mentions: 0,
          project: node.label === "Project" ? node.id : null,
          session: node.label === "Session" ? node.id : null,
          time: Number.isFinite(at) ? at : null,
          near: [],
        },
      ];
    }),
  );
  for (const { source, target, type } of edges) {
    const a = info.get(source);
    const b = info.get(target);
    if (!a || !b) continue;
    a.near.push(b);
    b.near.push(a);
    if (type === "MENTIONS" || type === "ABOUT") b.mentions += 1;
    else if (type === "IN_PROJECT") a.project = target;
    else if (type === "IN_SESSION") a.session = target;
    else if (type === "HAS_EPISODE") b.session = source;
  }
  // An episode is in its session's project.
  for (const item of info.values()) {
    if (!item.project && item.session) item.project = info.get(item.session)?.project ?? null;
  }
  // Entities and projects have no time or home of their own.
  const borrowed = [];
  for (const node of nodes) {
    if (node.label !== "Entity" && node.label !== "Project") continue;
    const item = info.get(node.id);
    const times = item.near.map((other) => other.time).filter((time) => time !== null);
    borrowed.push([
      item,
      {
        time: times.reduce((a, b) => Math.min(a, b), Infinity),
        project: item.project || only(item.near.map((other) => other.project)),
        session: only(item.near.map((other) => other.session)),
      },
    ]);
  }
  for (const [item, { time, project, session }] of borrowed) {
    if (item.time === null && Number.isFinite(time)) item.time = time;
    item.project = project;
    item.session = session;
  }

  for (const item of info.values()) item.home = item.project;
  const votes = new Map();
  for (const { source, target } of edges) {
    const to = info.get(target);
    const project = info.get(source)?.project;
    if (!to || to.home || !project) continue;
    const count = votes.get(target) || votes.set(target, new Map()).get(target);
    count.set(project, (count.get(project) || 0) + 1);
  }
  for (const [id, count] of votes) {
    info.get(id).home = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  }

  const sizes = new Map();
  let oldest = Infinity;
  let newest = -Infinity;
  for (const item of info.values()) {
    delete item.near;
    if (item.project) sizes.set(item.project, (sizes.get(item.project) || 0) + 1);
    if (item.time !== null) {
      oldest = Math.min(oldest, item.time);
      newest = Math.max(newest, item.time);
    }
  }
  // Age is a node's place in the order, not on the calendar: imports record
  // thousands of nodes within minutes, which a date scale would paint alike.
  const times = [...info.values()].map((item) => item.time).filter((time) => time !== null);
  times.sort((a, b) => a - b);
  const place = new Map();
  times.forEach((time, i) => {
    if (!place.has(time)) place.set(time, times.length > 1 ? i / (times.length - 1) : 1);
  });
  for (const item of info.values()) item.age = item.time === null ? null : place.get(item.time);
  // The biggest projects get colours of their own.
  const projects = [...sizes.keys()].sort((a, b) => sizes.get(b) - sizes.get(a) || (a < b ? -1 : 1));
  const projectRank = new Map(projects.map((id, i) => [id, i]));
  return { info, projects, projectRank, oldest, newest };
}

/** The nodes and edges that pass the filters. */
export function filterGraph(nodes, edges, settings) {
  const hiddenNodes = new Set(settings.hiddenNodes);
  const hiddenEdges = new Set(settings.hiddenEdges);
  let shown = nodes.filter((node) => !hiddenNodes.has(node.label) && !(settings.hideSuperseded && node.closed));
  let ids = new Set(shown.map((node) => node.id));
  const between = (edge) => ids.has(edge.source) && ids.has(edge.target);
  let links = edges.filter((edge) => !hiddenEdges.has(edge.type) && between(edge));
  const count = () => {
    const degree = new Map();
    for (const { source, target } of links) {
      degree.set(source, (degree.get(source) || 0) + 1);
      degree.set(target, (degree.get(target) || 0) + 1);
    }
    return degree;
  };
  let degree = count();
  // One pass, so a node may end up with fewer edges than the minimum once its
  // neighbours are gone. Repeating it would empty sparse graphs.
  if (settings.minEdges > 0) {
    shown = shown.filter((node) => (degree.get(node.id) || 0) >= settings.minEdges);
    ids = new Set(shown.map((node) => node.id));
    links = links.filter(between);
    degree = count();
  }
  const edgesOf = new Map();
  for (const edge of links) {
    for (const id of [edge.source, edge.target]) {
      const list = edgesOf.get(id);
      if (list) list.push(edge);
      else edgesOf.set(id, [edge]);
    }
  }
  let mostEdges = 0;
  for (const value of degree.values()) mostEdges = Math.max(mostEdges, value);
  return { nodes: shown, edges: links, ids, edgesOf, degree, mostEdges };
}

/** How big a node is, from 0 (the panel's min size) to 1 (its max). */
export function weightOf(node, settings, stats, shown) {
  if (settings.sizeBy === "type") return TYPE_WEIGHT[node.label] ?? 0.08;
  if (settings.sizeBy === "fixed") return 0.15;
  if (settings.sizeBy === "mentions") return Math.min(1, Math.sqrt((stats.info.get(node.id)?.mentions || 0) / 40));
  return shown.mostEdges ? Math.sqrt((shown.degree.get(node.id) || 0) / shown.mostEdges) : 0;
}

/** A node's square, in screen pixels, at zoom `k` on a grid of `pitch`. */
export function sideOf(node, weight, settings, pitch, k) {
  const low = settings.sizeMin;
  const high = Math.max(low, settings.sizeMax);
  const zoom = Math.max(0.36, Math.min(1.6, 0.4 * k ** 0.8));
  const side = Math.max(2.6, (low + (high - low) * weight) * zoom * 1.25);
  const roomy = node.label === "Entity" || node.label === "Session" || node.label === "Project";
  return Math.min(side, Math.max(3, pitch * k * (roomy ? 1.9 : 1)));
}

export function colorOf(node, settings, stats, colors = COLORS) {
  if (settings.colorBy === "type") return colors.types[node.label] || colors.none;
  const item = stats.info.get(node.id);
  if (!item) return colors.none;
  const { palette, age } = colors;
  if (settings.colorBy === "project") {
    const rank = stats.projectRank.get(item.home);
    return rank === undefined ? colors.none : palette[rank % palette.length];
  }
  if (settings.colorBy === "session") return item.session ? palette[hash(item.session) % palette.length] : colors.none;
  return item.age === null ? colors.none : age[Math.round(item.age * (age.length - 1))];
}

/** The cells of the graph, as `layout.js` takes them: by type, or else by
 *  project, keeping each session's nodes together when grouped by session.
 *  `nameOf` names a project that has no node of its own. */
export function buildGroups(nodes, stats, groupBy, nameOf = () => null) {
  const groups = new Map();
  const titles = new Map(nodes.filter((node) => node.label === "Project").map((node) => [node.id, node.text]));
  for (const node of nodes) {
    const item = stats.info.get(node.id);
    const key = groupBy === "type" ? node.label : item?.home || "";
    let group = groups.get(key);
    if (!group) {
      const name = groupBy === "type" ? key.toLowerCase() : key ? titles.get(key) || nameOf(key) || key : "no project";
      groups.set(key, (group = { key, name, nodes: [] }));
    }
    group.nodes.push({
      id: node.id,
      rank: node.label === "Project" ? 2 : node.label === "Session" ? 1 : 0,
      cluster: (groupBy === "session" && item?.session) || key,
    });
  }
  return [...groups.values()];
}

/** A count's share of the total, as the type tiles say it. */
export function shareOf(count, total) {
  if (!total || !count) return "0%";
  const percent = (count / total) * 100;
  return percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}

/** `#rrggbb` with a base opacity (0..1) scaled by the panel's setting. */
export function withOpacity(hex, base, scale = 1) {
  const value = Math.round(Math.min(1, Math.max(0, base * scale)) * 255);
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex + value.toString(16).padStart(2, "0") : hex;
}
