# onedev-builds

OneDev build status. Open it from the command palette: "OneDev: Builds".

Reads `server-url` and `access-token` from `~/.config/tod/config`, the file the
`tod` CLI uses.

Props: `api`, `web`, `configPath`.

## Install

From the repo root:

```sh
just install onedev-builds
```

That is enough to open it from the command palette.

It can also be a side panel. The button for it comes from
[herdr-tabs](../herdr-tabs), so install and set that up first. Then add this to
the children of the `panel-body` stack in your own layout:

```json
{ "id": "builds", "type": "block", "content": { "mod": "onedev-builds", "props": { "bare": true } } }
```
