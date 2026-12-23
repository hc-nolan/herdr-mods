// The sidebar's rows, built from where the tabs are: folders nested by path, each
// followed by its tabs. Herdr's spaces only say which machine a tab is on. Pure,
// so it can be tested without Herdr.
//
// A tab: { id, space, machine, folder, title, program, status, active }. `folder` is "" for
// a tab with no terminal folder (a mod pane).

import { arrange, sharedParents, folderKey } from "./tree.js";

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

const order = (a, b) => (a.machine ?? "").localeCompare(b.machine ?? "")
  || Number(!a.folder) - Number(!b.folder) || (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0);

function label(folder, parent, home) {
  if (!folder) return "Other";
  if (folder === home) return "~";
  if (parent && folder.startsWith(`${parent}/`)) return folder.slice(parent.length + 1);
  return folder.split("/").pop() || "/";
}

// `pins`: folder keys kept with no tabs. `git`: folder key -> { repo, linked }.
// `folded`: folder keys. Returns folder rows ({ type: "folder", ... }) and tab rows
// ({ type: "tab", ... }) depth first; what's inside a folded folder is left out.
// A folder row is `here` when the shown tab is in it (or inside it, once folded),
// for where tab rows aren't drawn; `active` only when folding hides that tab.
export function folderRows(tabs, { pins = [], git = {}, homes = {}, folded = new Set() } = {}) {
  const at = new Map();
  const folder = (machine, path) => {
    const key = folderKey(machine, path);
    if (!at.has(key)) {
      const g = git[key] ?? null;
      at.set(key, { id: key, key, machine, folder: path, g, repo: g?.repo ?? null,
        linked: Boolean(g?.linked), tabs: [] });
    }
    return at.get(key);
  };
  for (const tab of tabs) folder(tab.machine, tab.folder).tabs.push(tab);
  for (const key of pins) folder(...JSON.parse(key));
  // A folder two others sit directly in gets a row of its own, level by level.
  for (;;) {
    const missing = [...sharedParents([...at.values()], homes).values()].filter((g) => !g.exists);
    if (!missing.length) break;
    for (const g of missing) folder(g.machine, g.folder);
  }
  const nested = arrange([...at.values()].sort(order), homes);
  const out = [];
  const above = []; // the folders over the current one
  let hidden = Infinity; // rows deeper than this are inside a folded folder
  nested.forEach((f, i) => {
    above.length = f.depth;
    const parent = above[f.depth - 1];
    above.push(f);
    if (f.depth > hidden) return;
    const inside = [...f.tabs];
    for (let j = i + 1; j < nested.length && nested[j].depth > f.depth; j++) inside.push(...nested[j].tabs);
    const closed = folded.has(f.key);
    hidden = closed ? f.depth : Infinity;
    out.push({ ...f, type: "folder", folded: closed, status: urgent(inside),
      active: closed && inside.some((t) => t.active),
      here: (closed ? inside : f.tabs).some((t) => t.active),
      spaces: [...new Set(inside.map((t) => t.space))], first: inside[0] ?? null,
      label: label(f.folder, f.tree ? null : parent?.folder, homes[f.machine ?? ""]) });
    if (!closed) for (const tab of f.tabs) out.push({ ...tab, type: "tab", depth: f.depth + 1 });
  });
  return out;
}
