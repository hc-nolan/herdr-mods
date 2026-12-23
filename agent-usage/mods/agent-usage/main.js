// A status line of Claude Code's and Pi's limits and spend, added up over the
// machines you run them on. usage.py on each does the counting.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, hc, props, theme, window } from "herdr";
import { totals, money, until, elapsed, level, fill, WINDOWS, PROVIDERS } from "./totals.js";

const SCRIPT = 'python3 "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/agent-usage/usage.py" report';

export default class AgentUsage extends View {
  init(_props, cx) {
    // Names from `hc machine ls`. This computer is always counted, and is not
    // listed there, so naming every machine works from any of them.
    this.machines = props()?.machines ?? [];
    this.reports = new Map();
    this.targets = [];
    this.failed = new Set();
    this.busy = false;
    this.known = [];
    if (checking()) return;
    cx.timer.every(60000, (cx) => {
      if (window()?.visible !== false) this.reload(cx);
    });
    cx.spawn((cx) => this.reload(cx));
  }

  // Every registered machine, with or without a space open on it.
  async registered() {
    try {
      const out = await hc(["machine", "ls", "--json"]);
      if (out.code !== 0) throw new Error(out.stderr);
      this.known = JSON.parse(out.stdout).machines.map((m) => m.name);
    } catch (error) {
      console.warn(`agent-usage: listing machines: ${error.message}`);
    }
    return this.known;
  }

  async reload(cx) {
    if (this.busy) return;
    this.busy = true;
    const known = await this.registered();
    const targets = [null, ...this.machines.filter((name) => known.includes(name))];
    for (const on of this.reports.keys()) {
      if (!targets.includes(on)) this.reports.delete(on);
    }
    await Promise.all(targets.map(async (on) => {
      try {
        const out = await exec("sh", ["-c", SCRIPT], { on, timeout: 15000 });
        if (out.code !== 0) throw new Error(out.stderr);
        this.reports.set(on, JSON.parse(out.stdout));
        this.failed.delete(on);
      } catch (error) {
        // Its last report still counts; its mark shows it is old.
        this.failed.add(on);
        console.warn(`agent-usage: ${on ?? "local"}: ${error.message}`);
      }
    }));
    this.targets = targets;
    this.busy = false;
    cx.notify();
  }

  render() {
    const t = theme();
    const now = Date.now();
    const { days, today, week, limits } = totals([...this.reports.values()], now);
    const bar = h_flex().size_full().px(10).gap(8).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(12).text_color(t.muted);
    const colors = { ok: t.accent, ahead: t.working, high: t.blocked };
    const surfaces = { claude: t.background, opencode: t.selection };
    const limit = (name) => {
      const w = limits[name];
      const { label, parts } = WINDOWS[name];
      const pct = Math.round(w.pct);
      const pace = elapsed(name, w, now);
      const color = colors[level(pct, pace)];
      const width = parts * 14 - 2;
      // Segments, with a line where even use would have got to by now.
      const meter = div().relative().w(width).h(12)
        .child(h_flex().absolute().left(0).top(3).gap(2).children(Array.from({ length: parts }, (_, i) =>
          div().w(12).h(6).rounded(1).bg(t.border).child(div().w(12 * fill(pct, i, parts)).h(6).rounded(1).bg(color)))))
        .when(pace !== null, (el) => el.child(div().absolute().left(Math.round(pace * (width - 2))).top(0).w(2).h(12).bg(t.foreground)));
      return h_flex().gap(6).items_center().child(label).child(meter)
        .child(div().font_semibold().text_color(color).child(`${pct}%`))
        .when(w.resets_at !== null, (el) => el.child(`resets ${until(w.resets_at, now)}`));
    };
    // Both providers stay on the line, each with its own limits, even before
    // there is anything to show.
    const group = (provider, placeholder = null) => {
      const present = provider.windows.filter((name) => limits[name]);
      const body = h_flex().gap(8).items_center().h(22).rounded(6).px(6).bg(surfaces[provider.id] ?? t.chrome)
        .child(div().font_semibold().text_color(t.foreground).child(provider.label));
      if (!present.length) return body.child(div().text_color(t.dim).child(placeholder ?? "no limit data"));
      return body.children(present.map(limit));
    };
    if (!this.targets.length) return bar.children(PROVIDERS.map((provider) => group(provider, "reading usage…")));
    // Filled: its spend is coming in. A ring: unreachable, or nothing recorded.
    const mark = (on) => {
      const report = this.reports.get(on);
      const ok = !this.failed.has(on) && Boolean(report?.recording);
      return h_flex().gap(6).items_center()
        .child(div().size(8).rounded(4).when(ok, (el) => el.bg(t.accent)).when(!ok, (el) => el.border(2).border_color(t.blocked)))
        .child(div().when(!ok, (el) => el.text_color(t.blocked)).child(report?.host ?? on ?? "this computer"));
    };
    const amount = (usd) => div().font_semibold().text_color(t.foreground).child(money(usd));
    const most = Math.max(...days);
    const spark = h_flex().h(14).gap(1).items_end().children(days.map((usd, i) =>
      div().w(4).h(most ? Math.max(3, Math.round(14 * usd / most)) : 3).bg(i === 6 ? t.foreground : t.dim)));
    const recorded = [...this.reports.values()].some((r) => r.recording);
    return bar
      .children(PROVIDERS.map((provider) => group(provider)))
      .child(div().flex_1())
      .child(h_flex().gap(8).items_center().children(this.targets.map(mark)))
      .when(!recorded, (el) => el.child("no spend data"))
      .when(recorded, (el) => el
        .child(h_flex().gap(4).items_center().child("today").child(amount(today)))
        .child(h_flex().gap(4).items_center().child("7 days").child(spark).child(amount(week))));
  }
}
