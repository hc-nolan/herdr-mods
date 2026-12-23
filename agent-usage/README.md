# agent-usage

A status line along the bottom: how much of Claude's 5-hour and weekly limits
you have used, when each resets, and what Claude Code has cost today and over
the last 7 days, added up over your machines.

![agent-usage](preview.png)

## Install

On every machine you want counted, from the repo root (needs `python3`):

```sh
just install agent-usage
```

Then put `usage.py record` in front of your statusline command in
`~/.claude/settings.json`. It passes its input on unchanged:

```json
"statusLine": {
  "type": "command",
  "command": "python3 ~/.config/herdr-app/mods/agent-usage/usage.py record | <your command>"
}
```

With no statusline of your own, end it with `record >/dev/null` instead.

Add the line to your own layout, as the last child of the `work` column:

```json
{ "id": "agent-usage", "type": "block", "size": { "px": 28 },
  "content": { "mod": "agent-usage", "props": { "machines": ["dev", "desk", "laptop"] } } }
```

`machines` are names from `hc machine ls`. The computer you are looking at is
always counted, so the same list works on each of them.

## What the figures are

- **Limits** belong to your account. They come from
  [Headroom](https://github.com/chopratejas/headroom) if it runs on a counted
  machine, and from Claude Code's statusline otherwise (Pro and Max only).
- **Cost** is Claude Code's own estimate at API prices, not a bill. Only
  interactive sessions run a statusline, so `claude -p` is not counted, and
  neither are other providers' models.
- Counting starts when you add the command. A session already running then
  has its whole cost counted on that day.
- Each machine has a mark: a dot when its spend is coming in, a red ring when
  it cannot be reached or has recorded nothing yet. The last figures of an
  unreachable one stay in the total, under the days they were spent, until the
  app restarts.

## Reading the meters

The 5-hour meter has a segment per hour, the weekly one a segment per day. The
white line is how much of the window has passed. A meter turns amber when use is
ahead of that line, and red from 80%.

The books are in `~/.local/state/agent-usage/claude/` (under
`$XDG_STATE_HOME` if set). If you set `HERDR_APP_HOME`, use that folder in the
statusline command too.
