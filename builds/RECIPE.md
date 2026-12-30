# Builds

Your OneDev builds and your GitHub and Forgejo Actions runs in one list, as a
tab or a side panel, failed ones at the top and a push to a row. Filter by state, forge, project or
text, and click through to the web.

![Builds](preview.png)

## What you see

All text is Geist Mono, which ships with Herdr. Top to bottom:

- Tabs: All, Running, Failed, Passed, Cancelled, the current one underlined in
  `accent`. At the right, a search button and a filter button.
- With search on, a 30px field under the tabs.
- All is the pushes newest first, without headings. The other tabs put them
  under headings with a count, like the Agents list: Failed (`blocked`),
  Running (`working`), Passed (`done`), Cancelled, Other, Earlier failures. Empty
  headings are left out.
- A row a push: forge icon, the project's last name, the ref (branch, "tag x" or
  "PR #n"), the commit's first seven characters and the age. Below it, each job
  with its mark, name and time: a spinner for running, a cross for failed or
  timed out, a dot for passed, a ring for the rest. Waiting jobs read "queued",
  paused ones "paused".
- "N active · M builds · updated HH:MM" and a refresh button.

From 700px wide, rows also show the author.

## How it behaves

- All is selected first. Builds with the same forge, project, ref and commit are
  one push, its jobs in the order they started; newest pushes come first.
- A push is listed by its worst job: failed, then running, then passed. Once a
  failed job runs again on the same branch, the old push moves to Earlier
  failures.
- The filter button opens a menu: one source or all (with two or more forges),
  one project or all, each with a count, and a link to each forge. The button is
  `accent` while a filter is on.
- Clicking a row's project shows only that project; clicking it again shows all.
- Clicking a job opens it. Hovering shows its number, status, author and date;
  hovering the commit shows the full hash. Closing search clears it.
- Only forges that are set up appear. One signed into later shows within a
  minute, or on refresh.
- It refreshes while visible: OneDev every 10s, Forgejo every 30s, GitHub every
  2 minutes. A forge silent for two minutes shows an error. The Failed tab also
  loads recent builds, to tell which failures were run again.
- A forge that fails shows a red "GitHub: …" banner with Retry; the others still
  list. Other messages: "Loading builds…", "No forge is set up. …", "No builds
  yet.", "No builds match these filters.", "No failed builds."
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/builds/`: `main.js`, `forge.js` (HTTP and credentials),
  `groups.js` (pushes and headings), `repos.js`, one provider each in `onedev.js`, `github.js` and `forgejo.js`, and
  icons. The palette entry "Builds" runs `tab.new` with it.
- A provider is `{ id, label, interval, available(), list(filter, limit),
  home() }`. Add a forge by writing one and listing it in `main.js`.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `sources`
  (`"onedev"`, `"github"`, `"forgejo"`), `github` (`{ repos }`), `forgejo`
  (`{ login, configPath, repos }`), `status`, `project`.
- OneDev: GET with a Bearer token to `<server>/~api/builds`, `/projects` and
  `/users`.
- GitHub: `gh api` through `herdr.exec`: `user/repos`, then
  `repos/{owner}/{repo}/actions/runs` for 10 repositories.
- Forgejo: `/api/v1/user/repos`, then `/repos/{owner}/{repo}/actions/runs` for 10
  repositories. Needs a Forgejo with the runs API.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "builds", "type": "block", "content": { "mod": "builds" } }
  ```

## Watch out

- **It reaches the network**, reads the access tokens in your `tod` and `tea`
  configs, and runs `gh`.
- GitHub limits requests by the hour. Each refresh makes, per repository: one for
  All (six if it has more than 20 runs), five for Running, two for Failed, one for
  Passed or Cancelled.
- OneDev's All asks for both the unfiltered and the running builds and merges
  them, so a long-running build is not lost past the first 100.
- The stock tab bar has no button for it in the side panel.

## Done when

- Builds from each set-up forge are listed, failed ones first.
- Each filter narrows the list and "All projects" resets it.
- Clicking a job opens it in its forge.
- With one server unreachable, the others still list and a banner says why.
