// OneDev pull requests, with the access token the `tod` CLI uses.

import { getJson, postJson, todLogin, trimSlash } from "./forge.js";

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
    return path ? `${web}/${path}/~pulls/${number}` : web;
  };
  const userName = (id) => {
    if (id === -1) return "system";
    return users.get(id)?.name || users.get(id)?.fullName || (id == null ? "unknown" : `user ${id}`);
  };

  return {
    id: "onedev",
    label: "OneDev",
    interval: 15000,
    async available() {
      // Read afresh: a login removed or changed since is noticed here.
      auth = null;
      return !!(await signIn());
    },
    home: () => site,
    // OneDev holds the strategy on the pull itself.
    mergeMethod: async (pr) => pr.mergeStrategy,
    async merge(pr) {
      const login = await signIn();
      if (!login) throw new Error("No OneDev config");
      // The body is the merge's note.
      await postJson(io, `${login.api}/pulls/${pr.requestId}/merge`, "", `Bearer ${login.token}`);
    },
    async list(status, limit) {
      if (!(await signIn())) throw new Error("No OneDev config");
      const { web } = auth;
      const data = await get("/pulls", [["query", status], ["offset", 0], ["count", limit]]);
      const found = Array.isArray(data) ? data : [];
      const unknown = found.some((pr) => !projects.has(pr.targetProjectId) || (pr.submitterId > 0 && !users.has(pr.submitterId)));
      if (unknown || Date.now() - metaAt > 60000) await loadMeta();
      const pulls = found.map((pr) => ({
        ...pr,
        source: "onedev",
        id: `od-${pr.id}`,
        requestId: pr.id,
        path: projectPath(pr.targetProjectId),
        sourcePath: projectPath(pr.sourceProjectId ?? pr.targetProjectId),
        author: userName(pr.submitterId),
        url: pageUrl(web, pr.targetProjectId, pr.number),
      }));
      return { pulls, capped: pulls.length >= limit, error: null };
    },
  };
}
