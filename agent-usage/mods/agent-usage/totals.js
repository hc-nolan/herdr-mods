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

// Limits are the account's, so machines repeat each other: keep the latest
// window, and within it the highest use.
export function totals(reports, now) {
  // By date, so an old report ages out instead of passing for today's.
  const dates = lastSevenDays(now);
  const days = Array(7).fill(0);
  const limits = {};
  for (const r of reports) {
    dates.forEach((date, i) => { days[i] += r.days[date] ?? 0; });
    for (const group of [r.limits, r.go]) {
      for (const [name, w] of Object.entries(group || {})) {
        const have = limits[name];
        if (!have || w.resets_at > have.resets_at || (w.resets_at === have.resets_at && w.pct > have.pct)) limits[name] = w;
      }
    }
  }
  // A window past its reset is empty until someone reports the next one.
  for (const [name, w] of Object.entries(limits)) {
    if (w.resets_at * 1000 <= now) limits[name] = { pct: 0, resets_at: null };
  }
  return { days, today: days[6], week: days.reduce((a, b) => a + b, 0), limits };
}

export const money = (usd) => `$${usd.toFixed(usd >= 100 ? 0 : 2)}`;

export function until(resetsAt, now) {
  const minutes = Math.max(1, Math.ceil((resetsAt * 1000 - now) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days}d ${hours}h`;
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

// Each window is metered in its own unit: five hours, a week, or a month.
// A null window length leaves out the pace line, for a window whose start
// is not fixed by the API.
export const WINDOWS = {
  five_hour: { label: "5h", parts: 5, seconds: 5 * 3600 },
  seven_day: { label: "week", parts: 7, seconds: 7 * 86400 },
  rolling: { label: "5h", parts: 5, seconds: 5 * 3600 },
  weekly: { label: "week", parts: 7, seconds: 7 * 86400 },
  monthly: { label: "month", parts: 4, seconds: null },
};

// The status line always shows each provider's group, in this order.
export const PROVIDERS = [
  { id: "claude", label: "Claude", windows: ["five_hour", "seven_day"] },
  { id: "opencode", label: "OpenCode", windows: ["rolling", "weekly", "monthly"] },
];

// How far through its window a limit is, 0 to 1; null once it has reset or
// when the window's length is unknown.
export function elapsed(name, w, now) {
  const seconds = WINDOWS[name]?.seconds;
  if (w.resets_at === null || !seconds) return null;
  return Math.min(1, Math.max(0, 1 - (w.resets_at - now / 1000) / seconds));
}

// "high" near the limit, "ahead" when use outruns the clock.
export function level(pct, pace) {
  if (pct >= 80) return "high";
  return pace !== null && pct > pace * 100 ? "ahead" : "ok";
}

// How much of segment i of n is filled.
export const fill = (pct, i, n) => Math.min(1, Math.max(0, (pct / 100) * n - i));
