// GitHub Actions runs through the `gh` CLI, for your most recently pushed repositories.

import { ghAvailable } from "./forge.js";
import { fetchPages, newest, pageRuns, repoList, runsAcross } from "./repos.js";

const REPOS = 10;
const PER_REPO = 20;

// What GitHub's `status` parameter takes for each filter. One value a request.
const QUERIES = {
  running: ["in_progress", "queued", "requested", "waiting", "pending"],
  failed: ["failure", "timed_out"],
  successful: ["success"],
  cancelled: ["cancelled"],
};

const CONCLUSIONS = {
  success: "SUCCESSFUL",
  failure: "FAILED",
  startup_failure: "FAILED",
  cancelled: "CANCELLED",
  timed_out: "TIMED_OUT",
};

export function toBuild(repo, run) {
  const finished = run.status === "completed";
  const status = finished
    ? CONCLUSIONS[run.conclusion] ?? String(run.conclusion || "unknown").toUpperCase()
    : run.status === "in_progress" ? "RUNNING" : "WAITING";
  return {
    source: "github",
    id: `gh-${run.id}`,
    number: run.run_number,
    path: repo,
    jobName: run.name,
    refName: run.head_branch ?? "",
    commitHash: run.head_sha,
    status,
    submitDate: run.created_at,
    runningDate: status === "WAITING" ? null : run.run_started_at,
    finishDate: finished ? run.updated_at : null,
    author: run.actor?.login ?? "unknown",
    submitReason: run.display_title,
    url: run.html_url,
  };
}

export function github(io, options = {}) {
  const api = async (path) => {
    let result;
    try {
      result = await io.exec("gh", ["api", path], { timeout: 20000 });
    } catch (e) {
      throw new Error(`Couldn't run gh: ${String(e?.message || e)}`);
    }
    if (result.code !== 0) {
      const text = String(result.stderr || `gh exited with ${result.code}`).replace(/\s+/g, " ").trim().slice(0, 200);
      const error = new Error(result.code === 4 ? "gh isn't signed in. Run `gh auth login`." : text);
      error.status = Number(/HTTP (\d{3})/.exec(text)?.[1]) || null;
      throw error;
    }
    return JSON.parse(result.stdout);
  };
  const repos = repoList(options.repos, async () =>
    (await api(`user/repos?sort=pushed&per_page=${REPOS * 2}`))
      .filter((r) => !r.archived)
      .slice(0, REPOS)
      .map((r) => r.full_name),
  );

  return {
    id: "github",
    label: "GitHub",
    // Each refresh is a request per repository, against an hourly limit.
    interval: 120000,
    available: () => ghAvailable(io),
    home: () => "https://github.com",
    async list(filter, limit) {
      const found = await runsAcross(await repos(), async (repo) => {
        const page = (q) => api(`repos/${repo}/actions/runs?per_page=${PER_REPO}${q ? `&status=${q}` : ""}`);
        const pages = await fetchPages(page, filter, QUERIES);
        return pageRuns(pages, (run) => toBuild(repo, run));
      }, Array.isArray(options.repos));
      return { builds: newest(found.builds, limit), capped: found.more || found.builds.length > limit, error: found.error };
    },
  };
}
