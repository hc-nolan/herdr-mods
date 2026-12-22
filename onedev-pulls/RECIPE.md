# Pull Requests

Your OneDev and GitHub pull requests in one list, as a tab or a side panel.
Filter by state, source, project or text, and click through to the web.

![Pull Requests](preview.png)

## What you see

Top to bottom:

- "Pull requests" (20px semibold), a 32px search field up to 380px wide,
  "OneDev ↗", "GitHub ↗" and "↻".
- Filters: Open, Merged, Closed | OneDev, GitHub | "Project ▾" | "Clear".
- A table: Status (76px), Pull (190px: source icon, path and `#n`), Title
  (with Draft and Auto chips and a comment count), Branches (210px, "source →
  target"), Activity (130px, what happened and how long ago), Author (84px), ↗.
- "N open pulls · updated HH:MM:SS".

Below 1100px the header reads "Pulls" and rows become cards. Status chips: Open
in `accent`, Merged in `done`, Closed in `blocked`.

## How it behaves

- Open is selected first. Clicking a source toggle shows only that source;
  clicking it again shows both.
- "Project ▾" opens chips of "path · count". Clicking a row's project filters to
  it.
- Hovering Activity shows the full date. ↗ opens the pull request.
- A source that fails shows a red "OneDev: …" or "GitHub: …" banner with Retry;
  the other still lists. Other messages: "Loading pull requests…", "No pulls
  match these filters.", "No open pull requests."
- It refreshes while visible: OneDev every 15s, GitHub every 60s.
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/onedev-pulls/`, with `main.js`, `github.js` and three icons.
  The palette entry "Pull requests" runs `tab.new` with this mod.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `sources`
  (`"onedev"`, `"github"`), `status`, `project`, `bare`.
- OneDev: `server-url=` and `access-token=` are read from the config file. It
  sends GET requests with a Bearer token to `<server>/~api/pulls` (`query` of
  `open`, `merged` or `discarded`, `count=100`), `/projects` and `/users`.
- GitHub: one `gh api graphql` call through `herdr.exec`, searching your own,
  involved and review-requested pull requests, 100 each.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "pulls", "type": "block", "content": { "mod": "onedev-pulls", "props": { "bare": true } } }
  ```

## Watch out

- **It reaches the network**, reads your `tod` config including its access
  token, and runs `gh`.
- GitHub's search index lags, so keep only results whose state matches the tab.
- `gh` exit code 4 means signed out: "gh isn't signed in. Run `gh auth login`."
- Only the first 100 results of each query are listed.
- The stock tab bar has no button for it in the side panel.

## Done when

- Open pull requests from each signed-in source are listed with the right
  state.
- Typing in search, picking a project and switching Open/Merged/Closed narrow
  the list, and Clear resets it.
- With `gh` signed out, OneDev still lists and a GitHub banner explains why.
- ↗ opens the pull request in the browser.
