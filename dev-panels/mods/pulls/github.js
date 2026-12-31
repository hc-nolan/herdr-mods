// GitHub pull requests through the `gh` CLI, in the shape main.js draws.
// No Herdr imports here, so node can test it.

import { ghAvailable } from "./forge.js";

export function github(io) {
  return {
    id: "github",
    label: "GitHub",
    // GitHub counts requests against an hourly limit, so it is asked less often.
    interval: 60000,
    available: () => ghAvailable(io),
    home: () => "https://github.com/pulls",
    mergeMethod: async (pr) => pr.mergeStrategy || "MERGE",
    async merge(pr, method) {
      const args = ["api", "-X", "PUT", `repos/${pr.path}/pulls/${pr.number}/merge`, "-f", `merge_method=${method.toLowerCase()}`];
      // GitHub refuses if the branch has moved since it was listed.
      if (pr.head) args.push("-f", `sha=${pr.head}`);
      const result = await io.exec("gh", args, { timeout: 30000 });
      if (result.code !== 0) throw new Error(String(result.stderr || `gh exited with ${result.code}`).replace(/\s+/g, " ").trim().slice(0, 200));
    },
    async list(status, limit) {
      let result;
      try {
        result = await io.exec("gh", pullsArgs(status, limit), { timeout: 20000 });
      } catch (e) {
        throw new Error(`Couldn't run gh: ${String(e?.message || e)}`);
      }
      const found = parsePulls(result, status, limit);
      if (found.failed) throw new Error(found.error);
      return found;
    },
  };
}

const STATE = {
  open: "is:open",
  merged: "is:merged",
  discarded: "is:closed is:unmerged",
};

const NODE_STATE = { open: "OPEN", merged: "MERGED", discarded: "CLOSED" };

// GitHub search has no OR for these, so each is its own search in one request.
const SCOPES = { own: "user:@me", involved: "involves:@me", review: "review-requested:@me" };

const QUERY = `query($own:String!,$involved:String!,$review:String!,$n:Int!){
  own:search(type:ISSUE,query:$own,first:$n){issueCount nodes{...pr}}
  involved:search(type:ISSUE,query:$involved,first:$n){issueCount nodes{...pr}}
  review:search(type:ISSUE,query:$review,first:$n){issueCount nodes{...pr}}
}
fragment pr on PullRequest{
  id number title url state isDraft updatedAt headRefName baseRefName
  headRefOid author{login} repository{nameWithOwner viewerPermission viewerDefaultMergeMethod} headRepository{nameWithOwner}
  autoMergeRequest{enabledAt} comments{totalCount}
  commits(last:1){nodes{commit{statusCheckRollup{state}}}}
}`;

/** `gh` arguments that list pulls in your repositories, or that involve you. */
export function pullsArgs(status, limit) {
  const args = ["api", "graphql", "-F", `n=${limit}`, "-f", `query=${QUERY}`];
  for (const [name, scope] of Object.entries(SCOPES)) {
    args.push("-f", `${name}=is:pr ${STATE[status]} ${scope} sort:updated-desc`);
  }
  return args;
}

const CHECKS = { SUCCESS: "passed", FAILURE: "failed", ERROR: "failed", PENDING: "pending", EXPECTED: "pending" };

function toPull(node) {
  const path = node.repository?.nameWithOwner ?? "unknown";
  return {
    source: "github",
    id: `gh-${node.id}`,
    number: node.number,
    title: node.title,
    url: node.url,
    status: node.state === "CLOSED" ? "DISCARDED" : node.state,
    path,
    head: node.headRefOid,
    canMerge: ["ADMIN", "MAINTAIN", "WRITE"].includes(node.repository?.viewerPermission),
    mergeStrategy: node.repository?.viewerDefaultMergeMethod,
    // Null once a fork is deleted.
    sourcePath: node.headRepository?.nameWithOwner ?? path,
    sourceBranch: node.headRefName,
    targetBranch: node.baseRefName,
    author: node.author?.login ?? "ghost",
    workInProgress: !!node.isDraft,
    autoMerge: { enabled: !!node.autoMergeRequest },
    commentCount: node.comments?.totalCount ?? 0,
    lastActivity: { date: node.updatedAt },
    checks: CHECKS[node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? null,
  };
}

/** `{pulls, capped, failed, error}` from a finished `gh` run. Partial results keep both pulls and error. */
export function parsePulls(result, status, limit) {
  let body = null;
  try {
    body = JSON.parse(result.stdout);
  } catch {
    // Not JSON: gh failed before it reached GitHub, and says why on stderr.
  }
  const searches = Object.keys(SCOPES).map((name) => body?.data?.[name]).filter(Boolean);
  let error = null;
  if (result.code === 4) error = "gh isn't signed in. Run `gh auth login`.";
  else if (result.code !== 0 || body?.errors?.length || !searches.length) {
    const text = body?.errors?.[0]?.message || body?.message || result.stderr || `gh exited with ${result.code}`;
    error = String(text).replace(/\s+/g, " ").trim().slice(0, 200);
  }
  const found = new Map();
  for (const search of searches) {
    for (const node of search.nodes ?? []) {
      // The search index lags, so a pull merged a moment ago still matches is:open.
      if (node?.id && node.state === NODE_STATE[status]) found.set(node.id, toPull(node));
    }
  }
  const pulls = [...found.values()].sort((a, b) =>
    String(b.lastActivity.date).localeCompare(String(a.lastActivity.date)),
  );
  return {
    pulls: pulls.slice(0, limit),
    capped: pulls.length > limit || searches.some((s) => s.issueCount > limit),
    failed: !searches.length,
    error,
  };
}
