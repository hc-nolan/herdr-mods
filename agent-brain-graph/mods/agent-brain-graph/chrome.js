// The top bar, type strip, project menu and footer.

import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { NODE_TYPES, shareOf, withOpacity } from "./display.js";
import { control, lit, option, overlay } from "./theme.js";

export function topBar(view, c) {
  const count = (name, value) =>
    h_flex().gap(6).child(div().text_color(c.label).child(name)).child(div().font_bold().text_color(c.strong).child(String(value)));
  const cell = (el) => el.h_full().px(12).border_l(1).border_color(c.border);
  const meta = [
    view.apiBase,
    view.root && `root ${view.root}`,
    view.embedder && `embedder ${view.embedder}`,
    view.llm && `llm ${view.llm}`,
  ].filter(Boolean).join(" · ");

  const project = h_flex()
    .id("ab-project-btn")
    .h_full()
    .px(12)
    .gap(6)
    .items_center()
    .border_r(1)
    .border_color(c.border)
    .cursor_pointer()
    .tab_stop(true)
    .hover((style) => style.bg(c.hover))
    .when(view.projectMenuOpen, (el) => el.bg(c.hover))
    .accessibility_label("Filter by workspace project")
    .on_click((_e, cx) => view.toggleProjectMenu(cx))
    .child(div().text_color(c.label).child("project"))
    .child(div().max_w(220).truncate().font_bold().text_color(c.strong).child(view.projectLabel()))
    .child(div().text_color(c.label).child("▾"));

  return h_flex()
    .id("ab-header")
    .flex_none()
    .h(32)
    .w_full()
    .overflow_hidden()
    .bg(c.bar)
    .border_b(1)
    .border_color(c.border)
    .child(
      h_flex().id("ab-name").h_full().px(12).items_center().flex_none().bg(c.strong)
        .font_bold().text_color(c.onSolid).tooltip(meta).child("agent-brain"),
    )
    .child(project)
    .child(
      option(c, "ab-display-btn", "display", view.display.open, (_e, cx) =>
        view.setDisplay({ open: !view.display.open }, cx),
      ).h_full().px(12).tooltip("Show or hide the side panel"),
    )
    .child(div().flex_1().min_w(0))
    .when(!view.isNarrow(), (el) =>
      el.child(
        h_flex().flex_none().gap(14).px(12)
          .child(count("worked out", view.counts.derived))
          .child(count("nodes", view.nodes.length))
          .child(count("edges", view.edges.length)),
      ),
    )
    .child(
      cell(option(c, "ab-focus-knowledge", "knowledge", view.focus === "knowledge", (_e, cx) => view.setFocus("knowledge", cx)))
        .tooltip("Facts, procedures and doctrines, with the sessions, episodes and entities they link to"),
    )
    .child(
      cell(option(c, "ab-focus-all", "everything", view.focus === "all", (_e, cx) => view.setFocus("all", cx)))
        .tooltip("Also sessions, episodes and entities that no knowledge links to"),
    )
    .child(cell(option(c, "ab-fit", "fit", false, (_e, cx) => view.fit(cx))).tooltip("Everything in view, at 100%"))
    .child(
      cell(control(c, "ab-reload", "Reload graph", (_e, cx) => view.reload(cx)))
        .w(34).px(0).justify_center().text_color(c.label).hover((style) => style.bg(c.hover))
        .tooltip("Reload graph").child("↻"),
    )
    .when(view.bare, (el) =>
      el.child(
        cell(control(c, "ab-popout", "Open in a full tab", () => view.popOut()))
          .text_color(c.label).hover((style) => style.bg(c.hover)).tooltip("Open in a full tab").child("↗"),
      ),
    );
}

export function typeStrip(view, c) {
  const counts = new Map(NODE_TYPES.map((type) => [type, view.counts.types.get(type) || 0]));
  const total = view.nodes.length;
  const narrow = view.isNarrow();
  return h_flex()
    .id("ab-types")
    .flex_none()
    .h(32)
    .w_full()
    .bg(c.bar)
    .border_b(1)
    .border_color(c.border)
    .children(
      NODE_TYPES.map((type, i) => {
        const hidden = view.display.hiddenNodes.includes(type);
        const color = c.types[type];
        const name = type.toLowerCase();
        const share = total ? (counts.get(type) / total) * 100 : 0;
        const toggle = (_e, cx) => view.toggleHidden("hiddenNodes", type, cx);
        return control(c, `ab-type-${name}`, `${hidden ? "Show" : "Hide"} ${name}`, toggle)
          .flex_1()
          .min_w(0)
          .h_full()
          .overflow_hidden()
          .when(i > 0, (el) => el.border_l(1).border_color(c.border))
          .when(!hidden && share > 0, (el) =>
            el.child(
              div().absolute().left(0).top(0).bottom(0).w(`${share.toFixed(2)}%`).bg(withOpacity(color, 0.25))
                .child(div().absolute().left(0).bottom(0).w_full().h(2).bg(color)),
            ),
          )
          .child(
            h_flex().relative().w_full().h_full().px(10).gap(6).items_center().whitespace_nowrap()
              .child(div().flex_none().size(6).when(!hidden, (el) => el.bg(color)).when(hidden, (el) => el.border_1().border_color(color)))
              .child(div().text_color(c.label).child(name))
              .child(div().font_bold().text_color(hidden ? c.label : c.strong).child(String(counts.get(type))))
              .child(div().flex_1())
              .when(!narrow, (el) => el.child(div().text_color(c.label).child(shareOf(counts.get(type), total)))),
          );
      }),
    );
}

export function projectMenu(view, c) {
  const rows = view.filteredProjects().map((project, i) => {
    const on = project.id === view.project;
    const count = project.id ? view.projectCounts.get(project.id) || 0 : view.allCount;
    return control(c, `ab-project-opt-${i}`, project.name, (_e, cx) => view.chooseProject(project.id, cx))
      .h(24)
      .w_full()
      .px(10)
      .gap(8)
      .text_color(on ? c.strong : c.body)
      .when(on, (el) => el.bg(c.hover))
      .hover((style) => style.bg(c.hover))
      .tooltip(project.root || project.name)
      .child(div().flex_1().min_w(0).truncate().child(project.name))
      .child(div().flex_none().text_color(c.label).child(String(count)));
  });
  const menu = v_flex()
    .id("ab-project-menu")
    .absolute()
    .top(32)
    .left(96)
    .w(260)
    .max_h(460)
    .bg(c.bar)
    .border_1()
    .border_color(c.popoverBorder)
    .child(
      Input.new(view.projectInput).flex_none().h(28).w_full().px(10).bg(c.bar).border_b(1).border_color(c.border)
        .text_color(c.strong),
    )
    .child(
      v_flex().id("ab-project-list").flex_1().min_h(0).max_h(430).overflow_y_scrollbar()
        .children(rows.length ? rows : [div().px(10).py(6).text_color(c.label).child("no matching projects")]),
    );
  return overlay(menu);
}

export function footer(view, c) {
  const k = `${Math.round(view.view.k * 100)}%`;
  return h_flex()
    .id("ab-footer")
    .flex_none()
    .h(27)
    .w_full()
    .px(10)
    .gap(12)
    .items_center()
    .bg(c.graph)
    .border_t(1)
    .border_color(c.border)
    .child(div().flex_1().min_w(0).truncate().text_color(c.strong).child(view.footerText()))
    .when(!view.isNarrow(), (el) => el.child(div().flex_none().text_color(c.label).child("drag to pan · scroll to zoom")))
    .child(div().flex_none().font_bold().text_color(c.strong).child(k));
}

/** A button in the middle of the graph: retry and reload. */
export function button(c, id, label, onClick) {
  return lit(c, control(c, id, label, onClick)).h(26).px(14).child(label);
}
