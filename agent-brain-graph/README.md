# agent-brain-graph

Draws an [agent-brain](https://github.com/hc-nolan/agent-brain) memory graph.
Open it from the command palette: "Agent Brain: Memory Graph".

It needs agent-brain: its HTTP API running (`agent-brain serve`), and the
`agent-brain` CLI for "open session".

Props: `api` (default `http://127.0.0.1:4319`), `project`, `focus`
(`knowledge` or `all`), `limit`.

The look follows the agent-usage status line. The bar has the project picker and
one **view** button, which opens a menu over the graph: what to show, tiles or
circles, grouping, colour, node size and labels, then folded sections for node
types, edges, fine-tuning (spacing, sizes, thickness, opacity) and saved views.
The button counts the settings you have changed, and "reset" in the menu puts
them back. Drag a gauge, or focus it and use the arrow keys. Settings are saved
between sessions.

The footer names each node type's colour; click one to hide or show it. Under
700px wide, as in a side panel, it shows only the colours, which open the node
types in the menu, and the menu and inspector take the full width. "fit" appears
once you zoom or pan.

Each cell is a project, sized by its node count, with each session's nodes kept
together; grouping by type gives a cell per type instead. Changing the layout,
grouping, spacing or size of the view lays the graph out again. Filtering hides
nodes where they are; it does not move them.

Click a node to open the inspector over the graph: its text, the events it came
from and its links. If it would cover the node, the graph slides aside until you
close it. "open session" reads that part of the session in a terminal, with the
`agent-brain` CLI, from the same `api` server as the graph. Click an empty part
of a cell to zoom to it.

A saved view is a named copy of the menu's settings and the chosen project: type a
name and save, click it to switch. Saving under the same name replaces it. Age
is the order nodes were recorded in, not a date scale, and needs an agent-brain
API that sends `at` for each node.

## Install

From the repo root:

```sh
just install agent-brain-graph
```
