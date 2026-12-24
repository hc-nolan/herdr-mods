# agent-usage

A 32 pt line along the bottom of the window showing Claude Code's and Pi's
(OpenCode Go) usage limits and spend across several machines.

![agent-usage](preview.png)

**What you see:** full-height tiles edge to edge on the chrome color, split by
1 pt borders, in 10 pt monospace. For each provider: a name chip ("claude" on
its orange #D97757 with #1F1F1F text, "opencode" in its logo ink #EEEEEE on
#1F1F1F), a tile per limit (Claude 5h and week;
OpenCode 5h, week and month) that grow to fill the line, then "today $…",
"7d $…" and seven bars over a dotted grid, today's in the foreground color. At
the right, a mark per machine. A limit tile has its label and bold percentage
at the left and "resets …" at the right; its background is filled to the share
used, in a 25% tint with a solid 2 pt bottom edge, and a foreground tick on
the bottom edge marks the time passed.

**How it behaves:** reloads every minute while the window is visible. The fill's
color is the use projected at the reset, at the average rate so far: green
(`ansi2`) to 90%, yellow (`ansi3`) to 110%, the blocked color from there. When that
is past 100% a bold "lasts …" shows. Labels, reset times and "no
data" are muted, the figures in the foreground color; on a used-up tile all of it
is.
At 100% the whole tile is the blocked color and says "used up".
Without data a tile says "no data" with no fill or tick, and spend says "$-.--".
A machine that is unreachable or has recorded no spend in 7 days is a chip in the blocked
color with a hollow square; the others have a green square. When the line does
not fit, reset times, the 7-day spend and its bars go. Clicking a name
folds that provider: over 220 ms its tiles slide left behind the name while the
other's stretch into the room. What is folded is kept with `setShared`.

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
model calls.

**Watch out:** Pi forks copy entries with their ids, and its summaries name no
provider: count ids once and follow `model_change`. `cost.total_cost_usd` is a running total per session, so count
its increases. Limits are per account: take the newest window, never add them.
Behind a proxy the statusline may have no `rate_limits`. The Go usage endpoint
needs a non-default User-Agent; Cloudflare answers Python's with 1010. It gives
no window length, so a month starts on the same day of the month before the reset. An expired
OpenCode window means the fetch is failing: show "no data", not 0%.

**Done when:** a Claude Code or Pi turn raises its provider's "today" within a
minute; both providers' tiles are always on the line; turning a configured
machine off names it in the line without losing the others.
