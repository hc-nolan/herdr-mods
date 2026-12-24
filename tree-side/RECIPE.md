# Tree side

A sidebar with a file tree, your terminals under the folders they are in, and
your agents listed below so the ones that need you come first.

![Tree side](preview.png)

## What you see

A 268px column (44px to 480px), top to bottom:

- **Top, 46px:** a 28px search pill, 7px radius, with the Herdr mark, "Search or
  run" and a shortcut hint; a 26px button to fold or hide the sidebar. On macOS
  the pill sits below the traffic lights.
- **Folders:** a heading (11.5px, medium, dim) with "+". Rows 28px, 7px radius,
  14px indent per level, `selected` background on the shown tab. A folder row has
  a fold chevron, a folder icon (a root or a folder with a terminal has a 9px
  color dot instead, or an 18px letter square with `space_marks: letter`), its
  name, and in 11.5px dim "repo · branch ↑n ↓n" where it says something new. A
  tab row has its program's icon, its name (or what its terminal says it is
  doing) and, on the right, its status. A file row has a file icon and, on the right, its git mark in 11px: `A` in
  `ansi2`, `M` in `blocked`, `D` and `U` in `ansi1`.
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
- Top rows are the roots, then each folder outside them that has a terminal. A
  missing root is left out. A root inside another has its own terminals.
- Inside a folder: its tabs, then folders with a terminal in or under them, then
  then, if the folder has a terminal itself, a "Show N files" row. It shows the
  files below it and becomes "Hide files". Dot files are hidden. Tabs with no folder (mod panes) go under "Other".
- Top folders and the way to each terminal are open until you close them; a
  closed one shows a dot when something inside is blocked, done or working.
- Files are hidden until you click "Show N files". A deleted file keeps a dim
  row that doesn't open.
- Click a file to open it in the editor in a new tab on its machine.
- Hovering a folder shows a new-terminal button. Hovering a tab shows a close
  button.
- Right-click a folder for New terminal here, Add as root or Remove root, Color
  (six swatches) and Close terminal; a tab for Rename and Close. Menus take ↑↓,
  ←→, Enter and Esc.
- Open folders are listed again every 5s here and 15s on other machines, and
  when a command or agent finishes. So is git status, one run per worktree with
  an open folder that has a terminal, one at a time per machine, less often
  where it is slow.
- What's open is kept per screen; roots and colors in shared `folder.roots` and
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
  `folders.js` (the rows, tested by `folders.test.mjs`), `files.js` (listing,
  git status and the editor command, tested by `files.test.mjs`) and `marks.js`
  (when git status runs, tested by `marks.test.mjs`).
- `herdr` commands: `space.select`, `space.new`, `tab.select`, `tab.new`,
  `tab.rename`, `tab.close`, `pane.focus`, `terminal.peek`, `app.palette`,
  `app.settings`, `mod.open`.
- Shipped mods used: `machine-add`, `agents` (the sort menu), and
  art from `workspace-chrome` and `frame`.
- Programs: `sh` on each machine to list folders (one run per machine), find a
  remote home folder and start the editor; `git` (`rev-parse`, `symbolic-ref`,
  `rev-list`) on roots and folders with terminals, six at a time, every 60s while
  the window is active and after commands or agents finish; `git status` per worktree with an open
  folder; `hc machine` (list,
  add, remove) and `hc label` (pinning agents).
- Derived from Herdr's `sheet-side` and `files` (Apache-2.0).

## Watch out

- Herdr's spaces are only hidden: a new tab goes in the shown space on that
  machine, and the top tab bar lists the shown space's tabs, not a folder's.
- A folder lists at most 500 entries, the tree 5,000 rows.
- POSIX paths only: no Windows machines.
- Reconnecting a rebuilt machine removes it and adds it again.

## Done when

- Roots show with no terminals open.
- A terminal in a folder outside every root makes that folder appear.
- A tab shows under its folder and moves when you `cd`.
- Clicking a file opens it in the editor, here and on another machine.
- A blocked agent is listed under "Needs you" and clicking it focuses its pane.
- Dragging the sidebar narrow turns it into the rail.
