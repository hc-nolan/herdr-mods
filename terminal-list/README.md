# terminal-list

The sidebar's agents list with your plain terminals in it too, each marked
working or idle. Derived from Herdr's `sheet-side`, by way of
[tree-side](../tree-side).

- A shell at its prompt is idle. A shell running a command, or any other
  program, is working. A status the program reports itself wins.
- Terminals are named by the repo their folder is in now (else the folder), then
  by the pane's name, the tab's name if you gave it one, or what runs in them
  (`api · make`). "Grouped by space" still groups by Herdr's spaces.
- Terminals without a pane (background workers) stay hidden.
- A shell started inside another shell (`ssh`, `sudo -s`, `bash`) reads as
  working, because it is the outer shell's foreground command.

## Install

From the repo root:

```sh
just install terminal-list
```

It takes the place of the agents block. In your own layout (see
[tree-side](../tree-side) for cloning one), change the block that shows agents,
`{"mod": "tree-side", "props": {"part": "agents"}}` or its `sheet-side`
equivalent, to `{"mod": "terminal-list"}`. It works in a sidebar column with id
`sidebar`.

![terminal-list](preview.png)
