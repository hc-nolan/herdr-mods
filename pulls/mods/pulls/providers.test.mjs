import test from "node:test";
import assert from "node:assert/strict";
import { parseTeaLogins, teaLogin, todLogin } from "./forge.js";
import { onedev } from "./onedev.js";
import { github } from "./github.js";
import { forgejo } from "./forgejo.js";

const TEA = `logins:
    - name: other
      url: https://other.example/
      token: aaa
      default: false
    - name: main
      url: https://git.example
      token: "bbb"
      default: true
      user: me
preferences:
    editor: false
`;

const ok = (body) => ({ ok: true, json: async () => body });

function fakeIo({ files = {}, exec, routes = () => null } = {}) {
  return {
    home: () => "/h",
    readTextFile: async (path) => files[path] ?? null,
    exec: exec ?? (async () => { throw new Error("not installed"); }),
    fetch: async (url, init) => {
      const body = routes(new URL(url), init);
      return body ? ok(body) : { ok: false, status: 404, text: async () => '{"message":"nope"}' };
    },
  };
}

test("tea logins: the default unless one is named, and only those with a token", async () => {
  assert.deepEqual(parseTeaLogins(TEA).map((l) => l.name), ["other", "main"]);
  const io = fakeIo({ files: { "/h/.config/tea/config.yml": TEA } });
  assert.deepEqual(await teaLogin(io), { url: "https://git.example", token: "bbb", user: "me" });
  assert.equal((await teaLogin(io, { login: "other" })).url, "https://other.example");
  assert.equal(await teaLogin(io, { login: "gone" }), null);
  assert.equal(await teaLogin(fakeIo()), null);
});

test("nothing set up means no forge is available", async () => {
  const io = fakeIo();
  for (const make of [onedev, github, forgejo]) assert.equal(await make(io).available(), false);
  assert.equal(await github(fakeIo({ exec: async () => ({ code: 1 }) })).available(), false);
  assert.equal(await todLogin(fakeIo({ files: { "/h/.config/tod/config": "server-url=https://o.example\n" } })), null);
});

test("onedev names projects and authors, and links to the pull", async () => {
  const io = fakeIo({
    files: { "/h/.config/tod/config": "server-url=https://o.example/\naccess-token=t\n" },
    routes: (url) => ({
      "/~api/pulls": [{ id: 1, number: 7, targetProjectId: 3, submitterId: 5 }],
      "/~api/projects": [{ id: 3, path: "a/b" }],
      "/~api/users": [{ id: 5, name: "sam" }],
    })[url.pathname],
  });
  const provider = onedev(io);
  assert.equal(await provider.available(), true);
  const [pr] = (await provider.list("open", 10)).pulls;
  assert.deepEqual([pr.id, pr.path, pr.author, pr.url], ["od-1", "a/b", "sam", "https://o.example/a/b/~pulls/7"]);
});

test("forgejo splits closed into merged and discarded, and fills in branches", async () => {
  const issue = (id, merged) => ({
    id, number: id, title: "t", html_url: "u", updated_at: `2026-12-0${id}`,
    repository: { full_name: "me/r" }, user: { login: "me" }, pull_request: { merged },
  });
  let details = 0;
  const io = fakeIo({
    files: { "/h/.config/tea/config.yml": TEA },
    routes: (url, init) => {
      assert.equal(init.headers.Authorization, "token bbb");
      if (url.pathname === "/api/v1/repos/issues/search") return [issue(1, true), issue(2, false)];
      if (url.pathname === "/api/v1/settings/api") return { max_response_items: 50 };
      details += 1;
      return { head: { label: "feat", repo: { full_name: "me/r" } }, base: { ref: "main" } };
    },
  });
  const provider = forgejo(io);
  const merged = await provider.list("merged", 10);
  assert.deepEqual(merged.pulls.map((p) => [p.id, p.status, p.sourceBranch, p.targetBranch]), [["fj-1", "MERGED", "feat", "main"]]);
  assert.deepEqual((await provider.list("discarded", 10)).pulls.map((p) => p.id), ["fj-2"]);
  await provider.list("merged", 10);
  assert.equal(details, 2);
});

test("tea logins at column 0 are read", () => {
  assert.equal(parseTeaLogins("logins:\n- name: a\n  url: u\n  token: t\nx: 1\n")[0].token, "t");
});

test("forgejo pages past merged pulls to find discarded ones, and reports failed lookups", async () => {
  const issue = (id, merged) => ({ id, number: id, updated_at: "2026-12-01", repository: { full_name: "me/r" }, pull_request: { merged } });
  const io = fakeIo({
    files: { "/h/.config/tea/config.yml": TEA },
    routes: (url) => {
      if (url.pathname !== "/api/v1/repos/issues/search") return null;
      return url.searchParams.get("page") === "1" ? Array.from({ length: 50 }, (_, i) => issue(i + 1, true)) : [issue(99, false)];
    },
  });
  const found = await forgejo(io).list("discarded", 10);
  assert.deepEqual(found.pulls.map((p) => p.id), ["fj-99"]);
  assert.match(found.error, /404/);
});

test("forgejo pages by the server's cap, and a removed login is noticed", async () => {
  const files = { "/h/.config/tea/config.yml": TEA, "/h/.config/tod/config": "server-url=https://o.example\naccess-token=t\n" };
  const issue = (id) => ({ id, number: id, updated_at: "2026-12-01", repository: { full_name: "me/r" }, pull_request: {} });
  const io = fakeIo({
    files,
    routes: (url) => {
      if (url.pathname === "/api/v1/settings/api") return { max_response_items: 2 };
      if (url.pathname !== "/api/v1/repos/issues/search") return { head: {}, base: {} };
      assert.equal(url.searchParams.get("limit"), "2");
      return url.searchParams.get("page") === "1" ? [issue(1), issue(2)] : [issue(3)];
    },
  });
  const providers = [forgejo(io), onedev(io)];
  assert.equal((await providers[0].list("open", 10)).pulls.length, 3);
  for (const p of providers) assert.equal(await p.available(), true);
  delete files["/h/.config/tea/config.yml"];
  delete files["/h/.config/tod/config"];
  for (const p of providers) assert.equal(await p.available(), false);
});

test("each forge merges with the pull's method and guards the head where it can", async () => {
  const sent = [];
  const files = { "/h/.config/tea/config.yml": TEA, "/h/.config/tod/config": "server-url=https://o.example\naccess-token=t\n" };
  const io = fakeIo({ files, exec: async (_c, args) => (sent.push(args.join(" ")), { code: 0, stdout: "{}" }) });
  io.fetch = async (url, init) => {
    if (init.method !== "POST") return ok({ default_merge_style: "squash" });
    sent.push(`${url} ${init.body}`);
    return { ok: true, json: async () => assert.fail("a merge reply was read") };
  };
  const pr = { path: "me/r", number: 2, head: "abc", requestId: 9, mergeStrategy: "SQUASH" };
  for (const make of [onedev, github, forgejo]) {
    const provider = make(io);
    await provider.merge(pr, await provider.mergeMethod(pr));
  }
  assert.deepEqual(sent, [
    'https://o.example/~api/pulls/9/merge ""',
    "api -X PUT repos/me/r/pulls/2/merge -f merge_method=squash -f sha=abc",
    'https://git.example/api/v1/repos/me/r/pulls/2/merge {"Do":"squash","head_commit_id":"abc"}',
  ]);
});

test("a refused merge carries the forge's reason", async () => {
  const io = fakeIo({ exec: async () => ({ code: 1, stderr: "gh: Pull Request is not mergeable (HTTP 405)\n" }) });
  await assert.rejects(github(io).merge({ path: "me/r", number: 1 }, "MERGE"), /not mergeable/);
});

test("onedev checks come from the newest run of each job on the build commit", async () => {
  let builds = [];
  const io = fakeIo({
    files: { "/h/.config/tod/config": "server-url=https://o.example\naccess-token=t\n" },
    routes: (url) => {
      if (url.pathname === "/~api/builds") {
        assert.equal(url.searchParams.get("query"), '"Pull Request" is "a/b#7"');
        return builds;
      }
      return {
        "/~api/pulls": [{ id: 1, number: 7, targetProjectId: 3, buildCommitHash: "new" }],
        "/~api/projects": [{ id: 3, path: "a/b" }],
        "/~api/users": [],
      }[url.pathname];
    },
  });
  const run = (number, status, commitHash = "new", jobName = "ci") => ({ number, status, commitHash, jobName });
  const checks = async (...list) => ((builds = list), (await onedev(io).list("open", 10)).pulls[0].checks);
  assert.equal(await checks(), null);
  assert.equal(await checks(run(1, "FAILED", "old")), null);
  assert.equal(await checks(run(1, "FAILED"), run(2, "SUCCESSFUL")), "passed");
  assert.equal(await checks(run(1, "SUCCESSFUL"), run(2, "RUNNING", "new", "e2e")), "pending");
  assert.equal(await checks(run(1, "RUNNING"), run(2, "TIMED_OUT", "new", "e2e")), "failed");
});

test("forgejo asks for the head commit's status on open pulls", async () => {
  let combined = { state: "failure", total_count: 1 };
  const issue = { id: 1, number: 1, updated_at: "2026-12-01", repository: { full_name: "me/r" }, pull_request: {} };
  const io = fakeIo({
    files: { "/h/.config/tea/config.yml": TEA },
    routes: (url) => {
      if (url.pathname === "/api/v1/repos/issues/search") return [issue];
      if (url.pathname === "/api/v1/repos/me/r/commits/abc/status") return combined;
      return { head: { sha: "abc" }, base: {} };
    },
  });
  const provider = forgejo(io);
  assert.equal((await provider.list("open", 10)).pulls[0].checks, "failed");
  combined = { state: "", total_count: 0 };
  assert.equal((await provider.list("open", 10)).pulls[0].checks, null);
});
