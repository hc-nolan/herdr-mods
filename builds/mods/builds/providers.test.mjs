import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { github } from "./github.js";
import { forgejo, toBuild } from "./forgejo.js";
import { onedev } from "./onedev.js";

test("forge.js matches the pulls mod's copy", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("./forge.js"), read("../../../pulls/mods/pulls/forge.js"));
});

test("github asks each repository, maps states and skips ones without Actions", async () => {
  const run = (id, status, conclusion) => ({ id, run_number: id, status, conclusion, created_at: `2026-12-0${id}`, updated_at: "2026-12-09" });
  const asked = [];
  const io = {
    exec: async (_cmd, [, path]) => {
      asked.push(path);
      if (path.startsWith("user/repos")) return { code: 0, stdout: JSON.stringify([{ full_name: "me/a" }, { full_name: "me/none" }]) };
      if (path.startsWith("repos/me/none")) return { code: 1, stderr: "gh: Not Found (HTTP 404)" };
      return { code: 0, stdout: JSON.stringify({ workflow_runs: [run(1, "completed", "failure"), run(2, "in_progress", null)] }) };
    },
  };
  const found = await github(io).list("all", 10);
  assert.equal(found.error, null);
  assert.deepEqual(found.builds.map((b) => [b.id, b.path, b.status, b.finishDate]), [
    ["gh-2", "me/a", "RUNNING", null],
    ["gh-1", "me/a", "FAILED", "2026-12-09"],
  ]);
  await github(io, { repos: ["me/a"] }).list("running", 10);
  assert.deepEqual(asked.slice(-5).map((p) => p.split("&status=")[1]), ["in_progress", "queued", "requested", "waiting", "pending"]);
  assert.match((await github(io, { repos: ["me/a", "me/none"] }).list("all", 10)).error, /^me\/none: .*404/);
});

test("github reports an error when every repository fails", async () => {
  const io = { exec: async () => ({ code: 4, stderr: "" }) };
  await assert.rejects(github(io, { repos: ["me/a"] }).list("all", 10), /gh auth login/);
});

test("forgejo maps runs and ignores zero times", async () => {
  const io = {
    home: () => "/h",
    readTextFile: async () => "logins:\n  - name: a\n    url: https://git.example\n    token: t\n",
    fetch: async (url) => ({
      ok: true,
      json: async () =>
        new URL(url).pathname === "/api/v1/user/repos"
          ? [{ full_name: "me/a", has_actions: true }, { full_name: "me/off", has_actions: false }]
          : { workflow_runs: [{ id: 4, index_in_repo: 2, status: "waiting", created: "2026-12-01T00:00:00Z", started: "1970-01-01T00:00:00Z" }] },
    }),
  };
  const { builds } = await forgejo(io).list("all", 10);
  assert.deepEqual(builds.map((b) => [b.path, b.number, b.status, b.runningDate]), [["me/a", 2, "WAITING", null]]);
});

test("onedev lists a running build once", async () => {
  const io = {
    home: () => "/h",
    readTextFile: async () => "server-url=https://o.example\naccess-token=t\n",
    fetch: async (url) => ({
      ok: true,
      json: async () => ({ "/~api/builds": [{ id: 1, number: 2, projectId: 3 }], "/~api/projects": [{ id: 3, path: "a/b" }] })[new URL(url).pathname] ?? [],
    }),
  };
  const { builds } = await onedev(io).list("all", 10);
  assert.deepEqual(builds.map((b) => [b.id, b.url]), [["od-1", "https://o.example/a/b/~builds/2"]]);
});

test("cut-off results say so and keep running builds", async () => {
  const run = (id, status) => ({ id, status, conclusion: "success", created_at: `2026-12-0${id}` });
  const io = {
    exec: async () => ({ code: 0, stdout: JSON.stringify({ total_count: 500, workflow_runs: [run(1, "in_progress"), run(2, "completed")] }) }),
  };
  const found = await github(io, { repos: ["me/a"] }).list("all", 1);
  assert.deepEqual([found.capped, found.builds.map((b) => b.status)], [true, ["RUNNING"]]);
});

test("an empty repo list lists nothing; all 404 is an error; a rejected token keeps the address", async () => {
  const none = { exec: async () => assert.fail("asked anyway") };
  assert.deepEqual((await github(none, { repos: [] }).list("all", 10)).builds, []);
  const gone = {
    exec: async (_c, [, path]) =>
      path.startsWith("user/repos") ? { code: 0, stdout: '[{"full_name":"me/a"}]' } : { code: 1, stderr: "HTTP 404" },
  };
  await assert.rejects(github(gone).list("all", 10), /404 from every repository/);
  const refused = {
    home: () => "/h",
    readTextFile: async () => "server-url=https://o.example\naccess-token=t\n",
    fetch: async () => ({ ok: false, status: 401, text: async () => "" }),
  };
  const provider = onedev(refused);
  await assert.rejects(provider.list("all", 10), /401/);
  assert.equal(provider.home(), "https://o.example");
});

test("a forgejo pull request run is labelled as one", () => {
  assert.deepEqual(["#12", "main", "#a"].map((prettyref) => toBuild("me/a", { prettyref }).refName), ["PR #12", "main", "#a"]);
});

test("All asks for active runs only when the first page was cut off", async () => {
  for (const [total, requests] of [[0, 1], [500, 6]]) {
    let asked = 0;
    const io = { exec: async () => (asked++, { code: 0, stdout: JSON.stringify({ total_count: total, workflow_runs: [] }) }) };
    await github(io, { repos: ["me/a"] }).list("all", 10);
    assert.equal(asked, requests);
  }
});
