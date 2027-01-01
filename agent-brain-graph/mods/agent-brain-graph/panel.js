// The view menu, which opens over the graph: the everyday choices, then folded
// sections for the rest. It only reads the view's settings and calls its methods.

import { div } from "gpui-kit";
import { v_flex, h_flex, Input, Slider, SliderState, SliderTrack, SliderIndicator } from "gpui-base";
import {
  COLOR_MODES,
  GROUP_MODES,
  LABEL_MODES,
  NODE_TYPES,
  RANGES,
  SHAPES,
  SIZE_MODES,
  changedKeys,
  matchesView,
} from "./display.js";
import { chevron, typeSquare } from "./chrome.js";
import { control, option, overlay } from "./theme.js";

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
    .h(27)
    .ml(30)
    .mr(12)
    .mb(1)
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
      h_flex().absolute().top(0).left(0).size_full().px(8).items_center().justify_between()
        .child(div().text_color(c.body).child(name))
        .child(div().font_bold().text_color(c.strong).child(FORMATS[key](value))),
    );
}

function choice(c, label, options, chosen, pick) {
  return h_flex().flex_none().w_full().h(28).pl(12).pr(6).items_center()
    .child(div().flex_none().w(62).child(label))
    .children(options.map((name) => option(c, `ab-${label}-${name}`, name, chosen === name, (_e, cx) => pick(name, cx))));
}

const shownOf = (all, hidden) => {
  const off = all.filter((name) => hidden.includes(name)).length;
  return off ? `${all.length - off} of ${all.length}` : "all";
};

// A type of node or edge, which a click hides or shows.
function typeRow(view, c, key, type, name, count, mark) {
  const hidden = view.display[key].includes(type);
  return control(c, `ab-${key}-${type}`, `${hidden ? "Show" : "Hide"} ${name}`, (_e, cx) => view.toggleHidden(key, type, cx))
    .w_full()
    .h(24)
    .pl(30)
    .pr(12)
    .gap(9)
    .text_color(hidden ? c.off : c.body)
    .hover((style) => style.bg(c.hover))
    .child(mark(hidden))
    .child(div().flex_1().min_w(0).truncate().child(name))
    .child(div().flex_none().child(String(count)));
}

function edgeRow(view, c, type) {
  const strong = type === "SUPERSEDES" || type === "SUCCEEDS";
  const color = type === "SUPERSEDES" ? c.supersedes : type === "SUCCEEDS" ? c.strong : c.label;
  const mark = (hidden) => div().flex_none().w(14).h(strong ? 2 : 1).bg(hidden ? c.border : color);
  return typeRow(view, c, "hiddenEdges", type, type.toLowerCase().replace(/_/g, " "), view.counts.edges.get(type), mark);
}

function savedViews(view, c) {
  const rows = view.views.map((item, i) => {
    const on = matchesView(item, view.display, view.project || "");
    return h_flex()
      .flex_none()
      .w_full()
      .h(24)
      .when(on, (el) => el.bg(c.tint))
      .child(
        control(c, `ab-view-${i}`, item.name, (_e, cx) => view.applyView(item, cx))
          .flex_1().min_w(0).h_full().pl(30).pr(12).text_color(c.strong).hover((style) => style.bg(c.hover))
          .child(div().min_w(0).truncate().child(item.name)),
      )
      .when(item.name === view.viewName, (el) =>
        el.child(
          control(c, "ab-view-delete", `Delete view ${item.name}`, (_e, cx) => view.deleteView(cx))
            .h_full().px(12).hover((style) => style.bg(c.hover)).tooltip(`Delete "${item.name}"`).child("✕"),
        ),
      );
  });
  return [
    h_flex().flex_none().h(28).ml(30).mr(12).mb(2).bg(c.graph)
      .child(Input.new(view.viewInput).flex_1().min_w(0).h_full().px(8).bg(c.graph).text_color(c.strong))
      .child(
        control(c, "ab-view-save", "Save this view", (_e, cx) => view.saveCurrentView(cx))
          .h_full().px(10).hover((style) => style.bg(c.hover)).child("save"),
      ),
    ...rows,
  ];
}

// One section is open at a time, so the menu stays short.
function section(view, c, name, note, rows) {
  const open = view.section === name;
  return v_flex()
    .flex_none()
    .w_full()
    .border_t(1)
    .border_color(c.border)
    .child(
      control(c, `ab-section-${name}`, name, (_e, cx) => view.toggleSection(name, cx))
        .w_full().h(30).px(12).gap(9).hover((style) => style.bg(c.hover))
        .child(chevron(c, open))
        .child(div().flex_1().min_w(0).text_color(c.strong).child(name))
        .child(div().flex_none().child(note)),
    )
    .when(open, (el) => el.child(v_flex().w_full().pb(6).children(rows())));
}

export function viewMenu(view, c) {
  const { display } = view;
  const edges = [...view.counts.edges.keys()].sort();
  const set = (key) => (name, cx) => view.setDisplay({ [key]: name }, cx);
  const tuned = changedKeys(display).filter((key) => RANGES[key]).length;
  const changed = view.changedCount() > 0;
  const action = (id, label, onClick) =>
    control(c, id, label, onClick).h_full().px(12).hover((style) => style.bg(c.hover)).child(label);

  const body = v_flex()
    .w_full()
    .child(
      v_flex().flex_none().w_full().py(6)
        .child(
          choice(c, "show", ["knowledge", "everything"], view.focus === "all" ? "everything" : "knowledge", (name, cx) =>
            view.setFocus(name === "everything" ? "all" : "knowledge", cx),
          ),
        )
        .child(choice(c, "shape", SHAPES, display.shape, set("shape")))
        .child(choice(c, "group", GROUP_MODES, display.groupBy, set("groupBy")))
        .child(choice(c, "colour", COLOR_MODES, display.colorBy, set("colorBy")))
        .child(choice(c, "size", SIZE_MODES, display.sizeBy, set("sizeBy")))
        .child(choice(c, "labels", LABEL_MODES, display.labels, set("labels"))),
    )
    .child(
      section(view, c, "node types", shownOf(NODE_TYPES, display.hiddenNodes), () =>
        NODE_TYPES.map((type) =>
          typeRow(view, c, "hiddenNodes", type, type.toLowerCase(), view.counts.types.get(type) || 0, (hidden) =>
            typeSquare(c.types[type], hidden),
          ),
        ),
      ),
    )
    .child(
      section(view, c, "edges", shownOf(edges, display.hiddenEdges) + (display.hideSuperseded ? ", superseded hidden" : ""), () => [
        ...edges.map((type) => edgeRow(view, c, type)),
        control(c, "ab-hide-superseded", "hide superseded", (_e, cx) =>
          view.setDisplay({ hideSuperseded: !display.hideSuperseded }, cx),
        )
          .w_full().h(24).pl(53).pr(12).justify_between().text_color(c.body).hover((style) => style.bg(c.hover))
          .child("hide superseded")
          .child(div().text_color(display.hideSuperseded ? c.strong : c.label).child(display.hideSuperseded ? "on" : "off")),
      ]),
    )
    .child(
      section(view, c, "fine-tune", tuned ? `${tuned} changed` : "default", () => [
        gauge(view, c, "spacing", "spacing"),
        gauge(view, c, "sizeMin", "min size"),
        gauge(view, c, "sizeMax", "max size"),
        gauge(view, c, "minEdges", "min edges per node"),
        gauge(view, c, "edgeWidth", "edge thickness"),
        gauge(view, c, "edgeOpacity", "edge opacity"),
        gauge(view, c, "labelZoom", "labels from zoom"),
      ]),
    )
    .child(section(view, c, "saved views", view.views.length ? String(view.views.length) : "none", () => savedViews(view, c)))
    .child(
      h_flex().flex_none().w_full().h(30).border_t(1).border_color(c.border)
        .child(action("ab-reload", "refresh", (_e, cx) => view.reload(cx)))
        .when(changed, (el) => el.child(action("ab-reset", "reset", (_e, cx) => view.resetDisplay(cx))))
        .child(div().flex_1())
        .when(view.bare, (el) => el.child(action("ab-popout", "open in a tab", () => view.popOut()))),
    );

  const menu = v_flex().id("ab-view-menu").absolute().top(0).right(0).bg(c.bar).border_b(1).border_color(c.popoverBorder);
  if (view.isNarrow()) menu.left(0);
  else menu.w(340).border_l(1);
  return overlay(menu).child(
    v_flex().id("ab-view-scroll").w_full().max_h(Math.max(0, view.canvas.height - 1)).overflow_y_scroll().child(body),
  );
}
