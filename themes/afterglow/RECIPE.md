# Afterglow

A dark theme in muted, warm colors on a soft gray background, for the terminals
and the rest of the window.

![Afterglow](preview.png)

## Install

With [`just`](https://github.com/casey/just), from the root of a clone of this
repo:

```sh
just install afterglow
```

This symlinks the theme, so keep the clone around; `git pull` updates it.

Without `just`, download the one file:

```sh
curl -fsSL --create-dirs \
  -o "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/themes/afterglow.json" \
  https://raw.githubusercontent.com/hc-nolan/herdr-mods/main/themes/afterglow.json
```

This replaces any `themes/afterglow.json` you already have. To update, run it
again.

Either way, Herdr picks the theme up without a restart.

## Select it

1. Open Settings (the gear at the bottom of the sidebar) and scroll to **Theme**
   under **Look**.
2. Set **Appearance** to Dark, or to System if your system is in dark mode.
3. Pick **Afterglow** in the **Dark** row.

Or, for step 3, from a terminal:

```sh
herdr-app do app.theme --name afterglow
```

- Nothing changes while the window is light: the pick is saved and shows once
  the appearance is dark.
- Each layout keeps its own theme, so pick it again in any other layout you use.

## Remove it

Pick another theme, then delete `themes/afterglow.json` from
`~/.config/herdr-app` (or `$HERDR_APP_HOME`).

## Colors

| | Normal | Bright |
| --- | --- | --- |
| Black | `#151515` | `#505050` |
| Red | `#ac4142` | same |
| Green | `#7e8e50` | same |
| Yellow | `#e5b567` | same |
| Blue | `#6c99bb` | same |
| Magenta | `#9f4e85` | same |
| Cyan | `#7dd6cf` | same |
| White | `#d0d0d0` | `#f5f5f5` |

Background `#212121`, text and cursor `#d0d0d0`, selection `#303030`. Herdr works
out the sidebar, border and accent colors from these.

## Credits

The colors are [Afterglow](https://github.com/YabataDesign/afterglow-itermcolors)
by YabataDesign, based on their
[Sublime Text theme](https://github.com/YabataDesign/afterglow-theme), by way of
[iTerm2-Color-Schemes](https://github.com/mbadolato/iTerm2-Color-Schemes). See
[NOTICE](../../NOTICE) for the full chain.
