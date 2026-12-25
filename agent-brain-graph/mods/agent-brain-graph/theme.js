// The redesign's colours and the few controls every part of the view shares.
// A colour follows Herdr's theme where the theme has one, else it is fixed.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings, theme } from "herdr";
import { COLORS, withOpacity } from "./display.js";

export const CLEAR = "#00000000";
// A character's width in an 11px monospace font, near enough to fit names.
export const CHAR = 6.6;

export function colors() {
  const t = theme();
  const of = (name, hex) => t[name] || hex;
  const accent = of("ansi4", "#6c99bb");
  const strong = of("foreground", "#d0d0d0");
  const label = of("muted", "#949494");
  const bar = of("chrome", "#151515");
  const border = of("border", "#343434");
  return {
    bar,
    graph: of("background", "#212121"),
    cell: "#1a1a1a",
    gridDot: "#2b2b2b",
    hover: of("hover", "#2a2a2a"),
    border,
    borderSoft: "#2a2a2a",
    borderHover: "#6a6a6a",
    popoverBorder: "#434343",
    strong,
    label,
    body: "#a8a8a8",
    off: "#767676",
    nodeLabel: "#b4b4b4",
    onSolid: bar,
    accent,
    tint: withOpacity(accent, 0.22),
    supersedes: "#c9504f",
    supersedesText: "#e07372",
    other: "#b8b8b8",
    who: { user: of("ansi3", "#e5b567"), agent: accent, tool: label },
    types: {
      ...COLORS.types,
      Fact: accent,
      Doctrine: of("ansi3", "#e5b567"),
      Session: strong,
      Project: of("ansi6", "#7dd6cf"),
    },
    palette: COLORS.palette,
    age: COLORS.age,
    none: COLORS.none,
  };
}

export function font() {
  return settings()?.font_family || "JetBrains Mono";
}

/** A square control with a tooltip, keyboard focus and a 1px focus outline. */
export function control(c, id, label, onClick) {
  return h_flex()
    .id(id)
    .relative()
    .flex_none()
    .items_center()
    .border_1()
    .border_color(CLEAR)
    .cursor_pointer()
    .tab_stop(true)
    .focus((style) => style.border_color(c.strong))
    .accessibility_label(label)
    .on_click(onClick);
}

/** "On" is a tint with a bright bottom edge. */
export function lit(c, el) {
  return el
    .text_color(c.strong)
    .bg(c.tint)
    .child(div().absolute().left(0).right(0).bottom(0).h(2).bg(c.accent));
}

/** Keeps presses and scrolling on a floating panel from the graph under it. */
export function overlay(el) {
  const keep = (_event, cx) => cx.stop_propagation();
  return el.on_mouse_down("left", keep).on_scroll_wheel(keep).on_pinch(keep);
}

export function option(c, id, label, on, onClick) {
  const el = control(c, id, label, onClick);
  if (on) lit(c, el);
  else el.text_color(c.label).hover((style) => style.bg(c.hover));
  return el.child(label);
}
