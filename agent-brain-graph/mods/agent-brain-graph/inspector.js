// The selected memory: its text, the events it came from and what it links to.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { withOpacity } from "./display.js";
import { control, overlay } from "./theme.js";

/** Its width in a tab. In the sidebar it is a sheet along the bottom. */
export const INSPECTOR = 340;
// Links shown of each type at first, then how many more a click adds.
const FEW = 4;
const MORE = 100;

const who = (event) => (event.kind === "tool" ? "tool" : event.role === "user" || event.kind === "user" ? "user" : "agent");

// The event a memory was taken from. Older APIs don't send it, but ids carry it.
export function sourceOf(node, provenance) {
  const [, session, seq] = /^[a-z]+\/([^/]+)\/(\d+)\//.exec(node.id) || [];
  return {
    session: provenance?.session || session || null,
    seq: provenance?.seq ?? (seq === undefined ? null : Number(seq)),
  };
}

// Every link once, superseded memories first. Two links that read the same are
// one row.
function linkRows(view, node) {
  const rows = new Map();
  for (const edge of view.shown.edgesOf.get(node.id) || []) {
    const out = edge.source === node.id;
    const other = view.nodeById.get(out ? edge.target : edge.source);
    if (!other) continue;
    const { type } = edge;
    const kind = type === "SUPERSEDES" ? (out ? "replaces" : "replaced by") : type.toLowerCase().replace(/_/g, " ");
    const key = `${kind}\u0001${other.text}`;
    if (!rows.has(key)) rows.set(key, { other, type, kind });
  }
  const order = (row) => (row.type === "SUPERSEDES" ? "" : row.kind);
  return [...rows.values()].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
}

function links(view, c, node) {
  const all = linkRows(view, node);
  const seen = new Map();
  const few = all.filter(({ type }) => {
    seen.set(type, (seen.get(type) || 0) + 1);
    return seen.get(type) <= FEW;
  });
  const shown = view.linksShown ? all.slice(0, view.linksShown) : few;
  const rows = shown.map(({ other, type, kind }, i) =>
    control(c, `ab-link-${i}`, `${kind} ${other.text}`, (_e, cx) => view.selectNode(other, cx))
      .w_full().h(24).px(12).gap(9).hover((style) => style.bg(c.hover))
      .child(div().flex_none().size(6).bg(c.types[other.label] || c.none))
      .child(div().flex_1().min_w(0).truncate().text_color(c.body).child(other.text.replace(/\s+/g, " ")))
      .child(div().flex_none().text_color(type === "SUPERSEDES" ? c.supersedesText : c.label).child(kind)),
  );
  if (shown.length < all.length) {
    rows.push(
      control(c, "ab-more-links", "Show more links", (_e, cx) => {
        view.linksShown = shown.length + MORE;
        cx.notify();
      })
        .w_full().h(24).pl(27).hover((style) => style.bg(c.hover)).child(`${all.length - shown.length} more`),
    );
  }
  return rows;
}

function section(c, title, items) {
  return v_flex()
    .flex_none()
    .px(12)
    .pb(10)
    .gap(4)
    .child(div().text_color(c.strong).child(title))
    .children(items.map((text) => div().text_color(c.body).child(text)));
}

export function renderInspector(view, c, stacked) {
  const node = view.selectedNode;
  const info = view.provenance || node;
  const label = info.label || node.label;
  const color = c.types[label] || c.none;
  const events = Array.isArray(view.provenance?.events) ? view.provenance.events : [];
  const steps = Array.isArray(view.provenance?.steps) ? view.provenance.steps : [];
  const caveats = Array.isArray(view.provenance?.caveats) ? view.provenance.caveats : [];
  const { session, seq } = sourceOf(node, view.provenance);
  const project = view.projectName(view.stats.info.get(node.id)?.home);
  const header = h_flex()
    .flex_none()
    .h(32)
    .w_full()
    .border_b(1)
    .border_color(c.border)
    .child(h_flex().flex_none().h_full().px(12).items_center().bg(color).font_bold().text_color(c.onSolid).child(label.toLowerCase()))
    .child(div().flex_1().min_w(0).px(12).truncate().text_color(c.label).child(project))
    .when(!!(info.closed ?? node.closed), (el) => el.child(div().flex_none().text_color(c.supersedesText).child("superseded")))
    .child(
      control(c, "ab-detail-close", "Close", (_e, cx) => {
        view.clearSelection();
        cx.notify();
      })
        .h_full().px(12).text_color(c.label)
        .hover((style) => style.bg(c.hover)).child("✕"),
    );

  const quiet = (text) => div().px(12).py(3).child(text);
  const citation = v_flex()
    .flex_none()
    .pb(8)
    .when(view.detailLoading, (el) => el.child(quiet("…")))
    .when(!!view.detailError, (el) => el.child(quiet(`could not load: ${view.detailError}`)))
    .when(!!view.provenance && events.length === 0, (el) => el.child(quiet("no source events")))
    .children(
      events.map((event) => {
        const source = event.seq === seq;
        return h_flex()
          .flex_none()
          .w_full()
          .px(12)
          .py(3)
          .gap(10)
          .items_start()
          .when(source, (el) => el.bg(withOpacity(color, 0.18)))
          .child(div().flex_none().w(34).text_color(c.who[who(event)]).child(who(event)))
          .child(div().flex_1().min_w(0).text_color(source ? c.strong : c.body).child(String(event.text || "").slice(0, 400)));
      }),
    )
    .when(!!session && seq !== null && events.length > 0, (el) =>
      el.child(
        control(c, "ab-open-session", `Open session at ${seq}`, () => view.openSession(session, seq))
          .h(28).pl(55).text_color(c.accent).hover((style) => style.bg(c.hover)).child(`open session at ${seq}`),
      ),
    );

  const body = v_flex()
    .w_full()
    .child(
      div().flex_none().px(12).pt(14).pb(12).text_size(13).line_height("20px").text_color(c.strong)
        .child(info.text || node.text || node.id),
    )
    .when(steps.length > 0, (el) => el.child(section(c, "steps", steps.map((step, i) => `${i + 1}. ${step}`))))
    .when(caveats.length > 0, (el) => el.child(section(c, "caveats", caveats.map((caveat) => `• ${caveat}`))))
    .child(citation)
    .child(v_flex().flex_none().pt(6).pb(10).border_t(1).border_color(c.border).children(links(view, c, node)));

  // Over the graph, so opening it moves no node.
  const panel = overlay(v_flex().id("ab-detail").absolute().right(0).bottom(0).bg(c.bar).border_color(c.border));
  const scroll = v_flex().id("ab-detail-scroll").w_full().overflow_y_scroll().child(body);
  if (stacked) {
    // As tall as its text, up to half of the graph.
    panel.left(0).border_t(1).on_size_change((size, cx) => view.setSheet(size.height, cx));
    scroll.max_h(Math.max(0, view.canvas.height / 2 - 33));
  } else {
    panel.top(0).w(INSPECTOR).border_l(1);
    scroll.flex_1().min_h(0);
  }
  return panel.child(header).child(scroll);
}
