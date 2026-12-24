// A status line of Claude Code's and Pi's limits and spend, added up over the
// machines you run them on. usage.py on each does the counting.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, hc, props, setShared, settings, shared, theme, window } from "herdr";
import { totals, tile, money, PROVIDERS } from "./totals.js";

const SCRIPT = 'python3 "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/agent-usage/usage.py" report';

const TEXT = 10;
// A monospace character's width, near enough to tell whether the line fits.
const CELL = TEXT * 0.6;
const PAD = 10;
const GAP = 10;
const FOLD_MS = 220;
const FOLDED = "agent-usage.folded";

// Each provider's own colors, the same in every theme: Claude's orange, and
// OpenCode's logo ink, which has no hue. https://opencode.ai/brand
const BRANDS = {
  claude: { fill: "#D97757", ink: "#1F1F1F" },
  opencode: { fill: "#1F1F1F", ink: "#EEEEEE" },
};

export default class AgentUsage extends View {
  init(_props, cx) {
    // Names from `hc machine ls`. This computer is always counted, and is not
    // listed there, so naming every machine works from any of them.
    this.machines = props()?.machines ?? [];
    this.reports = new Map();
    this.targets = [];
    this.failed = new Set();
    this.busy = false;
    this.known = null;
    // Measured widths, zoom included: the providers' part of the line, and
    // each name.
    this.sizes = {};
    this.open = {};
    this.moving = 0;
    if (checking()) return;
    cx.timer.every(60000, (cx) => {
      if (window()?.visible !== false) this.reload(cx);
    });
    cx.spawn((cx) => this.reload(cx));
  }

  // Every registered machine, with or without a space open on it. A failed
  // listing gives the last one, or null before the first.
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
    const targets = [null, ...this.machines.filter((name) => !known || known.includes(name))];
    for (const on of this.reports.keys()) {
      if (!targets.includes(on)) this.reports.delete(on);
    }
    await Promise.all(targets.map(async (on) => {
      try {
        const out = await exec("sh", ["-c", SCRIPT], { on, timeout: 15000 });
        if (out.code !== 0) throw new Error(out.stderr);
        this.reports.set(on, { ...JSON.parse(out.stdout), at: Date.now() });
        this.failed.delete(on);
      } catch (error) {
        // Its last report still counts; its mark shows it is old.
        this.failed.add(on);
        console.warn(`agent-usage: ${on ?? "local"}: ${error.message}`);
      }
    }));
    // Before the first listing, this computer's own name is still among them.
    const host = this.reports.get(null)?.host;
    this.targets = targets.filter((on) => on === null || on !== host);
    this.busy = false;
    cx.notify();
  }

  // Notes an element's width, which the tiles' room is worked out from.
  measured(el, name) {
    return el.id(`agent-usage-${name}`).on_size_change(({ width }, cx) => {
      if (width === this.sizes[name]) return;
      this.sizes[name] = width;
      cx.notify();
    });
  }

  toggle(id, cx) {
    // Widths slide only for a fold, so resizing the window does not lag.
    this.moving += 1;
    cx.timer.after(FOLD_MS + 80, (cx) => { this.moving -= 1; cx.notify(); });
    const folded = shared(FOLDED) ?? {};
    setShared(FOLDED, { ...folded, [id]: !folded[id] });
    cx.notify();
  }

  machine(on) {
    const report = this.reports.get(on);
    // Unreachable, or no spend recorded there in 7 days, is not ok.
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

    const folded = shared(FOLDED) ?? {};
    const across = (texts) => texts.reduce((sum, text) => sum + text.length * CELL + GAP, 2 * PAD - GAP);
    for (const group of groups) {
      const [today, week] = amounts(group.spend);
      const wants = (texts) => group.tiles.reduce((sum, x) => sum + across([`${x.label} ${x.value}`, ...texts(x)].filter(Boolean)), 0);
      group.full = across([`today ${today}`, `7d ${week}`]) + GAP + 34 + wants((x) => [x.lasts, x.resets]);
      group.least = across([`today ${today}`]) + wants((x) => [x.lasts]);
    }
    // The open providers share the room the names leave.
    const shown = groups.filter(({ id }) => !folded[id]);
    const total = (key) => shown.reduce((sum, group) => sum + group[key], 0);
    const size = (name) => (this.sizes[name] ?? 0) / (settings()?.zoom || 1);
    const room = Math.max(0, groups.reduce((left, { id }) => left - size(id), size("line")));
    // Reset times and the 7 days go when the line would not fit with them.
    const narrow = total("full") > room;
    const share = narrow ? "least" : "full";
    for (const group of shown) this.open[group.id] = Math.floor(room * group[share] / total(share));

    const strong = (text, color) => div().font_bold().text_color(color).child(text);
    const cell = () => h_flex().h_full().flex_none().px(PAD).gap(GAP).items_center().whitespace_nowrap();

    const limit = (x) => {
      const out = x.state === "out";
      const color = { under: t.ansi2, close: t.ansi3, over: t.blocked }[x.state];
      const percent = (n) => `${(n * 100).toFixed(2)}%`;
      // The use, tinted, with a solid edge along the bottom.
      const fill = () => div().absolute().left(0).w(percent(x.used)).top(0).bottom(0)
        .child(div().absolute().size_full().bg(color).opacity(0.25))
        .child(div().absolute().left(0).bottom(0).w_full().h(2).bg(color));
      const label = out ? t.foreground : t.muted;
      const value = x.state === "none" ? t.muted : t.foreground;
      return div().relative().h_full().flex_grow(1).flex_shrink_0().overflow_hidden().border_l(1).border_color(t.border)
        .when(out, (el) => el.bg(t.blocked))
        .when(!out && x.used > 0, (el) => el.child(fill()))
        .child(cell().w_full().relative().justify_between().text_color(label)
          .child(h_flex().gap(CELL).child(x.label).child(strong(x.value, value)))
          .when(x.lasts !== null, (el) => el.child(strong(x.lasts, t.foreground)))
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
          .h(Math.max(2, Math.round(16 * usd / most))).bg(i === 6 ? t.foreground : t.ansi2)))));
    };
    const spent = (spend) => {
      const [today, week] = amounts(spend);
      const color = spend.recorded ? t.foreground : t.muted;
      const amount = (label, text) => h_flex().gap(CELL).child(label).child(strong(text, color));
      return cell().border_l(1).border_color(t.border).child(amount("today", today))
        .when(!narrow, (el) => el.child(amount("7d", week)).child(spark(spend)));
    };

    const chip = (id) => {
      const label = `${folded[id] ? "Show" : "Hide"} ${id} usage`;
      return this.measured(cell(), id).when(id !== groups[0].id, (el) => el.border_l(1).border_color(t.border))
        .bg(BRANDS[id].fill).cursor_pointer().tooltip(label).accessibility_label(label)
        .on_click((_event, cx) => this.toggle(id, cx)).child(strong(id, BRANDS[id].ink));
    };
    // A folding provider's tiles keep their width and slide left behind its
    // name; the other's stretch into the room.
    const slides = (el) => el.transition("width", { duration: this.moving ? FOLD_MS : 1, easing: "ease-in-out" });
    const body = ({ id, spend, tiles }) => slides(div().id(`agent-usage-${id}-body`).relative().h_full().flex_none().overflow_hidden()
      .w(folded[id] ? 0 : this.open[id] ?? 0))
      .child(slides(h_flex().id(`agent-usage-${id}-tiles`).absolute().top(0).right(0).h_full().w(this.open[id] ?? 0))
        .children([...tiles.map(limit), spent(spend)]));
    const mark = ({ name, ok }) => h_flex().gap(CELL).items_center().h(16)
      .when(!ok, (el) => el.px(6).bg(t.blocked).text_color(t.foreground))
      .child(div().size(5).when(ok, (el) => el.bg(t.ansi2)).when(!ok, (el) => el.border(1).border_color(t.foreground)))
      .child(name);

    return h_flex().size_full().overflow_hidden().bg(t.chrome).border_t(1).border_color(t.border)
      .font_family(settings()?.font_family || "JetBrains Mono").text_size(TEXT).text_color(t.muted)
      .child(this.measured(h_flex(), "line").flex_1().min_w(0).h_full().overflow_hidden()
        .children(groups.flatMap((group) => [chip(group.id), body(group)])))
      .when(machines.length > 0, (el) => el.child(cell().border_l(1).border_color(t.border).children(machines.map(mark))));
  }
}
