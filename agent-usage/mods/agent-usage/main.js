// A status line of Claude Code's and Pi's limits and spend, added up over the
// machines you run them on. usage.py on each does the counting.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, hc, props, settings, theme, window } from "herdr";
import { totals, tile, money, PROVIDERS } from "./totals.js";

const SCRIPT = 'python3 "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/agent-usage/usage.py" report';

const TEXT = 10;
// A monospace character's width, near enough to tell whether the line fits.
const CELL = TEXT * 0.6;
const PAD = 10;
const GAP = 10;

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
    this.width = Infinity;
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

  machine(on) {
    const report = this.reports.get(on);
    // Unreachable, or nothing recorded there yet, is not ok.
    const ok = !this.failed.has(on) && Boolean(report?.recording || report?.go_recording);
    return { name: report?.host ?? on ?? "this computer", ok };
  }

  render() {
    const t = theme();
    const now = Date.now();
    const sums = totals([...this.reports.values()], now);
    const loading = !this.targets.length;
    const groups = PROVIDERS.map(({ id, windows }) => {
      const { limits, spend } = sums[id];
      return { id, spend, tiles: windows.map((w) => {
        const made = tile(w, limits[w.name], now);
        return loading ? { ...made, value: "…" } : made;
      }) };
    });
    const machines = this.targets.map((on) => this.machine(on));
    const amounts = ({ recorded, today, week }) => (recorded ? [money(today), money(week)] : ["$-.--", "$-.--"]);

    // Reset times and the 7 days go when the line would not fit with them.
    const across = (texts) => texts.reduce((sum, text) => sum + text.length * CELL + GAP, 2 * PAD - GAP);
    const needed = groups.reduce((sum, { id, spend, tiles }) => {
      const [today, week] = amounts(spend);
      const wide = tiles.map((x) => across([`${x.label} ${x.value}`, x.lasts, x.resets].filter(Boolean)));
      return sum + across([id]) + across([`today ${today}`, `7d ${week}`]) + GAP + 34 + wide.reduce((a, b) => a + b, 0);
    }, across(machines.map((m) => `${m.name}   `)));
    const narrow = needed > this.width;

    const strong = (text, color) => div().font_bold().text_color(color).child(text);
    const cell = () => h_flex().h_full().flex_none().px(PAD).gap(GAP).items_center().whitespace_nowrap();

    const limit = (x) => {
      const out = x.state === "out";
      const ahead = x.state === "ahead";
      const percent = (n) => `${(n * 100).toFixed(2)}%`;
      // The use between two points, tinted, with a solid edge along the bottom.
      const used = (from, to, color) => div().absolute().left(percent(from)).w(percent(to - from)).top(0).bottom(0)
        .child(div().absolute().size_full().bg(color).opacity(0.25))
        .child(div().absolute().left(0).bottom(0).w_full().h(2).bg(color));
      const label = out ? t.foreground : t.muted;
      const value = { ahead: t.working, none: t.muted }[x.state] ?? t.foreground;
      return div().relative().h_full().flex_grow(1).flex_shrink_0().overflow_hidden().border_l(1).border_color(t.border)
        .when(out, (el) => el.bg(t.blocked))
        .when(!out && x.used > 0, (el) => el.child(used(0, ahead ? x.pace : x.used, t.accent)))
        .when(ahead, (el) => el.child(used(x.pace, x.used, t.working)))
        .child(cell().w_full().relative().justify_between().text_color(label)
          .child(h_flex().gap(CELL).child(x.label).child(strong(x.value, value)))
          .when(x.lasts !== null, (el) => el.child(strong(x.lasts, t.working)))
          .when(!narrow && x.resets !== null, (el) => el.child(x.resets)))
        .when(x.pace !== null, (el) => el.child(div().absolute().left(percent(x.pace)).bottom(0).w(2).h(6).ml(-1).bg(t.foreground)));
    };

    // Seven bars, today's in the foreground color, over a dotted grid.
    const spark = ({ days }) => {
      const most = Math.max(...days);
      return h_flex().h(16).gap(1).children(days.map((usd, i) => div().relative().w(4).h(16)
        .children([0, 1, 2, 3, 4, 5].flatMap((row) => [0, 2].map((x) =>
          div().absolute().left(x).bottom(row * 3).size(1).bg(t.border))))
        .when(usd > 0, (el) => el.child(div().absolute().left(0).bottom(0).w(4)
          .h(Math.max(2, Math.round(16 * usd / most))).bg(i === 6 ? t.foreground : t.accent)))));
    };
    const spent = (spend) => {
      const [today, week] = amounts(spend);
      const color = spend.recorded ? t.foreground : t.muted;
      const amount = (label, text) => h_flex().gap(CELL).child(label).child(strong(text, color));
      return cell().border_l(1).border_color(t.border).child(amount("today", today))
        .when(!narrow, (el) => el.child(amount("7d", week)).child(spark(spend)));
    };

    const chips = { claude: [t.selection, t.foreground], opencode: [t.foreground, t.background] };
    const chip = (id) => cell().bg(chips[id][0]).child(strong(id, chips[id][1]));
    const mark = ({ name, ok }) => h_flex().gap(CELL).items_center().h(16)
      .when(!ok, (el) => el.px(6).bg(t.blocked).text_color(t.foreground))
      .child(div().size(5).when(ok, (el) => el.bg(t.ansi2)).when(!ok, (el) => el.border(1).border_color(t.foreground)))
      .child(name);

    return h_flex().id("agent-usage").size_full().overflow_hidden().bg(t.chrome).border_t(1).border_color(t.border)
      .font_family(settings()?.font_family || "JetBrains Mono").text_size(TEXT).text_color(t.muted)
      .on_size_change(({ width }, cx) => {
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .children(groups.flatMap(({ id, spend, tiles }) => [chip(id), ...tiles.map(limit), spent(spend)]))
      .when(machines.length > 0, (el) => el.child(cell().border_l(1).border_color(t.border).children(machines.map(mark))));
  }
}
