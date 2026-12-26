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

## Stale

An open pull with no activity for over 30 days is listed in the Stale tab instead
of Open, and goes back on new activity. Nothing changes on the forge. Both tabs
come from the same newest 100 open pulls per forge, so past that the oldest ones
are in neither.

## Merging

Open pulls that aren't drafts have a "Merge" button. The first click shows how it
will merge and into which branch; the second does it. The method is the one the
repository (GitHub, Forgejo) or the pull (OneDev) is set to. GitHub and Forgejo
refuse if the branch has moved since it was listed. Branches are not deleted by
the mod. A `tea` token needs write access to merge.
A failed merge shows why and reloads that forge's list before you retry.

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
{ "id": "pulls", "type": "block", "content": { "mod": "pulls" } }
```

## Coming from onedev-pulls

The mod was renamed. Delete the `onedev-pulls` symlink in
`~/.config/herdr-app/mods`, run `just install pulls`, and change `onedev-pulls`
to `pulls` in any layout of your own.
