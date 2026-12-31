# Dev panels

A whole window for working with agents on several repos: a file tree with your
terminals in it on the left, sheet-like tabs on top, and a side panel with the
files, changes, pull requests and builds next to the terminal.

![Dev panels](preview.png)

## What you see

- **Left, 268px (44px to 480px):** the sidebar. Search, a folder tree with each
  terminal under the folder it is in, the agents list with the ones that need you
  first, and the current machine with a settings gear.
- **Top, 46px:** the tab bar. A tab spins while its agent works and shows a dot
  when it needs you.
- **Middle:** the active tab's panes, each with a 32px header.
- **Side panel, 368px (280px to 900px), hidden at first:** one of Files,
  Changes, PRs or Builds.
- **Right edge, 44px:** an icon column that opens the side panel.

The window has no title bar. Corners of the main sheet are 11px.

## Built from

- `layouts/dev-panels.json`, cloned from Herdr's `main` layout.
- `mods/tree-side`, in four blocks: `top`, `spaces`, `agents`, `foot`.
- `mods/herdr-tabs`, as the tab bar and, with `part: "rail"`, the right column.
- `mods/pulls` and `mods/builds`, in the panel's `panel-body` stack with the
  shipped `files` and `changes`.
- Layout options: pane gaps, sidebar button, hidden files, editor, space marks
  and helpers.

What each mod does, runs and reaches is in its own recipe:
[tree-side](https://github.com/hc-nolan/herdr-mods/blob/main/tree-side/RECIPE.md), [herdr-tabs](https://github.com/hc-nolan/herdr-mods/blob/main/herdr-tabs/RECIPE.md),
[pulls](https://github.com/hc-nolan/herdr-mods/blob/main/pulls/RECIPE.md), [builds](https://github.com/hc-nolan/herdr-mods/blob/main/builds/RECIPE.md).

## It runs programs and uses the network

- `tree-side` runs `sh` and `git` on your machines to list folders and mark
  files.
- `pulls` and `builds` call OneDev, GitHub and Forgejo with the logins of `tod`,
  `gh` and `tea`, and `pulls` can merge a pull request.

## Watch out

- POSIX paths only: the tree does not work on Windows machines.
- With none of `tod`, `gh` or `tea` set up, the PRs and Builds panels have
  nothing to show.

## Done when

- The sidebar shows your folders and agents, and a tab moves when you `cd`.
- The icon column opens Files, Changes, PRs and Builds, and closes them again.
- A working agent's tab spins, and a blocked agent is listed under "Needs you".
