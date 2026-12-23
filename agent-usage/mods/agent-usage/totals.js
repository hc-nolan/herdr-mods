// Adding up the reports usage.py gives, one per machine, and wording them.

// The dates usage.py files spend under, oldest first.
export function lastSevenDays(now) {
  const two = (n) => String(n).padStart(2, "0");
  return [6, 5, 4, 3, 2, 1, 0].map((ago) => {
    const d = new Date(now);
    d.setDate(d.getDate() - ago);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  });
}

// How long an unreachable machine's OpenCode limits still pass for current.
const STALE_MS = 10 * 60000;

// Limits are the account's, so machines repeat each other: keep the latest
// window, and within it the highest use. Spend is each machine's own.
export function totals(reports, now) {
  // By date, so an old report ages out instead of passing for today's.
  const dates = lastSevenDays(now);
  const latest = (key, from = reports) => {
    const limits = {};
    for (const r of from) {
      for (const [name, w] of Object.entries(r[key] ?? {})) {
        const have = limits[name];
        if (!have || w.resets_at > have.resets_at || (w.resets_at === have.resets_at && w.pct > have.pct)) limits[name] = w;
      }
    }
    return limits;
  };
  const spend = (key, recording) => {
    const days = dates.map((date) => reports.reduce((sum, r) => sum + (r[key]?.[date] ?? 0), 0));
    return { days, today: days[6], week: days.reduce((a, b) => a + b, 0), recorded: reports.some((r) => r[recording]) };
  };
  const expired = (w) => w.resets_at * 1000 <= now;
  const claude = latest("limits");
  const opencode = latest("go", reports.filter((r) => !(now - r.at > STALE_MS)));
  // A Claude window past its reset is empty until a session reports the next.
  for (const [name, w] of Object.entries(claude)) if (expired(w)) claude[name] = { pct: 0, resets_at: null };
  // OpenCode always answers with the current window, so an expired one means
  // the fetch is failing, which must not look like 0%.
  for (const [name, w] of Object.entries(opencode)) if (expired(w)) delete opencode[name];
  return {
    claude: { limits: claude, spend: spend("days", "recording") },
    opencode: { limits: opencode, spend: spend("go_days", "go_recording") },
  };
}

export const money = (usd) => `$${usd.toFixed(usd >= 100 ? 0 : 2)}`;

const span = (seconds) => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days}d ${hours}h`;
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
};

// The month that ends at a reset, in seconds. It starts on the same day of the
// month before, or on that month's last day if it is shorter.
function monthBefore(resetsAt) {
  const end = new Date(resetsAt * 1000);
  const start = new Date(end);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 1);
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(end.getUTCDate(), last));
  return (end - start) / 1000;
}

const HOURS_5 = () => 5 * 3600;
const WEEK = () => 7 * 86400;

// The status line always shows every one of these tiles, in this order.
export const PROVIDERS = [
  { id: "claude", windows: [
    { name: "five_hour", label: "5h", seconds: HOURS_5 },
    { name: "seven_day", label: "week", seconds: WEEK },
  ] },
  { id: "opencode", windows: [
    { name: "rolling", label: "5h", seconds: HOURS_5 },
    { name: "weekly", label: "week", seconds: WEEK },
    { name: "monthly", label: "month", seconds: monthBefore },
  ] },
];

// What a limit's tile says and draws. `used` and `pace` are 0 to 1 across the
// tile; `pace`, the share of the window that has passed, is null once reset.
export function tile(window, limit, now) {
  const { label } = window;
  if (!limit) return { label, state: "none", value: "no data", used: 0, pace: null, lasts: null, resets: null };
  const { pct, resets_at } = limit;
  const used = Math.min(1, Math.max(0, pct / 100));
  let pace = null;
  let left = null;
  let passed = null;
  if (resets_at !== null) {
    const seconds = window.seconds(resets_at);
    left = resets_at - now / 1000;
    passed = Math.min(seconds, Math.max(0, seconds - left));
    pace = passed / seconds;
  }
  const resets = left === null ? null : `resets ${span(left)}`;
  if (pct >= 100) return { label, state: "out", value: "used up", used, pace, lasts: null, resets };
  // Not rounded up to 100%, which would read as blocked.
  const value = `${Math.min(99, Math.round(pct))}%`;
  // Use at the reset, if it goes on at the average rate since the window began.
  const projected = pace === null || used === 0 ? 0 : used / pace;
  const state = projected >= 1.1 ? "over" : projected > 0.9 ? "close" : "under";
  // How long the rest goes at that rate, when that is short of the reset.
  const lasts = projected > 1 ? `lasts ${span(passed * (1 - used) / used)}` : null;
  return { label, state, value, used, pace, lasts, resets };
}
