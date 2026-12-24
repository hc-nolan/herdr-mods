# builds

Builds from OneDev, GitHub Actions and Forgejo Actions in one tab. Open it from the command
palette: "Builds".

A forge shows up once it is set up. One that isn't has no buttons and no errors.

| Forge | Set up with | Read from |
| --- | --- | --- |
| OneDev | the `tod` CLI's config | `server-url` and `access-token` in `~/.config/tod/config` |
| GitHub | `gh auth login` | runs the `gh` CLI |
| Forgejo | `tea login add` | the URL and token in `~/.config/tea/config.yml`; `tea` itself isn't run |

For Forgejo, log `tea` in with an access token. An OAuth login's token can expire,
since only `tea` itself would refresh it.

For GitHub and Forgejo it lists the runs of your 10 most recently updated
repositories. To choose them: `"github": { "repos": ["owner/name"] }`, or the
same under `"forgejo"`.

Props: `sources` (for example `["github"]`) to show only some forges; `api`,
`web` and `configPath` for OneDev; `forgejo` (`{ "login", "configPath" }`) to
pick a `tea` login other than the default.

## Install

From the repo root:

```sh
just install builds
```

That is enough to open it from the command palette.

It can also be a side panel. The button for it comes from
[herdr-tabs](../herdr-tabs), so install and set that up first. Then add this to
the children of the `panel-body` stack in your own layout:

```json
{ "id": "builds", "type": "block", "content": { "mod": "builds", "props": { "bare": true } } }
```

## Coming from onedev-builds

The mod was renamed. Delete the `onedev-builds` symlink in
`~/.config/herdr-app/mods`, run `just install builds`, and change `onedev-builds`
to `builds` in any layout of your own.
