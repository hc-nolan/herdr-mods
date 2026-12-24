# pulls

Pull requests from OneDev, GitHub and Forgejo in one tab. Open it from the command
palette: "Pull requests".

A forge shows up once it is set up. One that isn't has no buttons and no errors.

| Forge | Set up with | Read from |
| --- | --- | --- |
| OneDev | the `tod` CLI's config | `server-url` and `access-token` in `~/.config/tod/config` |
| GitHub | `gh auth login` | runs the `gh` CLI |
| Forgejo | `tea login add` | the URL and token in `~/.config/tea/config.yml`; `tea` itself isn't run |

For Forgejo, log `tea` in with an access token. An OAuth login's token can expire,
since only `tea` itself would refresh it.

Props: `sources` (for example `["github"]`) to show only some forges; `api`,
`web` and `configPath` for OneDev; `forgejo` (`{ "login", "configPath" }`) to
pick a `tea` login other than the default.

## Install

From the repo root:

```sh
just install pulls
```

That is enough to open it from the command palette.

It can also be a side panel. The button for it comes from
[herdr-tabs](../herdr-tabs), so install and set that up first. Then add this to
the children of the `panel-body` stack in your own layout:

```json
{ "id": "pulls", "type": "block", "content": { "mod": "pulls", "props": { "bare": true } } }
```

## Coming from onedev-pulls

The mod was renamed. Delete the `onedev-pulls` symlink in
`~/.config/herdr-app/mods`, run `just install pulls`, and change `onedev-pulls`
to `pulls` in any layout of your own.
