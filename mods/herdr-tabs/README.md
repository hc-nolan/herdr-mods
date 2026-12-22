# herdr-tabs

Tab bar with buttons for the layout's side panels. Derived from Herdr's
`sheet-tabs`.

PRs and Builds buttons appear when the layout's `panel-body` has a `pulls` or
`builds` block. A layout can add more panel buttons with the `panels` prop:
`[{ "id", "label", "icon", "width" }]`.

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
