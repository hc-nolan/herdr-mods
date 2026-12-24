// Forgejo pull requests, with the login the `tea` CLI saved. `tea` itself isn't run.

import { getJson, mapLimit, teaLogin } from "./forge.js";

const STATE = { open: "open", merged: "closed", discarded: "closed" };
const STATUS = { open: "OPEN", merged: "MERGED", discarded: "DISCARDED" };
// The server's default page size ceiling.
const PAGE = 50;

export function forgejo(io, options = {}) {
  let auth = null;
  // Branch names are only on each pull, so they are kept until the pull changes.
  const branches = new Map();

  const get = async (path, params) => {
    try {
      return await getJson(io, `${auth.url}/api/v1${path}`, params, `token ${auth.token}`);
    } catch (e) {
      if (e.status === 401) auth = null;
      throw e;
    }
  };

  async function load() {
    auth ??= await teaLogin(io, options);
    return auth;
  }

  return {
    id: "forgejo",
    label: "Forgejo",
    interval: 30000,
    available: async () => !!(await load()),
    home: () => (auth ? `${auth.url}/pulls` : ""),
    async list(status, limit) {
      if (!(await load())) throw new Error("No tea login");
      auth.user ||= (await get("/user")).login;
      const scopes = [["owner", auth.user], ...["created", "assigned", "mentioned", "review_requested"].map((s) => [s, true])];
      const searches = await Promise.allSettled(
        scopes.map((scope) =>
          get("/repos/issues/search", [["type", "pulls"], ["state", STATE[status]], ["sort", "recentupdate"], ["limit", PAGE], scope]),
        ),
      );
      const done = searches.filter((s) => s.status === "fulfilled");
      const failed = searches.find((s) => s.status === "rejected");
      if (!done.length) throw failed.reason;

      const found = new Map();
      for (const { value } of done) {
        for (const issue of value) {
          // "closed" covers merged and discarded alike.
          if (status !== "open" && !!issue.pull_request?.merged !== (status === "merged")) continue;
          found.set(issue.id, issue);
        }
      }
      const newest = [...found.values()].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const shown = newest.slice(0, limit);

      await mapLimit(shown, 6, async (issue) => {
        const repo = issue.repository.full_name;
        const key = `${repo}#${issue.number}`;
        if (branches.get(key)?.at === issue.updated_at) return;
        const pr = await get(`/repos/${repo}/pulls/${issue.number}`);
        branches.set(key, {
          at: issue.updated_at,
          source: pr.head?.label || pr.head?.ref,
          target: pr.base?.ref,
          sourcePath: pr.head?.repo?.full_name,
        });
      });

      const pulls = shown.map((issue) => {
        const path = issue.repository.full_name;
        const b = branches.get(`${path}#${issue.number}`);
        return {
          source: "forgejo",
          id: `fj-${issue.id}`,
          number: issue.number,
          title: issue.title,
          url: issue.html_url,
          status: STATUS[status],
          path,
          sourcePath: b?.sourcePath ?? path,
          sourceBranch: b?.source,
          targetBranch: b?.target,
          author: issue.user?.login ?? "ghost",
          workInProgress: !!issue.pull_request?.draft,
          autoMerge: { enabled: false },
          commentCount: issue.comments ?? 0,
          lastActivity: { date: issue.updated_at },
        };
      });
      return {
        pulls,
        capped: newest.length > limit || done.some((s) => s.value.length >= PAGE),
        error: failed ? String(failed.reason?.message || failed.reason) : null,
      };
    },
  };
}
