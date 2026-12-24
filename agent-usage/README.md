# agent-usage

A status line along the bottom, with a tile per limit: Claude's 5-hour and
weekly ones, and the 5-hour, weekly and monthly ones of the OpenCode Go
subscription Pi uses. Each shows how much is used, how much time has passed,
when it resets, and how long the rest will last if you are going too fast. After
each provider's tiles comes what it cost today and over the last 7 days, added
up over your machines.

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
  `opencode-go` model calls count, each once even if a fork copied it. Pi
  session files are read incrementally, so old sessions do not slow the report
  down.
- Counting starts when you add the Claude statusline. A session already running
  then has its whole cost counted on that day. Pi spend counts the sessions
  already on disk. Deleting a Pi session file removes its spend from the week,
  unless a fork still holds a copy.
- Each machine has a mark: a green square when it has recorded spend in the last
  7 days, a red chip when it has not or cannot be reached. The last spend of an
  unreachable one stays in the total, under the days it was spent, until the app
  restarts.

## Reading a tile

The filled part is what you have used. The tick is how much of the window's time
has passed. The color is where use will be at the reset if it goes on at the
average rate since the window began:

- **Green:** at 90% of the limit or less.
- **Yellow:** between 90% and 110%.
- **Red:** at 110% or more.

When that is past 100%, "lasts" says how long the rest will go at that rate.

- **Used up:** the whole tile is solid red, only when you are blocked.
- **Untouched:** 0%, empty, with the tick still showing time passed. A Claude
  window past its reset also reads 0%, without a tick or reset time until a
  session reports the next one.
- **No data:** no fill and no tick, so a failed fetch never looks like 0%.
  OpenCode's last limits stand in for a failing fetch for 10 minutes, and for
  another 10 if the machine that fetched them cannot be reached. Spend reads
  `$-.--` when none was recorded in 7 days.

The monthly window is taken to start on the same day of the month before its
reset, since the endpoint does not give its length.

Click a provider's name to fold its tiles away behind it, and again to bring
them back. The other provider takes the room. Herdr remembers what is folded.

When the window is too narrow for everything, reset times and the 7-day spend
drop out. "lasts" stays.

The books are in `~/.local/state/agent-usage/claude/` and
`~/.local/state/agent-usage/pi/` (under `$XDG_STATE_HOME` if set). If you set
`HERDR_APP_HOME`, use that folder in the statusline command too.
