// Which repo a folder is in, and which space is that repo's. A repo and its
// worktrees count as one; a folder outside git stands for itself.

const base = (path) => path.replace(/\/+$/, "").split("/").pop() || "/";

// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
export const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

// `run` is Herdr's exec. Anything git can't answer for is its own folder.
export async function repoOf(run, folder, on) {
  try {
    const r = await run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
    const common = r.code === 0 ? r.stdout.replace(/\n$/, "") : "";
    if (common) return { key: common, name: repoName(common) };
  } catch {}
  return { key: folder, name: base(folder) };
}

// The space a new terminal of `repo` belongs in, or undefined for a new one: a
// space with terminals in that repo only, else one called after it (its own
// terminals may all have cd'd away). The shown one first. `keys`: folder -> repo key.
export function spaceFor(spaces, tabs, machine, repo, keys) {
  const on = spaces.filter((s) => (s.machine ?? null) === machine);
  const only = on.filter((s) => {
    const inside = tabs.filter((t) => t.space === s.id && t.folder);
    return inside.length > 0 && inside.every((t) => keys.get(t.folder) === repo.key);
  });
  const found = only.length ? only : on.filter((s) => s.name === repo.name);
  return found.find((s) => s.active) ?? found[0];
}
