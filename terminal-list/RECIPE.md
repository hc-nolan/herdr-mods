# Terminal list

The sidebar's agents list with your plain terminals in it too, each marked
working or idle.

![Terminal list](preview.png)

## What you see

A "Terminals N" heading with "n need you" beside it in the grouped order, and a
sort button. Then 30px rows: 15px program icon, name, machine name, age (<1m,
5m, 2h, 3d) and status. In a narrow sidebar it becomes a rail of icons.

## How it behaves

- A shell at its prompt is idle. A shell running a command, or any other
  program, is working. A status the program reports itself wins.
- Priority order shows "Pinned", "Needs you", "Done", "Working", "Idle".
  "Grouped by space" groups by Herdr's spaces. Idle starts open here.
- A terminal is named by the repo its folder is in now (else the folder), then by
  the pane's name, the tab's name if you gave it one, or what runs in it.
- Click a row to focus its pane. Hover it to pin it.
- Terminals without a pane (background workers) stay hidden.

## Built from

- A layout block running `mods/terminal-list/` in place of the agents block, in
  a sidebar column with id `sidebar`.
- Files: `main.js`, `list.js`, `terminals.js` (which terminals and their status),
  `places.js` (naming by repo) and `sidebar.js`.
- Programs: `git rev-parse` in each terminal's folder, to name it; `hc label` to
  pin.
- Shipped mods used: `agents` (the sort menu), and art from `workspace-chrome`.
- Derived from Herdr's `sheet-side` (Apache-2.0).

## Watch out

- A shell started inside another shell (`ssh`, `sudo -s`, `bash`) reads as
  working, because it is the outer shell's foreground command.

## Done when

- An idle shell is listed as idle, and turns to working while a command runs.
- Agents and terminals are in one list, and clicking a row focuses its pane.
