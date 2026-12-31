# tree-side

Sidebar with a file tree, your terminals listed under the folder each one is
in. Derived from Herdr's `sheet-side`, with folder listing from its `files` mod.

- The tree shows your **roots** (`~` to start with), plus any folder outside
  them that has a terminal. Below those, only folders with a terminal in or
  under them show; a folder that has a terminal itself also has a row
  that shows or hides its files. Right-click a folder to add or remove a
  root.
- Files in a git repo are marked `M` (changed), `A` (new), `D` (deleted) or
  `U` (conflict).
- Click a folder to open it, a file to edit it in a new tab, a tab to show it.
  A tab moves when you `cd`. The way to a terminal stays open until you close it.
- A new terminal or file opened from the tree goes in its repo's space (a repo
  and its worktrees are one), or a new space if it has none. A terminal that
  `cd`s elsewhere stays in its space: Herdr mods can't move it.
- Hover a folder for a new terminal there. Right-click it for that, its color,
  and closing its terminals. Hover a tab to close it.

The layout options `tree_hidden` (dot files, hidden by default) and
`tree_editor` (`$VISUAL` or `$EDITOR` on the file's machine by default) are
declared in [dev-panels](../dev-panels/layouts/dev-panels.json); copy them into your own
layout to change them.

Herdr's spaces still exist underneath, and the top tab bar still shows only the
current one's tabs.

Needs `sh` on each machine, and `git` for branch information
and file marks.

## Install

From the repo root:

```sh
just install tree-side
```

Herdr's own layouts are read-only, so clone one first (skip this if you
already have your own):

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
```

Then in `~/.config/herdr-app/layouts/my-layout.json`, change `"mod": "sheet-side"`
to `"mod": "tree-side"` in all four sidebar blocks.
