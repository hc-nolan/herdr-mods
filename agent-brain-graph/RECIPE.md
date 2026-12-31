# Agent Brain Graph

A tab that draws the memory [agent-brain](https://github.com/hc-nolan/agent-brain)
has built from your agent sessions: facts, procedures, doctrines, episodes,
sessions, entities and projects, and the links between them.

![Agent Brain Graph](preview.png)

## What you see

Monospace text throughout. Top to bottom:

- A top bar: the "agent-brain" mark, a project picker, a "display" button, the
  node and edge counts, a "knowledge" / "everything" switch, "fit" and refresh.
- A strip with each node type's colour, count and share.
- On the left, the display panel: saved views, layout, node size, colour, edge
  types with counts, thickness, opacity and labels.
- The graph: dark cells, one a project, each node a small square in its type's
  colour, faint lines for edges.
- A footer with the hovered or selected node and the zoom level.

Colours follow the Herdr theme where it has one.

## How it behaves

- Clicking a tile in the type strip hides or shows that type.
- Cells are sized by node count, and each session's nodes are kept together.
  Grouping by type gives a cell per type instead.
- Changing the layout, grouping, spacing or size of the view lays the graph out
  again. Filtering hides nodes where they are.
- Clicking a node opens the inspector: its text, the events it came from and its
  links. "open session" reads that part of the session in a terminal with the
  `agent-brain` CLI.
- Clicking an empty part of a cell zooms to it. Drag to pan, scroll to zoom.
- A view is a named copy of the panel's settings and the chosen project. Saving
  under the same name replaces it.
- It reloads every 15s while visible.
- With the API down, it says it cannot reach it.

## Built from

- One mod, `mods/agent-brain-graph/`: `main.js`, `layout.js`, `graph.js` (the
  drawing), `display.js` (settings and node facts), `panel.js`, `inspector.js`,
  `chrome.js` (the bars) and `theme.js`. The palette entry "Agent Brain: Memory
  Graph" runs `tab.new` with this mod.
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

- The graph draws one cell a project, and the counts match the type strip.
- Hiding a type removes its nodes without moving the rest.
- Clicking a node shows its text and source events.
- With the API stopped, the tab says so instead of staying blank.
