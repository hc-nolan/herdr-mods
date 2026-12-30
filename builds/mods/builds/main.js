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
import { v_flex, h_flex, InputState, Input, Popover } from "gpui-base";
import { theme, checking, exec, home, readTextFile, window, props, settings } from "herdr";
import { onedev } from "./onedev.js";
import { github } from "./github.js";
import { forgejo } from "./forgejo.js";
import { groupBuilds, isActive, isFailed, pushRows } from "./groups.js";

const LIMIT = 100;
// Ships with Herdr, so it is there whatever font the terminals use.
const FONT = "Geist Mono";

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
  if (ms < 60000) return "now";
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m`;
  if (ms < 86400000) return `${Math.floor(ms / 3600000)}h`;
  if (ms < 30 * 86400000) return `${Math.floor(ms / 86400000)}d`;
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

function filterLabel(value) {
  return FILTERS.find(([v]) => v === value)?.[1] ?? value;
}

export default class Builds extends View {
  init(_props, cx) {
    const p = props() || {};
    this.width = null;

    this.status = FILTERS.some(([v]) => v === p.status) ? p.status : "all";
    this.search = "";
    this.projectFilter = p.project ? String(p.project) : null;
    this.filterOpen = false;
    this.searching = false;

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
    this.detectSeq = 0;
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
        // A slow forge is waited for; one silent for two minutes is said to be, and asked again.
        const since = this.started[source];
        if (since && Date.now() - since <= 120000) continue;
        if (since) {
          this.loads[source] = { ...this.loads[source], loading: false, error: "No answer for two minutes" };
          this.collect();
          cx.notify();
        }
        this.refresh(source, cx);
      }
    });
    cx.spawn((cx) => this.detect(cx));
  }

  /** Which forges are set up. One that appears is loaded; one that goes away is dropped. */
  async detect(cx) {
    const seq = ++this.detectSeq;
    const up = await Promise.all(this.providers.map((p) => p.available().catch(() => false)));
    if (seq !== this.detectSeq) return;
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

  setupHint() {
    const ways = { onedev: "`tod`", github: "`gh auth login`", forgejo: "`tea login add`" };
    const list = this.providers.map((p) => ways[p.id]);
    if (!list.length) return "`sources` names no forge this mod knows.";
    const last = list.pop();
    return `No forge is set up. Sign in with ${list.length ? `${list.join(", ")} or ` : ""}${last}.`;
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
      const provider = this.provider(source);
      const [{ builds, capped, error }, recent] = await Promise.all([
        provider.list(this.status, LIMIT),
        this.status === "failed" ? provider.list("all", LIMIT).catch(() => null) : null,
      ]);
      next = { builds, recent: recent?.builds ?? [], capped, error, loading: false };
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
    this.filterOpen = false;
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
    this.filterOpen = false;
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

  /** What hovering a job shows. */
  jobDetail(build) {
    const when = build.finishDate || build.runningDate || build.submitDate;
    return [
      `${build.jobName || "build"} #${build.number}`,
      `${statusLabel(build.status)}${build.paused ? ", paused" : ""} · ${build.author}`,
      dateText(when),
    ].filter(Boolean).join("\n");
  }

  openBuild(build, cx) {
    cx.open_url(build.url);
  }

  openSource(source, cx) {
    cx.open_url(this.provider(source).home());
  }

  isWide() {
    const zoom = Number(settings()?.zoom) || 1;
    return this.width != null && this.width / zoom >= 700;
  }

  icon(t, name, size = 12, color = t.dim) {
    return svg(name).size(size).flex_none().text_color(color);
  }

  iconButton(t, id, name, label, active, onClick) {
    return h_flex()
      .id(id)
      .size(26)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(label)
      .accessibility_label(label)
      .when(!!onClick, (el) => el.on_click(onClick))
      .child(this.icon(t, name, 14, active ? t.accent : t.muted));
  }

  toggleSearch(cx) {
    this.searching = !this.searching;
    if (this.searching) {
      this.searchInput.focus();
    } else {
      this.searchInput.set_value("");
      this.search = "";
      this.applyFilter();
    }
    cx.notify();
  }

  renderHeader(t, cx) {
    return h_flex()
      .flex_none()
      .items_center()
      .pl(12)
      .pr(8)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .flex_wrap()
          .gap_x(11)
          .children(
            FILTERS.map(([value, label]) => {
              const active = this.status === value;
              return h_flex()
                .id(`odb-status-${value}`)
                .h(40)
                .items_center()
                .border_b(2)
                .border_color(active ? t.accent : alpha(t.accent, "00"))
                .text_size(11.5)
                .text_color(active ? t.foreground : t.muted)
                .cursor_pointer()
                .hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => this.setStatus(value, cx))
                .child(label);
            }),
          ),
      )
      .child(
        this.iconButton(t, "odb-search", "mods/workspace-chrome/search.svg", "Search", this.searching, (_e, cx) =>
          this.toggleSearch(cx),
        ),
      )
      .when(this.sources.length > 0, (el) => el.child(this.renderFilter(t, cx)));
  }

  inputView(t) {
    return Input.new(this.searchInput)
      .h(30)
      .px(10)
      .rounded(6)
      .border_1()
      .border_color(t.input)
      .bg(t.background)
      .text_size(12)
      .text_color(t.foreground);
  }

  renderFilter(t, cx) {
    const active = this.filterOpen || !!this.sourceFilter || !!this.projectFilter;
    return Popover.new("odb-filter")
      .open(this.filterOpen)
      .on_open_change((open, cx) => {
        this.filterOpen = open;
        cx.notify();
      })
      .anchor("top_right")
      .trigger(this.iconButton(t, "odb-filter-button", "mods/builds/filter.svg", "Filter", active))
      .content(this.filterMenu(t));
  }

  option(t, id, label, count, active, onClick) {
    return h_flex()
      .id(id)
      .gap(8)
      .items_center()
      .px(8)
      .py(4)
      .rounded(5)
      .text_size(12)
      .text_color(active ? t.foreground : t.muted)
      .when(active, (el) => el.bg(t.hover))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(onClick)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .child(div().flex_none().text_color(t.dim).child(String(count)));
  }

  filterMenu(t) {
    const heading = (text) => div().px(8).pt(8).pb(3).text_size(11).text_color(t.dim).child(text);
    const count = (source) => this.allBuilds.filter((x) => x.source === source).length;
    const projects = this.projectOptions();
    return v_flex()
      .id("odb-filter-menu")
      .w(260)
      .p(4)
      .rounded(9)
      .border_1()
      .border_color(t.border)
      .bg(t.raised)
      .text_color(t.foreground)
      .font_family(FONT)
      .shadow_lg()
      .when(this.sources.length > 1, (el) =>
        el
          .child(heading("Source"))
          .child(
            this.option(t, "odb-source-all", "All sources", this.allBuilds.length, !this.sourceFilter, (_e, cx) =>
              this.setSource(null, cx),
            ),
          )
          .children(
            this.sources.map((source) =>
              this.option(t, `odb-source-${source}`, this.sourceLabel(source), count(source), this.sourceFilter === source, (_e, cx) =>
                this.setSource(source, cx),
              ),
            ),
          ),
      )
      .child(heading("Project"))
      .child(
        v_flex()
          .id("odb-projects")
          .max_h(280)
          .overflow_y_scrollbar()
          .child(
            this.option(t, "odb-project-all", "All projects", "", !this.projectFilter, (_e, cx) => this.setProject(null, cx)),
          )
          .children(
            projects.map(([path, n], i) =>
              this.option(t, `odb-project-${i}`, path, n, this.projectFilter === path, (_e, cx) => this.setProject(path, cx)),
            ),
          ),
      )
      .when(this.sources.length > 0, (el) =>
        el.child(
          h_flex()
            .flex_wrap()
            .gap_x(14)
            .mt(6)
            .px(8)
            .py(7)
            .border_t(1)
            .border_color(t.border)
            .children(
              this.sources.map((source) =>
                div()
                  .id(`odb-open-all-${source}`)
                  .text_size(11.5)
                  .text_color(t.muted)
                  .cursor_pointer()
                  .hover((s) => s.text_color(t.accent))
                  .tooltip(`Open ${this.sourceLabel(source)}`)
                  .on_click((_e, cx) => this.openSource(source, cx))
                  .child(`${this.sourceLabel(source)} ↗`),
              ),
            ),
        ),
      );
  }

  setProject(path, cx) {
    this.projectFilter = path;
    this.filterOpen = false;
    this.applyFilter();
    cx.notify();
  }

  projectLink(t, id, path, label) {
    return div()
      .id(id)
      .flex_none()
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.text_color(t.accent))
      .tooltip(this.projectFilter === path ? "Show all projects" : `Show only ${path}`)
      .on_click((_e, cx) => this.setProject(this.projectFilter === path ? null : path, cx))
      .child(label);
  }

  heading(t, label, count, color) {
    return h_flex()
      .gap(7)
      .px(8)
      .pt(11)
      .pb(5)
      .text_size(11.5)
      .child(div().text_color(color).child(label))
      .child(div().text_color(t.dim).child(String(count)));
  }

  mark(t, status) {
    const slot = h_flex().size(12).flex_none().items_center().justify_center();
    if (status === "RUNNING") return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
    if (isFailed(status)) return slot.child(this.icon(t, "mods/workspace-chrome/x.svg", 12, t.blocked));
    const dot = div().size(7).rounded_full();
    return slot.child(status === "SUCCESSFUL" ? dot.bg(t.done) : dot.border(1.5).border_color(t.dim));
  }

  jobView(t, build) {
    const waiting = build.status === "WAITING" || build.status === "PENDING";
    const time = build.paused ? "paused" : waiting ? "queued" : this.buildDuration(build);
    return h_flex()
      .id(`odb-job-${build.id}`)
      .max_w_full()
      .gap(5)
      .items_center()
      .text_size(11.5)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.text_color(t.accent))
      .tooltip(this.jobDetail(build))
      .on_click((_e, cx) => this.openBuild(build, cx))
      .child(this.mark(t, build.status))
      .child(div().min_w(0).truncate().child(build.jobName || "build"))
      .when(!!time, (el) => el.child(div().flex_none().text_color(t.dim).child(time)));
  }

  pushView(t, push) {
    const build = push.builds.at(-1);
    const { path } = build;
    const ref = this.refLabel(build.refName) || "—";
    const when = push.builds.map((b) => b.finishDate || b.runningDate || b.submitDate).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
    return v_flex()
      .id(`odb-push-${push.key}`)
      .gap(3)
      .px(8)
      .py(5)
      .rounded(6)
      .hover((s) => s.bg(t.hover))
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .text_size(12.5)
          .child(this.icon(t, `mods/builds/${build.source}.svg`))
          .child(this.projectLink(t, `odb-proj-${push.key}`, path, path.split("/").at(-1)).text_color(t.foreground))
          .child(div().id(`odb-ref-${push.key}`).min_w(0).truncate().text_color(t.muted).tooltip(build.refName || ref).child(ref))
          .child(
            div()
              .id(`odb-commit-${push.key}`)
              .flex_none()
              .text_size(11)
              .text_color(t.dim)
              .tooltip([build.submitReason, build.commitHash].filter(Boolean).join("\n") || "No commit")
              .child(this.shortCommit(build.commitHash)),
          )
          .child(div().flex_1())
          .when(this.isWide(), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(build.author)))
          .child(
            div().id(`odb-age-${push.key}`).flex_none().text_size(11.5).text_color(t.dim).tooltip(dateText(when)).child(ago(when)),
          ),
      )
      .child(
        h_flex()
          .flex_wrap()
          .gap_x(12)
          .gap_y(2)
          .pl(20)
          .children(push.builds.map((b) => this.jobView(t, b))),
      );
  }

  errorBanner(t, source) {
    return h_flex()
      .gap(8)
      .items_center()
      .px(10)
      .py(6)
      .mt(6)
      .rounded(6)
      .bg(alpha(t.blocked, "18"))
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
      else if (!this.sources.length) empty = this.setupHint();
      else if (shown.some((s) => this.loads[s].loading)) empty = "Loading builds…";
      else if (this.search.trim() || this.projectFilter) empty = "No builds match these filters.";
      else if (failed.length === shown.length) return banners;
      else if (this.status === "all") empty = "No builds yet.";
      else empty = `No ${filterLabel(this.status).toLowerCase()} builds.`;
      return banners.child(div().px(8).py(16).text_size(12).text_color(t.muted).child(empty));
    }

    if (this.status === "all") return banners.children(pushRows(this.builds).map((push) => this.pushView(t, push)));

    const colors = { failed: t.blocked, running: t.working, passed: t.done };
    return banners.children(
      groupBuilds(this.builds, [...this.allBuilds, ...this.sources.flatMap((s) => this.loads[s].recent ?? [])]).map((group) =>
        v_flex()
          .child(this.heading(t, group.label, group.pushes.length, colors[group.key] ?? t.muted))
          .children(group.pushes.map((push) => this.pushView(t, push))),
      ),
    );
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
      bits.push(`updated ${pad(d.getHours())}:${pad(d.getMinutes())}`);
    }
    return bits.join(" · ");
  }

  render(cx) {
    const t = theme();
    return v_flex()
      .id("odb-builds")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .font_family(FONT)
      .on_size_change((size, cx) => {
        if (this.width !== size.width) {
          this.width = size.width;
          cx.notify();
        }
      })
      .child(this.renderHeader(t, cx))
      .when(this.searching, (el) => el.child(div().flex_none().px(12).pt(8).child(this.inputView(t))))
      .child(
        v_flex()
          .id("odb-rows")
          .flex_1()
          .min_h(0)
          .px(4)
          .pb(12)
          .overflow_y_scrollbar()
          .child(this.renderBody(t, cx)),
      )
      .child(
        h_flex()
          .id("odb-footer")
          .flex_none()
          .h(32)
          .pl(12)
          .pr(8)
          .gap(8)
          .items_center()
          .border_t(1)
          .border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(this.footerText()))
          .child(
            this.iconButton(t, "odb-refresh", "mods/builds/refresh.svg", "Refresh", false, (_e, cx) => this.refreshAll(cx)),
          ),
      );
  }
}
