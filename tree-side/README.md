# tree-side

Sidebar that lists your tabs under the folder each one is in. Folders nest by
path and fold, and git worktrees sit under their checkout. Derived from Herdr's
`sheet-side`.

Click a folder to fold it, a tab to show it. A tab moves when you `cd`. Hover a
folder for a new tab there, or to pin it so it stays with no tabs; hover a tab
to close it. Right-click a folder to color it.

Herdr's spaces still exist underneath, and the top tab bar still shows only the
current one's tabs.

Needs `git` on each machine for branch and
worktree information.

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
