# Tree side

A sidebar that shows your spaces as a tree that follows your folders, with
worktrees under their repo, and your agents listed below so the ones that need
you come first.

![Tree side](preview.png)

## What you see

A 268px column (44px to 480px), top to bottom:

- **Top, 46px:** a 28px search pill, 7px radius, with the Herdr mark, "Search or
  run" and a shortcut hint; a 26px button to fold or hide the sidebar. On macOS
  the pill sits below the traffic lights.
- **Spaces:** a heading (11.5px, medium, dim) with "+". Rows 30px (worktrees
  28px), 7px radius, 16px indent per level, `selected` background on the current
  one. Each has a 9px color dot, a leading emoji, or with `space_marks: letter`
  an 18px letter square. Worktrees have a branch icon. After the name, in 11.5px
  dim, "repo · branch ↑n ↓n", only where it says something new: `main` and
  `master` are left out, as is a repo or branch that matches the name.
- A 1px divider. Spaces and agents share the height, each at least 90px.
- **Agents:** "Agents N", a sort button, then 30px rows: 15px program icon,
  title, machine name, helper count, age (<1m, 5m, 2h, 3d) and status.
- **Foot, 32px:** the current machine with a chevron, and a settings gear.

With other machines, each gets a 26px header: name, a green or dim dot, a fold
chevron and "+". Below 160px the sidebar becomes a rail of square marks with a
status glyph.

## How it behaves

- **blocked:** a "Needs you" pill in the `blocked` color on a 15% tint ("!" when
  compact). In the rail, ●.
- **working:** a spinner.
- **done:** a filled 7px dot. In the rail, ●.
- **idle:** a hollow 7px ring.
- Priority order shows "Pinned", "Needs you", "Done", "Working", "Idle"; Idle
  starts collapsed. Grouped order lists by space and the heading says "n needs
  you". The sort button switches.
- Hovering a row swaps the age for a pin button.
- Sub-agents are 26px rows with tree lines. A blocked one forces its parent
  open.
- Hovering a space row shows a pin button. A pinned space stays listed after its
  last terminal closes (Close included): dimmed, in its old place, and a click
  makes it again in the same folder, with its name and color. Unpin forgets it.
  Pins are kept in shared `space.pins`.
- Click a space to select it, drag to reorder within a machine (2px accent
  line), right-click for Rename, New or Open worktree, Remove worktree, Color
  (six swatches) and Close. The menu takes ↑↓, ←→, Enter and Esc.
- Click an agent to focus its pane.
- The machine button lists machines to switch to, "Add machine" and "Manage
  machines". The gear opens settings, with an accent dot when an update is
  ready.

## Built from

- Four layout blocks running `mods/tree-side/`, told apart by `props.part`:
  `top`, `spaces`, `agents`, `foot`, in a column with id `sidebar`. Clone `main`
  and change its four `"sheet-side"` blocks to `"tree-side"`.
- Files: `main.js`, `spaces.js`, `agents.js`, `menus.js`, `sidebar.js` and
  `pins.js` (pinned spaces, tested by `pins.test.mjs`), `tree.js` (the folder nesting, tested by `tree.test.mjs`).
- Colors are given out least used first and kept in shared `space.colors`.
- `herdr` commands: `space.select`, `space.new`, `space.move`, `space.rename`,
  `space.close`, `pane.focus`, `terminal.peek`, `app.palette`, `app.settings`,
  `mod.open`.
- Shipped mods used: `worktree`, `machine-add`, `agents` (the sort menu), and
  art from `workspace-chrome` and `frame`.
- Programs: `git` (`rev-parse`, `symbolic-ref`, `rev-list`) on each space's
  machine, six at a time, every 60s while the window is active and after
  commands or agents finish; `sh` once per remote machine to find the home
  folder; `hc machine` (list, add, remove) and `hc label` (pinning).
- Derived from Herdr's `sheet-side` (Apache-2.0).

## Watch out

- **It changes your spaces.** It reorders them to match the tree, and when two
  or more sit directly in one folder for 5s (15s on a remote machine) it creates
  a space for that folder. Close it and it stays closed while the folder is
  still shared.
- `/`, the home folder and anything above it never parent other spaces.
- Reconnecting a rebuilt machine removes it and adds it again.

## Done when

- A space whose folder is inside another's shows indented under it.
- A worktree shows under its main checkout with the branch icon.
- A blocked agent is listed under "Needs you" and clicking it focuses its pane.
- Dragging the sidebar narrow turns it into the rail.
