# Agent Brain Graph

A tab that draws the memory [agent-brain](https://github.com/hc-nolan/agent-brain)
has built from your agent sessions: facts, procedures, doctrines, episodes,
sessions, entities and projects, and the links between them.

![Agent Brain Graph](preview.png)

## What you see

Monospace text throughout. Top to bottom:

- A thin top bar: the "agent-brain" mark, a project picker and a "view" button,
  with the number of settings changed from the defaults.
- The graph: dark cells, one a project, each node a small square in its type's
  colour, faint lines for edges.
- A footer with each node type's colour and name, the node or cell under the
  pointer, and "fit" with the zoom level once the graph is zoomed or panned.

"view" opens a menu over the graph, 340px wide: one line each for show, shape,
group, colour, size and labels, then folded sections for node types, edges,
fine-tune and saved views, one open at a time, then refresh and reset. In a side
panel it can also reopen the graph in a tab.

Under 700px wide, the menus take the full width, the footer shows only the type
colours, and the inspector is a sheet along the bottom.

Colours follow the Herdr theme where it has one.

## How it behaves

- Clicking a type in the footer hides or shows it. Under 700px the colours open
  the node types in the view menu.
- Cells are sized by node count, and each session's nodes are kept together.
  Grouping by type gives a cell per type instead.
- Changing the layout, grouping, spacing or size of the view lays the graph out
  again. Filtering hides nodes where they are.
- The menus and the inspector lie over the graph and never lay it out again.
  Clicking the graph with a menu open only closes the menu.
- Clicking a node opens the inspector: its text, the events it came from and its
  links. If it would cover the node, the graph slides aside, and back on close. "open session" reads that part of the session in a terminal with the
  `agent-brain` CLI.
- Clicking an empty part of a cell zooms to it. Drag to pan, scroll to zoom.
- A view is a named copy of the menu's settings and the chosen project. Saving
  under the same name replaces it.
- It reloads every 15s while visible.
- With the API down, it says it cannot reach it.

## Built from

- One mod, `mods/agent-brain-graph/`: `main.js`, `layout.js`, `graph.js` (the
  drawing), `display.js` (settings and node facts), `panel.js` (the view menu),
  `inspector.js`, `chrome.js` (the bars) and `theme.js`. The palette entry "Agent
  Brain: Memory Graph" runs `tab.new` with this mod.
- Props: `api` (default `http://127.0.0.1:4319`), `project`, `focus`
  (`knowledge` or `all`), `limit`.
- It reads `/health`, `/v1/projects`, `/v1/graph` and `/v1/node`.
- "open session" runs `agent-brain` through `terminal.open`, with
  `AGENT_BRAIN_URL` set to `api`.

## Watch out

- It shows your memory's text on screen, which can include anything said in a
  session.
- Colouring by age needs an agent-brain API that sends `at` for each node. Age is
  the order nodes were recorded in, not a date scale.

## Done when

- The graph draws one cell a project, and the counts match the node types in the view menu.
- Hiding a type removes its nodes without moving the rest.
- Clicking a node shows its text and source events.
- With the API stopped, the tab says so instead of staying blank.
