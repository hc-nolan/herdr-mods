# herdr-mods

A collection of mods for the Herdr desktop app, plus a layout and a theme.
Take only the ones you want: each mod works on its own.

| Mod | What it does | Needs |
| --- | --- | --- |
| [tree-side](tree-side) | Sidebar with a file tree and your terminals in it | `git` |
| [herdr-tabs](herdr-tabs) | Tab bar and right sidebar with side panel buttons | |
| [tmux-leader](tmux-leader) | tmux-style prefix key menu | a key binding |
| [pulls](pulls) | Pull requests from OneDev, GitHub and Forgejo | one of `tod` config, `gh`, `tea` config |
| [builds](builds) | Builds from OneDev, GitHub Actions and Forgejo Actions | one of `tod` config, `gh`, `tea` config |
| [terminal-list](terminal-list) | Agents and terminals in the sidebar, working or idle | a layout block |
| [agent-usage](agent-usage) | Claude Code and Pi limits and spend along the bottom | `python3`, a layout block, a statusline edit, an optional OpenCode Go key for Pi limits |
| [unlock-peek](unlock-peek) | Pops up a terminal named `unlock` for a passphrase prompt | a layout block |
| [agent-brain-graph](agent-brain-graph) | A graph of your agents' memory | [agent-brain](https://github.com/hc-nolan/agent-brain) running |

## Install

Requires `herdr-app` and [`just`](https://github.com/casey/just).

```sh
git clone https://github.com/hc-nolan/herdr-mods.git
cd herdr-mods
just install                          # list what's available
just install tmux-leader tree-side    # just these
```

Then follow the mod's README (linked above) to turn it on.

This symlinks what you name into `~/.config/herdr-app` (or `$HERDR_APP_HOME`),
so keep the clone around; `git pull` updates it. Existing files that are not
symlinks are skipped, and `keys.json` and `settings.json` are left alone. To
remove something, delete its symlink.

## The whole setup

[dev-panels](dev-panels) puts `tree-side` and `herdr-tabs` together with side
panels for files, changes, pull requests and builds. `just install dev-panels`
installs it and the four mods it places; switch to it with `layout.switch`
(Ctrl+Shift+L). The theme is [Afterglow](themes/afterglow/RECIPE.md).

`just install all` installs everything public.

[hyperfix-tasks](hyperfix-tasks) and `layouts/main-tasks.json` are the author's
own: they need a private app, so don't install them.

## Development

`just check` runs the tests and `herdr-app check` on each mod.

`dev-panels/mods/` holds copies of the mods that layout places, so its folder
works on its own in the gallery. Edit the originals, then run `just sync`;
`just check` fails while the copies differ.

## Credits

The `afterglow` theme uses the colors of
[Afterglow](https://github.com/YabataDesign/afterglow-itermcolors) by
YabataDesign, by way of
[iTerm2-Color-Schemes](https://github.com/mbadolato/iTerm2-Color-Schemes).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
