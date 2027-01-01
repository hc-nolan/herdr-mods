// The redesign's colours and the few controls every part of the view shares.
// A colour follows Herdr's theme where the theme has one, else it is fixed.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings, theme } from "herdr";
import { COLORS, withOpacity } from "./display.js";

export const CLEAR = "#00000000";
// A character's width in an 11px monospace font, near enough to fit names.
export const CHAR = 6.6;

/** `amount` of `hex` over `under`, solid so it can still be faded later. */
function mix(hex, under, amount) {
  const rgb = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const below = rgb(under);
  return "#" + rgb(hex)
    .map((part, i) => Math.round(part * amount + below[i] * (1 - amount)).toString(16).padStart(2, "0"))
    .join("");
}

export function colors() {
  const t = theme();
  const of = (name, hex) => t[name] || hex;
  const accent = of("ansi4", "#6c99bb");
  const strong = of("foreground", "#d0d0d0");
  const label = of("muted", "#949494");
  const bar = of("chrome", "#151515");
  const border = of("border", "#343434");
  const dim = of("dim", "#767676");
  const cell = of("surface", "#1a1a1a");
  // Text between `strong` and `label`, on a light theme or a dark one.
  const body = mix(strong, cell, 0.8);
  return {
    bar,
    graph: of("background", "#212121"),
    cell,
    gridDot: border,
    hover: of("hover", "#2a2a2a"),
    border,
    borderSoft: border,
    borderHover: dim,
    popoverBorder: border,
    strong,
    label,
    body,
    off: dim,
    nodeLabel: body,
    onSolid: bar,
    accent,
    tint: withOpacity(accent, 0.22),
    supersedes: "#c9504f",
    supersedesText: "#e07372",
    other: body,
    who: { user: of("ansi3", "#e5b567"), agent: accent, tool: label },
    types: {
      ...COLORS.types,
      Fact: accent,
      Doctrine: of("ansi3", "#e5b567"),
      Session: strong,
      Project: of("ansi6", "#7dd6cf"),
    },
    palette: COLORS.palette.map((hex) => (hex === COLORS.types.Session ? strong : hex)),
    // Oldest faintest, so the newest stands out against a light or dark cell.
    age: [...[0.35, 0.55, 0.75].map((amount) => mix(accent, cell, amount)), accent, strong],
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

/** One of a row of choices: the chosen one is a tinted block. */
export function option(c, id, label, on, onClick) {
  return control(c, id, label, onClick)
    .h(22)
    .px(7)
    .text_color(on ? c.strong : c.label)
    .when(on, (el) => el.bg(c.tint))
    .when(!on, (el) => el.hover((style) => style.bg(c.hover)))
    .child(label);
}
