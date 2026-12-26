# herdr-tabs

Tab bar with buttons for the layout's side panels, in the tab row or a right
sidebar. Derived from Herdr's
`sheet-tabs`.

PRs and Builds buttons appear when the layout's `panel-body` has a `pulls` or
`builds` block. A layout can add more panel buttons with the `panels` prop:
`[{ "id", "label", "icon", "width" }]`.

An open side panel is kept narrow enough to leave the terminal 240px, so it is
not cut off in a narrow or portrait window.

## Right sidebar

The buttons can sit in a column of icons at the window's right edge instead of
the tab row. Add this block to the layout's `work-body` row, after the sheet (in
place of `sheet-right-margin`, if it has one):

```json
{
  "id": "panel-rail",
  "type": "block",
  "content": { "mod": "herdr-tabs", "props": { "part": "rail" } },
  "size": { "px": 44 }
}
```

The tab row drops its panel buttons while a `panel-rail` block is shown. A
`panels` prop on either block applies to both.

## Install

From the repo root:

```sh
just install herdr-tabs
```

Herdr's own layouts are read-only, so clone one first (skip this if you
already have your own):

```sh
herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
```

Then in `~/.config/herdr-app/layouts/my-layout.json`, change `"mod": "sheet-tabs"`
to `"mod": "herdr-tabs"`.
