# Unlock peek

A terminal waiting for a passphrase comes to you. When a script or agent opens a
terminal named `unlock`, it pops up over the current tab.

![Unlock peek](preview.png)

## What you see

Nothing until a terminal named `unlock` opens. Then Herdr's peek window shows it,
with keep-as-tab and close controls.

## How it behaves

- Looks every 500ms.
- Each such terminal pops up once; closing the peek does not reopen it.

## Built from

- A 0px layout block running `mods/unlock-peek/`, a child of the root:
  `{ "id": "unlock-peek", "type": "block", "size": { "px": 0 }, "content": { "mod": "unlock-peek" } }`.
- `herdr`: `terminals`, `checking`, `run`. Command: `terminal.peek`.
- Runs no programs, uses no network.

## Watch out

- The mod does not open the terminal. Whatever needs the passphrase starts one
  named `unlock`.

## Done when

- `hc run --bg --name unlock sh` pops a peek over the current tab within a second.
