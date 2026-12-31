// When to run git status for the file marks: once per worktree with an open folder,
// one run at a time on each machine. It takes the reader, so it can be tested
// without Herdr.
import { folderKey } from "./folders.js";

// How old marks may get, here and on another machine. A slow git status is asked
// for less often: EASE times what it took, up to SLOWEST.
const HERE = 5000, REMOTE = 15000, SLOWEST = 60000, EASE = 5;

export class Marks {
  // `read(top, folders, machine)` -> Map of folder path -> { file name: mark }.
  constructor(read, clock = Date.now) {
    this.read = read;
    this.clock = clock;
    this.byFolder = new Map(); // folder key -> { file name: mark }
    this.trees = new Map(); // worktree -> { at, took, keys, running, stale }
    this.opened = new Set();
  }

  // Files or refs may have changed: ask again, whatever a run now in flight reads.
  stale() {
    for (const tree of this.trees.values()) tree.stale = true;
  }

  // Starts what is due: returns a promise per run, true if it changed any marks.
  // `opened`: folder keys wanting marks. `git`: folder key -> { top }, null: no repo.
  due({ now, opened, git, online, active }) {
    this.opened = opened;
    const trees = new Map();
    for (const key of opened) {
      const [machine] = JSON.parse(key);
      const top = git[key]?.top;
      if (!top || !online(machine)) continue;
      const tree = JSON.stringify([machine, top]);
      if (!trees.has(tree)) trees.set(tree, []);
      trees.get(tree).push(key);
    }
    for (const key of this.byFolder.keys()) if (!opened.has(key) || git[key] === null) this.byFolder.delete(key);
    const busy = new Set();
    for (const [tree, had] of this.trees) {
      // A folder that closed is read again when it comes back.
      for (const key of had.keys) if (!trees.get(tree)?.includes(key)) had.keys.delete(key);
      // A run in flight keeps its entry, so no second one starts beside it.
      if (had.running) busy.add(JSON.parse(tree)[0]);
      else if (!trees.has(tree)) this.trees.delete(tree);
    }
    const runs = [];
    // Longest waiting first, so one worktree can't keep the others from their turn.
    const oldest = [...trees].sort(([a], [b]) => (this.trees.get(a)?.at ?? 0) - (this.trees.get(b)?.at ?? 0));
    for (const [tree, keys] of oldest) {
      const [machine, top] = JSON.parse(tree);
      if (busy.has(machine)) continue;
      const had = this.trees.get(tree) ?? { at: 0, took: 0, keys: new Set() };
      const wait = Math.max(machine ? REMOTE : HERE, Math.min(SLOWEST, EASE * had.took));
      if (keys.every((k) => had.keys.has(k)) && !(active && (had.stale || now - had.at > wait))) continue;
      const run = { ...had, running: true, stale: false, keys: new Set(keys) };
      this.trees.set(tree, run);
      busy.add(machine);
      runs.push(this.run(run, top, keys, machine));
    }
    return runs;
  }

  async run(run, top, keys, machine) {
    const started = this.clock();
    let changed = false;
    try {
      const found = await this.read(top, keys.map((k) => JSON.parse(k)[1]), machine);
      for (const [path, marks] of found) {
        const key = folderKey(machine, path);
        if (!this.opened.has(key)) continue;
        changed ||= JSON.stringify(this.byFolder.get(key) ?? {}) !== JSON.stringify(marks);
        this.byFolder.set(key, marks);
      }
    } catch {
      // Couldn't ask: keep what it showed, look again later.
    }
    const finished = this.clock();
    run.running = false;
    run.at = finished;
    run.took = finished - started;
    return changed;
  }
}
