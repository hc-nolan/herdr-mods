// Pull requests from OneDev, GitHub and Forgejo for Herdr.
//
// A forge shows up when it is set up: OneDev from the `tod` CLI's config, GitHub from
// a signed-in `gh`, Forgejo from a login the `tea` CLI saved. Lists pulls in your own
// repositories, and any that involve you or want your review.
//
// Props: { sources: ["github"] } to show only some forges; api, web and configPath to
// point OneDev elsewhere; forgejo: { login, configPath } to pick a tea login.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, checking, exec, home, readTextFile, window, props, settings } from "herdr";
import { onedev } from "./onedev.js";
import { github } from "./github.js";
import { forgejo } from "./forgejo.js";

const LIMIT = 100;

const STATUSES = [
  ["open", "Open"],
  ["merged", "Merged"],
  ["discarded", "Closed"],
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function alpha(hex, suffix = "22") {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex + suffix : hex;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function dateText(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ago(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const ms = Date.now() - d.getTime();
  if (!Number.isFinite(ms)) return "";
  if (ms < 60000) return "just now";
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ago`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h ago`;
  if (ms < 30 * 86400000) return `${Math.floor(ms / 86400000)}d ago`;
  const year = d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
}

function statusLabel(status) {
  if (status === "OPEN") return "Open";
  if (status === "MERGED") return "Merged";
  if (status === "DISCARDED") return "Closed";
  return String(status || "").toLowerCase();
}

function statusColor(status, t) {
  if (status === "OPEN") return t.accent;
  if (status === "MERGED") return t.done;
  if (status === "DISCARDED") return t.blocked;
  return t.muted;
}

function activityDate(pr) {
  return pr.lastActivity?.date || pr.closeDate || pr.submitDate;
}

export default class Pulls extends View {
  init(_props, cx) {
    const p = props() || {};
    this.bare = !!p.bare;
    this.width = null;

    this.status = STATUSES.some(([v]) => v === p.status) ? p.status : "open";
    this.search = "";
    this.projectFilter = p.project ? String(p.project) : null;
    this.openPanel = null;

    const io = { exec, readTextFile, home, fetch: (url, init) => fetch(url, init) };
    const all = [onedev(io, p), github(io, p.github), forgejo(io, p.forgejo)];
    const wanted = all.filter((x) => !Array.isArray(p.sources) || p.sources.includes(x.id));
    this.providers = wanted.length ? wanted : all;
    this.sources = [];
    this.detected = false;
    this.sourceFilter = null;
    // Each source loads and fails on its own, so one being down never hides the others.
    this.loads = {};
    this.seqs = {};
    this.started = {};
    this.allPulls = [];
    this.pulls = [];
    this.updatedAt = null;
    this.searchInput = InputState.new({ placeholder: "Search pulls, branches, projects" });
    this.searchInput.on("change", (_e, cx) => {
      this.search = this.searchInput.value();
      this.applyFilter();
      cx.notify();
    });
    this.searchInput.on("submit", (_e, cx) => {
      this.search = this.searchInput.value();
      this.applyFilter();
      cx.notify();
    });

    if (checking()) return;

    let ticks = 0;
    cx.timer.every(15000, (cx) => {
      if (window()?.visible === false) return;
      ticks += 1;
      // A forge signed into since the panel opened shows up within a minute.
      if ((ticks * 15000) % 60000 === 0) cx.spawn((cx) => this.detect(cx));
      for (const source of this.sources) {
        if ((ticks * 15000) % this.provider(source).interval !== 0) continue;
        // A slow forge is waited for; one silent for two minutes is asked again.
        if (Date.now() - (this.started[source] ?? 0) > 120000) this.refresh(source, cx);
      }
    });
    cx.spawn((cx) => this.detect(cx));
  }

  resetLoads() {
    for (const source of this.sources) {
      this.seqs[source] = (this.seqs[source] ?? 0) + 1;
      this.loads[source] = { pulls: [], loading: true, error: null, capped: false };
    }
  }

  /** Which forges are set up. One that appears is loaded; one that goes away is dropped. */
  async detect(cx) {
    const up = await Promise.all(this.providers.map((p) => p.available().catch(() => false)));
    const sources = this.providers.filter((_, i) => up[i]).map((p) => p.id);
    const added = sources.filter((s) => !this.sources.includes(s));
    const changed = added.length > 0 || sources.length !== this.sources.length;
    if (!changed && this.detected) return;
    for (const s of added) {
      this.seqs[s] = (this.seqs[s] ?? 0) + 1;
      this.loads[s] = { pulls: [], loading: true, error: null, capped: false };
    }
    this.sources = sources;
    if (!sources.includes(this.sourceFilter) || sources.length < 2) this.sourceFilter = null;
    this.detected = true;
    this.collect();
    cx.notify();
    for (const s of added) this.refresh(s, cx);
  }

  provider(source) {
    return this.providers.find((p) => p.id === source);
  }

  async reload(source, cx) {
    const seq = ++this.seqs[source];
    this.started[source] = Date.now();
    let next;
    try {
      const { pulls, capped, error } = await this.provider(source).list(this.status, LIMIT);
      next = { pulls, capped, error, loading: false };
    } catch (e) {
      next = { ...this.loads[source], error: String(e?.message || e), loading: false };
    }
    if (seq !== this.seqs[source]) return;
    this.started[source] = 0;
    this.loads[source] = next;
    if (!next.error) this.updatedAt = new Date();
    this.collect();
    cx.notify();
  }

  /** One list out of every source, latest activity first. */
  collect() {
    const time = (pr) => new Date(activityDate(pr) ?? 0).getTime() || 0;
    this.allPulls = this.sources.flatMap((s) => this.loads[s].pulls).sort((a, b) => time(b) - time(a));
    const settled = this.sources.every((s) => !this.loads[s].loading && !this.loads[s].error);
    if (settled && this.projectFilter && !this.allPulls.some((pr) => pr.path === this.projectFilter)) {
      this.projectFilter = null;
    }
    this.applyFilter();
  }

  refresh(source, cx) {
    if (!this.sources.includes(source)) return;
    cx.spawn((cx) => this.reload(source, cx));
  }

  refreshAll(cx) {
    for (const source of this.sources) this.refresh(source, cx);
    cx.spawn((cx) => this.detect(cx));
  }

  sourceLabel(source) {
    return this.provider(source)?.label ?? source;
  }

  applyFilter() {
    const terms = this.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const project = this.projectFilter;
    this.pulls = this.allPulls.filter((pr) => {
      const { path } = pr;
      if (this.sourceFilter && pr.source !== this.sourceFilter) return false;
      if (project && path !== project) return false;
      if (!terms.length) return true;
      const haystack = [
        path,
        `#${pr.number}`,
        String(pr.number),
        pr.title,
        pr.sourceBranch,
        pr.targetBranch,
        pr.sourcePath,
        pr.author,
        statusLabel(pr.status),
        this.sourceLabel(pr.source),
      ]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }

  setStatus(value, cx) {
    if (this.status === value) return;
    this.status = value;
    this.projectFilter = null;
    this.openPanel = null;
    this.allPulls = [];
    this.pulls = [];
    this.resetLoads();
    cx.notify();
    cx.spawn(async (cx) => {
      await Promise.all(this.sources.map((source) => this.reload(source, cx)));
    });
  }

  setSource(value, cx) {
    this.sourceFilter = value;
    this.projectFilter = null;
    this.openPanel = null;
    this.applyFilter();
    cx.notify();
  }

  projectOptions() {
    const counts = new Map();
    for (const pr of this.allPulls) {
      if (this.sourceFilter && pr.source !== this.sourceFilter) continue;
      const { path } = pr;
      counts.set(path, (counts.get(path) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  branchText(pr) {
    const sourceProject = pr.sourcePath !== pr.path ? `${pr.sourcePath}:` : "";
    return `${sourceProject}${pr.sourceBranch || "?"} → ${pr.targetBranch || "?"}`;
  }

  activityText(pr) {
    const date = activityDate(pr);
    const what = pr.lastActivity?.description;
    const when = ago(date);
    return what && when ? `${what} · ${when}` : when || what || "";
  }

  activityFull(pr) {
    const date = activityDate(pr);
    return dateText(date);
  }

  openPr(pr, cx) {
    cx.open_url(pr.url);
  }

  openSource(source, cx) {
    cx.open_url(this.provider(source).home());
  }

  isCompact() {
    const zoom = Number(settings()?.zoom) || 1;
    if (this.width == null) return false;
    return this.width / zoom < 1100;
  }

  chip(t, text, color) {
    return div()
      .px(7)
      .py(2)
      .rounded(5)
      .text_size(11)
      .text_color(color || t.muted)
      .bg(color ? alpha(color, "22") : t.raised)
      .border_1()
      .border_color(color || t.border)
      .child(text);
  }

  sourceIcon(t, pr) {
    return svg(`mods/pulls/${pr.source}.svg`).size(12).flex_none().text_color(t.dim);
  }

  statusChip(t, pr) {
    return this.chip(t, statusLabel(pr.status), statusColor(pr.status, t));
  }

  inputView(t) {
    return Input.new(this.searchInput)
      .h(32)
      .px(10)
      .rounded(7)
      .border_1()
      .border_color(t.input)
      .bg(t.background)
      .text_size(12.5)
      .text_color(t.foreground);
  }

  actionButton(t, id, label, tooltip, onClick) {
    return div()
      .id(id)
      .px(9)
      .py(6)
      .rounded(7)
      .border_1()
      .border_color(t.border)
      .text_color(t.muted)
      .text_size(12)
      .cursor_pointer()
      .hover((s) => s.bg(t.raised).text_color(t.foreground))
      .tooltip(tooltip || label)
      .on_click(onClick)
      .child(label);
  }

  renderHeader(t, cx) {
    const compact = this.isCompact();
    const refresh = this.actionButton(t, "od-refresh", "↻", "Refresh pull requests", (_e, cx) => {
      this.refreshAll(cx);
    });
    const openAll = h_flex()
      .gap(6)
      .flex_none()
      .children(
        this.sources.map((source) =>
          this.actionButton(
            t,
            `od-open-all-${source}`,
            `${this.sourceLabel(source)} ↗`,
            `Open ${this.sourceLabel(source)}`,
            (_e, cx) => this.openSource(source, cx),
          ),
        ),
      );
    if (compact) {
      return v_flex()
        .gap(8)
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().text_size(18).font_semibold().child("Pulls"))
            .child(div().flex_1())
            .child(openAll)
            .child(refresh),
        )
        .child(div().w_full().child(this.inputView(t)));
    }
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().text_size(20).font_semibold().child("Pull requests"))
      .child(div().flex_1().min_w(120).max_w(380).child(this.inputView(t)))
      .child(div().flex_1())
      .child(openAll)
      .child(refresh);
  }

  toolbarButton(t, id, label, active, onClick) {
    return div()
      .id(id)
      .px(9)
      .py(5)
      .rounded(6)
      .border_1()
      .border_color(active ? t.accent : t.border)
      .bg(active ? t.raised : t.surface)
      .text_color(active ? t.foreground : t.muted)
      .text_size(12)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(onClick)
      .child(label);
  }

  optionButton(t, id, label, active, color, onClick) {
    const c = color || t.accent;
    return h_flex()
      .id(id)
      .gap(5)
      .items_center()
      .px(9)
      .py(4)
      .rounded(6)
      .border_1()
      .border_color(active ? c : t.border)
      .bg(active ? alpha(c, "22") : t.background)
      .text_color(active ? (color || c) : t.muted)
      .text_size(12)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(onClick)
      .when(active, (el) => el.child("✓"))
      .child(label);
  }

  renderToolbar(t, cx) {
    const projectLabel = this.projectFilter ? `Project: ${this.projectFilter}` : "Project";
    return h_flex()
      .gap(6)
      .items_center()
      .flex_wrap()
      .children(
        STATUSES.map(([value, label]) =>
          this.toolbarButton(t, `od-status-${value}`, label, this.status === value, (_e, cx) => {
            this.setStatus(value, cx);
          }),
        ),
      )
      .when(this.sources.length > 1, (el) =>
        el.child(div().w(1).h(16).mx(2).bg(t.border)).children(
          this.sources.map((source) =>
            this.toolbarButton(
              t,
              `od-source-${source}`,
              this.sourceLabel(source),
              this.sourceFilter === source,
              (_e, cx) => this.setSource(this.sourceFilter === source ? null : source, cx),
            ),
          ),
        ),
      )
      .child(
        this.toolbarButton(
          t,
          "od-project-filter",
          `${projectLabel}${this.openPanel === "project" ? " ▴" : " ▾"}`,
          !!this.projectFilter || this.openPanel === "project",
          (_e, cx) => {
            this.openPanel = this.openPanel === "project" ? null : "project";
            cx.notify();
          },
        ),
      )
      .when(!!this.projectFilter, (el) =>
        el.child(
          this.toolbarButton(t, "od-clear-project", "Clear", false, (_e, cx) => {
            this.projectFilter = null;
            this.openPanel = null;
            this.applyFilter();
            cx.notify();
          }),
        ),
      );
  }

  renderPanel(t, cx) {
    if (this.openPanel !== "project") return div();
    const options = this.projectOptions();
    return v_flex()
      .id("od-panel")
      .p(10)
      .gap(8)
      .rounded(9)
      .border_1()
      .border_color(t.border)
      .bg(t.surface)
      .child(
        h_flex()
          .items_center()
          .gap(8)
          .child(div().text_size(12).font_semibold().text_color(t.muted).child("Project"))
          .when(!!this.projectFilter, (el) =>
            el.child(
              div()
                .id("od-panel-clear")
                .px(6)
                .py(2)
                .rounded(5)
                .text_color(t.muted)
                .text_size(11)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, cx) => {
                  this.projectFilter = null;
                  this.applyFilter();
                  cx.notify();
                })
                .child("All projects"),
            ),
          )
          .child(div().flex_1())
          .child(
            div()
              .id("od-panel-close")
              .px(6)
              .py(2)
              .rounded(5)
              .text_color(t.dim)
              .text_size(12)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => {
                this.openPanel = null;
                cx.notify();
              })
              .child("Close"),
          ),
      )
      .child(
        options.length
          ? h_flex()
              .gap(6)
              .flex_wrap()
              .children(
                options.map(([path, count], i) =>
                  this.optionButton(
                    t,
                    `od-project-opt-${i}`,
                    `${path} · ${count}`,
                    this.projectFilter === path,
                    null,
                    (_e, cx) => {
                      this.projectFilter = path;
                      this.openPanel = null;
                      this.applyFilter();
                      cx.notify();
                    },
                  ),
                ),
              )
          : div().text_size(12).text_color(t.dim).child("No projects in these pulls"),
      );
  }

  filterByProject(path, cx) {
    this.projectFilter = this.projectFilter === path ? null : path;
    this.openPanel = null;
    this.applyFilter();
    cx.notify();
  }

  openButton(t, id, pr, cx) {
    return div()
      .id(id)
      .w(22)
      .h(22)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .text_size(12)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.accent))
      .tooltip(`Open pull request in ${this.sourceLabel(pr.source)}`)
      .on_click((_e, cx) => this.openPr(pr, cx))
      .child("↗");
  }

  compactCard(t, pr, cx) {
    const { path } = pr;
    const branch = this.branchText(pr);
    const comments = pr.commentCount ?? 0;
    return v_flex()
      .id(`od-card-${pr.id}`)
      .p(10)
      .gap(6)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(this.sourceIcon(t, pr))
          .child(
            div()
              .id(`od-proj-${pr.id}`)
              .min_w(0)
              .truncate()
              .text_size(11.5)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(`Filter to ${path}`)
              .on_click((_e, cx) => this.filterByProject(path, cx))
              .child(`${path} #${pr.number}`),
          )
          .child(div().flex_1())
          .child(this.statusChip(t, pr)),
      )
      .child(
        h_flex()
          .gap(4)
          .items_center()
          .child(
            div()
              .id(`od-title-${pr.id}`)
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(13)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(pr.title)
              .on_click((_e, cx) => this.openPr(pr, cx))
              .child(pr.title),
          )
          .child(this.openButton(t, `od-open-${pr.id}`, pr, cx)),
      )
      .child(div().text_size(11.5).text_color(t.muted).truncate().tooltip(branch).child(branch))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .flex_wrap()
          .when(!!pr.workInProgress, (el) => el.child(this.chip(t, "Draft", t.muted)))
          .when(!!pr.autoMerge?.enabled, (el) => el.child(this.chip(t, "Auto-merge", t.accent)))
          .child(div().text_size(11).text_color(t.muted).child(pr.author))
          .when(comments > 0, (el) =>
            el.child(div().text_size(11).text_color(t.muted).child(`${comments} comment${comments === 1 ? "" : "s"}`)),
          )
          .child(div().text_size(11).text_color(t.dim).tooltip(this.activityFull(pr)).child(this.activityText(pr))),
      );
  }

  renderTableHeader(t) {
    return h_flex()
      .id("od-thead")
      .px(10)
      .py(7)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .text_size(11)
      .font_medium()
      .text_color(t.muted)
      .child(div().w(76).child("Status"))
      .child(div().w(190).child("Pull"))
      .child(div().flex_1().child("Title"))
      .child(div().w(210).child("Branches"))
      .child(div().w(130).child("Activity"))
      .child(div().w(84).child("Author"))
      .child(div().w(22));
  }

  rowView(t, pr, cx) {
    const { path } = pr;
    const branch = this.branchText(pr);
    const comments = pr.commentCount ?? 0;
    return h_flex()
      .id(`od-row-${pr.id}`)
      .px(10)
      .py(8)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(div().w(76).flex_none().child(this.statusChip(t, pr)))
      .child(
        h_flex()
          .id(`od-proj-${pr.id}`)
          .w(190)
          .flex_none()
          .gap(6)
          .items_center()
          .text_size(12)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.text_color(t.accent))
          .tooltip(`Filter to ${path}`)
          .on_click((_e, cx) => this.filterByProject(path, cx))
          .child(this.sourceIcon(t, pr))
          .child(div().flex_1().min_w(0).truncate().child(`${path} #${pr.number}`)),
      )
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(5)
          .items_center()
          .when(!!pr.workInProgress, (el) => el.child(this.chip(t, "Draft", t.muted)))
          .when(!!pr.autoMerge?.enabled, (el) => el.child(this.chip(t, "Auto", t.accent)))
          .child(
            div()
              .id(`od-title-${pr.id}`)
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(12.5)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(pr.title)
              .on_click((_e, cx) => this.openPr(pr, cx))
              .child(pr.title),
          )
          .when(comments > 0, (el) =>
            el.child(div().flex_none().text_size(11).text_color(t.muted).child(`${comments} comment${comments === 1 ? "" : "s"}`)),
          ),
      )
      .child(div().w(210).flex_none().truncate().text_size(11.5).text_color(t.muted).tooltip(branch).child(branch))
      .child(
        div()
          .w(130)
          .flex_none()
          .truncate()
          .text_size(11.5)
          .text_color(t.muted)
          .tooltip(this.activityFull(pr))
          .child(this.activityText(pr)),
      )
      .child(div().w(84).flex_none().truncate().text_size(11.5).text_color(t.muted).child(pr.author))
      .child(this.openButton(t, `od-open-${pr.id}`, pr, cx));
  }

  errorBanner(t, source) {
    return h_flex()
      .gap(8)
      .items_center()
      .px(10)
      .py(6)
      .bg(alpha(t.blocked, "18"))
      .border_b(1)
      .border_color(t.border)
      .child(
        div()
          .flex_1()
          .min_w(0)
          .text_size(11.5)
          .text_color(t.blocked)
          .child(`${this.sourceLabel(source)}: ${this.loads[source].error}`),
      )
      .child(
        div()
          .id(`od-retry-${source}`)
          .flex_none()
          .px(10)
          .py(4)
          .rounded(6)
          .border_1()
          .border_color(t.border)
          .text_size(11.5)
          .text_color(t.foreground)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.refresh(source, cx))
          .child("Retry"),
      );
  }

  renderBody(t, cx) {
    const shown = this.shownSources();
    const failed = shown.filter((s) => this.loads[s].error);
    const waiting = shown.filter((s) => this.loads[s].loading);
    const body = v_flex().children(failed.map((s) => this.errorBanner(t, s)));
    if (this.pulls.length) {
      const compact = this.isCompact();
      return body.children(
        this.pulls.map((pr) => (compact ? this.compactCard(t, pr, cx) : this.rowView(t, pr, cx))),
      );
    }
    let empty;
    if (!this.detected) empty = "Loading pull requests…";
    else if (!this.sources.length) empty = "No forge is set up. Sign in with `tod`, `gh auth login` or `tea login add`.";
    else if (waiting.length) empty = "Loading pull requests…";
    else if (this.search.trim() || this.projectFilter) empty = "No pulls match these filters.";
    else if (failed.length === shown.length) return body;
    else empty = `No ${this.statusWord()} pull requests${failed.length || this.sourceFilter ? ` on ${shown.filter((s) => !failed.includes(s)).map((x) => this.sourceLabel(x)).join(" or ")}` : ""}.`;
    return body.child(div().p(16).text_size(12).text_color(t.dim).child(empty));
  }

  shownSources() {
    return this.sources.filter((s) => !this.sourceFilter || s === this.sourceFilter);
  }

  statusWord() {
    return STATUSES.find(([v]) => v === this.status)[1].toLowerCase();
  }

  footerText() {
    const bits = [];
    const shown = this.shownSources();
    const total = shown.reduce((n, s) => n + this.loads[s].pulls.length, 0);
    const all = `${shown.some((s) => this.loads[s].capped) ? "latest " : ""}${total} ${this.statusWord()} ${total === 1 ? "pull" : "pulls"}`;
    bits.push(this.pulls.length === total ? all : `${this.pulls.length} shown of ${all}`);
    if (this.projectFilter) bits.push(`project ${this.projectFilter}`);
    if (this.search.trim()) bits.push(`search “${this.search.trim()}”`);
    if (this.updatedAt) {
      const d = this.updatedAt;
      bits.push(`updated ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`);
    }
    return bits.join(" · ");
  }

  render(cx) {
    const t = theme();
    const compact = this.isCompact();
    const root = v_flex()
      .id("od-pulls")
      .size_full()
      .min_h(0)
      .p(this.bare ? 10 : 14)
      .gap(this.bare ? 8 : 9)
      .bg(t.background)
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        if (this.width !== size.width) {
          this.width = size.width;
          cx.notify();
        }
      });
    const table = v_flex()
      .id("od-table")
      .flex_1()
      .min_h(0)
      .rounded(compact ? 8 : 10)
      .border_1()
      .border_color(t.border)
      .bg(t.surface)
      .overflow_hidden()
      .when(!compact, (el) => el.child(this.renderTableHeader(t)))
      .child(
        v_flex()
          .id("od-rows")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .child(this.renderBody(t, cx)),
      );
    return root
      .child(this.renderHeader(t, cx))
      .child(this.renderToolbar(t, cx))
      .when(!!this.openPanel, (el) => el.child(this.renderPanel(t, cx)))
      .child(table)
      .child(
        div()
          .id("od-footer")
          .text_size(11)
          .text_color(t.dim)
          .child(this.footerText()),
      );
  }
}
