// The side panel. It only reads the view's settings and calls `view.setDisplay`,
// `view.resetDisplay` and the saved-view methods.

import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Slider, SliderState, SliderTrack, SliderIndicator } from "gpui-base";
import { COLOR_MODES, GROUP_MODES, LABEL_MODES, RANGES, SHAPES, SIZE_MODES, matchesView } from "./display.js";
import { control, option } from "./theme.js";

const PERCENT = (value) => `${Math.round(value * 100)}%`;
const FORMATS = {
  spacing: PERCENT,
  sizeMin: String,
  sizeMax: String,
  minEdges: String,
  edgeWidth: PERCENT,
  edgeOpacity: PERCENT,
  labelZoom: (value) => `${value}%`,
};

// The steps are decimals, so trim float noise.
const read = (value) => Math.round(Number(value) * 100) / 100;

/** One retained slider and focus handle per gauge. A drag only updates the
 *  readout; the graph is restyled when the pointer is let go. */
export function createSliders(view, cx) {
  const sliders = {};
  for (const [key, range] of Object.entries(RANGES)) {
    const state = SliderState.new({ ...range, value: view.display[key] });
    state.on("change", (value, cx) => {
      view.dragging[key] = read(value);
      cx.notify();
    });
    state.on("release", (value, cx) => {
      delete view.dragging[key];
      view.setDisplay({ [key]: read(value) }, cx);
    });
    sliders[key] = { state, focus: cx.focus_handle() };
  }
  return sliders;
}

// A gauge is the slider: the whole row drags, and arrows step it when focused.
function gauge(view, c, key, name) {
  const { state, focus } = view.sliders[key];
  const value = view.dragging[key] ?? view.display[key];
  const { min, max, step } = RANGES[key];
  return div()
    .id(`ab-gauge-${key}`)
    .relative()
    .flex_none()
    .w_full()
    .h(27)
    .border_t(1)
    .border_color(c.borderSoft)
    .cursor_pointer()
    .track_focus(focus)
    .tab_stop(true)
    .focus((style) => style.border_1().border_color(c.strong))
    .accessibility_label(`${name}: ${FORMATS[key](value)}`)
    .on_mouse_down("left", () => focus.focus())
    .on_key_down((event, cx) => {
      const by = { left: -step, down: -step, right: step, up: step }[event.key];
      if (!by) return;
      const next = read(Math.min(max, Math.max(min, view.display[key] + by)));
      state.set_value(next);
      view.setDisplay({ [key]: next }, cx);
      cx.stop_propagation();
    })
    .child(
      Slider.new(state).absolute().top(0).left(0).size_full().child(
        SliderTrack.new(state).relative().w_full().h_full().child(
          SliderIndicator.new(state)
            .absolute()
            .top(0)
            .left(0)
            .size_full()
            .range_style((fill) => fill.bg(c.tint).border_b(2).border_color(c.accent)),
        ),
      ),
    )
    .child(
      h_flex().absolute().top(0).left(0).size_full().px(10).items_center().justify_between()
        .child(div().text_color(c.body).child(name))
        .child(div().font_bold().text_color(c.strong).child(FORMATS[key](value))),
    );
}

const heading = (c, text) => div().flex_none().px(10).pt(8).pb(4).border_t(1).border_color(c.border).text_color(c.strong).child(text);

function choice(view, c, key, options) {
  return h_flex().flex_none().w_full().children(
    options.map((name) =>
      option(c, `ab-${key}-${name}`, name, view.display[key] === name, (_e, cx) => view.setDisplay({ [key]: name }, cx))
        .flex_1().h(26).justify_center(),
    ),
  );
}

function savedViews(view, c) {
  const rows = view.views.map((item, i) => {
    const current = item.name === view.viewName;
    const on = matchesView(item, view.display, view.project || "");
    return h_flex()
      .flex_none()
      .w_full()
      .h(26)
      .child(
        option(c, `ab-view-${i}`, item.name, on, (_e, cx) => view.applyView(item, cx))
          .flex_1().min_w(0).h_full().px(10),
      )
      .when(current, (el) =>
        el.child(
          control(c, "ab-view-delete", `Delete view ${item.name}`, (_e, cx) => view.deleteView(cx))
            .h_full().px(10).text_color(c.label).hover((style) => style.bg(c.hover))
            .tooltip(`Delete "${item.name}"`).child("✕"),
        ),
      );
  });
  return v_flex()
    .flex_none()
    .child(
      h_flex().flex_none().h(32).w_full()
        .child(Input.new(view.viewInput).flex_1().min_w(0).h_full().px(10).bg(c.bar).text_color(c.strong))
        .child(
          control(c, "ab-view-save", "save view", (_e, cx) => view.saveCurrentView(cx))
            .h_full().px(12).border_l(1).border_color(c.border).text_color(c.label)
            .hover((style) => style.bg(c.hover)).child("save"),
        ),
    )
    .children(rows);
}

function edgeRow(view, c, type, count) {
  const hidden = view.display.hiddenEdges.includes(type);
  const name = type.toLowerCase().replace(/_/g, " ");
  const color = type === "SUPERSEDES" ? c.supersedes : type === "SUCCEEDS" ? c.strong : c.label;
  return control(c, `ab-edge-${type}`, `${hidden ? "Show" : "Hide"} ${name} edges`, (_e, cx) =>
    view.toggleHidden("hiddenEdges", type, cx),
  )
    .w_full()
    .h(23)
    .px(10)
    .gap(8)
    .hover((style) => style.bg(c.hover))
    .child(div().flex_none().w(14).h(type === "SUPERSEDES" || type === "SUCCEEDS" ? 2 : 1).bg(hidden ? c.border : color))
    .child(div().flex_1().min_w(0).truncate().text_color(hidden ? c.off : c.body).child(name))
    .child(div().flex_none().text_color(hidden ? c.off : c.label).child(String(count)));
}

export function renderPanel(view, c, stacked) {
  const { display } = view;
  const counts = view.counts.edges;
  const body = v_flex()
    .w_full()
    .child(savedViews(view, c))
    .child(heading(c, "layout"))
    .child(choice(view, c, "shape", SHAPES))
    .child(choice(view, c, "groupBy", GROUP_MODES))
    .child(gauge(view, c, "spacing", "spacing"))
    .child(heading(c, "node size"))
    .child(choice(view, c, "sizeBy", SIZE_MODES))
    .child(gauge(view, c, "sizeMin", "min size"))
    .child(gauge(view, c, "sizeMax", "max size"))
    .child(heading(c, "colour"))
    .child(choice(view, c, "colorBy", COLOR_MODES))
    .child(heading(c, "edges"))
    .children([...counts.keys()].sort().map((type) => edgeRow(view, c, type, counts.get(type))))
    .child(
      control(c, "ab-hide-superseded", "hide superseded", (_e, cx) =>
        view.setDisplay({ hideSuperseded: !display.hideSuperseded }, cx),
      )
        .w_full().h(23).pl(32).pr(10).justify_between().hover((style) => style.bg(c.hover))
        .child(div().text_color(c.body).child("hide superseded"))
        .child(div().text_color(display.hideSuperseded ? c.strong : c.label).child(display.hideSuperseded ? "on" : "off")),
    )
    .child(gauge(view, c, "minEdges", "min per node"))
    .child(gauge(view, c, "edgeWidth", "thickness"))
    .child(gauge(view, c, "edgeOpacity", "opacity"))
    .child(heading(c, "labels"))
    .child(choice(view, c, "labels", LABEL_MODES))
    .child(gauge(view, c, "labelZoom", "show from zoom"))
    .child(
      control(c, "ab-display-reset", "reset", (_e, cx) => view.resetDisplay(cx))
        .w_full().h(30).px(10).border_t(1).border_color(c.border).text_color(c.label)
        .hover((style) => style.bg(c.hover)).child("reset"),
    );

  const panel = v_flex().id("ab-display").flex_none().bg(c.bar).border_color(c.border);
  if (stacked) panel.w_full().h(230).border_b(1);
  else panel.w(256).h_full().border_r(1);
  return panel.child(v_flex().id("ab-display-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}
