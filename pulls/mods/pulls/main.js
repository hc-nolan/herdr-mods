// Pull requests from OneDev, GitHub and Forgejo for Herdr.
//
// A forge shows up when it is set up: OneDev from the `tod` CLI's config, GitHub from
// a signed-in `gh`, Forgejo from a login the `tea` CLI saved. Lists pulls in your own
// repositories, and any that involve you or want your review.
//
// Props: { sources: ["github"] } to show only some forges; api, web and configPath to
// point OneDev elsewhere; forgejo: { login, configPath } to pick a tea login.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Popover } from "gpui-base";
import { theme, checking, exec, home, readTextFile, window, props, settings } from "herdr";
import { onedev } from "./onedev.js";
import { github } from "./github.js";
import { forgejo } from "./forgejo.js";
import { activityDate, groupPulls, inTab, mergeable, methodLabel } from "./groups.js";

const LIMIT = 100;
// Ships with Herdr, so it is there whatever font the terminals use.
const FONT = "Geist Mono";

const STATUSES = [
  ["open", "Open"],
  ["merged", "Merged"],
  ["discarded", "Closed"],
  ["stale", "Stale"],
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

function statusLabel(status) {
  if (status === "OPEN") return "Open";
  if (status === "MERGED") return "Merged";
  if (status === "DISCARDED") return "Closed";
  return String(status || "").toLowerCase();
}

export default class Pulls extends View {
  init(_props, cx) {
    const p = props() || {};
    this.width = null;

    this.status = STATUSES.some(([v]) => v === p.status) ? p.status : "open";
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
    // The one pull being merged or asked about: { id, stage: "asking" | "ready" | "merging" | "failed", method, error }.
    this.merging = null;
    this.allPulls = [];
    this.pulls = [];
    this.updatedAt = null;
    // When the tabs were last split, so the list and the footer agree on what is stale.
    this.now = Date.now();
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

  resetLoads() {
    for (const source of this.sources) {
      this.seqs[source] = (this.seqs[source] ?? 0) + 1;
      this.loads[source] = { pulls: [], loading: true, error: null, capped: false };
    }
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
      this.loads[s] = { pulls: [], loading: true, error: null, capped: false };
    }
    this.sources = sources;
    if (!sources.includes(this.sourceFilter) || sources.length < 2) this.sourceFilter = null;
    this.detected = true;
    this.collect();
    cx.notify();
    for (const s of added) this.refresh(s, cx);
  }

  /** First click: find out how it would merge, and ask. */
  askMerge(pr, cx) {
    if (this.merging?.stage === "merging") return;
    const asked = (this.merging = { id: pr.id, stage: "asking" });
    cx.notify();
    cx.spawn(async (cx) => {
      let next;
      try {
        next = { id: pr.id, stage: "ready", method: await this.provider(pr.source).mergeMethod(pr) };
      } catch (e) {
        next = { id: pr.id, stage: "failed", error: String(e?.message || e) };
      }
      if (this.merging !== asked) return;
      this.merging = next;
      cx.notify();
    });
  }

  confirmMerge(pr, cx) {
    if (this.merging?.id !== pr.id || this.merging.stage !== "ready") return;
    const { method } = this.merging;
    this.merging = { id: pr.id, stage: "merging", method };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.provider(pr.source).merge(pr, method);
        this.merging = null;
        const load = this.loads[pr.source];
        this.loads[pr.source] = { ...load, pulls: load.pulls.filter((x) => x.id !== pr.id) };
        this.collect();
        this.refresh(pr.source, cx);
      } catch (e) {
        this.merging = { id: pr.id, stage: "failed", error: String(e?.message || e) };
        // A push since the list was loaded is refused: reload, so Retry asks about what is there now.
        this.refresh(pr.source, cx);
      }
      cx.notify();
    });
  }

  cancelMerge(cx) {
    this.merging = null;
    cx.notify();
  }

  link(t, id, label, color, onClick) {
    return div()
      .id(id)
      .flex_none()
      .text_color(color)
      .cursor_pointer()
      .hover((s) => s.text_color(t.accent))
      .on_click(onClick)
      .child(label);
  }

  mergeControls(t, pr) {
    const state = this.merging?.id === pr.id ? this.merging : null;
    const start = () => this.link(t, `od-merge-${pr.id}`, state ? "Retry" : "Merge", t.muted, (_e, cx) => this.askMerge(pr, cx));
    if (!state) return start();
    if (state.stage === "asking") return div().flex_none().child("Checking…");
    if (state.stage === "merging") return div().flex_none().child("Merging…");
    const cancel = this.link(t, `od-merge-cancel-${pr.id}`, "Cancel", t.muted, (_e, cx) => this.cancelMerge(cx));
    const go = state.stage === "ready"
      ? this.link(t, `od-merge-go-${pr.id}`, `${methodLabel(state.method)} into ${pr.targetBranch || "base"}?`, t.foreground, (_e, cx) => this.confirmMerge(pr, cx))
      : start();
    return h_flex().flex_none().gap(8).child(go).child(cancel);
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

  async reload(source, cx) {
    const seq = ++this.seqs[source];
    this.started[source] = Date.now();
    let next;
    try {
      const { pulls, capped, error } = await this.provider(source).list(this.status === "stale" ? "open" : this.status, LIMIT);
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

  /** A source's pulls that belong in this tab. */
  listed(source) {
    return inTab(this.loads[source].pulls, this.status, this.now);
  }

  /** One list out of every source, latest activity first. */
  collect() {
    const time = (pr) => new Date(activityDate(pr) ?? 0).getTime() || 0;
    this.now = Date.now();
    this.allPulls = this.sources.flatMap((s) => this.listed(s)).sort((a, b) => time(b) - time(a));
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
    if (this.merging?.stage !== "merging") this.merging = null;
    const sameFetch = [this.status, value].every((s) => s === "open" || s === "stale");
    this.status = value;
    this.projectFilter = null;
    this.filterOpen = false;
    if (sameFetch) {
      this.collect();
      cx.notify();
      return;
    }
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
    this.filterOpen = false;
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
    const fork = pr.sourcePath !== pr.path ? `${pr.sourcePath}:` : "";
    return `${fork}${pr.sourceBranch || "?"} → ${pr.targetBranch || "?"}`;
  }

  /** The target only when it isn't the usual one: nearly every pull goes to main. */
  shortBranch(pr) {
    return /^(main|master)$/.test(pr.targetBranch) ? pr.sourceBranch || "?" : this.branchText(pr);
  }

  activityFull(pr) {
    return [pr.lastActivity?.description, dateText(activityDate(pr))].filter(Boolean).join(" · ");
  }

  openPr(pr, cx) {
    cx.open_url(pr.url);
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
            STATUSES.map(([value, label]) => {
              const active = this.status === value;
              return h_flex()
                .id(`od-status-${value}`)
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
        this.iconButton(t, "od-search", "mods/workspace-chrome/search.svg", "Search", this.searching, (_e, cx) =>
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
    return Popover.new("od-filter")
      .open(this.filterOpen)
      .on_open_change((open, cx) => {
        this.filterOpen = open;
        cx.notify();
      })
      .anchor("top_right")
      .trigger(this.iconButton(t, "od-filter-button", "mods/pulls/filter.svg", "Filter", active))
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
    const count = (source) => this.allPulls.filter((x) => x.source === source).length;
    const projects = this.projectOptions();
    return v_flex()
      .id("od-filter-menu")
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
            this.option(t, "od-source-all", "All sources", this.allPulls.length, !this.sourceFilter, (_e, cx) =>
              this.setSource(null, cx),
            ),
          )
          .children(
            this.sources.map((source) =>
              this.option(t, `od-source-${source}`, this.sourceLabel(source), count(source), this.sourceFilter === source, (_e, cx) =>
                this.setSource(source, cx),
              ),
            ),
          ),
      )
      .child(heading("Project"))
      .child(
        v_flex()
          .id("od-projects")
          .max_h(280)
          .overflow_y_scrollbar()
          .child(
            this.option(t, "od-project-all", "All projects", "", !this.projectFilter, (_e, cx) => this.setProject(null, cx)),
          )
          .children(
            projects.map(([path, n], i) =>
              this.option(t, `od-project-${i}`, path, n, this.projectFilter === path, (_e, cx) => this.setProject(path, cx)),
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
                  .id(`od-open-all-${source}`)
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

  checksView(t, pr) {
    const slot = h_flex().id(`od-checks-${pr.id}`).size(12).flex_none().items_center().justify_center();
    const badge = slot.tooltip(`Checks ${pr.checks}`).accessibility_label(`Checks ${pr.checks}`);
    if (pr.checks === "pending") return badge.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
    if (pr.checks === "failed") return badge.child(this.icon(t, "mods/workspace-chrome/x.svg", 12, t.blocked));
    return badge.child(div().size(7).rounded_full().bg(t.done));
  }

  rowView(t, pr) {
    const comments = pr.commentCount ?? 0;
    const branch = this.branchText(pr);
    return h_flex()
      .id(`od-row-${pr.id}`)
      .gap(8)
      .items_start()
      .px(8)
      .py(5)
      .rounded(6)
      .hover((s) => s.bg(t.hover))
      .child(div().pt(3).child(this.icon(t, `mods/pulls/${pr.source}.svg`)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            h_flex()
              .id(`od-title-${pr.id}`)
              .gap(10)
              .items_center()
              .cursor_pointer()
              .hover((s) => s.text_color(t.accent))
              .tooltip(`${pr.title}\nOpen in ${this.sourceLabel(pr.source)}`)
              .on_click((_e, cx) => this.openPr(pr, cx))
              .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(pr.title))
              .when(pr.status === "OPEN" && !!pr.checks, (el) => el.child(this.checksView(t, pr)))
              .child(
                div()
                  .id(`od-age-${pr.id}`)
                  .flex_none()
                  .text_size(11.5)
                  .text_color(t.dim)
                  .tooltip(this.activityFull(pr))
                  .child(ago(activityDate(pr))),
              ),
          )
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .text_size(11)
              .text_color(t.dim)
              .child(this.projectLink(t, `od-proj-${pr.id}`, pr.path, `${pr.path.split("/").at(-1)} #${pr.number}`))
              .child(
                div().id(`od-branch-${pr.id}`).flex_1().min_w(0).truncate().tooltip(branch).child(this.shortBranch(pr)),
              )
              .when(comments > 0 && this.isWide(), (el) =>
                el.child(div().flex_none().child(`${comments} comment${comments === 1 ? "" : "s"}`)),
              )
              .child(div().flex_none().max_w(110).truncate().child(pr.author))
              .when(mergeable(pr), (el) => el.child(this.mergeControls(t, pr))),
          )
          .when(this.merging?.id === pr.id && this.merging.stage === "failed", (el) =>
            el.child(div().text_size(11).text_color(t.blocked).child(this.merging.error)),
          ),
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
      const label = STATUSES.find(([v]) => v === this.status)[1];
      const colors = { ready: t.foreground, auto: t.accent, merged: t.done, discarded: t.blocked };
      return body.children(
        groupPulls(this.pulls, this.status, label).map((group) =>
          v_flex()
            .child(this.heading(t, group.label, group.pulls.length, colors[group.key] ?? t.muted))
            .children(group.pulls.map((pr) => this.rowView(t, pr))),
        ),
      );
    }
    let empty;
    if (!this.detected) empty = "Loading pull requests…";
    else if (!this.sources.length) empty = this.setupHint();
    else if (waiting.length) empty = "Loading pull requests…";
    else if (this.search.trim() || this.projectFilter) empty = "No pulls match these filters.";
    else if (failed.length === shown.length) return body;
    else empty = `No ${this.statusWord()} pull requests${failed.length || this.sourceFilter ? ` on ${shown.filter((s) => !failed.includes(s)).map((x) => this.sourceLabel(x)).join(" or ")}` : ""}${this.staleNote(shown)}.`;
    return body.child(div().px(8).py(16).text_size(12).text_color(t.muted).child(empty));
  }

  /** Where the open pulls went, for an Open tab that has none. */
  staleNote(shown) {
    if (this.status !== "open") return "";
    const n = shown.reduce((sum, s) => sum + inTab(this.loads[s].pulls, "stale", this.now).length, 0);
    return n ? `; ${n} ${n === 1 ? "is" : "are"} in Stale` : "";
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
    const total = shown.reduce((n, s) => n + this.listed(s).length, 0);
    const all = `${shown.some((s) => this.loads[s].capped) ? "latest " : ""}${total} ${this.statusWord()} ${total === 1 ? "pull" : "pulls"}`;
    bits.push(this.pulls.length === total ? all : `${this.pulls.length} shown of ${all}`);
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
      .id("od-pulls")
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
          .id("od-rows")
          .flex_1()
          .min_h(0)
          .px(4)
          .pb(12)
          .overflow_y_scrollbar()
          .child(this.renderBody(t, cx)),
      )
      .child(
        h_flex()
          .id("od-footer")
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
            this.iconButton(t, "od-refresh", "mods/pulls/refresh.svg", "Refresh", false, (_e, cx) => this.refreshAll(cx)),
          ),
      );
  }
}
