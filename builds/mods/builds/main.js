// Build status from OneDev, GitHub Actions and Forgejo Actions for Herdr.
//
// A forge shows up when it is set up: OneDev from the `tod` CLI's config, GitHub from
// a signed-in `gh`, Forgejo from a login the `tea` CLI saved. GitHub and Forgejo list
// the runs of your most recently updated repositories.
//
// Props: { sources: ["github"] } to show only some forges; api, web and configPath to
// point OneDev elsewhere; github: { repos: ["owner/name"] };
// forgejo: { login, configPath, repos }.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, checking, exec, home, readTextFile, window, props, settings } from "herdr";
import { onedev } from "./onedev.js";
import { github } from "./github.js";
import { forgejo } from "./forgejo.js";

const LIMIT = 100;

const FILTERS = [
  ["all", "All"],
  ["running", "Running"],
  ["failed", "Failed"],
  ["successful", "Passed"],
  ["cancelled", "Cancelled"],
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

function durationText(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h < 24) return mm ? `${h}h ${mm}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const hh = h % 24;
  return hh ? `${d}d ${hh}h` : `${d}d`;
}

function statusLabel(status) {
  if (status === "RUNNING") return "Running";
  if (status === "WAITING") return "Waiting";
  if (status === "PENDING") return "Pending";
  if (status === "SUCCESSFUL") return "Passed";
  if (status === "FAILED") return "Failed";
  if (status === "CANCELLED") return "Cancelled";
  if (status === "TIMED_OUT") return "Timed out";
  const s = String(status || "").toLowerCase().replace(/_/g, " ");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

function statusColor(status, t) {
  if (status === "RUNNING") return t.working;
  if (status === "WAITING") return t.muted;
  if (status === "SUCCESSFUL") return t.done;
  if (status === "FAILED" || status === "TIMED_OUT") return t.blocked;
  if (status === "CANCELLED") return t.dim;
  return t.muted;
}

function filterLabel(value) {
  return FILTERS.find(([v]) => v === value)?.[1] ?? value;
}

function isActive(status) {
  return status === "RUNNING" || status === "WAITING" || status === "PENDING";
}

export default class Builds extends View {
  init(_props, cx) {
    const p = props() || {};
    this.bare = !!p.bare;
    this.width = null;

    this.status = FILTERS.some(([v]) => v === p.status) ? p.status : "all";
    this.search = "";
    this.projectFilter = p.project ? String(p.project) : null;
    this.openPanel = null;

    const io = { exec, readTextFile, home, fetch: (url, init) => fetch(url, init) };
    const all = [onedev(io, p), github(io, p.github), forgejo(io, p.forgejo)];
    this.providers = Array.isArray(p.sources) ? all.filter((x) => p.sources.includes(x.id)) : all;
    this.sources = [];
    this.detected = false;
    this.sourceFilter = null;
    // Each source loads and fails on its own, so one being down never hides the others.
    this.loads = {};
    this.seqs = {};
    this.started = {};
    this.allBuilds = [];
    this.builds = [];
    this.updatedAt = null;

    this.searchInput = InputState.new({ placeholder: "Search builds, jobs, branches, commits" });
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
    cx.timer.every(10000, (cx) => {
      if (window()?.visible === false) return;
      ticks += 1;
      // A forge signed into since the panel opened shows up within a minute.
      if ((ticks * 10000) % 60000 === 0) cx.spawn((cx) => this.detect(cx));
      for (const source of this.sources) {
        if ((ticks * 10000) % this.provider(source).interval !== 0) continue;
        // A slow forge is waited for; one silent for two minutes is asked again.
        if (Date.now() - (this.started[source] ?? 0) > 120000) this.refresh(source, cx);
      }
    });
    cx.spawn((cx) => this.detect(cx));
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
      this.loads[s] = { builds: [], loading: true, error: null, capped: false };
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

  sortBuilds(list) {
    return [...list].sort((a, b) => {
      const ar = isActive(a.status) ? 0 : 1;
      const br = isActive(b.status) ? 0 : 1;
      if (ar !== br) return ar - br;
      const at = Date.parse(a.submitDate || "") || 0;
      const bt = Date.parse(b.submitDate || "") || 0;
      return bt - at;
    });
  }

  async reload(source, cx) {
    const seq = ++this.seqs[source];
    this.started[source] = Date.now();
    let next;
    try {
      const { builds, capped, error } = await this.provider(source).list(this.status, LIMIT);
      next = { builds, capped, error, loading: false };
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

  /** One list out of every source, running first, then newest. */
  collect() {
    this.allBuilds = this.sortBuilds(this.sources.flatMap((s) => this.loads[s].builds));
    const settled = this.sources.every((s) => !this.loads[s].loading && !this.loads[s].error);
    if (settled && this.projectFilter && !this.allBuilds.some((b) => b.path === this.projectFilter)) {
      this.projectFilter = null;
    }
    this.applyFilter();
  }

  refresh(source, cx) {
    cx.spawn((cx) => this.reload(source, cx));
  }

  refreshAll(cx) {
    for (const source of this.sources) this.refresh(source, cx);
    cx.spawn((cx) => this.detect(cx));
  }

  sourceLabel(source) {
    return this.provider(source)?.label ?? source;
  }

  shownSources() {
    return this.sources.filter((s) => !this.sourceFilter || s === this.sourceFilter);
  }

  setSource(value, cx) {
    this.sourceFilter = value;
    this.projectFilter = null;
    this.openPanel = null;
    this.applyFilter();
    cx.notify();
  }

  applyFilter() {
    const terms = this.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const project = this.projectFilter;
    this.builds = this.allBuilds.filter((b) => {
      const { path } = b;
      if (this.sourceFilter && b.source !== this.sourceFilter) return false;
      if (project && path !== project) return false;
      if (!terms.length) return true;
      const haystack = [
        path,
        `#${b.number}`,
        String(b.number),
        b.jobName,
        b.refName,
        this.refLabel(b.refName),
        b.commitHash,
        b.status,
        statusLabel(b.status),
        b.author,
        this.sourceLabel(b.source),
        b.submitReason,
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
    this.allBuilds = [];
    this.builds = [];
    for (const source of this.sources) {
      this.seqs[source] += 1;
      this.loads[source] = { builds: [], loading: true, error: null, capped: false };
    }
    cx.notify();
    for (const source of this.sources) this.refresh(source, cx);
  }

  projectOptions() {
    const counts = new Map();
    for (const b of this.allBuilds) {
      if (this.sourceFilter && b.source !== this.sourceFilter) continue;
      const { path } = b;
      counts.set(path, (counts.get(path) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  refLabel(refName) {
    if (!refName) return "";
    if (refName.startsWith("refs/heads/")) return refName.slice("refs/heads/".length);
    if (refName.startsWith("refs/tags/")) return `tag ${refName.slice("refs/tags/".length)}`;
    const pr = /^refs\/pulls\/(\d+)\//.exec(refName);
    if (pr) return `PR #${pr[1]}`;
    return refName.replace(/^refs\//, "");
  }

  shortCommit(hash) {
    return String(hash || "").slice(0, 7);
  }

  refText(build) {
    const ref = this.refLabel(build.refName);
    const commit = this.shortCommit(build.commitHash);
    return [ref, commit ? `@ ${commit}` : ""].filter(Boolean).join(" ") || "—";
  }

  buildDuration(build) {
    // Time queued isn't time taken.
    if (build.status === "WAITING" || build.status === "PENDING") return "";
    const start = Date.parse(build.runningDate || build.pendingDate || build.submitDate || "");
    if (!Number.isFinite(start)) return "";
    const end = Date.parse(build.finishDate || "");
    if (Number.isFinite(end)) return durationText(Math.max(0, end - start));
    if (isActive(build.status)) return durationText(Math.max(0, Date.now() - start));
    return "";
  }

  activityText(build) {
    if (build.finishDate) {
      const word = build.status === "FAILED" ? "failed" : build.status === "CANCELLED" ? "cancelled" : "finished";
      return `${word} ${ago(build.finishDate)}`;
    }
    if (build.status === "RUNNING") return `started ${ago(build.runningDate || build.pendingDate || build.submitDate)}`;
    if (build.status === "WAITING" || build.status === "PENDING") return `queued ${ago(build.pendingDate || build.submitDate)}`;
    return ago(build.finishDate || build.submitDate);
  }

  activityFull(build) {
    return dateText(build.finishDate || build.submitDate);
  }

  openBuild(build, cx) {
    cx.open_url(build.url);
  }

  openSource(source, cx) {
    cx.open_url(this.provider(source).home());
  }

  sourceIcon(t, build) {
    return svg(`mods/builds/${build.source}.svg`).size(12).flex_none().text_color(t.dim);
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

  statusChip(t, build) {
    return this.chip(t, statusLabel(build.status), statusColor(build.status, t));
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
    const refresh = this.actionButton(t, "odb-refresh", "↻", "Refresh builds", (_e, cx) => {
      this.refreshAll(cx);
    });
    const openAll = h_flex()
      .gap(6)
      .flex_none()
      .children(
        this.sources.map((source) =>
          this.actionButton(
            t,
            `odb-open-all-${source}`,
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
            .child(div().text_size(18).font_semibold().child("Builds"))
            .child(div().flex_1())
            .child(openAll)
            .child(refresh),
        )
        .child(div().w_full().child(this.inputView(t)));
    }
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().text_size(20).font_semibold().child("Builds"))
      .child(div().flex_1().min_w(120).max_w(380).child(this.inputView(t)))
      .child(div().flex_1())
      .child(openAll)
      .child(refresh);
  }

  toolbarButton(t, id, label, active, color, onClick) {
    const c = color || t.accent;
    return div()
      .id(id)
      .px(9)
      .py(5)
      .rounded(6)
      .border_1()
      .border_color(active ? c : t.border)
      .bg(active ? alpha(c, "22") : t.surface)
      .text_color(active ? (color || c) : t.muted)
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
        FILTERS.map(([value, label]) =>
          this.toolbarButton(t, `odb-status-${value}`, label, this.status === value, null, (_e, cx) => {
            this.setStatus(value, cx);
          }),
        ),
      )
      .when(this.sources.length > 1, (el) =>
        el.child(div().w(1).h(16).mx(2).bg(t.border)).children(
          this.sources.map((source) =>
            this.toolbarButton(
              t,
              `odb-source-${source}`,
              this.sourceLabel(source),
              this.sourceFilter === source,
              null,
              (_e, cx) => this.setSource(this.sourceFilter === source ? null : source, cx),
            ),
          ),
        ),
      )
      .child(
        this.toolbarButton(
          t,
          "odb-project-filter",
          `${projectLabel}${this.openPanel === "project" ? " ▴" : " ▾"}`,
          !!this.projectFilter || this.openPanel === "project",
          null,
          (_e, cx) => {
            this.openPanel = this.openPanel === "project" ? null : "project";
            cx.notify();
          },
        ),
      )
      .when(!!this.projectFilter, (el) =>
        el.child(
          this.toolbarButton(t, "odb-clear-project", "Clear", false, null, (_e, cx) => {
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
      .id("odb-panel")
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
                .id("odb-panel-clear")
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
              .id("odb-panel-close")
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
                    `odb-project-opt-${i}`,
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
          : div().text_size(12).text_color(t.dim).child("No projects in these builds"),
      );
  }

  filterByProject(path, cx) {
    this.projectFilter = this.projectFilter === path ? null : path;
    this.openPanel = null;
    this.applyFilter();
    cx.notify();
  }

  openButton(t, id, build, cx) {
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
      .tooltip(`Open build in ${this.sourceLabel(build.source)}`)
      .on_click((_e, cx) => this.openBuild(build, cx))
      .child("↗");
  }

  compactCard(t, build, cx) {
    const { path } = build;
    const ref = this.refText(build);
    const duration = this.buildDuration(build);
    return v_flex()
      .id(`odb-card-${build.id}`)
      .p(10)
      .gap(6)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(this.sourceIcon(t, build))
          .child(
            div()
              .id(`odb-proj-${build.id}`)
              .min_w(0)
              .truncate()
              .text_size(11.5)
              .text_color(t.muted)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(`Filter to ${path}`)
              .on_click((_e, cx) => this.filterByProject(path, cx))
              .child(`${path} #${build.number}`),
          )
          .child(div().flex_1())
          .child(this.statusChip(t, build)),
      )
      .child(
        h_flex()
          .gap(4)
          .items_center()
          .child(
            div()
              .id(`odb-job-${build.id}`)
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(13)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(`${build.jobName || "build"} #${build.number}`)
              .on_click((_e, cx) => this.openBuild(build, cx))
              .child(build.jobName || "build"),
          )
          .child(this.openButton(t, `odb-open-${build.id}`, build, cx)),
      )
      .child(div().text_size(11.5).text_color(t.muted).truncate().tooltip(build.refName || ref).child(ref))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .flex_wrap()
          .when(!!build.paused, (el) => el.child(this.chip(t, "Paused", t.muted)))
          .when(!!duration, (el) => el.child(div().text_size(11).text_color(t.muted).child(duration)))
          .child(div().text_size(11).text_color(t.muted).child(build.author))
          .child(
            div()
              .text_size(11)
              .text_color(t.dim)
              .tooltip(this.activityFull(build))
              .child(this.activityText(build)),
          ),
      );
  }

  renderTableHeader(t) {
    return h_flex()
      .id("odb-thead")
      .px(10)
      .py(7)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .text_size(11)
      .font_medium()
      .text_color(t.muted)
      .child(div().w(84).child("Status"))
      .child(div().w(180).child("Build"))
      .child(div().w(130).child("Job"))
      .child(div().flex_1().child("Ref"))
      .child(div().w(70).child("Commit"))
      .child(div().w(80).child("Time"))
      .child(div().w(84).child("Author"))
      .child(div().w(130).child("When"))
      .child(div().w(22));
  }

  rowView(t, build, cx) {
    const { path } = build;
    const ref = this.refLabel(build.refName) || "—";
    const commit = this.shortCommit(build.commitHash);
    const duration = this.buildDuration(build);
    return h_flex()
      .id(`odb-row-${build.id}`)
      .px(10)
      .py(8)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(div().w(84).flex_none().child(this.statusChip(t, build)))
      .child(
        h_flex()
          .id(`odb-proj-${build.id}`)
          .w(180)
          .flex_none()
          .gap(6)
          .items_center()
          .text_size(12)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((s) => s.text_color(t.accent))
          .tooltip(`Filter to ${path}`)
          .on_click((_e, cx) => this.filterByProject(path, cx))
          .child(this.sourceIcon(t, build))
          .child(div().flex_1().min_w(0).truncate().child(`${path} #${build.number}`)),
      )
      .child(
        h_flex()
          .w(130)
          .flex_none()
          .gap(4)
          .items_center()
          .child(
            div()
              .id(`odb-job-${build.id}`)
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(12.5)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(`${build.jobName || "build"} #${build.number}`)
              .on_click((_e, cx) => this.openBuild(build, cx))
              .child(build.jobName || "build"),
          )
          .when(!!build.paused, (el) => el.child(this.chip(t, "Paused", t.muted))),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(t.muted)
          .tooltip(build.refName || ref)
          .child(ref),
      )
      .child(div().w(70).flex_none().truncate().text_size(11.5).text_color(t.muted).tooltip(build.commitHash || "").child(commit || "—"))
      .child(div().w(80).flex_none().truncate().text_size(11.5).text_color(t.muted).child(duration || "—"))
      .child(div().w(84).flex_none().truncate().text_size(11.5).text_color(t.muted).child(build.author))
      .child(
        div()
          .w(130)
          .flex_none()
          .truncate()
          .text_size(11.5)
          .text_color(t.muted)
          .tooltip(this.activityFull(build))
          .child(this.activityText(build)),
      )
      .child(this.openButton(t, `odb-open-${build.id}`, build, cx));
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
          .id(`odb-retry-${source}`)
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
    const banners = v_flex().children(failed.map((s) => this.errorBanner(t, s)));
    if (!this.builds.length) {
      let empty;
      if (!this.detected) empty = "Loading builds…";
      else if (!this.sources.length) empty = "No forge is set up. Sign in with `tod`, `gh auth login` or `tea login add`.";
      else if (shown.some((s) => this.loads[s].loading)) empty = "Loading builds…";
      else if (this.search.trim() || this.projectFilter) empty = "No builds match these filters.";
      else if (failed.length === shown.length) return banners;
      else if (this.status === "all") empty = "No builds yet.";
      else empty = `No ${filterLabel(this.status).toLowerCase()} builds.`;
      return banners.child(div().p(16).text_size(12).text_color(t.dim).child(empty));
    }

    const compact = this.isCompact();
    const list = v_flex().children(
      this.builds.map((build) => (compact ? this.compactCard(t, build, cx) : this.rowView(t, build, cx))),
    );
    return banners.child(list);
  }

  footerText() {
    const bits = [];
    const shown = this.shownSources();
    const loaded = this.allBuilds.filter((b) => shown.includes(b.source));
    const capped = shown.some((s) => this.loads[s].capped);
    const active = loaded.filter((b) => isActive(b.status)).length;
    const n = loaded.length;
    const kind = this.status === "all" ? "" : `${filterLabel(this.status).toLowerCase()} `;
    let base = `${capped ? "latest " : ""}${n} ${kind}${n === 1 ? "build" : "builds"}`;
    if (this.status === "all" && active) base = `${active} active · ${base}`;
    bits.push(this.builds.length === n ? base : `${this.builds.length} shown of ${base}`);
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
      .id("odb-builds")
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
      .id("odb-table")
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
          .id("odb-rows")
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
          .id("odb-footer")
          .text_size(11)
          .text_color(t.dim)
          .child(this.footerText()),
      );
  }
}
