# Tree side

A sidebar that lists your tabs in a folding tree of the folders they are in,
with your agents listed below so the ones that need you come first.

![Tree side](preview.png)

## What you see

A 268px column (44px to 480px), top to bottom:

- **Top, 46px:** a 28px search pill, 7px radius, with the Herdr mark, "Search or
  run" and a shortcut hint; a 26px button to fold or hide the sidebar. On macOS
  the pill sits below the traffic lights.
- **Folders:** a heading (11.5px, medium, dim) with "+". Rows 28px, 7px radius,
  14px indent per level, `selected` background on the shown tab. A folder row has
  a fold chevron, a 9px color dot (an 18px letter square with `space_marks:
  letter`, a branch icon for worktrees), its name, and in 11.5px dim "repo ·
  branch ↑n ↓n" where it says something new. A tab row has its program's icon,
  its name (or what its terminal says it is doing) and, on the right, its status.
- A 1px divider. Folders and agents share the height, each at least 90px.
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
- Each tab is listed under the current folder of its first terminal. Tabs with
  none (mod panes) go under "Other".
- Click a folder to fold it; a folded one shows a dot when something inside is
  blocked, done or working. Click a tab to show it.
- Hovering a folder shows pin and new-tab buttons; a pinned folder stays with no
  tabs, and a click opens one. Hovering a tab shows a close button.
- Right-click a folder for New tab and Color (six swatches), a tab for Rename and
  Close. Menus take ↑↓, ←→, Enter and Esc.
- Fold state is kept per screen; pins and colors in shared `folder.pins` and
  `folder.colors`.
- Click an agent to focus its pane.
- The machine button lists machines to switch to, "Add machine" and "Manage
  machines". The gear opens settings, with an accent dot when an update is
  ready.

## Built from

- Four layout blocks running `mods/tree-side/`, told apart by `props.part`:
  `top`, `spaces`, `agents`, `foot`, in a column with id `sidebar`. Clone `main`
  and change its four `"sheet-side"` blocks to `"tree-side"`.
- Files: `main.js`, `spaces.js`, `agents.js`, `menus.js`, `sidebar.js`,
  `folders.js` (the rows, tested by `folders.test.mjs`) and `tree.js` (the folder
  nesting, tested by `tree.test.mjs`).
- `herdr` commands: `space.select`, `space.new`, `tab.select`, `tab.new`,
  `tab.rename`, `tab.close`, `pane.focus`, `terminal.peek`, `app.palette`,
  `app.settings`, `mod.open`.
- Shipped mods used: `machine-add`, `agents` (the sort menu), and
  art from `workspace-chrome` and `frame`.
- Programs: `git` (`rev-parse`, `symbolic-ref`, `rev-list`) on each space's
  machine, six at a time, every 60s while the window is active and after
  commands or agents finish; `sh` once per remote machine to find the home
  folder; `hc machine` (list, add, remove) and `hc label` (pinning).
- Derived from Herdr's `sheet-side` (Apache-2.0).

## Watch out

- Herdr's spaces are only hidden: a new tab goes in the shown space on that
  machine, and the top tab bar lists the shown space's tabs, not a folder's.
- Reconnecting a rebuilt machine removes it and adds it again.

## Done when

- A tab shows under its folder and moves when you `cd`.
- Two sibling folders get a shared parent row; folding it hides both.
- A worktree shows under its main checkout with the branch icon.
- A blocked agent is listed under "Needs you" and clicking it focuses its pane.
- Dragging the sidebar narrow turns it into the rail.
