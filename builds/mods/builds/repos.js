// GitHub and Forgejo list runs one repository at a time: this asks each and merges.

import { mapLimit } from "./forge.js";

export async function runsAcross(repos, fetchRuns) {
  const results = await mapLimit(repos, 5, fetchRuns);
  // Actions turned off in a repository answers 404.
  const failed = results.find((r) => r.status === "rejected" && r.reason?.status !== 404);
  const done = results.filter((r) => r.status === "fulfilled");
  if (!done.length && failed) throw failed.reason;
  return {
    builds: done.flatMap((r) => r.value),
    error: failed ? String(failed.reason?.message || failed.reason) : null,
  };
}

/** A repository list looked up at most every five minutes. `fixed` replaces the lookup. */
export function repoList(fixed, lookup) {
  let repos = null;
  let at = 0;
  return async () => {
    if (Array.isArray(fixed) && fixed.length) return fixed;
    if (!repos || Date.now() - at > 300000) {
      repos = await lookup();
      at = Date.now();
    }
    return repos;
  };
}

export function newest(list, limit) {
  return list.sort((a, b) => String(b.submitDate).localeCompare(String(a.submitDate))).slice(0, limit);
}
