# tree-side

Sidebar that nests spaces by folder and puts git worktrees under their
checkout. Derived from Herdr's `sheet-side`.

Hover a space and click its pin to keep it: when its last terminal closes, it
stays in the list, dimmed, and clicking it opens a new one in the same folder.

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
