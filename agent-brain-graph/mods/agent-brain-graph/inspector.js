// The selected memory: its text, the events it came from and what it links to.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { control, overlay } from "./theme.js";

const SHOWN = 3;

const who = (event) => (event.kind === "tool" ? "tool" : event.role === "user" || event.kind === "user" ? "user" : "agent");

// The event a memory was taken from. Older APIs don't send it, but ids carry it.
export function sourceOf(node, provenance) {
  const [, session, seq] = /^[a-z]+\/([^/]+)\/(\d+)\//.exec(node.id) || [];
  return {
    session: provenance?.session || session || null,
    seq: provenance?.seq ?? (seq === undefined ? null : Number(seq)),
  };
}

function linkGroups(view, node) {
  const groups = new Map();
  for (const edge of view.shown.edgesOf.get(node.id) || []) {
    const out = edge.source === node.id;
    const other = view.nodeById.get(out ? edge.target : edge.source);
    if (!other) continue;
    const list = groups.get(edge.type) || groups.set(edge.type, []).get(edge.type);
    list.push({ other, out });
  }
  return [...groups].sort(([a], [b]) => (b === "SUPERSEDES") - (a === "SUPERSEDES") || (a < b ? -1 : 1));
}

function links(view, c, node) {
  return linkGroups(view, node).map(([type, list]) => {
    const name = type.toLowerCase().replace(/_/g, " ");
    const supersedes = type === "SUPERSEDES";
    const open = view.expanded.has(type);
    const rows = (open ? list : list.slice(0, SHOWN)).map(({ other, out }, i) =>
      control(c, `ab-link-${type}-${i}`, other.text, (_e, cx) => view.selectNode(other, cx))
        .w_full().h(23).px(10).gap(8).hover((style) => style.bg(c.hover))
        .child(div().flex_none().size(6).bg(c.types[other.label] || c.none))
        .child(
          div().flex_1().min_w(0).truncate().text_color(c.body)
            .child(`${supersedes ? (out ? "replaces " : "replaced by ") : ""}${other.text}`),
        ),
    );
    return v_flex()
      .flex_none()
      .pt(6)
      .child(
        h_flex().px(10).h(20).gap(8).items_center()
          .child(div().text_color(supersedes ? c.supersedesText : c.strong).child(name))
          .child(div().text_color(c.label).child(String(list.length))),
      )
      .children(rows)
      .when(!open && list.length > SHOWN, (el) =>
        el.child(
          control(c, `ab-more-${type}`, `Show all ${name} links`, (_e, cx) => {
            view.expanded.add(type);
            cx.notify();
          })
            .w_full().h(23).pl(24).text_color(c.label).hover((style) => style.bg(c.hover))
            .child(`${list.length - SHOWN} more`),
        ),
      );
  });
}

function section(c, title, items) {
  return v_flex()
    .flex_none()
    .px(10)
    .py(8)
    .gap(4)
    .border_t(1)
    .border_color(c.border)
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
  const stat = (name, value) =>
    h_flex().flex_1().h_full().px(10).gap(6).items_center()
      .child(div().text_color(c.label).child(name))
      .child(div().font_bold().text_color(c.strong).child(String(value)));

  const header = h_flex()
    .flex_none()
    .h(32)
    .w_full()
    .border_b(1)
    .border_color(c.border)
    .child(h_flex().flex_none().h_full().px(12).items_center().bg(color).font_bold().text_color(c.onSolid).child(label.toLowerCase()))
    .child(div().flex_1().min_w(0).px(10).truncate().text_color(c.label).child(project))
    .when(!!(info.closed ?? node.closed), (el) => el.child(div().flex_none().px(8).text_color(c.supersedesText).child("superseded")))
    .child(
      control(c, "ab-detail-close", "Clear selection", (_e, cx) => {
        view.clearSelection();
        cx.notify();
      })
        .h_full().px(12).border_l(1).border_color(c.border).text_color(c.label)
        .hover((style) => style.bg(c.hover)).child("✕"),
    );

  const citation = v_flex()
    .flex_none()
    .py(8)
    .border_t(1)
    .border_color(c.border)
    .child(div().px(10).pb(4).text_color(c.strong).child("citation"))
    .when(view.detailLoading, (el) => el.child(div().px(10).text_color(c.label).child("…")))
    .when(!!view.detailError, (el) => el.child(div().px(10).text_color(c.label).child(`could not load: ${view.detailError}`)))
    .when(!!view.provenance && events.length === 0, (el) => el.child(div().px(10).text_color(c.label).child("no data")))
    .children(
      events.map((event) =>
        h_flex()
          .flex_none()
          .w_full()
          .px(10)
          .py(2)
          .gap(8)
          .items_start()
          .when(event.seq === seq, (el) => el.bg(`${color}2e`))
          .child(div().flex_none().w(28).text_right().text_color(c.label).child(String(event.seq)))
          .child(div().flex_none().w(34).text_color(c.who[who(event)]).child(who(event)))
          .child(div().flex_1().min_w(0).text_color(c.body).child(String(event.text || "").slice(0, 400))),
      ),
    )
    .when(!!session && seq !== null && events.length > 0, (el) =>
      el.child(
        control(c, "ab-open-session", `Open session at ${seq}`, () => view.openSession(session, seq))
          .pl(50).pt(6).text_color(c.accent).child(`open session at ${seq}`),
      ),
    );

  const body = v_flex()
    .w_full()
    .child(
      div().flex_none().px(10).pt(14).pb(16).text_size(13).line_height("20px").text_color(c.strong)
        .child(info.text || node.text || node.id),
    )
    .child(
      h_flex().flex_none().h(32).w_full().border_t(1).border_color(c.border)
        .child(stat("edges", view.shown.degree.get(node.id) || 0))
        .child(
          stat("events", events.length ? `${events[0].seq}–${events[events.length - 1].seq}` : "…")
            .border_l(1).border_color(c.border),
        ),
    )
    .when(steps.length > 0, (el) => el.child(section(c, "steps", steps.map((step, i) => `${i + 1}. ${step}`))))
    .when(caveats.length > 0, (el) => el.child(section(c, "caveats", caveats.map((caveat) => `• ${caveat}`))))
    .child(citation)
    .child(v_flex().flex_none().pb(10).border_t(1).border_color(c.border).children(links(view, c, node)));

  const panel = v_flex().id("ab-detail").flex_none().bg(c.bar).border_color(c.border);
  // Over the graph, above the footer, so opening it moves no node.
  overlay(panel).absolute().right(0).bottom(27);
  if (stacked) panel.left(0).h(230).border_t(1);
  else panel.top(0).w(340).border_l(1);
  return panel.child(header).child(v_flex().id("ab-detail-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
}
