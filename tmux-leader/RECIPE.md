# Tmux leader

Press Ctrl+Space and a small menu appears at the top of the window. One more key
runs a command, like a tmux prefix. Besides new tab, split and close, it can
break a pane out into its own tab and pull a pane in from another tab. Herdr's
own `tmux-prefix` covers the usual tmux keys; those two moves are what this one
adds.

![Tmux leader](preview.png)

## What you see

A popup 220×188px, 64px below the top of the window, `popover` background, 8px
padding, 4px gaps, 12.8px text. Six rows, each 24px with 6px side padding: the
key in a 12px muted column, then the label.

| Key | Label |
| --- | --- |
| `c` | New tab |
| `h` | Split side by side |
| `v` | Split stacked |
| `x` | Close pane |
| `!` | Move pane to new tab |
| `j` | Pull a pane in here |

`j` opens a chooser, a dialog 70% of the window wide and high. Rows are numbered
1–9 and read "space / tab · pane name or title · status", in a list 252px high.
Under a 1px line is a live preview of the highlighted pane's screen: its last 60
lines in 11px monospace on 15px lines, in the terminal font (JetBrains Mono if
none is set). Below it: "↑↓ / j k move · Enter pull in · Esc cancel".

## How it behaves

- `x` changes the menu to "Close this pane? (y/n)". Only `y` closes.
- `!` (Shift+1) works only if the pane has a terminal and its tab has another
  pane.
- Any other key, or Esc, closes the menu.
- In the chooser, ↑↓ or `j` `k` move, Enter, a number or a click picks, Esc or
  `q` cancels. It lists only panes in other tabs on the same machine, and says
  "No other panes" if there are none.
- A pulled pane lands to the right of the current one. A broken-out pane gets
  its own unnamed tab.
- Agent status (working, blocked, done, idle) appears only as a word in the
  chooser row. Nothing is colored or animated by it.
- If a move fails, a notification says "Could not move the pane".

## Built from

- One mod, `mods/tmux-leader/`. `mod.json`: `"place": "none"`, `"overlay": {
  "kind": "popup", "at": "top", "offset": 64, "width": 220, "height": 188 }`.
- `keys.json`: `"ctrl-space": "mod.open:tmux-leader"` under `"global"`.
- The chooser is the same mod opened as a `dialog` overlay (0.7 × 0.7) with a
  `join` prop naming the pane to pull into.
- `herdr`: `theme`, `spaces`, `panes`, `run`, `openOverlay`, `closeOverlay`,
  `props`, `notify`, `exec`, `settings`.
- Programs: `hc read <terminal>`, run on the pane's machine, for the preview.
  No network.
- Moving a pane: `pane.focus`, `terminal.park`, wait until the pane has let go
  of the terminal, `terminal.keep` with `place` `"tab"` or `"right"`, wait for
  the new pane, and for a new tab `tab.rename` to `""`.

## Watch out

- `terminal.keep` sent before `terminal.park` has taken effect strands the
  terminal. Poll between them (100 tries, 50ms apart).
- Keep the overlay open until the move ends; closing it stops the work.
- Read which pane has focus before the popup takes the keyboard.
- Ctrl+Space no longer reaches programs in the terminal, and there is no key to
  send it through.

## Done when

- Ctrl+Space shows the six rows; Esc closes them.
- `c` opens a tab, `h` and `v` split the pane.
- `x` then `n` keeps the pane; `x` then `y` closes it.
- `!` on a split tab leaves that pane alone in a new tab, still running.
- `j`, then `1`, brings that pane to the right of the current one, still
  running.
