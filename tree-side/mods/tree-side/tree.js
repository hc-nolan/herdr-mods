// Nests spaces the way their folders nest. Pure, so it can be tested without Herdr.
//
// An entry: { id, machine, folder, repo, linked }. `repo` and `linked` come from
// git (null and false outside a repo, or while it isn't known yet).

const trim = (path) => path.replace(/(?!^)\/+$/, "");
export const dirname = (path) => trim(path).replace(/\/[^/]*$/, "") || "/";
export const folderKey = (machine, folder) => JSON.stringify([machine ?? null, trim(folder)]);

// "/", the home folder and everything above it would swallow every space.
const tooHigh = (folder, home) => folder === "/" || (home && (home === folder || home.startsWith(`${folder}/`)));

// The entries depth first, each with its `depth` and whether it's a worktree shown
// under its checkout (`tree`). Siblings keep the order they came in.
export function arrange(entries, homes) {
  const at = new Map(); // folder -> the first space there
  const mains = new Map(); // repo -> the first space on its main checkout
  for (const e of entries) {
    if (e.folder) {
      const key = folderKey(e.machine, e.folder);
      if (!at.has(key)) at.set(key, e);
    }
    if (e.repo && !e.linked && !mains.has(e.repo)) mains.set(e.repo, e);
  }
  const above = (e) => {
    if (e.linked && mains.has(e.repo)) return mains.get(e.repo);
    if (!e.folder) return null;
    for (let dir = trim(e.folder); dir !== "/" && dir.includes("/");) {
      dir = dirname(dir);
      if (tooHigh(dir, homes[e.machine ?? ""])) return null;
      const found = at.get(folderKey(e.machine, dir));
      if (found) return found;
    }
    return null;
  };
  const children = new Map();
  for (const e of entries) {
    const parent = above(e);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(e);
  }
  const out = [];
  const seen = new Set();
  const visit = (e, depth) => {
    if (seen.has(e)) return;
    seen.add(e);
    out.push({ ...e, depth, tree: Boolean(e.linked && mains.has(e.repo)) });
    for (const child of children.get(e) ?? []) visit(child, depth + 1);
  };
  for (const e of children.get(null) ?? []) visit(e, 0);
  // A checkout inside its own worktree would be a loop: keep those listed.
  for (const e of entries) visit(e, 0);
  return out;
}

// Folders that hold two or more spaces' folders directly and have no space yet.
// Worktrees don't count: they belong to their checkout, not to where they sit.
export function sharedParents(entries, homes) {
  const taken = new Set(entries.filter((e) => e.folder).map((e) => folderKey(e.machine, e.folder)));
  const groups = new Map();
  for (const e of entries) {
    if (!e.folder || e.linked) continue;
    const machine = e.machine ?? null;
    const home = homes[machine ?? ""];
    // Without the home folder there's no telling how high is too high.
    if (!home) continue;
    const folder = trim(e.folder), parent = dirname(folder);
    if (folder === home || tooHigh(parent, home)) continue;
    const key = folderKey(machine, parent);
    if (!groups.has(key)) groups.set(key, { machine, folder: parent, children: new Set() });
    groups.get(key).children.add(folder);
  }
  return new Map([...groups]
    .filter(([, g]) => g.children.size > 1)
    .map(([key, g]) => [key, { machine: g.machine, folder: g.folder, exists: taken.has(key) }]));
}
