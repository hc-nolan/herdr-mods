# Builds

Your OneDev builds and your GitHub and Forgejo Actions runs in one list, as a
tab or a side panel, running ones at the top. Filter by state, forge, project or
text, and click through to the web.

![Builds](preview.png)

## What you see

Top to bottom:

- "Builds" (20px semibold), a search field ("Search builds, jobs, branches,
  commits"), a "↗" button for each forge and "↻".
- Filters: All, Running, Failed, Passed, Cancelled | one toggle per forge (two or
  more) | "Project ▾" | "Clear".
- A table: Status (84px), Build (180px: source icon, path and `#n`), Job (130px,
  with a Paused chip), Ref (branch, "tag x" or "PR #n"), Commit (70px, seven
  characters), Time (80px), Author (84px), When (130px), ↗.
- "N active · M builds · updated HH:MM:SS".

Below 1100px rows become cards. Status chips: Running in `working`, Passed in
`done`, Failed and Timed out in `blocked`, Cancelled dim, Waiting muted.

## How it behaves

- All is selected first. Running, waiting and pending builds sort first, then the
  newest submitted.
- Clicking a forge toggle shows only that forge; clicking it again shows all.
- "Project ▾" filters to one project. Clear resets the filters.
- When reads "queued", "started", or "finished", "failed" or "cancelled" and how
  long ago.
- Only forges that are set up appear. One signed into later shows within a
  minute, or on "↻".
- It refreshes while visible: OneDev every 10s, Forgejo every 30s, GitHub every
  60s.
- A forge that fails shows a red "GitHub: …" banner with Retry; the others still
  list. Other messages: "Loading builds…", "No forge is set up. …", "No builds
  yet.", "No builds match these filters.", "No failed builds."
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/builds/`: `main.js`, `forge.js` (HTTP and credentials),
  `repos.js`, one provider each in `onedev.js`, `github.js` and `forgejo.js`, and
  icons. The palette entry "Builds" runs `tab.new` with it.
- A provider is `{ id, label, interval, available(), list(filter, limit),
  home() }`. Add a forge by writing one and listing it in `main.js`.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `sources`
  (`"onedev"`, `"github"`, `"forgejo"`), `github` (`{ repos }`), `forgejo`
  (`{ login, configPath, repos }`), `status`, `project`, `bare`.
- OneDev: GET with a Bearer token to `<server>/~api/builds`, `/projects` and
  `/users`.
- GitHub: `gh api` through `herdr.exec`: `user/repos`, then
  `repos/{owner}/{repo}/actions/runs` for 10 repositories.
- Forgejo: `/api/v1/user/repos`, then `/repos/{owner}/{repo}/actions/runs` for 10
  repositories. Needs a Forgejo with the runs API.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "builds", "type": "block", "content": { "mod": "builds", "props": { "bare": true } } }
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

- Builds from each set-up forge are listed, active ones first.
- Each filter narrows the list and Clear resets it.
- ↗ opens the build in its forge.
- With one server unreachable, the others still list and a banner says why.
