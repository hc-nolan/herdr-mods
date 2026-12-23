# agent-usage

A status line along the bottom: how much of Claude's 5-hour and weekly limits
you have used, when each resets, how much of your OpenCode Go subscription's
5-hour, weekly and monthly limits Pi has used, and what Claude Code and Pi have
cost today and over the last 7 days, added up over your machines.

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

For Pi's OpenCode Go limits, put the Go API key where this machine can read
it: set `OPENCODE_API_KEY`, or save it as
`~/.config/claude/opencode-go.key` (the file `claude-go` already uses). Pi
spend is read from `~/.pi/agent/sessions` (or `PI_CODING_AGENT_DIR` /
`PI_CODING_AGENT_SESSION_DIR`); no statusline change is needed.

Add the line to your own layout, as the last child of the `work` column:

```json
{ "id": "agent-usage", "type": "block", "size": { "px": 32 },
  "content": { "mod": "agent-usage", "props": { "machines": ["dev", "desk", "laptop"] } } }
```

The 32 pt height matches the 32 pt `sidebar-footer` in the layouts, so its top
border lines up with the sidebar's.

`machines` are names from `hc machine ls`. The computer you are looking at is
always counted, so the same list works on each of them.

## What the figures are

- **Claude limits** belong to your account. They come from
  [Headroom](https://github.com/chopratejas/headroom) if it runs on a counted
  machine, and from Claude Code's statusline otherwise (Pro and Max only).
- **OpenCode Go limits** come from OpenCode's usage endpoint
  (`/inference/go/v1/usage`): 5-hour (`rolling`), weekly and monthly meters.
  They belong to the account, so one machine's key is enough for the line.
  The **OpenCode** group shows this account's meters; usage through another
  client with the same key counts there too.
- **Cost** is Claude Code's and Pi's own estimates at API prices, not a bill.
  Only interactive Claude Code sessions run a statusline, so `claude -p` is not
  counted, and neither are other providers' models. On the Pi side, only
  `opencode-go` turns count. Pi session files are read incrementally, so old
  sessions do not slow the report down.
- Counting starts when you add the Claude statusline. A session already running
  then has its whole cost counted on that day. Pi spend counts the sessions
  already on disk. Deleting a Pi session file removes its spend from the week.
- Each machine has a mark: a dot when its spend is coming in, a red ring when
  it cannot be reached or has recorded nothing yet. The last figures of an
  unreachable one stay in the total, under the days they were spent, until the
  app restarts.

## Reading the meters

The 5-hour meter has a segment per hour, the weekly one a segment per day, and
the OpenCode monthly one a segment per week. The white line is how much of the
window has passed; it is left off the monthly meter because the endpoint does
not give the window's length. A meter turns amber when use is ahead of that
line, and red from 80%.

Both Claude and OpenCode groups are always on the line, on separate rounded
background chips. When a provider has no limit data yet or is unreachable, its
group says `no limit data` instead of vanishing.

The books are in `~/.local/state/agent-usage/claude/` and
`~/.local/state/agent-usage/pi/` (under `$XDG_STATE_HOME` if set). If you set
`HERDR_APP_HOME`, use that folder in the statusline command too.
