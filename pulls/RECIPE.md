# Pull Requests

Your OneDev, GitHub and Forgejo pull requests in one list, as a tab or a side panel.
Filter by state, source, project or text, and click through to the web.

![Pull Requests](preview.png)

## What you see

Top to bottom:

- "Pull requests" (20px semibold), a 32px search field up to 380px wide,
  a "↗" button for each forge and "↻".
- Filters: Open, Merged, Closed | one toggle per forge (two or more) | "Project ▾"
  | "Clear".
- A table: Status (76px), Pull (190px: source icon, path and `#n`), Title
  (with Draft and Auto chips and a comment count), Branches (210px, "source →
  target"), Activity (130px, what happened and how long ago), Author (84px), ↗.
- "N open pulls · updated HH:MM:SS".

Below 1100px the header reads "Pulls" and rows become cards. Status chips: Open
in `accent`, Merged in `done`, Closed in `blocked`.

## How it behaves

- Open is selected first. Clicking a source toggle shows only that source;
  clicking it again shows all.
- "Project ▾" opens chips of "path · count". Clicking a row's project filters to
  it.
- Hovering Activity shows the full date. ↗ opens the pull request.
- Only forges that are set up appear. One signed into later shows within a
  minute, or on "↻".
- A source that fails shows a red "GitHub: …" banner with Retry; the others still
  list. Other messages: "Loading pull requests…", "No forge is set up. …", "No
  pulls match these filters.", "No open pull requests."
- It refreshes while visible: OneDev every 15s, Forgejo every 30s, GitHub every
  60s.
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/pulls/`: `main.js`, `forge.js` (HTTP and credentials), one
  provider each in `onedev.js`, `github.js` and `forgejo.js`, and icons. The
  palette entry "Pull requests" runs `tab.new` with this mod.
- A provider is `{ id, label, interval, available(), list(status, limit),
  home() }`. Add a forge by writing one and listing it in `main.js`.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `sources`
  (`"onedev"`, `"github"`, `"forgejo"`), `forgejo` (`{ login, configPath }`),
  `status`, `project`, `bare`.
- OneDev: GET with a Bearer token to `<server>/~api/pulls` (`query` of `open`,
  `merged` or `discarded`), `/projects` and `/users`.
- GitHub: one `gh api graphql` call through `herdr.exec`, searching your own,
  involved and review-requested pull requests, 100 each.
- Forgejo: `/api/v1/repos/issues/search` for your own repositories and pulls you
  opened, are assigned, are mentioned in or are asked to review, up to 5 pages of 50 (or the server's lower cap) each, then
  `/repos/{owner}/{repo}/pulls/{n}` for branch names.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "pulls", "type": "block", "content": { "mod": "pulls", "props": { "bare": true } } }
  ```

## Watch out

- **It reaches the network**, reads the access tokens in your `tod` and `tea`
  configs, and runs `gh`.
- GitHub's search index lags, so keep only results whose state matches the tab.
- `gh` exit code 4 means signed out: "gh isn't signed in. Run `gh auth login`."
- Only the newest 100 pulls of each forge are listed. Forgejo reads at most 250
  results a query, so an old closed pull behind that many merged ones is missed.
- The stock tab bar has no button for it in the side panel.

## Done when

- Open pull requests from each set-up forge are listed with the right
  state.
- Typing in search, picking a project and switching Open/Merged/Closed narrow
  the list, and Clear resets it.
- With `gh` signed out, GitHub doesn't appear and the others still list.
- ↗ opens the pull request in the browser.
