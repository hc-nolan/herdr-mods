// Forgejo pull requests, with the login the `tea` CLI saved. `tea` itself isn't run.

import { getJson, mapLimit, postJson, teaLogin } from "./forge.js";

const STATE = { open: "open", merged: "closed", discarded: "closed" };
const STATUS = { open: "OPEN", merged: "MERGED", discarded: "DISCARDED" };
const CHECKS = { success: "passed", warning: "passed", failure: "failed", error: "failed", pending: "pending" };
// What is asked for; a server may cap pages lower.
const PAGE = 50;
// "closed" mixes merged and discarded, so finding enough of one can take a few pages.
const MAX_PAGES = 5;

export function forgejo(io, options = {}) {
  let auth = null;
  // Kept when a rejected token clears `auth`, so the "open" button still works.
  let site = "";
  // Branch names are only on each pull, so they are kept until the pull changes.
  const branches = new Map();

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

  /** One search, paged until it has `limit` pulls of this status, or MAX_PAGES. */
  async function search(status, limit, scope, size) {
    const matches = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const issues = await get("/repos/issues/search", [
        ["type", "pulls"], ["state", STATE[status]], ["sort", "recentupdate"], ["limit", size], ["page", page], scope,
      ]);
      // "closed" covers merged and discarded alike.
      matches.push(...issues.filter((i) => status === "open" || !!i.pull_request?.merged === (status === "merged")));
      if (issues.length < size) return { matches, more: false };
      if (matches.length >= limit) break;
    }
    return { matches, more: true };
  }

  // Asked once a server. Without the answer, assume it allows what is asked.
  let pages = null;
  async function pageSize() {
    if (pages?.url !== auth.url) {
      const url = auth.url;
      try {
        pages = { url, size: Math.min(PAGE, (await get("/settings/api")).max_response_items || PAGE) };
      } catch {
        return PAGE;
      }
    }
    return pages.size;
  }

  async function load() {
    auth ??= await teaLogin(io, options);
    if (auth) site = auth.url;
    return auth;
  }

  return {
    id: "forgejo",
    label: "Forgejo",
    interval: 30000,
    // Read afresh: a login removed or changed since is noticed here.
    available: async () => {
      auth = null;
      return !!(await load());
    },
    home: () => (site ? `${site}/pulls` : ""),
    async mergeMethod(pr) {
      return (await get(`/repos/${pr.path}`)).default_merge_style || "merge";
    },
    async merge(pr, method) {
      const login = await load();
      if (!login) throw new Error("No tea login");
      // Forgejo refuses if the branch has moved since it was listed.
      const body = { Do: method, ...(pr.head ? { head_commit_id: pr.head } : {}) };
      await postJson(io, `${login.url}/api/v1/repos/${pr.path}/pulls/${pr.number}/merge`, body, `token ${login.token}`);
    },
    async list(status, limit) {
      if (!(await load())) throw new Error("No tea login");
      const login = auth;
      login.user ||= (await get("/user")).login;
      const scopes = [["owner", login.user], ...["created", "assigned", "mentioned", "review_requested"].map((s) => [s, true])];
      const size = await pageSize();
      const searches = await Promise.allSettled(scopes.map((scope) => search(status, limit, scope, size)));
      const done = searches.filter((s) => s.status === "fulfilled");
      const failed = searches.find((s) => s.status === "rejected");
      if (!done.length) throw failed.reason;

      const found = new Map();
      for (const { value } of done) {
        for (const issue of value.matches) found.set(issue.id, issue);
      }
      const newest = [...found.values()].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const shown = newest.slice(0, limit);

      const details = await mapLimit(shown, 6, async (issue) => {
        const repo = issue.repository.full_name;
        const key = `${repo}#${issue.number}`;
        if (branches.get(key)?.at === issue.updated_at) return;
        const pr = await get(`/repos/${repo}/pulls/${issue.number}`);
        branches.set(key, {
          at: issue.updated_at,
          source: pr.head?.label || pr.head?.ref,
          target: pr.base?.ref,
          sourcePath: pr.head?.repo?.full_name,
          head: pr.head?.sha,
          canMerge: pr.base?.repo?.permissions?.push,
        });
      });

      // Statuses change without the pull changing, so they are asked for every time.
      const checks = new Map();
      const asked = await mapLimit(status === "open" ? shown : [], 6, async (issue) => {
        const repo = issue.repository.full_name;
        const head = branches.get(`${repo}#${issue.number}`)?.head;
        if (!head) return;
        const combined = await get(`/repos/${repo}/commits/${head}/status`);
        if (combined.total_count) checks.set(issue.id, CHECKS[combined.state]);
      });

      const broken = failed ?? [...details, ...asked].find((d) => d.status === "rejected");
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
          head: b?.head,
          canMerge: b?.canMerge,
          sourcePath: b?.sourcePath ?? path,
          sourceBranch: b?.source,
          targetBranch: b?.target,
          author: issue.user?.login ?? "ghost",
          workInProgress: !!issue.pull_request?.draft,
          autoMerge: { enabled: false },
          commentCount: issue.comments ?? 0,
          lastActivity: { date: issue.updated_at },
          checks: checks.get(issue.id) ?? null,
        };
      });
      return {
        pulls,
        capped: newest.length > limit || done.some((s) => s.value.more),
        error: broken ? String(broken.reason?.message || broken.reason) : null,
      };
    },
  };
}
