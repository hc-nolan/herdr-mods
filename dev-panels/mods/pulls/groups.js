// Which heading an open pull request is listed under.

const UPDATER = /^(app\/)?(dependabot|renovate)\b/i;

const GROUPS = [
  ["ready", "Ready"],
  ["auto", "Auto-merging"],
  ["dependencies", "Dependencies"],
  ["draft", "Drafts"],
];

export function groupOf(pr) {
  if (pr.workInProgress) return "draft";
  if (pr.autoMerge?.enabled) return "auto";
  if (UPDATER.test(pr.author ?? "")) return "dependencies";
  return "ready";
}

/** Open pulls under their headings, empty ones left out. Merged and closed ones need only one. */
export function groupPulls(pulls, status, label) {
  if (status !== "open") return pulls.length ? [{ key: status, label, pulls }] : [];
  return GROUPS.map(([key, label]) => ({ key, label, pulls: pulls.filter((pr) => groupOf(pr) === key) }))
    .filter((group) => group.pulls.length);
}

const STALE_AFTER = 30 * 86400000;

/** When something last happened to a pull. */
export const activityDate = (pr) => pr.lastActivity?.date || pr.closeDate || pr.submitDate;

/** A pull with no activity for over 30 days. One without a readable date isn't. */
export const isStale = (pr, now) => now - new Date(activityDate(pr) || NaN).getTime() > STALE_AFTER;

/** The pulls a tab lists. Stale ones are open pulls set aside: in Stale, and not in Open. */
export function inTab(pulls, status, now = Date.now()) {
  if (status !== "open" && status !== "stale") return pulls;
  return pulls.filter((pr) => isStale(pr, now) === (status === "stale"));
}

/** Whether to offer Merge: an open pull that isn't a draft, where the forge doesn't say you can't. */
export const mergeable = (pr) => pr.status === "OPEN" && !pr.workInProgress && pr.canMerge !== false;

const METHODS = {
  MERGE: "Merge", merge: "Merge", CREATE_MERGE_COMMIT: "Merge",
  CREATE_MERGE_COMMIT_IF_NECESSARY: "Merge",
  SQUASH: "Squash", squash: "Squash", SQUASH_SOURCE_BRANCH_COMMITS: "Squash",
  REBASE: "Rebase", rebase: "Rebase", REBASE_SOURCE_BRANCH_COMMITS: "Rebase",
  "rebase-merge": "Rebase and merge", "fast-forward-only": "Fast-forward",
};

/** What the confirm button says will happen. */
export const methodLabel = (method) => METHODS[method] ?? "Merge";
