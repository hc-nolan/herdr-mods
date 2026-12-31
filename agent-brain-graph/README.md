# agent-brain-graph

Draws an [agent-brain](https://github.com/hc-nolan/agent-brain) memory graph.
Open it from the command palette: "Agent Brain: Memory Graph".

It needs agent-brain: its HTTP API running (`agent-brain serve`), and the
`agent-brain` CLI for "open session".

Props: `api` (default `http://127.0.0.1:4319`), `project`, `focus`
(`knowledge` or `all`), `limit`.

The look follows the agent-usage status line. The strip under the top bar shows
each node type's count and share, and clicking a tile hides or shows that type.

The **display** button shows or hides the side panel: saved views, layout (tiles
or circles), node size (by type, fixed, edges or mentions), colour (type,
project, session or age), edge types, thickness and opacity, and when labels
appear. Drag a gauge, or focus it and use the arrow keys. Settings are saved
between sessions.

Each cell is a project, sized by its node count, with each session's nodes kept
together; grouping by type gives a cell per type instead. Changing the layout,
grouping, spacing or size of the view lays the graph out again. Filtering hides
nodes where they are; it does not move them.

Click a node to open the inspector: its text, the events it came from and its
links. "open session" reads that part of the session in a terminal, with the
`agent-brain` CLI, from the same `api` server as the graph. Click an empty part
of a cell to zoom to it.

A view is a named copy of the panel's settings and the chosen project: type a
name and save, click it to switch. Saving under the same name replaces it. Age
is the order nodes were recorded in, not a date scale, and needs an agent-brain
API that sends `at` for each node.

## Install

From the repo root:

```sh
just install agent-brain-graph
```
