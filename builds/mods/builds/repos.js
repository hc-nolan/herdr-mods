// GitHub and Forgejo list runs one repository at a time: this asks each and merges.

import { mapLimit } from "./forge.js";

export async function runsAcross(repos, fetchRuns, named = false) {
  let missing = 0;
  const results = await mapLimit(repos, 5, async (repo) => {
    try {
      return await fetchRuns(repo);
    } catch (e) {
      // Actions turned off answers 404. For a repository the person named, that is worth saying.
      if (e.status !== 404) throw e;
      if (named) throw new Error(`${repo}: ${e.message}`);
      missing += 1;
      return { runs: [], more: false };
    }
  });
  const failed = results.find((r) => r.status === "rejected");
  const done = results.filter((r) => r.status === "fulfilled");
  if (!done.length && failed) throw failed.reason;
  // One 404 is a repository without Actions; all of them is a server that can't list runs.
  if (repos.length && missing === repos.length) throw new Error("404 from every repository: no Actions runs to read");
  return {
    builds: done.flatMap((r) => r.value.runs),
    more: done.some((r) => r.value.more),
    error: failed ? String(failed.reason?.message || failed.reason) : null,
  };
}

/** A repository list looked up at most every five minutes. `fixed` replaces the lookup. */
export function repoList(fixed, lookup) {
  let repos = null;
  let at = 0;
  return async () => {
    if (Array.isArray(fixed)) return fixed;
    if (!repos || Date.now() - at > 300000) {
      repos = await lookup();
      at = Date.now();
    }
    return repos;
  };
}

/** One repository's pages for a filter. `fetchPage` takes a status, or null for the newest runs. */
export async function fetchPages(fetchPage, filter, queries) {
  if (filter !== "all") return Promise.all(queries[filter].map(fetchPage));
  const first = await fetchPage(null);
  if (!(first.total_count > (first.workflow_runs?.length ?? 0))) return [first];
  // Running and waiting ones too, so an old one isn't pushed off the page.
  return [first, ...(await Promise.all(queries.running.map(fetchPage)))];
}

/** One repository's pages as `{runs, more}`, a run found by two queries listed once. */
export function pageRuns(pages, toBuild) {
  const runs = new Map(pages.flatMap((p) => p.workflow_runs ?? []).map((run) => [run.id, toBuild(run)]));
  return { runs: [...runs.values()], more: pages.some((p) => p.total_count > (p.workflow_runs?.length ?? 0)) };
}

/** Running and waiting first, so the limit never drops them, then newest. */
export function newest(list, limit) {
  const rank = (b) => (b.status === "RUNNING" || b.status === "WAITING" ? 0 : 1);
  return list.sort((a, b) => rank(a) - rank(b) || String(b.submitDate).localeCompare(String(a.submitDate))).slice(0, limit);
}
