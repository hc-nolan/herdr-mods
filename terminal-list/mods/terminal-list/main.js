// Modified from Herdr's sheet-side mod (Apache-2.0). See NOTICE.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, layout, openOverlay, run, theme } from "herdr";
import { TerminalList, groupedBySpace } from "./list.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, toggleSidebar } from "./sidebar.js";

export default class Terminals extends View {
  init(_props, cx) {
    this.list = new TerminalList(cx, !checking());
  }

  title(t, count) {
    const needs = groupedBySpace() ? agents().filter(a => a.status === "blocked").length : 0;
    return h_flex().gap(6).items_center().child("Terminals")
      .when(count > 0, el => el.child(div().text_color(t.dim).opacity(0.8).child(String(count))))
      .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  render() {
    const t = theme();
    const node = findNode(layout(), SIDEBAR.id);
    const narrow = !expanded(node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH);
    const rows = this.list.rows(t, narrow);
    const grouped = groupedBySpace();
    const sort = h_flex().id("terminal-list-sort").size(26).flex_none().items_center().justify_center().rounded(7)
      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .tooltip(`Sort: ${grouped ? "Grouped by space" : "Priority"}`)
      .on_click(() => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
      .child(this.list.icon(grouped ? "layers" : "clock", 15));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!narrow, el => el.child(h_flex().h(30).flex_none().mx(8).mt(6).px(8).items_center().justify_between()
        .text_size(11.5).font_medium().text_color(t.dim).child(this.title(t, this.list.count)).child(sort)))
      .child(v_flex().id("terminal-list").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(rows))
      .when(narrow, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("terminal-list-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }
}
