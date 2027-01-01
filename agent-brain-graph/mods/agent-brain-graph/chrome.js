// The top bar, project menu and footer.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { NODE_TYPES } from "./display.js";
import { control, lit, overlay } from "./theme.js";

export const FOOTER = 28;

export const chevron = (c, open = true) =>
  svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none().text_color(c.label);

export function topBar(view, c) {
  const meta = [
    view.apiBase,
    view.root && `root ${view.root}`,
    view.embedder && `embedder ${view.embedder}`,
    view.llm && `llm ${view.llm}`,
  ].filter(Boolean).join(" · ");
  const changed = view.changedCount();
  const open = view.viewMenuOpen;

  const viewButton = control(c, "ab-view-btn", "View options", (_e, cx) => view.toggleViewMenu(cx))
    .h_full()
    .px(12)
    .gap(7);
  if (open) lit(c, viewButton);
  else viewButton.text_color(changed ? c.strong : c.body).hover((style) => style.bg(c.hover));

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
    .child(
      control(c, "ab-project-btn", "Filter by workspace project", (_e, cx) => view.toggleProjectMenu(cx))
        .flex_shrink(1)
        .min_w(0)
        .h_full()
        .px(12)
        .gap(7)
        .text_color(c.strong)
        .hover((style) => style.bg(c.hover))
        .when(view.projectMenuOpen, (el) => el.bg(c.hover))
        .child(div().min_w(0).truncate().child(view.projectLabel()))
        .child(chevron(c)),
    )
    .child(div().flex_1().min_w(0))
    .child(
      viewButton
        .when(changed > 0, (el) => el.tooltip(`${changed} changed from the defaults`))
        .child("view")
        .when(changed > 0, (el) => el.child(div().font_bold().child(String(changed))))
        .child(chevron(c)),
    );
}

export function projectMenu(view, c) {
  const rows = view.filteredProjects().map((project, i) => {
    const on = project.id === view.project;
    const count = project.id ? view.projectCounts.get(project.id) || 0 : view.allCount;
    return control(c, `ab-project-opt-${i}`, project.name, (_e, cx) => view.chooseProject(project.id, cx))
      .h(24)
      .w_full()
      .px(12)
      .gap(8)
      .text_color(on ? c.strong : c.body)
      .when(on, (el) => el.bg(c.tint))
      .hover((style) => style.bg(c.hover))
      .tooltip(project.root || project.name)
      .child(div().flex_1().min_w(0).truncate().child(project.name))
      .child(div().flex_none().text_color(c.label).child(String(count)));
  });
  const room = Math.min(460, view.canvas.height);
  const menu = v_flex()
    .id("ab-project-menu")
    .absolute()
    .top(0)
    .left(0)
    .bg(c.bar)
    .border_b(1)
    .border_color(c.popoverBorder)
    .child(
      Input.new(view.projectInput).flex_none().h(28).w_full().px(12).bg(c.bar).border_b(1).border_color(c.border)
        .text_color(c.strong),
    )
    .child(
      v_flex().id("ab-project-list").w_full().max_h(Math.max(0, room - 29)).overflow_y_scroll()
        .children(rows.length ? rows : [div().px(12).py(6).text_color(c.label).child("no matching projects")]),
    );
  if (view.isNarrow()) menu.right(0);
  else menu.left(96).w(260).border_l(1).border_r(1);
  return overlay(menu);
}

/** A type's square: hollow while the type is hidden. */
export const typeSquare = (color, hidden) =>
  div().flex_none().size(6).border_1().border_color(color).when(!hidden, (el) => el.bg(color));

export function footer(view, c) {
  const narrow = view.isNarrow();
  const isHidden = (type) => view.display.hiddenNodes.includes(type);

  // Named in a tab. In the sidebar only the squares fit, and open their list.
  const legend = narrow
    ? control(c, "ab-types", "Node types", (_e, cx) => view.toggleTypes(cx))
        .h_full().px(12).gap(4).hover((style) => style.bg(c.hover)).tooltip("Node types")
        .children(NODE_TYPES.map((type) => typeSquare(c.types[type], isHidden(type))))
    : h_flex().id("ab-types").flex_none().h_full().pl(4).children(
        NODE_TYPES.map((type) => {
          const name = type.toLowerCase();
          const hidden = isHidden(type);
          const label = `${hidden ? "Show" : "Hide"} ${name} (${view.counts.types.get(type) || 0})`;
          return control(c, `ab-type-${name}`, label, (_e, cx) => view.toggleHidden("hiddenNodes", type, cx))
            .h_full().px(7).gap(6).text_color(hidden ? c.off : c.body).hover((style) => style.bg(c.hover)).tooltip(label)
            .child(typeSquare(c.types[type], hidden))
            .child(name);
        }),
      );

  return h_flex()
    .id("ab-footer")
    .flex_none()
    .h(FOOTER)
    .w_full()
    .overflow_hidden()
    .items_center()
    .whitespace_nowrap()
    .bg(c.graph)
    .border_t(1)
    .border_color(c.border)
    .child(legend)
    .child(
      h_flex().flex_1().min_w(0).px(12).when(!narrow, (el) => el.justify_end())
        .child(div().min_w(0).truncate().text_color(c.strong).child(view.footerText())),
    )
    .when(view.moved(), (el) =>
      el.child(
        control(c, "ab-fit", "Fit everything in view", (_e, cx) => view.fit(cx))
          .h_full().px(12).gap(7).text_color(c.body).hover((style) => style.bg(c.hover))
          .tooltip("Everything in view, at 100%")
          .child("fit")
          .child(div().font_bold().text_color(c.strong).child(`${Math.round(view.view.k * 100)}%`)),
      ),
    );
}

/** A button in the middle of the graph: retry and reload. */
export function button(c, id, label, onClick) {
  return lit(c, control(c, id, label, onClick)).h(26).px(14).child(label);
}
