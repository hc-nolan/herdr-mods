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
