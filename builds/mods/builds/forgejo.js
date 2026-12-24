// Forgejo Actions runs, with the login the `tea` CLI saved. `tea` itself isn't run.

import { getJson, teaLogin } from "./forge.js";
import { newest, repoList, runsAcross } from "./repos.js";

const REPOS = 10;
const PER_REPO = 20;

const QUERIES = {
  all: [null],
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
    refName: run.prettyref ?? "",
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
  const get = async (path, params) => {
    try {
      return await getJson(io, `${auth.url}/api/v1${path}`, params, `token ${auth.token}`);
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
    return auth;
  }

  return {
    id: "forgejo",
    label: "Forgejo",
    interval: 30000,
    available: async () => !!(await load()),
    home: () => auth?.url ?? "",
    async list(filter, limit) {
      if (!(await load())) throw new Error("No tea login");
      const found = await runsAcross(await repos(), async (repo) => {
        const pages = await Promise.all(
          QUERIES[filter].map((q) =>
            get(`/repos/${repo}/actions/runs`, [["limit", PER_REPO], ...(q ? [["status", q]] : [])]),
          ),
        );
        return pages.flatMap((p) => p.workflow_runs ?? []).map((run) => toBuild(repo, run));
      });
      return { builds: newest(found.builds, limit), capped: found.builds.length > limit, error: found.error };
    },
  };
}
