// The sidebar's rows: a file tree per chosen root, plus one per folder outside
// every root that has a terminal, with each tab under its folder. Herdr's spaces
// only say which machine a tab is on. Pure, so it can be tested without Herdr.
//
// A tab: { id, space, machine, folder, title, program, status, active }. `folder` is "" for
// a tab with no terminal folder (a mod pane).

const RANK = ["blocked", "done", "working", "idle"];
export const urgent = (tabs) => RANK.find((s) => tabs.some((t) => t.status === s)) ?? null;

// A terminal title without its status marks, and whether it's only a path.
export const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
export const isPath = (title) => /^[~/]|^[A-Za-z]:\\/.test((title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));

// A tab's name if someone gave it one, else what its terminal says it is doing.
// A shell's title is only the folder or user@host, which the tree already shows.
export function tabTitle(tab, pane) {
  if (tab.named) return tab.name;
  const program = pane?.program?.name;
  const raw = pane?.name || pane?.title;
  const live = clean(raw);
  const telling = live && live !== pane?.terminal && !isPath(raw) && !live.includes("@")
    && live.toLowerCase() !== pane?.program?.key;
  return telling ? live : program || tab.name;
}

// Every tab, in space and tab order, in the folder its first terminal is in now.
export function tabsOf(spaces, panes) {
  const byTab = new Map();
  for (const p of panes) {
    const first = byTab.get(p.tab);
    // An agent's pane speaks for the tab's name and icon; the first folder places it.
    if (!first) byTab.set(p.tab, { lead: p, cwd: p.cwd });
    else {
      first.cwd ||= p.cwd;
      if ((p.terminal && !first.lead.terminal) || (p.program?.agent && !first.lead.program?.agent)) first.lead = p;
    }
  }
  return spaces.flatMap((s) => (s.tabs ?? []).map((tab) => {
    const { lead, cwd } = byTab.get(tab.id) ?? {};
    return { id: tab.id, space: s.id, machine: s.machine ?? null,
      folder: cwd?.replace(/(?!^)\/+$/, "") ?? "", title: tabTitle(tab, lead), program: lead?.program ?? null,
      status: tab.status ?? null, active: Boolean(s.active && tab.active) };
  }));
}

export const DEFAULT_ROOTS = ["~"];
const trim = (path) => path.replace(/(?!^)\/+$/, "");
export const dirname = (path) => trim(path).replace(/\/[^/]*$/, "") || "/";
export const folderKey = (machine, folder) => JSON.stringify([machine ?? null, trim(folder)]);
const join = (dir, name) => `${dir === "/" ? "" : dir}/${name}`;
const under = (path, root) => path === root || path.startsWith(root === "/" ? "/" : `${root}/`);
const compare = (a, b) => a.localeCompare(b);

// A root as it is kept, shared by every machine: "~/..." inside the home folder.
export const rootEntry = (path, home) => home && under(path, home) ? `~${path.slice(home.length)}` : path;
export const rootPath = (entry, home) => !entry.startsWith("~") ? trim(entry)
  : home ? trim(home + entry.slice(1)) : null;

// "/", the home folder and everything above it would swallow every other folder.
const tooHigh = (folder, home) => folder === "/" || Boolean(home && under(home, folder));

// The top folders of one machine, and which of them each tab belongs to.
function topsOf(tabs, roots, listings, machine, home) {
  const chosen = [...new Set(roots.map((r) => rootPath(r, home)).filter(Boolean))]
    .filter((path) => !listings.get(folderKey(machine, path))?.missing || tabs.some((t) => under(t.folder, path)));
  const outside = [];
  const stray = [...new Set(tabs.map((t) => t.folder).filter((f) => f && !chosen.some((r) => under(f, r))))];
  for (const folder of stray.sort(compare)) {
    if (!outside.some((top) => !tooHigh(top, home) && under(folder, top))) outside.push(folder);
  }
  const tops = [...chosen.map((path) => ({ path, chosen: true, tabs: [] })),
    ...outside.map((path) => ({ path, chosen: false, tabs: [] }))];
  for (const tab of tabs) {
    if (!tab.folder) continue;
    // The deepest one: a root inside another keeps its terminals to itself.
    tops.filter((top) => under(tab.folder, top.path))
      .sort((a, b) => b.path.length - a.path.length)[0].tabs.push(tab);
  }
  return tops;
}

// `listings`: folder key -> { entries: [{ name, dir }], missing, limited }.
// `marks`: folder key -> { file name: git mark }.
// `open`: row id -> what the person chose; else a top folder and the way to a
// terminal are open. Returns the rows depth first ({ type: "folder" | "tab" |
// "file" | "files" | "note" }), `wanted`, the folder keys that need listing, and
// `opened`, those open with a terminal of their own, which need git status.
export function treeRows(tabs, { machines = [null], roots = DEFAULT_ROOTS, listings = new Map(),
  homes = {}, git = {}, marks = new Map(), open = {}, hidden = false, limit = 5000 } = {}) {
  const rows = [];
  const wanted = new Set();
  const opened = new Set();
  for (const machine of machines) {
    const home = homes[machine ?? ""];
    const mine = tabs.filter((t) => t.machine === machine);
    const walk = (top, path, label, depth, inside) => {
      if (rows.length >= limit || depth > 40) return;
      const key = folderKey(machine, path);
      const id = JSON.stringify([machine, top.path, path]);
      const expanded = open[id] ?? (depth === 0 || inside.length > 0);
      const direct = inside.filter((t) => t.folder === path);
      // Files show only where a terminal is; top folders are listed to see they exist.
      if ((expanded && direct.length) || depth === 0) wanted.add(key);
      rows.push({ type: "folder", id, key, machine, folder: path, label, depth, folded: !expanded,
        top: depth === 0, g: git[key] ?? null, direct: direct.map((t) => t.id), count: inside.length,
        status: urgent(inside), active: !expanded && inside.some((t) => t.active),
        here: (expanded ? direct : inside).some((t) => t.active),
        spaces: [...new Set(inside.map((t) => t.space))], first: (direct[0] ?? inside[0]) ?? null });
      if (!expanded) return;
      if (direct.length) opened.add(key);
      for (const tab of direct) rows.push({ ...tab, type: "tab", depth: depth + 1 });
      const listing = direct.length ? listings.get(key) : null;
      // Only folders with a terminal in or below them show, listed or not.
      const below = new Map();
      const start = path === "/" ? 1 : path.length + 1;
      for (const tab of inside) {
        if (tab.folder === path) continue;
        const name = tab.folder.slice(start).split("/")[0];
        if (!below.has(name)) below.set(name, []);
        below.get(name).push(tab);
      }
      const shown = (e) => hidden || !e.name.startsWith(".");
      const listed = listing?.entries ?? [];
      for (const name of [...below.keys()].sort(compare)) {
        walk(top, join(path, name), name, depth + 1, below.get(name));
      }
      // A deleted file isn't listed any more: its mark brings its row back.
      const marked = (direct.length && marks.get(key)) || {};
      const names = new Set(listed.map((e) => e.name));
      const gone = Object.keys(marked).filter((name) => marked[name] === "D" && !names.has(name))
        .map((name) => ({ name, dir: false, gone: true }));
      const files = [...listed, ...gone].filter((e) => !e.dir && shown(e)).sort((a, b) => compare(a.name, b.name));
      // Files stay hidden until asked for; the row that shows them also hides them.
      const toggle = `files-${id}`, all = Boolean(open[toggle]);
      if (files.length) rows.push({ type: "files", id: toggle, machine, count: files.length, folded: !all, depth: depth + 1 });
      for (const e of all ? files : []) {
        if (rows.length >= limit) return;
        const file = join(path, e.name);
        rows.push({ type: "file", id: JSON.stringify([machine, top.path, file]), machine, path: file,
          name: e.name, depth: depth + 1,
          mark: Object.hasOwn(marked, e.name) ? marked[e.name] : null, gone: Boolean(e.gone) });
      }
      const note = !direct.length ? null : !listing ? "Loading\u2026" : listing.failed ? "Couldn't list files" : listing.limited && all ? "More not listed" : null;
      if (note) rows.push({ type: "note", id: `note-${id}`, machine, text: note, depth: depth + 1 });
    };
    // Missing roots keep being listed, so one made or mounted later comes back.
    for (const path of roots.map((r) => rootPath(r, home))) if (path) wanted.add(folderKey(machine, path));
    for (const top of topsOf(mine, roots, listings, machine, home)) {
      walk(top, top.path, rootEntry(top.path, home), 0, top.tabs);
    }
    const loose = mine.filter((t) => !t.folder);
    if (!loose.length) continue;
    const id = JSON.stringify([machine, "", ""]);
    const expanded = open[id] ?? true;
    rows.push({ type: "folder", id, key: folderKey(machine, ""), machine, folder: "", label: "Other",
      depth: 0, folded: !expanded, top: true, g: null, direct: loose.map((t) => t.id), count: loose.length,
      status: urgent(loose), active: !expanded && loose.some((t) => t.active),
      here: loose.some((t) => t.active), spaces: [...new Set(loose.map((t) => t.space))], first: loose[0] });
    if (expanded) for (const tab of loose) rows.push({ ...tab, type: "tab", depth: 1 });
  }
  return { rows, wanted, opened };
}
