# onedev-pulls

Pull requests from OneDev and GitHub in one tab. Open it from the command
palette: "Pull requests".

- OneDev: reads `server-url` and `access-token` from `~/.config/tod/config`,
  the file the `tod` CLI uses.
- GitHub: uses the `gh` CLI, so run `gh auth login` first.

Props: `api`, `web`, `configPath`, and `sources` (for example `["github"]`).

## Install

From the repo root:

```sh
just install onedev-pulls
```

That is enough to open it from the command palette.

It can also be a side panel. The button for it comes from
[herdr-tabs](../herdr-tabs), so install and set that up first. Then add this to
the children of the `panel-body` stack in your own layout:

```json
{ "id": "pulls", "type": "block", "content": { "mod": "onedev-pulls", "props": { "bare": true } } }
```
