// Forgejo Actions runs, with the login the `tea` CLI saved. `tea` itself isn't run.

import { getJson, teaLogin } from "./forge.js";
import { newest, pageRuns, repoList, runsAcross } from "./repos.js";

const REPOS = 10;
const PER_REPO = 20;

const QUERIES = {
  // "All" also asks for running ones, so an old one isn't pushed off the page.
  all: [null, "running"],
  running: ["running", "waiting", "blocked"],
  failed: ["failure"],
  successful: ["success"],
  cancelled: ["cancelled"],
};

const STATUS = {
  running: "RUNNING",
  waiting: "WAITING",
  blocked: "WAITING",
  success: "SUCCESSFUL",
  failure: "FAILED",
  cancelled: "CANCELLED",
};

// Forgejo sends a zero time (year 1, or 1970) for a time that hasn't happened.
const time = (iso) => (iso && Date.parse(iso) > 0 ? iso : null);

export function toBuild(repo, run) {
  const status = STATUS[run.status] ?? String(run.status || "unknown").toUpperCase();
  const active = status === "RUNNING" || status === "WAITING";
  return {
    source: "forgejo",
    id: `fj-${run.id}`,
    number: run.index_in_repo,
    path: repo,
    jobName: run.workflow_id,
    // A pull request's run names it "#1"; say "PR #1", as OneDev's do.
    refName: String(run.prettyref ?? "").replace(/^#(?=\d+$)/, "PR #"),
    commitHash: run.commit_sha,
    status,
    submitDate: time(run.created),
    runningDate: time(run.started),
    finishDate: active ? null : time(run.stopped),
    author: run.trigger_user?.login ?? "unknown",
    submitReason: run.title,
    url: run.html_url,
  };
}

export function forgejo(io, options = {}) {
  let auth = null;
  // Kept when a rejected token clears `auth`, so the "open" button still works.
  let site = "";
  const get = async (path, params) => {
    const login = await load();
    if (!login) throw new Error("No tea login");
    try {
      return await getJson(io, `${login.url}/api/v1${path}`, params, `token ${login.token}`);
    } catch (e) {
      if (e.status === 401) auth = null;
      throw e;
    }
  };
  const repos = repoList(options.repos, async () =>
    (await get("/user/repos", [["order_by", "recentupdate"], ["limit", 50]]))
      .filter((r) => !r.archived && r.has_actions !== false)
      .slice(0, REPOS)
      .map((r) => r.full_name),
  );

  async function load() {
    auth ??= await teaLogin(io, options);
    if (auth) site = auth.url;
    return auth;
  }

  return {
    id: "forgejo",
    label: "Forgejo",
    interval: 30000,
    available: async () => !!(await load()),
    home: () => site,
    async list(filter, limit) {
      if (!(await load())) throw new Error("No tea login");
      const found = await runsAcross(await repos(), async (repo) => {
        const pages = await Promise.all(
          QUERIES[filter].map((q) =>
            get(`/repos/${repo}/actions/runs`, [["limit", PER_REPO], ...(q ? [["status", q]] : [])]),
          ),
        );
        return pageRuns(pages, (run) => toBuild(repo, run));
      }, Array.isArray(options.repos));
      return { builds: newest(found.builds, limit), capped: found.more || found.builds.length > limit, error: found.error };
    },
  };
}
