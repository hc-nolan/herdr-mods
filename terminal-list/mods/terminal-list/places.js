// What a terminal's row is called after: the repo its folder is in now, else the
// folder. Herdr's space may hold terminals that have since cd'd elsewhere.

const base = (path) => path.replace(/\/+$/, "").split("/").pop() || "/";

// The folder holding .git, a bare repo's own name, or the one holding <project>/.bare.
export const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

export class Places {
  // `run` is Herdr's exec; `changed` is called when a name becomes known.
  constructor(run, changed) {
    this.run = run;
    this.changed = changed;
    this.names = new Map();
  }

  // The folder's own name until git has answered.
  name(on, cwd) {
    const key = JSON.stringify([on, cwd]);
    if (!this.names.has(key)) {
      this.names.set(key, base(cwd));
      this.ask(key, on, cwd);
    }
    return this.names.get(key);
  }

  async ask(key, on, cwd) {
    try {
      const r = await this.run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on });
      const common = r.code === 0 ? r.stdout.replace(/\n$/, "") : "";
      if (!common) return;
      this.names.set(key, repoName(common));
      this.changed();
    } catch {
      // The machine is away: ask again on a later look.
      this.names.delete(key);
    }
  }
}
