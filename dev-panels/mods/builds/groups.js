// Builds of one push share a row, and rows sit under a heading for how the push went.

const FAILED = new Set(["FAILED", "TIMED_OUT"]);
const ACTIVE = new Set(["RUNNING", "WAITING", "PENDING"]);

const GROUPS = [
  ["failed", "Failed"],
  ["running", "Running"],
  ["passed", "Passed"],
  ["cancelled", "Cancelled"],
  ["other", "Other"],
  ["earlier", "Earlier failures"],
];

export const isFailed = (status) => FAILED.has(status);
export const isActive = (status) => ACTIVE.has(status);

const time = (build) => Date.parse(build.submitDate || "") || 0;
const jobKey = (b) => JSON.stringify([b.source, b.path, b.refName, b.jobName]);
const pushKey = (b) => b.commitHash ? JSON.stringify([b.source, b.path, b.refName, b.commitHash]) : b.id;

/** The newest build of every job on every branch. */
function newestJobs(builds) {
  const newest = new Map();
  for (const b of builds) {
    const seen = newest.get(jobKey(b));
    if (!seen || time(b) > time(seen) || (time(b) === time(seen) && b.number > seen.number)) newest.set(jobKey(b), b);
  }
  return newest;
}

function groupOf(push, newest) {
  const latest = [...newestJobs(push.builds).values()];
  const failed = latest.filter((b) => isFailed(b.status));
  // A failure needs you until the same job runs again on that branch.
  if (failed.some((b) => (newest.get(jobKey(b)) ?? b).id === b.id)) return "failed";
  if (latest.some((b) => isActive(b.status))) return "running";
  if (failed.length) return "earlier";
  if (latest.some((b) => b.status === "SUCCESSFUL")) return "passed";
  if (latest.some((b) => b.status === "CANCELLED")) return "cancelled";
  return "other";
}

/** `builds` as pushes, newest first. */
export function pushRows(builds) {
  const pushes = new Map();
  for (const b of builds) {
    const key = pushKey(b);
    if (!pushes.has(key)) pushes.set(key, { key, builds: [] });
    pushes.get(key).builds.push(b);
  }
  const rows = [...pushes.values()];
  for (const push of rows) push.builds.sort((a, b) => time(a) - time(b) || a.number - b.number);
  const last = (push) => time(push.builds.at(-1));
  return rows.sort((a, b) => last(b) - last(a));
}

/** `shown` as pushes under headings, newest first; `all` says which failures have been run again. */
export function groupBuilds(shown, all = shown) {
  const newest = newestJobs(all);
  const rows = pushRows(shown);
  for (const push of rows) push.group = groupOf(push, newest);
  return GROUPS.map(([key, label]) => ({ key, label, pushes: rows.filter((push) => push.group === key) }))
    .filter((group) => group.pushes.length);
}
