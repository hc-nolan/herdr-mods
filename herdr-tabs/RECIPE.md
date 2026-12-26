# Herdr tabs

A tab bar shaped like sheet tabs, with tabs that tell you what each agent is
doing, and side panel buttons for Files, Changes and whatever else you add.
Tabs that do not fit collapse into "N more" pills.

![Herdr tabs](preview.png)

## What you see

A 46px bar, also the window's drag area. Left to right:

- A 28px show-sidebar button, only while the sidebar is hidden.
- A "‹ N" pill when tabs are scrolled off to the left.
- The tabs.
- A "N ›" pill for tabs off to the right.
- A "+" for a new tab.
- Empty space.
- Panel buttons: Files, Changes, then PRs, Builds and any others you place.
- Minimize, maximize and close, when the window needs its own.

A tab is 35px high with rounded 9px top corners, 13px side padding (4px when
active and narrower than 145px), a 7px gap and 12.5px text. It shows the
program's 14px icon and a title truncated at 170px. The active tab is medium
weight, sits on the theme background (or the background the program paints,
when it is the only or zoomed pane, with black or white text by contrast), joins
the pane below with two 9px curved feet, and has a close ×. Inactive tabs have
muted text, a 60% icon and a `hover` background under the pointer.

Pills are 22px high, 11px radius, 11.5px text, beside a 36px fade to the bar
color. Panel buttons are 28px high, 9px side padding, 6px gap, 7px radius, with
a 14px icon and a label; the open one has the `selected` background.

## How it behaves

- **working:** a 12px spinner in the `working` color, one turn per 900ms.
- **blocked** and **done:** a 6px dot in that theme color.
- **idle:** nothing.
- A zoomed tab shows a 12px accent unzoom icon.
- An unnamed agent tab follows the agent's live title, with status glyphs
  stripped. A name you typed stays. Other unnamed tabs show the program name or
  "Terminal".
- Click selects. Double-click renames. Right-click opens the tab menu. Drag one
  tab onto another to reorder.
- The wheel switches tabs; a touchpad needs 20px for the first step, then 60px,
  at most one step per 100ms.
- Clicking a pill lists the hidden tabs in a 220px popup, at most 310px high.
- Clicking a panel button opens the side panel on that view; clicking it again
  hides the panel. Each space remembers its own choice.
- As the bar narrows, panel buttons lose their labels (keeping tooltips), then
  disappear.
- "+" opens the shipped new menu, 250×512px.

- With a `panel-rail` block, the panel buttons move there: 34px icon-only
  buttons with 17px icons, 12px apart, in a 44px column at the right edge.

- An open panel wider than the window less 240px for the terminal is resized to
  fit (never below the panel's `min`).

## Built from

- A layout block `tabs` running `mods/herdr-tabs/`. Clone `main` and change that
  block's `"mod": "sheet-tabs"` to `"mod": "herdr-tabs"`.
- Side panel: a `panel` column holding a `panel-body` stack. A PRs or Builds
  button appears only if that stack has a block with id `pulls` or `builds`.
- Props: `panels`, a list of `{ id, label, icon, width }` for extra buttons.
  Shared `workspace.panels` (default `["files","changes"]`) sets the first two.
- `sidebar.js` expects nodes `sidebar` and `sheet-left-margin`, and reads the
  layout option `sidebar_button` (`"rail"` or `"hide"`).
- `herdr`: `spaces`, `panes`, `checking`, `run`, `openOverlay`, `closeOverlay`,
  `props`, `theme`, `window`, `shared`, `setShared`, `layout`, `settings`,
  `layoutOptions`. Commands: `tab.select`, `tab.rename`, `tab.move`, `tab.prev`,
  `tab.next`, `layout.select`, `layout.show`, `layout.hide`.
- Shipped mods used: `new-menu`, `menu`, `sheet-tabs` (the hidden-tab list).
- Art: its own `foot-left.svg` and `foot-right.svg`; icons from the shipped
  `workspace-chrome`, `pane`, `tabs`, `files` and `changes` mods, and from
  `pulls` and `builds` for their buttons.
- Derived from Herdr's `sheet-tabs` (Apache-2.0). Runs no programs, uses no
  network.

## Watch out

- The hidden-tab list is drawn by the shipped `sheet-tabs` mod, which must stay
  installed.
- The panel width depends on the view: files 64, changes 86, pulls 54, builds
  70, others 72 unless given, plus 110px kept for tabs, decide when buttons
  shrink.
- Ignore agent titles that are paths, contain "@", or just repeat the program
  name.

## Done when

- Selecting, renaming, reordering and closing tabs work from the bar.
- A working agent's tab spins, and a blocked one shows a dot.
- With more tabs than fit, a pill shows how many are hidden and lists them.
- Files opens the side panel; a second click closes it.
