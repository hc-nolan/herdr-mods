# OneDev Builds

Your OneDev builds in one list, as a tab or a side panel, with the running ones
at the top.

![OneDev Builds](preview.png)

## What you see

Top to bottom:

- "Builds" (20px), a search field ("Search builds, jobs, branches, commits"),
  "OneDev ↗" and "↻".
- Filters: All, Running, Failed, Passed, Cancelled, "Project ▾", "Clear".
- A table: Status (84px), Build (180px, path and `#n`), Job (130px, with a
  Paused chip), Ref (branch, "tag x" or "PR #n"), Commit (70px, seven
  characters), Time (80px), Author (84px), When (130px), ↗.
- "N active · M builds · updated HH:MM:SS".

Below 1100px rows become cards and the link reads "↗". Status chips: Running in
`working`, Passed in `done`, Failed and Timed out in `blocked`, Cancelled dim,
Waiting muted.

## How it behaves

- All is selected first. Running, waiting and pending builds sort first, then
  newest submitted.
- "Project ▾" filters to one project. Clear resets the filters.
- When reads "queued", "started", or "finished", "failed" or "cancelled" and how
  long ago.
- It refreshes every 10s while visible; projects and users every 60s.
- Messages: "Loading builds…", "Couldn't load builds: …" with Retry, a "Refresh
  failed: …" banner over the old list, "No builds yet.", "No builds match these
  filters.", "No failed builds."
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/onedev-builds/`. The palette entry "OneDev: Builds" runs
  `tab.new` with it.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `status`,
  `project`, `bare`.
- `server-url=` and `access-token=` are read from the config file. It sends GET
  requests with a Bearer token to `<server>/~api/builds` (`query` empty,
  `running`, `failed`, `successful` or `cancelled`, `count=100`), `/projects`
  and `/users`.
- Uses `fetch`, `herdr.readTextFile` and `herdr.home`. Runs no programs.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "builds", "type": "block", "content": { "mod": "onedev-builds", "props": { "bare": true } } }
  ```

## Watch out

- **It reaches the network** and reads your `tod` config including its access
  token.
- All asks for both the unfiltered and the running builds and merges them by id,
  so a long-running build is not lost past the first 100.
- The stock tab bar has no button for it in the side panel.

## Done when

- Builds from your server are listed, active ones first.
- Each filter narrows the list and Clear resets it.
- ↗ opens the build in OneDev.
- With the server unreachable, it says why and offers Retry.
