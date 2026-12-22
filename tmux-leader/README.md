# tmux-leader

A menu that runs one command from the next key, like a tmux prefix. Bind a key
such as Ctrl+Space to open it in `keys.json`.

| Key | Action |
| --- | --- |
| `c` | New tab |
| `h` | Split side by side |
| `v` | Split stacked |
| `x` | Close pane (asks first) |
| `!` | Move pane to a new tab |
| `j` | Pull a pane from another tab into this one |

## Install

From the repo root:

```sh
just install tmux-leader
```

Then add the binding under `"global"` in `~/.config/herdr-app/keys.json`:

```json
"ctrl-space": "mod.open:tmux-leader"
```
