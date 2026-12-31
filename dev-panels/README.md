# dev-panels

A whole window: [tree-side](../tree-side) as the sidebar,
[herdr-tabs](../herdr-tabs) as the tab bar, and a side panel for files, changes,
[pull requests](../pulls) and [builds](../builds).

![dev-panels](preview.png)

## Install

From the repo root:

```sh
just install dev-panels
herdr-app do layout.switch '{"name":"dev-panels"}'
```

This installs the layout and the four mods it places. Ctrl+Shift+L switches back.

Pull requests and builds need one of a `tod` config, `gh` or a `tea` config; see
their READMEs.

## Without the clone

This folder is laid out like `~/.config/herdr-app`: copy `layouts/dev-panels.json`
into its `layouts/` and the folders in `mods/` into its `mods/`.
