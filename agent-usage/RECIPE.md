# agent-usage

A 28 pt line along the bottom of the window showing Claude Code's usage limits
and spend across several machines.

![agent-usage](preview.png)

**What you see:** left to right, on the chrome color with a top border, 12 pt
muted text: a bold "Claude"; "5h" (5 segments) and "week" (7 segments), each a
meter of 14×6 pt segments with a white pace line, a bold percentage and the time
until reset; at the right a mark per machine, "today $…", and "7 days" with a
bar per day (today in the foreground color) before the total.

**How it behaves:** reloads every minute while the window is visible. A meter
and its number are accent colored, the working color when use is ahead of the
pace line, the blocked color from 80%. A window past its reset reads 0% with no
line. A machine that is unreachable or has recorded nothing gets a ring in the
blocked color instead of a dot. With nothing recorded anywhere, "no spend data"
stands for the costs. Nothing is clickable.

**Built from:** one `block` in the layout. `main.js` runs `usage.py report` here
and, with `exec`'s `on`, on each machine in the `machines` prop. `usage.py
record` sits in front of Claude Code's statusline command and saves cost per
session per day. Limits come from Headroom's `http://127.0.0.1:8787/stats`
(`subscription_window.latest`) or the statusline's `rate_limits`.

**Watch out:** `cost.total_cost_usd` is a running total per session, so count
its increases. Limits are per account: take the newest window, never add them.
Behind a proxy the statusline may have no `rate_limits`.

**Done when:** a Claude Code session raises "today" within a minute; turning a
configured machine off names it in the line without losing the others.
