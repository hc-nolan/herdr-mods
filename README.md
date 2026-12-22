# herdr-mods

Mods, a layout and a theme for the Herdr desktop app.

| Mod | What it does | Needs |
| --- | --- | --- |
| [tree-side](mods/tree-side) | Sidebar with spaces nested by folder | `git` |
| [herdr-tabs](mods/herdr-tabs) | Tab bar with side panel buttons | |
| [tmux-leader](mods/tmux-leader) | tmux-style prefix key menu | a key binding |
| [onedev-pulls](mods/onedev-pulls) | Pull requests from OneDev and GitHub | `tod` config, `gh` |
| [onedev-builds](mods/onedev-builds) | OneDev build status | `tod` config |

## Install

Requires `herdr-app` and [`just`](https://github.com/casey/just).

```sh
git clone https://github.com/hc-nolan/herdr-mods.git
cd herdr-mods
just install
```

This symlinks `mods/`, `layouts/` and `themes/` into `~/.config/herdr-app`
(or `$HERDR_APP_HOME`). Existing files that are not symlinks are skipped, and
`keys.json` and `settings.json` are left alone.

## Layout

`layouts/dev-panels.json` uses `tree-side`, `herdr-tabs` and side panels for
files, changes, pull requests and builds.

## Development

`just check` runs the tests and `herdr-app check` on each mod.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
