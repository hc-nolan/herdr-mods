// Ctrl+Space (keys.json) opens this; the next key runs a command, as after a tmux prefix.
import { View, div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { theme, spaces, panes, run, openOverlay, closeOverlay, props, notify, exec, settings } from "herdr";

const BINDINGS = {
  c: { label: "New tab", run: (at) => run("tab.new", { space: at.space }) },
  h: { label: "Split side by side", run: (at) => run("pane.split", { pane: at.pane, direction: "right" }) },
  v: { label: "Split stacked", run: (at) => run("pane.split", { pane: at.pane, direction: "down" }) },
  x: { label: "Close pane", confirm: "Close this pane? (y/n)", run: (at) => run("pane.close", { pane: at.pane }) },
  "!": { label: "Move pane to new tab", move: (at) => at.terminal && at.panes > 1 && { terminal: at.terminal, place: "tab" } },
  j: {
    label: "Pull a pane in here",
    run: (at) => openOverlay({ mod: "tmux-leader", kind: "dialog", width: 0.7, height: 0.7, props: { join: at } }),
  },
};

const paneOf = (terminal) => panes().find((p) => p.terminal === terminal);

// Panes of every other tab on this machine.
function joinable(at) {
  const found = [];
  for (const space of spaces().filter((s) => s.machine === at.machine)) {
    for (const tab of space.tabs.filter((t) => t.id !== at.tab)) {
      for (const pane of panes().filter((p) => p.tab === tab.id && p.terminal)) {
        found.push({
          terminal: pane.terminal, where: `${space.name} / ${tab.name}`,
          what: pane.name ?? pane.title, status: pane.status,
        });
      }
    }
  }
  return found;
}

// Herdr has no move command: take the pane away (the terminal keeps running), then give it a new one.
async function move(cx, { terminal, place }) {
  const until = async (done) => {
    for (let i = 0; i < 100; i++) {
      if (done()) return true;
      await cx.sleep(50);
    }
    return false;
  };
  run("terminal.park", { terminal });
  // Keeping before the park has landed does nothing and strands the terminal.
  if (!(await until(() => !paneOf(terminal)))) throw new Error("the pane was not released");
  run("terminal.keep", { terminal, place });
  if (!(await until(() => paneOf(terminal)))) throw new Error(`${terminal} is still running without a pane`);
  // A broken-out tab is named after its terminal; "" numbers it instead.
  if (place === "tab") run("tab.rename", { id: paneOf(terminal).tab, name: "" });
}

export default class TmuxLeader extends View {
  init(_props, cx) {
    // Read before taking the keyboard, so commands land on the pane that had it.
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((t) => t.active);
    const pane = panes().find((p) => p.focused);
    this.at = props()?.join ?? {
      space: space?.id, machine: space?.machine, tab: tab?.id, panes: tab?.panes,
      pane: pane?.pane, terminal: pane?.terminal,
    };
    this.choices = props()?.join ? joinable(this.at) : null;
    this.busy = false;
    this.asking = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.selected = 0;
    this.preview = "";
    if (this.choices) {
      this.scroll = ScrollHandle.new();
      this.load(cx);
    }
  }
  // The highlighted terminal's screen, as tmux's chooser shows it.
  load(cx) {
    const choice = this.choices[this.selected];
    if (!choice) return;
    this.preview = "";
    cx.spawn(async (cx) => {
      let text;
      try {
        const address = choice.terminal.slice(choice.terminal.indexOf("/") + 1);
        const result = await exec("hc", ["read", address], { on: this.at.machine });
        text = result.code === 0 ? result.stdout : result.stderr;
      } catch (error) {
        text = String(error.message ?? error);
      }
      // A later highlight may have overtaken this read.
      if (this.choices[this.selected] !== choice) return;
      this.preview = text;
      cx.notify();
    });
  }
  highlight(index, cx) {
    this.selected = (index + this.choices.length) % this.choices.length;
    this.scroll.scroll_to_item(this.selected);
    this.load(cx);
    cx.notify();
  }
  pick(cx, choice) {
    if (this.busy || !choice) return;
    run("pane.focus", { pane: this.at.pane });
    this.start(cx, { terminal: choice.terminal, place: "right" });
  }
  start(cx, what) {
    // The overlay stays up until the move ends: closing it would stop this task.
    this.busy = true;
    const overlay = props().overlay;
    cx.spawn(async (cx) => {
      try {
        await move(cx, what);
      } catch (error) {
        notify({ title: "Could not move the pane", body: String(error.message ?? error), level: "error" });
      }
      closeOverlay(overlay);
    });
  }
  press(key, cx) {
    if (this.busy) return;
    if (this.choices) {
      if (key === "escape" || key === "q") return closeOverlay(props().overlay);
      if (!this.choices.length) return;
      if (key === "down" || key === "j") return this.highlight(this.selected + 1, cx);
      if (key === "up" || key === "k") return this.highlight(this.selected - 1, cx);
      return this.pick(cx, this.choices[key === "enter" ? this.selected : Number(key) - 1]);
    }
    if (this.asking) {
      closeOverlay(props().overlay);
      if (key === "y") this.asking.run(this.at);
      return;
    }
    const binding = BINDINGS[key];
    if (binding?.confirm) {
      this.asking = binding;
      return cx.notify();
    }
    const what = binding?.move?.(this.at);
    if (what) return this.start(cx, what);
    closeOverlay(props().overlay);
    binding?.run?.(this.at);
  }
  root(t) {
    return v_flex().id("tmux-leader").track_focus(this.handle).size_full().p(8).gap(4).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        cx.stop_propagation();
        this.press(e.modifiers.shift && e.key === "1" ? "!" : e.key, cx);
      });
  }
  row(t, key, label) {
    return h_flex().h(24).px(6).gap(12).items_center().flex_none()
      .child(div().w(12).text_color(t.muted).child(key))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(label));
  }
  renderPicker(t) {
    if (!this.choices.length) return this.root(t).child(div().px(6).text_color(t.muted).child("No other panes"));
    return this.root(t)
      .child(v_flex().id("choices").h(252).flex_none().overflow_y_scrollbar().track_scroll(this.scroll)
        .children(this.choices.map((c, i) => this.row(t, i < 9 ? String(i + 1) : "",
          [c.where, c.what, c.status].filter(Boolean).join("  \u00b7  "))
          .id(`choice-${i}`).rounded(6).cursor_pointer()
          .when(i === this.selected, (el) => el.bg(t.selected))
          .on_click((_e, cx) => this.pick(cx, c)))))
      .child(div().h(1).flex_none().bg(t.border))
      .child(v_flex().flex_1().min_h(0).overflow_hidden().justify_end()
        .font_family(settings()?.font_family || "JetBrains Mono").text_size(11).text_color(t.muted)
        .children(this.preview.trimEnd().split("\n").slice(-60)
          .map((line) => div().flex_none().h(15).whitespace_nowrap().child(line || " "))))
      .child(div().flex_none().text_color(t.dim).child("\u2191\u2193 / j k move \u00b7 Enter pull in \u00b7 Esc cancel"));
  }
  render() {
    const t = theme();
    if (this.choices) return this.renderPicker(t);
    if (this.asking) return this.root(t).child(div().px(6).text_color(t.foreground).child(this.asking.confirm));
    return this.root(t).children(Object.entries(BINDINGS).map(([key, b]) => this.row(t, key, b.label)));
  }
}
