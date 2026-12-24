// OneDev builds, with the access token the `tod` CLI uses.

import { getJson, todLogin, trimSlash } from "./forge.js";

export function onedev(io, options = {}) {
  let auth = null;
  // Kept when a rejected token clears `auth`, so the "open" button still works.
  let site = trimSlash(options.web);
  const signIn = async () => {
    auth ??= await todLogin(io, options);
    if (auth) site = auth.web;
    return auth;
  };
  let projects = new Map();
  let users = new Map();
  let metaAt = 0;

  const get = async (path, params) => {
    const login = await signIn();
    if (!login) throw new Error("No OneDev config");
    try {
      return await getJson(io, `${login.api}${path}`, params, `Bearer ${login.token}`);
    } catch (e) {
      // A replaced token is picked up from the config on the next try.
      if (e.status === 401) auth = null;
      throw e;
    }
  };

  async function loadMeta() {
    const [p, u] = await Promise.allSettled([
      get("/projects", [["offset", 0], ["count", 500]]),
      get("/users", [["offset", 0], ["count", 200]]),
    ]);
    if (p.status === "fulfilled") projects = new Map(p.value.map((x) => [x.id, x]));
    if (u.status === "fulfilled") users = new Map(u.value.map((x) => [x.id, x]));
    if (p.status === "fulfilled" && u.status === "fulfilled") metaAt = Date.now();
  }

  const projectPath = (id) => projects.get(id)?.path || projects.get(id)?.name || `project ${id}`;
  // OneDev's pages are under the project's path. Without it there is only the front page.
  const pageUrl = (web, id, number) => {
    const path = projects.get(id)?.path;
    return path ? `${web}/${path}/~builds/${number}` : web;
  };
  const userName = (id) => {
    if (id === -1) return "system";
    return users.get(id)?.name || users.get(id)?.fullName || (id == null ? "unknown" : `user ${id}`);
  };
  const fetchBuilds = (query, limit) => get("/builds", [["query", query], ["offset", 0], ["count", limit]]);

  return {
    id: "onedev",
    label: "OneDev",
    interval: 10000,
    async available() {
      // Read afresh: a login removed or changed since is noticed here.
      auth = null;
      return !!(await signIn());
    },
    home: () => site,
    async list(filter, limit) {
      if (!(await signIn())) throw new Error("No OneDev config");
      const { web } = auth;
      // "All" also asks for running builds, so an old one isn't pushed off the list.
      const queries = filter === "all" ? ["", "running"] : [filter];
      const results = await Promise.allSettled(queries.map((q) => fetchBuilds(q, limit)));
      const done = results.filter((r) => r.status === "fulfilled");
      const failed = results.find((r) => r.status === "rejected");
      if (!done.length) throw failed.reason;
      const found = [...new Map(done.flatMap((r) => r.value).map((b) => [b.id, b])).values()];
      const unknown = found.some((b) => !projects.has(b.projectId) || (b.submitterId > 0 && !users.has(b.submitterId)));
      if (unknown || Date.now() - metaAt > 60000) await loadMeta();
      const builds = found.map((b) => ({
        ...b,
        source: "onedev",
        id: `od-${b.id}`,
        path: projectPath(b.projectId),
        author: userName(b.submitterId),
        url: pageUrl(web, b.projectId, b.number),
      }));
      return { builds, capped: done.some((r) => r.value.length >= limit), error: failed ? String(failed.reason?.message || failed.reason) : null };
    },
  };
}
