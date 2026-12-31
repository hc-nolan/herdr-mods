# Hyperfix tasks

A tasks overview for Hyperfix, a private tracking app: every ticket in one tab or
side panel, filtered and sorted, with status and priority changed in place.
Without a Hyperfix instance it has nothing to show.

## What you see

A header with a search field and a refresh button, a filter bar, and the
tickets: in a wide tab a table with queue, key, title, labels, module, priority,
due date and status; in a narrow panel, compact rows. Errors show above the list.

## How it behaves

- Filters for project, status, priority, labels and module, each "Is" or "Is
  not", or the same filter written as query text.
- Sorts by queue, due date, priority, newest or recently updated. Backlog and
  completed tickets can be shown or hidden.
- A ticket with subtasks expands to list them. Status and priority are changed
  from the row; clicking a ticket opens it in the browser.
- Refreshes every 15s while the window is visible.
- Each tab remembers its own view; the side panel keeps one per space.

## Built from

- One mod, `mods/hyperfix-tasks/`: `main.js`, `query.js` (filters and query
  text), `view-state.js` (saved views) and `icons/`.
- `~/.config/hyperfix/url` holds the instance's address and
  `~/.config/hyperfix/mcp-token` an API key. The props `api`, `web` and
  `tokenPath` override them.
- The REST API under `<url>/api/tasks`: tickets, projects, workflow, labels and
  modules.
- Runs no programs. It sends your API key to the address you give it.

## Watch out

- The API belongs to a private app. To use this with another tracker, rewrite
  the requests in `main.js`.

## Done when

- With both files in place the tickets load, and a filter narrows them.
- With no URL file, the error names the file to create.
