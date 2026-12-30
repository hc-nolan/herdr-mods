# Pull Requests

Your OneDev, GitHub and Forgejo pull requests in one list, as a tab or a side panel.
Filter by state, source, project or text, and click through to the web.

![Pull Requests](preview.png)

## What you see

All text is Geist Mono, which ships with Herdr. Top to bottom:

- Tabs: Open, Merged, Closed, Stale, the current one underlined in `accent`. At the
  right, a search button and a filter button.
- With search on, a 30px field under the tabs.
- Open pulls under headings with a count, like the Agents list: Ready,
  Auto-merging, Dependencies (Dependabot and Renovate), Drafts. Empty headings
  are left out. Merged, Closed and Stale have one heading.
- A row a pull: forge icon, title and age; below it the project's last name and
  `#n`, the branch and the author. The target branch shows only when it isn't
  `main` or `master`.
- An open pull with checks has a badge beside its age: a spinner while any run,
  a cross if one failed, a dot if they passed. No checks, no badge.
- "N open pulls · updated HH:MM" and a refresh button.

From 700px wide, rows also show the comment count.

## How it behaves

- Open is selected first. A pull that is both a draft and auto-merging is a
  draft.
- An open pull with no activity for over 30 days is in Stale instead of Open.
  Exactly 30 days, or a date that can't be read, stays in Open. Switching between
  the two tabs doesn't refetch.
- The filter button opens a menu: one source or all (with two or more forges),
  one project or all, each with a count, and a link to each forge. The button is
  `accent` while a filter is on.
- Clicking a row's project shows only that project; clicking it again shows all.
- Clicking the title opens the pull request. Hovering shows the full title,
  branches and date. Closing search clears it.
- Only forges that are set up appear. One signed into later shows within a
  minute, or on refresh.
- A source that fails shows a red "GitHub: …" banner with Retry; the others still
  list. Other messages: "Loading pull requests…", "No forge is set up. …", "No
  pulls match these filters.", "No open pull requests." (adding "; N are in Stale" when that is why).
- It refreshes while visible: OneDev every 15s, Forgejo every 30s, GitHub every
  60s.
- It shows no agent status (working, blocked, done, idle).

## Built from

- One mod, `mods/pulls/`: `main.js`, `groups.js` (the headings), `forge.js` (HTTP and credentials), one
  provider each in `onedev.js`, `github.js` and `forgejo.js`, and icons. The
  palette entry "Pull requests" runs `tab.new` with this mod.
- A provider is `{ id, label, interval, available(), list(status, limit),
  home() }`. Add a forge by writing one and listing it in `main.js`.
- Props: `api`, `web`, `configPath` (default `~/.config/tod/config`), `sources`
  (`"onedev"`, `"github"`, `"forgejo"`), `forgejo` (`{ login, configPath }`),
  `status` (`open`, `merged`, `discarded` or `stale`), `project`.
- OneDev: GET with a Bearer token to `<server>/~api/pulls` (`query` of `open`,
  `merged` or `discarded`), `/projects` and `/users`.
  Checks: `/builds` for each open pull, counting those on its build commit.
- GitHub: one `gh api graphql` call through `herdr.exec`, searching your own,
  involved and review-requested pull requests, 100 each, with each last commit's
  check rollup.
- Forgejo: `/api/v1/repos/issues/search` for your own repositories and pulls you
  opened, are assigned, are mentioned in or are asked to review, up to 5 pages of 50 (or the server's lower cap) each, then
  `/repos/{owner}/{repo}/pulls/{n}` for branch names and
  `/repos/{owner}/{repo}/commits/{sha}/status` for each open pull's checks.
- As a side panel: the `herdr-tabs` mod and this block in `panel-body`:

  ```json
  { "id": "pulls", "type": "block", "content": { "mod": "pulls" } }
  ```

## Watch out

- **It can merge pull requests**, after a confirming click.
- **It reaches the network**, reads the access tokens in your `tod` and `tea`
  configs, and runs `gh`.
- GitHub's search index lags, so keep only results whose state matches the tab.
- `gh` exit code 4 means signed out: "gh isn't signed in. Run `gh auth login`."
- Only the newest 100 pulls of each forge are listed. Forgejo reads at most 250
  results a query, so an old closed pull behind that many merged ones is missed.
  Stale is cut from the same newest 100 open pulls, so past that the oldest are
  in neither tab.
- The stock tab bar has no button for it in the side panel.

## Done when

- Open pull requests from each set-up forge are listed with the right
  state.
- Open pulls quiet for over 30 days are in Stale and not in Open.
- Typing in search, picking a project and switching Open/Merged/Closed/Stale narrow
  the list, and "All projects" resets it.
- With `gh` signed out, GitHub doesn't appear and the others still list.
- Clicking a title opens the pull request in the browser.
