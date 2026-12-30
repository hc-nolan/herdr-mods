// Modified from Herdr's sheet-side mod (Apache-2.0). See NOTICE.
// Herdr's shipped sheet-side spaces list, turned into a file tree with a terminal's
// tab listed under the folder it is in now (folders.js). Herdr's spaces stay
// underneath, unseen. Grouped by machine when more than one is known. Click a
// folder to open it, a file to edit it, a tab to show it; right-click a folder or
// a tab for its menu.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, shared, setShared, watchFolder, window, checking, layoutOptions, home } from "herdr";
import { DEFAULT_ROOTS, dirname, folderKey, rootEntry, rootPath, tabsOf, treeRows } from "./folders.js";
import { editorArgv, gitStatus, listFolders } from "./files.js";
import { Marks } from "./marks.js";
import { repoName, repoOf, spaceFor } from "./repos.js";

const RAIL_CELL = 32;
const INDENT = 14;
// A double click opens one terminal, not two.
const AGAIN = 500;
// A folder's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;
// How old an open folder's listing may get, here and on another machine.
const RELIST = 5000, RELIST_REMOTE = 15000;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// A folder nobody colored gets one from its path: the same on every screen.
export const folderColor = (key, colors = shared("folder.colors") ?? {}) => colors[key]
  ?? PALETTE[[...key].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 0) % PALETTE.length][0];
// A colored square with the space's first letter, or its leading emoji. Theme colors can be
// too pale under a letter, so color names map to one strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);
const luminance = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const letterMark = (name, fill, size, text) => h_flex().size(size).flex_none().rounded(5).bg(fill)
  .items_center().justify_center().text_size(text).font_bold()
  // White on the strong colors; on a custom color, whichever of white or near-black reads better.
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// A folder speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? JSON.parse(result.stdout).machines ?? [] : null;
}

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {}; // folder key -> { name, branch, ahead, behind, repo }, null: not a repo
    this.listings = new Map(); // folder key -> { entries, missing, limited, at }
    this.wanted = new Set(); // folder keys the last render needs listed
    this.listing = new Set(); // machines being listed
    this.marks = new Marks(gitStatus);
    this.opened = new Set(); // folder keys the last render wants marks for
    this.checked = {}; // folder key -> when it was last looked at
    this.unsure = new Set(); // folders git couldn't answer for (a machine away)
    this.pending = new Set(); // folders to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // pane -> its folder key at the last look
    this.watching = new Map(); // local repos' pending folder watches
    this.hovered = null; // the row showing its buttons
    // Tabs made while this runs wait (at most a moment) for their folder's git, so
    // a worktree appears under its repo instead of jumping there.
    this.shown = new Set(tabsOf(spaces(), panes()).map((tab) => tab.id));
    this.born = {};
    this.opening = {}; // folder key -> when a terminal was last asked for there
    this.activeAt = -1; // the shown tab's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    this.allMachines = []; // with the temporary ones, which have no header of their own
    this.homeAfter = {}; // machine -> when to ask for its home folder again
    this.machinesLoaded = false;
    this.homes = { "": home() }; // machine ("" for this one) -> home folder
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    try { this.open = JSON.parse(localStorage.getItem("tree.open") ?? "{}"); } catch { this.open = {}; }
    if (!this.open || typeof this.open !== "object") this.open = {};
    if (checking()) return;
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => { if (window()?.visible) this.refreshMachines(cx); });
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, cx => { if (window()?.visible) this.checkNew(cx); });
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const sp = spaces(), ms = machines();
    for (const s of sp) if (s.machine) this.findHome(s.machine, cx);
    for (const m of this.allMachines) if (m.state === "connected") this.findHome(m.name, cx);
    const ps = panes(), tabs = tabsOf(sp, ps);
    const due = this.due(Date.now(), ps, tabs, ms);
    if (due.size) this.refreshGit(due, cx);
    if (tabs.some(tab => !this.shown.has(tab.id))) cx.notify();
    this.list(Date.now(), cx);
    this.mark(Date.now(), cx);
  }

  // git status for the worktrees with an open folder.
  mark(now, cx) {
    const runs = this.marks.due({ now, opened: this.opened, git: this.git, active: window()?.active,
      online: machine => !machine || this.allMachines.find(m => m.name === machine)?.state === "connected" });
    for (const run of runs) cx.spawn(async cx => { if (await run) cx.notify(); });
  }

  // Lists what the tree shows and hasn't, or has for a while: one run per machine.
  list(now, cx) {
    const active = window()?.active;
    const due = new Map();
    for (const key of this.wanted) {
      const [machine, path] = JSON.parse(key);
      if (machine && this.allMachines.find(m => m.name === machine)?.state !== "connected") continue;
      const had = this.listings.get(key);
      if (had && !(active && now - had.at > (machine ? RELIST_REMOTE : RELIST))) continue;
      if (!due.has(machine)) due.set(machine, []);
      due.get(machine).push(path);
    }
    for (const [machine, paths] of due) {
      if (this.listing.has(machine)) continue;
      this.listing.add(machine);
      cx.spawn(async cx => {
        try {
          const found = await listFolders(paths, machine);
          let changed = false;
          for (const [path, listing] of found) {
            const key = folderKey(machine, path);
            const { at, ...had } = this.listings.get(key) ?? {};
            changed ||= JSON.stringify(had) !== JSON.stringify(listing);
            this.listings.set(key, { ...listing, at: Date.now() });
          }
          if (changed) cx.notify();
        } catch {
          // Couldn't ask: keep what it showed, say so where it showed nothing, look again later.
          for (const path of paths) {
            const key = folderKey(machine, path);
            this.listings.set(key, { ...(this.listings.get(key) ?? { entries: [], failed: true }), at: Date.now() });
          }
          cx.notify();
        } finally {
          this.listing.delete(machine);
        }
      });
    }
  }

  findHome(machine, cx) {
    if (machine in this.homes || Date.now() < this.homeAfter[machine]) return;
    this.homes[machine] = null;
    cx.spawn(async cx => {
      try {
        const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine });
        if (r.code === 0 && r.stdout) { this.homes[machine] = r.stdout; cx.notify(); return; }
      } catch {}
      delete this.homes[machine];
      this.homeAfter[machine] = Date.now() + RELIST_REMOTE;
    });
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, ps, tabs, ms) {
    // Moved there: what it knew of that folder may be old.
    const keyOf = (machine, cwd) => JSON.stringify([machine, cwd]);
    const placeByKey = new Map();
    for (const t of tabs) if (t.folder) placeByKey.set(keyOf(t.machine, t.folder), t.machine);
    for (const machine of [null, ...ms.map(m => m.name).filter(Boolean)]) {
      for (const root of roots()) {
        const path = rootPath(root, this.homes[machine ?? ""]);
        if (path) placeByKey.set(folderKey(machine, path), machine);
      }
    }
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    const machineOf = new Map(tabs.map((t) => [t.id, t.machine]));
    const at = {}, busy = {};
    for (const p of ps) {
      if (!p.terminal || !p.cwd || !machineOf.has(p.tab)) continue;
      const key = keyOf(machineOf.get(p.tab), p.cwd.replace(/(?!^)\/+$/, ""));
      at[p.pane] = key;
      if (this.at[p.pane] && this.at[p.pane] !== key && keys.has(key)) due.add(key);
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) {
        this.sameRepo(key, keys).forEach((k) => due.add(k));
        // It may have made or removed files.
        for (const listing of this.listings.values()) listing.at = 0;
        this.marks.stale();
      }
    }
    this.at = at;
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      if (active && (this.git[key] || this.unsure.has(key)) && !this.folded.has(machine)
        && now - (this.checked[key] ?? 0) > FALLBACK) due.add(key);
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try {
        const known = await coreMachines();
        if (known) {
          this.allMachines = known;
          this.machines = known.filter(m => !m.temporary);
          this.machinesLoaded = true;
          // Another version may have re-paired the machine while this store was inactive.
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it.
      const repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, top: r.stdout.replace(/\n$/, ""), branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]) };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          this.marks.stale();
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  arrived(tab) {
    if (!this.shown.has(tab.id) && (!tab.folder || JSON.stringify([tab.machine, tab.folder]) in this.git
      || Date.now() - (this.born[tab.id] ??= Date.now()) > 1500)) this.shown.add(tab.id);
    return this.shown.has(tab.id);
  }

  menu(props, height) {
    openOverlay({ mod: "tree-side", kind: "popup", width: 216, height, props });
  }

  toggle(r, cx) {
    this.open[r.id] = r.folded;
    this.save("tree.open", this.open);
    cx.notify();
  }

  // Shows a tab, in whichever space Herdr keeps it.
  select(tab) {
    if (!spaces().find(s => s.id === tab.space)?.active) run("space.select", { id: tab.space });
    run("tab.select", { id: tab.id });
  }

  // A new terminal in a folder: a tab in a space on its machine, the shown one if it can be.
  newTab(r) {
    if (this.again(r.id)) return;
    newTabIn(r.machine, r.folder);
    if (r.folded) { this.open[r.id] = true; this.save("tree.open", this.open); }
  }

  openFile(r) {
    if (this.again(r.id)) return;
    newTabIn(r.machine, dirname(r.path), editorArgv(r.path, layoutOptions().tree_editor));
  }

  again(id) {
    if (Date.now() - (this.opening[id] ?? 0) < AGAIN) return true;
    this.opening[id] = Date.now();
    return false;
  }

  hover(id) {
    return (over, cx) => {
      if (over) this.hovered = id;
      else if (this.hovered === id) this.hovered = null;
      cx.notify();
    };
  }

  button(id, glyphName, label, t, action) {
    return div().id(id).p(2).rounded(4).flex_none().text_color(t.dim).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`mods/workspace-chrome/${glyphName}.svg`).size(13));
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every folder is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, name, t) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).max_w(110).truncate().tooltip(where).child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().child(`\u2193${g.behind}`)));
  }

  folderMenu(r) {
    if (!r.folder) return;
    const home = this.homes[r.machine ?? ""];
    this.menu({ menu: "folder", key: r.key, tabs: r.direct, entry: rootEntry(r.folder, home),
      root: roots().some(e => rootPath(e, home) === r.folder) }, r.direct.length ? 230 : 199);
  }

  folderRow(r, t, fill) {
    const over = this.hovered === r.id;
    const marked = r.top || r.direct.length > 0;
    return h_flex().id(`folder-${r.id}`).h(28).flex_none().pl(4 + r.depth * INDENT).pr(6).gap(7).items_center().rounded(7)
      .cursor_pointer().when(r.active, el => el.bg(t.selected)).when(!r.active, el => el.hover(s => s.bg(t.hover)))
      .tooltip(r.folder || "Tabs with no folder")
      .on_hover(this.hover(r.id))
      .on_click((_e, cx) => this.toggle(r, cx))
      .on_mouse_down("right", () => this.folderMenu(r))
      .child(svg(`mods/workspace-chrome/chevron-${r.folded ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
      .child(!marked ? svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(t.dim)
        : lettersOn() ? letterMark(r.label.replace(/^~\//, ""), fill, 18, 10.5)
        : h_flex().w(11).flex_none().justify_center().child(div().size(9).rounded(3).bg(fill)))
      .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.muted).when(marked, el => el.font_medium()).child(r.label))
      .child(r.g ? this.gitTail(r.g, r.label, t) : div().flex_1())
      .when(r.folded && Boolean(r.status) && r.status !== "idle", el => el.child(div().flex_none().text_size(10).text_color(tone(t, r.status)).child("\u25cf")))
      .when(over && Boolean(r.folder), el => el
        .child(this.button(`folder-new-${r.id}`, "plus", "New terminal here", t, () => this.newTab(r))));
  }

  // A deleted file has a row but nothing to open.
  fileRow(r, t) {
    return h_flex().id(`file-${r.id}`).h(28).flex_none().pl(4 + r.depth * INDENT).pr(6).gap(7).items_center().rounded(7)
      .tooltip(r.path)
      .when(!r.gone, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => this.openFile(r)))
      .child(div().w(11).flex_none())
      .child(svg("mods/workspace-chrome/file-text.svg").size(13).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(r.gone ? t.dim : t.muted).child(r.name))
      .when(Boolean(r.mark), el => el.child(div().flex_none().text_size(11)
        .text_color(r.mark === "A" ? t.ansi2 : r.mark === "M" ? t.blocked : t.ansi1).child(r.mark)));
  }

  filesRow(r, t) {
    return h_flex().id(r.id).h(24).flex_none().pl(22 + r.depth * INDENT).items_center().rounded(7)
      .cursor_pointer().text_size(11.5).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.toggle(r, cx))
      .child(r.folded ? `Show ${r.count} ${r.count === 1 ? "file" : "files"}` : "Hide files");
  }

  noteRow(r, t) {
    return h_flex().id(r.id).h(24).flex_none().pl(22 + r.depth * INDENT).items_center().text_size(11.5).text_color(t.dim).child(r.text);
  }

  tabRow(r, t) {
    const icon = r.program?.icon;
    return h_flex().id(`tab-${r.id}`).h(28).flex_none().pl(4 + r.depth * INDENT).pr(6).gap(7).items_center().rounded(7)
      .cursor_pointer().when(r.active, el => el.bg(t.selected)).when(!r.active, el => el.hover(s => s.bg(t.hover)))
      .on_hover(this.hover(r.id))
      .on_click(() => this.select(r))
      .on_mouse_down("right", () => this.menu({ menu: "tab", tab: r.id }, 90))
      .child(h_flex().w(15).flex_none().items_center().justify_center()
        .child(!icon ? div().text_color(t.dim).child("\u00b7")
          : r.program.tint ? svg(icon).size(15).flex_none().text_color(t.foreground)
          : image(icon).size(15).flex_none()))
      .child(div().flex_1().min_w(0).truncate().text_color(r.active ? t.foreground : t.muted).child(r.title))
      .when(r.status === "blocked", el => el.child(div().flex_none().text_size(11).text_color(t.blocked).child("Needs you")))
      .when(r.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(r.status === "done", el => el.child(div().size(7).flex_none().rounded_full().bg(tone(t, r.status))))
      .when(this.hovered === r.id, el => el.child(this.button(`tab-close-${r.id}`, "x", "Close tab", t, () => run("tab.close", { id: r.id }))));
  }

  compact(r, t, fill) {
    return railCell(h_flex()
      .id(`folder-${r.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(r.here, (el) => el.bg(t.selected))
      .when(!r.here, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => r.first ? this.select(r.first) : this.newTab(r))
      .on_mouse_down("right", () => this.folderMenu(r))
      .tooltip(r.folder || r.label)
      .child(lettersOn() ? letterMark(r.label.replace(/^~\//, ""), fill, 18, 10.5) : div().size(12).rounded(4).bg(fill))
      .child(div().absolute().right(2).text_size(10).text_color(tone(t, r.status)).child(glyph(r.status))));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed, sp, ms) {
    const colors = shared("folder.colors") ?? {};
    const tabs = tabsOf(sp, panes()).filter(tab => this.arrived(tab));
    const remote = [...new Set([...tabs.map(tab => tab.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const { rows, wanted, opened } = treeRows(tabs, { machines: [null, ...remote], roots: roots(), listings: this.listings,
      homes: this.homes, git: this.git, marks: this.marks.byFolder, open: this.open, hidden: layoutOptions().tree_hidden === "show" });
    this.wanted = wanted;
    this.opened = opened;
    const draw = r => {
      if (r.type === "tab") return collapsed ? null : this.tabRow(r, t);
      if (r.type === "file") return this.fileRow(r, t);
      if (r.type === "note") return this.noteRow(r, t);
      if (r.type === "files") return this.filesRow(r, t);
      const fill = markFill(t, folderColor(r.key, colors));
      return collapsed ? this.compact(r, t, fill) : this.folderRow(r, t, fill);
    };
    const shownHere = (r) => collapsed ? r.here : r.active;
    // The rail has room only for top folders and those with a terminal.
    const shown = (list) => list.filter(r => !collapsed || (r.type === "folder" && (r.top || r.direct.length > 0 || (r.folded && r.count > 0))));
    // Where the shown tab's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const loading = m => {
      const layout = ms.find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = shown(rows).findIndex(shownHere);
      return shown(rows).map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = shown(rows).filter((r) => r.machine === m);
      const repair = this.reconnecting[m];
      const machine = this.allMachines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New terminal on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New terminal there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(shownHere);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  rows(t, collapsed, sp) {
    return this.grouped(t, collapsed, sp, machines());
  }
}

// A new tab for a folder, in its repo's space; a new space if it has none.
export async function newTabIn(machine, folder, argv) {
  const tabs = tabsOf(spaces(), panes()).filter(t => t.machine === machine);
  const folders = [...new Set([folder, ...tabs.map(t => t.folder).filter(Boolean)])];
  const repos = await Promise.all(folders.map(f => repoOf(exec, f, machine)));
  const keys = new Map(folders.map((f, i) => [f, repos[i].key]));
  // Read again: spaces may have changed while git answered.
  const space = spaceFor(spaces(), tabsOf(spaces(), panes()), machine, repos[0], keys);
  const terminal = argv ? { folder, argv } : { folder };
  if (!space) { run("space.new", { machine: machine ?? "", ...terminal }); return; }
  if (!space.active) run("space.select", { id: space.id });
  run("tab.new", { space: space.id, ...terminal });
}

export const roots = () => shared("folder.roots") ?? DEFAULT_ROOTS;
