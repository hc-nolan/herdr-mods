# agent-usage

A 32 pt line along the bottom of the window showing Claude Code's and Pi's
(OpenCode Go) usage limits and spend across several machines.

![agent-usage](preview.png)

**What you see:** left to right, on the chrome color with a top border, 12 pt
muted text: a bold "Claude" on a background chip with the 5h (5 segments) and
week (7 segments) meters; a bold "OpenCode" on its own chip with the
OpenCode Go 5h (5), week (7) and month (4) meters; each meter but the monthly
one has a white pace line, and each has a bold percentage and the time until
reset; at the right a mark per machine, "today $…", and "7 days" with a bar per
day (today in the foreground color) before the total. Both provider groups
stay visible, saying "no limit data" when their source is missing.

**How it behaves:** reloads every minute while the window is visible. A meter
and its number are accent colored, the working color when use is ahead of the
pace line, the blocked color from 80%. A window past its reset reads 0% with no
line; the monthly meter has no pace line. A machine that is unreachable or has
recorded nothing gets a ring in the blocked color instead of a dot. With
nothing recorded anywhere, "no spend data" stands for the costs. Nothing is
clickable.

**Built from:** one `block` in the layout (32 pt, matching `sidebar-footer`
so the top borders line up). `main.js` runs `usage.py report` here and, with
`exec`'s `on`, on each machine in the `machines` prop. `usage.py record` sits
in front of Claude Code's statusline command and saves cost per session per
day. Claude limits come from Headroom's `http://127.0.0.1:8787/stats`
(`subscription_window.latest`) or the statusline's `rate_limits`. Pi limits
come from `https://opencode.ai/inference/go/v1/usage` with the OpenCode Go key
from `OPENCODE_API_KEY` or `~/.config/claude/opencode-go.key`. Pi spend is
read from `~/.pi/agent/sessions` (or `PI_CODING_AGENT_DIR` /
`PI_CODING_AGENT_SESSION_DIR`), incrementally per file, counting `opencode-go`
turns.

**Watch out:** `cost.total_cost_usd` is a running total per session, so count
its increases. Limits are per account: take the newest window, never add them.
Behind a proxy the statusline may have no `rate_limits`. The Go usage endpoint
needs a non-default User-Agent; Cloudflare answers Python's with 1010.

**Done when:** a Claude Code or Pi turn raises "today" within a minute; both
Claude and OpenCode groups are always on the line; turning a configured
machine off names it in the line without losing the others.
