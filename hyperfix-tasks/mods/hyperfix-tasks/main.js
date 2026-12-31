// Hyperfix tasks overview for Herdr.
//
// Reads the tasks module's REST API with the same API key the Hyperfix MCP server
// uses (~/.config/hyperfix/mcp-token). The instance's address comes from
// ~/.config/hyperfix/url; pass props
// { api: "http://localhost:8000/api/tasks", web: "http://localhost:3000" }
// to a tab.new command to point it at a local stack instead.
//
// The filter bar mirrors the web UI: pills with Is / Is not, or the same filter as
// query text. query.js translates between the two.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Popover } from "gpui-base";
import { theme, checking, home, readTextFile, window, props, settings, focused } from "herdr";
import * as Q from "./query.js";
import { loadView, saveView } from "./view-state.js";

const SORTS = [
  ["queue", "Queue"],
  ["due", "Due date"],
  ["priority", "Priority"],
  ["created", "Newest"],
  ["updated", "Recently updated"],
];

const PRIORITIES = [
  [4, "Urgent"],
  [3, "High"],
  [2, "Medium"],
  [1, "Low"],
  [0, "None"],
];

const FILTERS = [
  ["project", "Project"],
  ["status", "Status"],
  ["priority", "Priority"],
  ["label", "Labels"],
  ["module", "Module"],
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const KEY_RE = /^[A-Z][A-Z0-9]{1,9}-\d+$/i;

/** Wide-table column widths, shared by the header and the rows. */
const COL = { queue: 64, key: 84, labels: 170, module: 100, priority: 92, due: 84, status: 124 };

const unique = (list) => [...new Set(list)];

function alpha(hex, suffix = "22") {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex + suffix : hex;
}

function icon(name, size, color) {
  return svg(`mods/hyperfix-tasks/icons/${name}.svg`).size(size).flex_none().text_color(color);
}

function projectName(project) {
  return project.key === "INBOX" ? "General" : project.name;
}

function priorityLabel(value) {
  return PRIORITIES.find(([n]) => n === value)?.[1] ?? "None";
}

function priorityColor(value, t) {
  if (value === 4) return t.blocked;
  if (value === 3) return t.working;
  if (value === 2) return t.accent;
  if (value === 1) return t.muted;
  return t.dim;
}

function statusColor(category, t) {
  if (category === "blocked") return t.blocked;
  if (category === "active") return t.accent;
  return t.muted;
}

function encodeQuery(params) {
  return params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

/** `2026-11-27` as `Today`, `Tomorrow`, `Nov 27`, or with the year when it is another one. */
function dueLabel(ticket) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ticket.due_date ?? "");
  if (!match) return null;
  const [y, m, d] = match.slice(1).map(Number);
  const now = new Date();
  const days = Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000,
  );
  const day =
    days === 0
      ? "Today"
      : days === 1
        ? "Tomorrow"
        : days === -1
          ? "Yesterday"
          : `${MONTHS[m - 1]} ${d}${y === now.getFullYear() ? "" : `, ${y}`}`;
  return ticket.due_time ? `${day} ${String(ticket.due_time).slice(0, 5)}` : day;
}

export default class HyperfixTasks extends View {
  init(_props, cx) {
    const p = props() || {};
    this.apiBase = p.api ? String(p.api).replace(/\/+$/, "") : null;
    this.webBase = p.web ? String(p.web).replace(/\/+$/, "") : null;
    this.urlPath = `${home()}/.config/hyperfix/url`;
    this.tokenPath = String(p.tokenPath || `${home()}/.config/hyperfix/mcp-token`);
    this.bare = !!p.bare;
    this.token = null;
    this.width = null;

    this.tickets = [];
    this.total = 0;
    this.loading = true;
    this.refreshing = false;
    this.error = null;
    this.queryError = null;
    this.actionError = null;
    this.updatedAt = null;
    this.loadSeq = 0;
    this.metaSeq = 0;

    this.projects = [];
    this.statuses = [];
    this.labels = [];
    this.modules = [];
    this.metaLoaded = false;
    this.spec = Q.filterSpec({});

    // One filter, two editors: `mode` says which one is on screen.
    this.filter = { values: Q.emptyValues(this.spec), query: undefined };
    this.mode = "filters";
    this.showBacklog = true;
    this.showCompleted = false;
    this.sort = "queue";

    // The open menu: "sort", "filter:<kind>" or "edit:<ticket id>:<field>".
    this.menu = null;
    this.excluding = false;
    this.focusedInput = null;
    this.expanded = new Set();
    this.subtasks = {};
    this.subtaskSeq = {};
    this.mutating = false;

    this.search = "";
    this.searchInput = this.textInput("search", "Search or ticket key", 250, (value, cx) => {
      if (this.search === value) return;
      this.search = value;
      this.update(cx);
    });
    this.queryInput = this.textInput("query", "project != INBOX and priority >= 3", 500, (value, cx) => {
      const query = value.trim() || undefined;
      if (this.mode !== "query" || this.filter.query === query) return;
      this.filter = { ...this.filter, query };
      this.queryError = null;
      this.update(cx);
    });
    this.pickerInput = InputState.new({ placeholder: "Search" });
    this.pickerInput.on("change", (_e, cx) => cx.notify());

    if (checking()) return;

    this.restoreView();

    cx.timer.every(15000, (cx) => {
      if (window()?.visible === false) return;
      if (!this.metaLoaded) this.loadMeta(cx);
      this.reload(cx);
    });
    cx.spawn(async (cx) => {
      await this.loadMeta(cx);
      await this.reload(cx);
    });
  }

  /** A text field that applies its value on Enter, or once typing has paused. */
  textInput(name, placeholder, delay, apply) {
    const input = InputState.new({ placeholder });
    input.on("change", (_e, cx) => {
      const value = input.value();
      cx.notify();
      cx.timer.after(delay, (cx) => {
        if (input.value() === value) apply(value, cx);
      });
    });
    input.on("submit", (_e, cx) => apply(input.value(), cx));
    input.on("focus", (_e, cx) => {
      this.focusedInput = name;
      cx.notify();
    });
    input.on("blur", (_e, cx) => {
      if (this.focusedInput === name) this.focusedInput = null;
      cx.notify();
    });
    return input;
  }

  /**
   * Where this copy's view is saved. A mod isn't told its tab, but it starts when
   * first shown, so that is the focused one. The layout's side panel (`bare`) is one
   * copy for the whole window, so it keeps a view per space instead.
   */
  viewKey() {
    const at = focused();
    if (this.bare) return { tab: `panel:${at?.space}` };
    return { tab: at?.tab, space: at?.space };
  }

  /** Take up what was shown here before, or the defaults. */
  restoreView() {
    this.at = this.viewKey();
    const view = loadView(localStorage, this.at) ?? {};
    this.filter = { values: { ...Q.emptyValues(this.spec), ...view.filter?.values }, query: view.filter?.query };
    this.mode = view.mode === "query" ? "query" : "filters";
    this.showBacklog = view.showBacklog !== false;
    this.showCompleted = view.showCompleted === true;
    this.sort = SORTS.some(([key]) => key === view.sort) ? view.sort : "queue";
    this.search = String(view.search ?? "");
    this.searchInput.set_value(this.search);
    this.queryInput.set_value(this.mode === "query" ? (this.filter.query ?? "") : "");
  }

  /** Redraw now, then fetch the list the new filters ask for. */
  update(cx) {
    const { filter, mode, showBacklog, showCompleted, sort, search } = this;
    saveView(localStorage, this.at, { filter, mode, showBacklog, showCompleted, sort, search });
    cx.notify();
    cx.spawn(async (cx) => {
      await this.reload(cx);
    });
  }

  async readToken() {
    if (this.token) return this.token;
    const text = await readTextFile(this.tokenPath);
    if (!text || !text.trim()) {
      throw new Error(`No Hyperfix API key at ${this.tokenPath}`);
    }
    const raw = text.trim();
    // The shared MCP token file stores the full header value ("Bearer hfx_…");
    // accept a bare key too.
    this.token = /^Bearer\s+/i.test(raw) ? raw : `Bearer ${raw}`;
    return this.token;
  }

  /** Fill in whichever address the props left out from the config file. */
  async readUrl() {
    if (this.apiBase && this.webBase) return;
    let text = "";
    try {
      text = await readTextFile(this.urlPath);
    } catch {
      // No file: said below.
    }
    const url = String(text ?? "").trim().replace(/\/+$/, "");
    if (url) {
      this.apiBase ??= `${url}/api/tasks`;
      this.webBase ??= url;
    } else if (!this.apiBase) {
      throw new Error(`No Hyperfix URL at ${this.urlPath}`);
    }
  }

  async api(path, options = {}) {
    await this.readUrl();
    const token = await this.readToken();
    const headers = {
      Authorization: token,
      Accept: "application/json",
    };
    let body;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    const res = await fetch(`${this.apiBase}${path}`, {
      method: options.method || "GET",
      headers,
      body,
    });
    if (!res.ok) {
      // A rotated key is read again on the next request.
      if (res.status === 401) this.token = null;
      let detail = "";
      try {
        const text = await res.text();
        try {
          const parsed = JSON.parse(text);
          const d = parsed?.detail;
          detail = typeof d === "string" ? d : d?.message || JSON.stringify(d ?? parsed);
        } catch {
          detail = text;
        }
      } catch {
        detail = "";
      }
      const error = new Error(`${res.status}${detail ? ` ${String(detail).slice(0, 240)}` : ""}`);
      error.status = res.status;
      error.detail = String(detail);
      throw error;
    }
    if (res.status === 204) return null;
    return res.json();
  }

  async loadMeta(cx) {
    const seq = ++this.metaSeq;
    try {
      const [projects, statuses, labels, modules] = await Promise.all([
        this.api("/projects?limit=200"),
        this.api("/workflow"),
        this.api("/labels?limit=200"),
        this.api("/modules"),
      ]);
      if (seq !== this.metaSeq) return;
      this.projects = projects?.items ?? [];
      this.statuses = Array.isArray(statuses) ? statuses : [];
      this.labels = labels?.items ?? [];
      this.modules = Array.isArray(modules) ? modules : [];
      this.spec = Q.filterSpec({
        project: this.projects.map((p) => p.key),
        status: unique(this.statuses.map((s) => s.key)),
        label: this.labels.map((l) => l.name),
        module: this.modules,
      });
      this.metaLoaded = true;
    } catch (e) {
      if (seq !== this.metaSeq) return;
      // Ticket list loading reports the same connection/auth error; the poll retries metadata.
    }
    cx.notify();
  }

  /** Every status key that shares a name with one of `keys`: one choice to a person. */
  statusKeysLike(keys) {
    const name = (s) => s.name.trim().toLowerCase();
    const names = new Set(this.statuses.filter((s) => keys.includes(s.key)).map(name));
    return unique([...keys, ...this.statuses.filter((s) => names.has(name(s))).map((s) => s.key)]);
  }

  listParams(search) {
    const { values, query } = this.filter;
    const params = [["limit", 200], ["offset", 0], ["sort", this.sort]];
    const picksStatus = values.status.length > 0 || Q.queryPicksStatus(query, this.spec);
    if (!this.showCompleted && !picksStatus) params.push(["category", "open"]);
    if (!this.showBacklog && !picksStatus) params.push(["hide_backlog", "true"]);
    if (search) params.push(["q", search]);
    else params.push(["top_level", "true"]);
    for (const key of values.project) {
      const project = this.projects.find((p) => p.key === key);
      if (project) params.push(["project_id", project.id]);
    }
    for (const key of this.statusKeysLike(values.status)) params.push(["status", key]);
    for (const kind of ["priority", "label", "module"]) {
      for (const value of values[kind]) params.push([kind, value]);
    }
    if (query) params.push(["query", query]);
    return params;
  }

  async reload(cx) {
    const seq = ++this.loadSeq;
    let ok = false;
    const search = this.search.trim();
    const key = KEY_RE.test(search) ? search.toUpperCase() : null;
    if (!this.tickets.length) {
      this.loading = true;
      cx.notify();
    }
    try {
      let data;
      if (key) {
        try {
          const task = await this.api(`/tasks/by-key/${encodeURIComponent(key)}`);
          data = { items: [task], total: 1 };
        } catch (e) {
          if (e?.status === 404) data = { items: [], total: 0 };
          else throw e;
        }
      } else {
        data = await this.api(`/tasks?${encodeQuery(this.listParams(search))}`);
      }
      if (seq !== this.loadSeq) return;
      this.tickets = data?.items ?? [];
      this.total = data?.total ?? this.tickets.length;
      this.error = null;
      this.queryError = null;
      this.updatedAt = new Date();
      ok = true;
    } catch (e) {
      if (seq !== this.loadSeq) return;
      // A query the API can't read is a typo to fix in the box, not a failed refresh.
      const typo = e?.status === 422 && /field 'query' with value '[\s\S]*'\.\s*([\s\S]+)$/.exec(e.detail);
      this.queryError = typo ? typo[1] : null;
      this.error = typo ? null : String(e?.message || e);
    } finally {
      if (seq === this.loadSeq) {
        this.loading = false;
        cx.notify();
      }
    }
    if (ok && seq === this.loadSeq && this.expanded.size) await this.refreshSubtasks(cx);
  }

  async refreshAll(cx) {
    this.refreshing = true;
    cx.notify();
    try {
      await this.loadMeta(cx);
      await this.reload(cx);
    } finally {
      this.refreshing = false;
      cx.notify();
    }
  }

  async refreshSubtasks(cx) {
    await Promise.all([...this.expanded].map((id) => this.loadSubtasks(id, cx, true)));
  }

  async loadSubtasks(parentId, cx, quiet = false) {
    const old = this.subtasks[parentId];
    const seq = (this.subtaskSeq[parentId] ?? 0) + 1;
    this.subtaskSeq[parentId] = seq;
    if (!quiet || !old?.items?.length) {
      this.subtasks = { ...this.subtasks, [parentId]: { state: "loading", items: old?.items ?? [] } };
      cx.notify();
    }
    const params = [["parent_id", parentId], ["limit", 200]];
    if (!this.showCompleted) params.push(["category", "open"]);
    if (!this.showBacklog) params.push(["hide_backlog", "true"]);
    try {
      const data = await this.api(`/tasks?${encodeQuery(params)}`);
      if (this.subtaskSeq[parentId] !== seq) return;
      this.subtasks = {
        ...this.subtasks,
        [parentId]: { state: "ready", items: data?.items ?? [] },
      };
    } catch (e) {
      if (this.subtaskSeq[parentId] !== seq) return;
      if (quiet && old?.items?.length) return;
      this.subtasks = {
        ...this.subtasks,
        [parentId]: { state: "error", error: String(e?.message || e), items: [] },
      };
    }
    cx.notify();
  }

  async toggleSubtasks(ticket, cx) {
    if (this.expanded.has(ticket.id)) {
      this.expanded.delete(ticket.id);
      cx.notify();
      return;
    }
    this.expanded.add(ticket.id);
    cx.notify();
    await this.loadSubtasks(ticket.id, cx);
  }

  async patchTicket(ticket, body, cx) {
    if (this.mutating) return;
    this.mutating = true;
    this.menu = null;
    this.actionError = null;
    cx.notify();
    try {
      await this.api(`/tasks/${ticket.id}`, { method: "PATCH", body });
      await this.reload(cx);
    } catch (e) {
      this.actionError = `Couldn't save ${ticket.key}: ${String(e?.message || e)}`;
    } finally {
      this.mutating = false;
      cx.notify();
    }
  }

  queueNeighbours(ticket) {
    const queued = this.tickets
      .filter((t) => t.status_category !== "closed")
      .sort((a, b) => (a.queue_position - b.queue_position) || (a.id - b.id));
    const i = queued.findIndex((t) => t.id === ticket.id);
    return {
      up: i > 0 ? queued[i - 1] : null,
      down: i >= 0 && i < queued.length - 1 ? queued[i + 1] : null,
    };
  }

  async moveQueue(ticket, up, cx) {
    if (this.mutating) return;
    const neighbour = up ? this.queueNeighbours(ticket).up : this.queueNeighbours(ticket).down;
    if (!neighbour) return;
    this.mutating = true;
    this.actionError = null;
    cx.notify();
    try {
      await this.api(`/tasks/${ticket.id}/queue`, {
        method: "POST",
        body: { position: neighbour.queue_position },
      });
      await this.reload(cx);
    } catch (e) {
      this.actionError = `Couldn't reorder ${ticket.key}: ${String(e?.message || e)}`;
    } finally {
      this.mutating = false;
      cx.notify();
    }
  }

  noWebUrl(cx) {
    this.actionError = `No web address: write it to ${this.urlPath} or pass the web prop`;
    cx.notify();
  }

  openTicket(ticket, cx) {
    if (!this.webBase) return this.noWebUrl(cx);
    cx.open_url(`${this.webBase}/tasks/tickets/${encodeURIComponent(ticket.key)}`);
  }

  openNewTicket(cx) {
    if (!this.webBase) return this.noWebUrl(cx);
    cx.open_url(`${this.webBase}/tasks?new=1`);
  }

  statusName(key) {
    return this.statuses.find((s) => s.key === key)?.name ?? key;
  }

  statusChoicesFor(ticket) {
    const own = this.statuses.filter((s) => s.project_id === ticket.project_id);
    const list = own.length ? own : this.statuses.filter((s) => s.project_id == null);
    if (!list.length) return [{ value: ticket.status, label: this.statusName(ticket.status) }];
    return list.map((s) => ({ value: s.key, label: s.name, category: s.category }));
  }

  // ---- filters ----

  /** A pill's choices. `values` holds more than one key when several statuses share a name. */
  filterOptions(kind, t) {
    if (kind === "project") {
      return this.projects.map((p) => ({ values: [p.key], label: projectName(p), hint: p.key }));
    }
    if (kind === "status") {
      const seen = new Map();
      for (const s of this.statuses) {
        const name = s.name.trim().toLowerCase();
        if (seen.has(name)) seen.set(name, { ...seen.get(name), values: unique([...seen.get(name).values, s.key]) });
        else seen.set(name, { values: [s.key], label: s.name, mark: this.statusDot(t, s.category) });
      }
      return [...seen.values()];
    }
    if (kind === "priority") {
      return PRIORITIES.map(([value, label]) => ({ values: [value], label, mark: this.priorityBars(t, value) }));
    }
    if (kind === "label") {
      return this.labels.map((l) => ({ values: [l.name], label: l.name, mark: this.labelDot(t, l) }));
    }
    return this.modules.map((m) => ({ values: [m], label: m }));
  }

  toggleFilter(kind, option, cx) {
    const has = (list) => option.values.some((v) => list.includes(v));
    const without = (list) => list.filter((v) => !option.values.includes(v));
    const include = this.filter.values[kind];
    const exclude = Q.excludedValues(this.filter, this.spec)[kind];
    // A value sits on one side only: is and is not the same thing would match nothing.
    const nextInclude = this.excluding || has(include) ? without(include) : [...include, ...option.values];
    const nextExclude = !this.excluding || has(exclude) ? without(exclude) : [...exclude, ...option.values];
    this.setFilter(kind, nextInclude, nextExclude, cx);
  }

  setFilter(kind, include, exclude, cx) {
    const next = Q.setExcluded(
      { ...this.filter, values: { ...this.filter.values, [kind]: include } },
      this.spec,
      kind,
      exclude,
    );
    if (!next) {
      this.actionError = "That filter is too long. Remove an exclusion first.";
      cx.notify();
      return;
    }
    this.filter = next;
    this.update(cx);
  }

  resetFilters(cx) {
    this.filter = { values: Q.emptyValues(this.spec), query: undefined };
    this.queryError = null;
    this.queryInput.set_value("");
    this.update(cx);
  }

  hasFilters() {
    return !!this.filter.query || FILTERS.some(([kind]) => this.filter.values[kind].length > 0);
  }

  /** Swap editors, carrying the filter across so neither side loses anything. */
  switchMode(mode, cx) {
    if (mode === this.mode) return;
    this.menu = null;
    if (mode === "query") {
      const query = Q.queryFromFilters(this.filter, this.spec);
      if (query.length > Q.MAX_QUERY) {
        this.actionError = `These filters are too long to write as a query (${Q.MAX_QUERY} characters at most).`;
        cx.notify();
        return;
      }
      this.filter = { values: Q.emptyValues(this.spec), query: query || undefined };
      this.queryInput.set_value(query);
      this.mode = mode;
      this.queryInput.focus();
    } else {
      // Read the box itself: the last keystrokes may not have been applied yet.
      this.filter = Q.filtersFromQuery(this.queryInput.value().trim(), this.spec);
      this.mode = mode;
    }
    this.update(cx);
  }

  // ---- small parts ----

  isCompact() {
    const zoom = Number(settings()?.zoom) || 1;
    if (this.width == null) return false;
    return this.width / zoom < 1000;
  }

  mono() {
    return settings()?.font_family || "JetBrains Mono";
  }

  statusDot(t, category) {
    if (category === "closed") {
      return h_flex().size(8).flex_none().items_center().justify_center().child(icon("check", 12, t.muted));
    }
    const color = statusColor(category, t);
    const solid = category === "active" || category === "blocked";
    return div()
      .size(8)
      .flex_none()
      .rounded_full()
      .border(1.5)
      .border_color(category === "backlog" ? t.dim : color)
      .when(solid, (el) => el.bg(color));
  }

  labelDot(t, label) {
    return div().size(7).flex_none().rounded_full().bg(label.color || t.dim);
  }

  /** Signal bars: filled up to the priority, faint above it. */
  priorityBars(t, value) {
    const color = priorityColor(value, t);
    return h_flex()
      .h(11)
      .flex_none()
      .items_end()
      .gap(1.5)
      .children(
        [4, 6, 8.5, 11].map((height, i) =>
          div().w(2.5).h(height).rounded(1).bg(i < value ? color : alpha(t.muted, "40")),
        ),
      );
  }

  iconButton(t, id, name, tip, onClick, opts = {}) {
    const size = opts.size ?? 28;
    const glyph = icon(name, opts.icon ?? 14, opts.color ?? t.muted);
    return h_flex()
      .id(id)
      .size(size)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(opts.rounded ?? 6)
      .cursor_pointer()
      .role("button")
      .accessibility_label(tip)
      .tooltip(tip)
      .hover((s) => s.bg(t.hover))
      .on_click(onClick)
      .child(opts.spin ? glyph.spin(900) : glyph);
  }

  segmented(t, id, options, current, onPick) {
    return h_flex()
      .flex_none()
      .p(2)
      .gap(2)
      .rounded(7)
      .bg(t.raised)
      .children(
        options.map(([value, label]) => {
          const on = value === current;
          return h_flex()
            .id(`${id}-${value}`)
            .flex_1()
            .h(22)
            .px(9)
            .items_center()
            .justify_center()
            .rounded(5)
            .text_size(12)
            .whitespace_nowrap()
            .cursor_pointer()
            .role("button")
            .accessibility_label(label)
            .text_color(on ? t.foreground : t.muted)
            .when(on, (el) => el.bg(t.selected))
            .when(!on, (el) => el.hover((s) => s.text_color(t.foreground)))
            .on_click((_e, cx) => onPick(value, cx))
            .child(label);
        }),
      );
  }

  /** A framed one-line input with a leading icon. */
  field(t, name, input, glyph, opts = {}) {
    const border = opts.error ? t.blocked : this.focusedInput === name ? t.accent : t.border;
    return h_flex()
      .h(opts.h ?? 30)
      .min_w(0)
      .items_center()
      .gap(7)
      .pl(9)
      .pr(4)
      .rounded(7)
      .border_1()
      .border_color(border)
      .bg(t.surface)
      .child(icon(glyph, 13, t.dim))
      .child(
        Input.new(input)
          .flex_1()
          .min_w(0)
          .text_size(12.5)
          .text_color(t.foreground)
          .when(!!opts.mono, (el) => el.font_family(this.mono()).text_size(12)),
      )
      .when(!!input.value(), (el) =>
        el.child(
          this.iconButton(
            t,
            `hf-${name}-clear`,
            "x",
            "Clear",
            (_e, cx) => {
              input.set_value("");
              opts.onClear(cx);
            },
            { size: 20, icon: 11, rounded: 5, color: t.dim },
          ),
        ),
      );
  }

  // ---- menus ----

  setMenu(menu, cx) {
    this.menu = menu;
    if (menu?.startsWith("filter:")) {
      const kind = menu.slice(7);
      this.excluding =
        !this.filter.values[kind].length && Q.excludedValues(this.filter, this.spec)[kind].length > 0;
      this.pickerInput.set_value("");
    }
    cx.notify();
  }

  /** `trigger` with an anchored menu; `content` runs only while it is open. */
  popover(t, menu, trigger, content, opts = {}) {
    const open = this.menu === menu;
    return Popover.new(`hf-menu-${menu}`)
      .anchor(opts.anchor ?? "top_left")
      .open(open)
      .on_open_change((next, cx) => {
        if (next) this.setMenu(menu, cx);
        else if (this.menu === menu) this.setMenu(null, cx);
      })
      .trigger(trigger)
      .content(
        !open
          ? div()
          : v_flex()
              .mt(4)
              .w(opts.w ?? 210)
              .p(4)
              .gap(1)
              .rounded(9)
              .border_1()
              .border_color(t.input)
              .bg(t.popover)
              .shadow_lg()
              .text_color(t.foreground)
              .children(content()),
      );
  }

  menuItem(t, id, item, onClick) {
    return h_flex()
      .id(id)
      .h(28)
      .flex_none()
      .px(8)
      .gap(8)
      .items_center()
      .rounded(6)
      .text_size(12.5)
      .cursor_pointer()
      .role("button")
      .accessibility_label(item.label)
      .hover((s) => s.bg(t.hover))
      .on_click(onClick)
      .when(!!item.mark, (el) => el.child(h_flex().w(15).flex_none().justify_center().child(item.mark)))
      .child(div().flex_1().min_w(0).truncate().child(item.label))
      .when(!!item.hint, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.hint)))
      .child(div().w(14).flex_none().when(!!item.on, (el) => el.child(icon("check", 13, t.accent))));
  }

  menuHeading(t, text) {
    return div().px(8).pt(6).pb(3).text_size(11).text_color(t.dim).child(text);
  }

  filterMenu(t, kind, label) {
    const options = this.filterOptions(kind, t);
    const picked = this.excluding
      ? Q.excludedValues(this.filter, this.spec)[kind]
      : this.filter.values[kind];
    const searchable = options.length > 7;
    const wanted = searchable ? this.pickerInput.value().trim().toLowerCase() : "";
    const shown = options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(wanted));
    return [
      div()
        .p(2)
        .pb(4)
        .child(
          this.segmented(t, "hf-polarity", [["is", "Is"], ["not", "Is not"]], this.excluding ? "not" : "is", (v, cx) => {
            this.excluding = v === "not";
            cx.notify();
          }),
        ),
      ...(searchable
        ? [
            h_flex()
              .h(28)
              .flex_none()
              .px(8)
              .gap(7)
              .mb(3)
              .items_center()
              .border_b(1)
              .border_color(t.border)
              .child(icon("search", 12, t.dim))
              .child(Input.new(this.pickerInput).flex_1().min_w(0).text_size(12.5).text_color(t.foreground)),
          ]
        : []),
      v_flex()
        .id("hf-options")
        .max_h(260)
        .overflow_y_scrollbar()
        .gap(1)
        .children(
          shown.map((o) =>
            this.menuItem(
              t,
              `hf-opt-${kind}-${o.values[0]}`,
              { ...o, on: o.values.some((v) => picked.includes(v)) },
              (_e, cx) => this.toggleFilter(kind, o, cx),
            ),
          ),
        ),
      ...(shown.length
        ? []
        : [div().px(8).py(6).text_size(12).text_color(t.dim).child(wanted ? "No matches" : `No ${label.toLowerCase()} yet`)]),
    ];
  }

  sortMenu(t) {
    const flag = (key, label) =>
      this.menuItem(t, `hf-flag-${key}`, { label, on: this[key] }, (_e, cx) => {
        this[key] = !this[key];
        this.update(cx);
      });
    return [
      this.menuHeading(t, "Sort by"),
      ...SORTS.map(([value, label]) =>
        this.menuItem(t, `hf-sort-${value}`, { label, on: this.sort === value }, (_e, cx) => {
          this.sort = value;
          this.menu = null;
          this.update(cx);
        }),
      ),
      div().h(1).my(4).mx(4).flex_none().bg(t.border),
      this.menuHeading(t, "Show"),
      flag("showBacklog", "Backlog"),
      flag("showCompleted", "Completed"),
    ];
  }

  editMenu(t, ticket, field) {
    const choices =
      field === "status"
        ? this.statusChoicesFor(ticket).map((c) => ({ ...c, mark: this.statusDot(t, c.category) }))
        : PRIORITIES.map(([value, label]) => ({ value, label, mark: this.priorityBars(t, value) }));
    return choices.map((c) =>
      this.menuItem(t, `hf-edit-${field}-${c.value}`, { ...c, on: ticket[field] === c.value }, (_e, cx) => {
        if (ticket[field] === c.value) {
          this.setMenu(null, cx);
          return;
        }
        cx.spawn(async (cx) => {
          await this.patchTicket(ticket, { [field]: c.value }, cx);
        });
      }),
    );
  }

  // ---- header and filter bar ----

  renderHeader(t) {
    const wide = !this.isCompact();
    const search = this.field(t, "search", this.searchInput, "search", {
      onClear: (cx) => {
        this.search = "";
        this.update(cx);
      },
    });
    const refresh = this.iconButton(
      t,
      "hf-refresh",
      "refresh",
      "Refresh",
      (_e, cx) => {
        cx.spawn(async (cx) => {
          await this.refreshAll(cx);
        });
      },
      { size: 30, spin: this.refreshing },
    );
    const create = wide
      ? h_flex()
          .id("hf-new")
          .h(30)
          .pl(9)
          .pr(12)
          .gap(6)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(t.solid)
          .text_color(t.solid_foreground)
          .text_size(12.5)
          .font_medium()
          .cursor_pointer()
          .role("button")
          .accessibility_label("New ticket")
          .hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.openNewTicket(cx))
          .child(icon("plus", 13, t.solid_foreground))
          .child("New ticket")
      : this.iconButton(t, "hf-new", "plus", "New ticket", (_e, cx) => this.openNewTicket(cx), {
          size: 30,
          icon: 15,
          color: t.foreground,
        });
    return h_flex()
      .gap(wide ? 8 : 4)
      .items_center()
      .when(wide, (el) =>
        el
          .child(div().text_size(17).font_semibold().child("Tasks"))
          .child(div().w(8))
          .child(search.w(320))
          .child(this.renderModeSwitch(t))
          .child(div().flex_1())
          .child(this.renderSort(t))
          .child(refresh)
          .child(create),
      )
      .when(!wide, (el) => el.child(search.flex_1()).child(refresh).child(create));
  }

  renderModeSwitch(t) {
    return this.segmented(t, "hf-mode", [["filters", "Filters"], ["query", "Query"]], this.mode, (mode, cx) =>
      this.switchMode(mode, cx),
    );
  }

  renderSort(t) {
    const label = SORTS.find(([value]) => value === this.sort)?.[1] ?? this.sort;
    const changed = this.showCompleted || !this.showBacklog;
    const trigger = h_flex()
      .id("hf-sort")
      .h(26)
      .px(8)
      .gap(6)
      .items_center()
      .rounded(6)
      .text_size(12)
      .text_color(t.muted)
      .cursor_pointer()
      .role("button")
      .accessibility_label(`Sort and display: ${label}`)
      .tooltip("Sort and display")
      .when(this.menu === "sort", (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .child(icon("sort", 13, changed ? t.accent : t.muted))
      .child(label);
    return this.popover(t, "sort", trigger, () => this.sortMenu(t), { anchor: "top_right", w: 190 });
  }

  pillSummary(kind, t) {
    const options = this.filterOptions(kind, t);
    const names = (values) => {
      const list = unique(
        values.map((v) => options.find((o) => o.values.includes(v))?.label ?? String(v)),
      );
      return list.length > 2 ? `${list.slice(0, 2).join(", ")} +${list.length - 2}` : list.join(", ");
    };
    const include = this.filter.values[kind];
    const exclude = Q.excludedValues(this.filter, this.spec)[kind];
    return [include.length ? names(include) : "", exclude.length ? `not ${names(exclude)}` : ""]
      .filter(Boolean)
      .join(" · ");
  }

  renderPill(t, kind, label) {
    const menu = `filter:${kind}`;
    const summary = this.pillSummary(kind, t);
    const open = this.menu === menu;
    const trigger = h_flex()
      .id(`hf-pill-${kind}`)
      .h(24)
      .pl(8)
      .pr(summary ? 4 : this.isCompact() ? 8 : 6)
      .gap(5)
      .items_center()
      .text_size(12)
      .rounded(5)
      .cursor_pointer()
      .role("button")
      .accessibility_label(summary ? `${label}: ${summary}` : `Filter by ${label.toLowerCase()}`)
      .text_color(summary ? t.accent : t.muted)
      .hover((s) => s.bg(t.hover))
      .child(label)
      .when(!!summary, (el) =>
        el
          .child(div().w(1).h(12).bg(alpha(t.accent, "55")))
          .child(div().max_w(190).truncate().text_color(t.foreground).child(summary)),
      )
      // Five pills fit one row of a side panel only without their chevrons.
      .when(!!summary || !this.isCompact(), (el) => el.child(icon("chevron-down", 11, t.dim)));
    return h_flex()
      .flex_none()
      .items_center()
      .rounded(6)
      .border_1()
      .border_color(summary ? alpha(t.accent, "88") : open ? t.input : t.border)
      .when(!!summary, (el) => el.bg(alpha(t.accent, "14")))
      .when(!summary && open, (el) => el.bg(t.selected))
      .child(this.popover(t, menu, trigger, () => this.filterMenu(t, kind, label), { w: 232 }))
      .when(!!summary, (el) =>
        el.child(
          this.iconButton(
            t,
            `hf-pill-clear-${kind}`,
            "x",
            `Clear ${label.toLowerCase()}`,
            (_e, cx) => this.setFilter(kind, [], [], cx),
            { size: 22, icon: 11, rounded: 5 },
          ),
        ),
      );
  }

  renderFilterBar(t) {
    const compact = this.isCompact();
    const bar = v_flex().gap(8);
    if (compact) {
      bar.child(
        h_flex()
          .items_center()
          .child(this.renderModeSwitch(t))
          .child(div().flex_1())
          .child(this.renderSort(t)),
      );
    }
    if (this.mode === "query") {
      return bar
        .child(
          this.field(t, "query", this.queryInput, "terminal", {
            mono: true,
            error: !!this.queryError,
            onClear: (cx) => this.resetFilters(cx),
          }),
        )
        .when(!!this.queryError, (el) =>
          el.child(div().px(2).text_size(11.5).text_color(t.blocked).child(this.queryError)),
        );
    }
    const rest = Q.queryRest(this.filter, this.spec);
    return bar
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .flex_wrap()
          .children(FILTERS.map(([kind, label]) => this.renderPill(t, kind, label)))
          .when(this.hasFilters(), (el) =>
            el.child(
              div()
                .id("hf-reset")
                .px(6)
                .py(4)
                .rounded(5)
                .text_size(12)
                .text_color(t.muted)
                .cursor_pointer()
                .role("button")
                .accessibility_label("Reset filters")
                .hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => this.resetFilters(cx))
                .child("Reset"),
            ),
          ),
      )
      .when(!!rest, (el) =>
        // What no pill can say still filters the list, so it stays in view.
        el.child(
          h_flex()
            .gap(6)
            .items_center()
            .px(2)
            .child(icon("terminal", 12, this.queryError ? t.blocked : t.dim))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .font_family(this.mono())
                .text_size(11.5)
                .text_color(this.queryError ? t.blocked : t.muted)
                .child(rest ?? ""),
            )
            .child(
              this.iconButton(
                t,
                "hf-rest-clear",
                "x",
                "Remove this query text",
                (_e, cx) => {
                  this.filter = Q.withoutQueryRest(this.filter, this.spec);
                  this.update(cx);
                },
                { size: 20, icon: 11, rounded: 5, color: t.dim },
              ),
            ),
        ),
      );
  }

  // ---- tickets ----

  ticketLink(t, id, ticket, el) {
    return el
      .id(id)
      .cursor_pointer()
      .hover((s) => s.text_color(t.accent))
      .on_click((_e, cx) => this.openTicket(ticket, cx));
  }

  title(t, ticket, size, fill = true) {
    return this.ticketLink(
      t,
      `hf-title-${ticket.id}`,
      ticket,
      div()
        .when(fill, (el) => el.flex_1())
        .min_w(0)
        .truncate()
        .text_size(size)
        .text_color(ticket.status_category === "closed" ? t.muted : t.foreground)
        .tooltip(ticket.title)
        .child(ticket.title),
    );
  }

  ticketKey(t, ticket) {
    return this.ticketLink(
      t,
      `hf-key-${ticket.id}`,
      ticket,
      div().flex_none().text_size(11.5).text_color(t.muted).whitespace_nowrap().child(ticket.key),
    );
  }

  subtaskToggle(t, ticket) {
    const open = this.expanded.has(ticket.id);
    const count = `${ticket.subtasks_done ?? 0}/${ticket.subtask_count}`;
    return h_flex()
      .id(`hf-toggle-${ticket.id}`)
      .h(18)
      .pl(2)
      .pr(5)
      .gap(2)
      .flex_none()
      .items_center()
      .rounded(5)
      .text_size(11)
      .text_color(t.muted)
      .cursor_pointer()
      .role("button")
      .accessibility_label(`${open ? "Hide" : "Show"} subtasks, ${count} done`)
      .tooltip(`${count} subtasks done`)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.spawn(async (cx) => {
          await this.toggleSubtasks(ticket, cx);
        });
      })
      .child(icon(open ? "chevron-down" : "chevron-right", 12, t.dim))
      .child(count);
  }

  /** A quiet inline control that opens the ticket's status or priority menu. */
  editTrigger(t, ticket, field, label) {
    const menu = `edit:${ticket.id}:${field}`;
    const trigger = h_flex()
      .id(`hf-${field}-${ticket.id}`)
      .h(22)
      .px(6)
      .gap(6)
      .items_center()
      .rounded(5)
      .text_size(11.5)
      .text_color(t.muted)
      .whitespace_nowrap()
      .cursor_pointer()
      .role("button")
      .accessibility_label(`${field === "status" ? "Status" : "Priority"}: ${label}`)
      .when(this.menu === menu, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground));
    return { menu, trigger };
  }

  statusControl(t, ticket, anchor) {
    const name = this.statusName(ticket.status);
    const { menu, trigger } = this.editTrigger(t, ticket, "status", name);
    trigger
      .child(this.statusDot(t, ticket.status_category))
      .child(div().max_w(96).truncate().child(name));
    return this.popover(t, menu, trigger, () => this.editMenu(t, ticket, "status"), { anchor, w: 180 });
  }

  priorityControl(t, ticket, labelled) {
    const name = priorityLabel(ticket.priority);
    const { menu, trigger } = this.editTrigger(t, ticket, "priority", name);
    trigger.child(this.priorityBars(t, ticket.priority));
    if (labelled) trigger.child(name);
    else trigger.tooltip(`Priority: ${name}`);
    return this.popover(t, menu, trigger, () => this.editMenu(t, ticket, "priority"), { w: 160 });
  }

  due(t, ticket) {
    return div()
      .flex_none()
      .whitespace_nowrap()
      .text_size(11.5)
      .text_color(ticket.overdue ? t.blocked : t.muted)
      .child(dueLabel(ticket) ?? "");
  }

  label(t, label) {
    return h_flex()
      .gap(5)
      .min_w(0)
      .items_center()
      .text_size(11.5)
      .text_color(t.muted)
      .child(this.labelDot(t, label))
      .child(div().min_w(0).truncate().child(label.name));
  }

  moveButton(t, ticket, up) {
    const enabled = !this.mutating && !!this.queueNeighbours(ticket)[up ? "up" : "down"];
    const name = up ? "chevron-up" : "chevron-down";
    if (!enabled) {
      return h_flex().size(16).flex_none().items_center().justify_center().child(icon(name, 11, alpha(t.dim, "50")));
    }
    return this.iconButton(
      t,
      `hf-${up ? "up" : "down"}-${ticket.id}`,
      name,
      up ? "Move up the queue" : "Move down the queue",
      (_e, cx) => {
        cx.spawn(async (cx) => {
          await this.moveQueue(ticket, up, cx);
        });
      },
      { size: 16, icon: 11, rounded: 4, color: t.dim },
    );
  }

  queueNumber(t, ticket) {
    return div()
      .text_size(11)
      .text_color(t.dim)
      .child(ticket.status_category === "closed" ? "" : String((ticket.queue_position ?? 0) + 1));
  }

  canMove(ticket) {
    return this.sort === "queue" && ticket.status_category !== "closed";
  }

  /** The narrow layout: queue gutter, title, and one line of details. */
  compactCard(t, ticket, nested) {
    const labels = ticket.labels ?? [];
    const due = dueLabel(ticket);
    const canExpand = !nested && (ticket.subtask_count ?? 0) > 0;
    return h_flex()
      .id(`hf-row-${ticket.id}`)
      .py(8)
      .pl(nested ? 34 : 4)
      .pr(6)
      .gap(4)
      .items_start()
      .hover((s) => s.bg(alpha(t.hover, "80")))
      .when(!nested && this.canMove(ticket), (el) =>
        el.child(
          v_flex()
            .w(26)
            .flex_none()
            .items_center()
            .child(this.moveButton(t, ticket, true))
            .child(this.queueNumber(t, ticket))
            .child(this.moveButton(t, ticket, false)),
        ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(
            h_flex()
              .h(20)
              .pl(6)
              .gap(6)
              .items_center()
              .child(this.title(t, ticket, 13))
              .when(canExpand, (el) => el.child(this.subtaskToggle(t, ticket))),
          )
          .child(
            h_flex()
              .h(22)
              .pl(6)
              .gap(6)
              .items_center()
              .child(this.ticketKey(t, ticket))
              .child(this.priorityControl(t, ticket, false))
              .when(!!due, (el) => el.child(this.due(t, ticket)))
              .child(
                h_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(8)
                  .overflow_hidden()
                  .children(labels.slice(0, 1).map((l) => this.label(t, l)))
                  .when(labels.length > 1, (el) =>
                    el.child(div().flex_none().text_size(11).text_color(t.dim).child(`+${labels.length - 1}`)),
                  )
                  .when(!labels.length && !!ticket.module, (el) =>
                    el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(ticket.module)),
                  ),
              )
              .child(this.statusControl(t, ticket, "top_right")),
          ),
      );
  }

  cell(width) {
    return h_flex().w(width).flex_none().items_center().min_w(0);
  }

  renderTableHeader(t) {
    const text = (label) => div().text_size(11).text_color(t.dim).child(label);
    return h_flex()
      .h(30)
      .flex_none()
      .px(12)
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(this.cell(COL.queue).child(text("Queue")))
      .child(this.cell(COL.key).child(text("Key")))
      .child(div().flex_1().min_w(0).child(text("Title")))
      .child(this.cell(COL.labels).child(text("Labels")))
      .child(this.cell(COL.module).child(text("Module")))
      .child(this.cell(COL.priority).pl(6).child(text("Priority")))
      .child(this.cell(COL.due).child(text("Due")))
      .child(this.cell(COL.status).pl(6).child(text("Status")));
  }

  tableRow(t, ticket, nested) {
    const labels = ticket.labels ?? [];
    return h_flex()
      .id(`hf-row-${ticket.id}`)
      .h(36)
      .px(12)
      .gap(10)
      .items_center()
      .hover((s) => s.bg(alpha(t.hover, "80")))
      .child(
        this.cell(COL.queue)
          .gap(2)
          .when(!nested, (el) => el.child(div().w(24).flex_none().child(this.queueNumber(t, ticket))))
          .when(!nested && this.canMove(ticket), (el) =>
            el.child(this.moveButton(t, ticket, true)).child(this.moveButton(t, ticket, false)),
          ),
      )
      .child(this.cell(COL.key).child(this.ticketKey(t, ticket)))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(8)
          .items_center()
          .when(nested, (el) => el.pl(16))
          .child(this.title(t, ticket, 13, false))
          .when(!nested && (ticket.subtask_count ?? 0) > 0, (el) => el.child(this.subtaskToggle(t, ticket))),
      )
      .child(
        this.cell(COL.labels)
          .gap(10)
          .overflow_hidden()
          .children(labels.slice(0, 2).map((l) => this.label(t, l)))
          .when(labels.length > 2, (el) =>
            el.child(div().flex_none().text_size(11).text_color(t.dim).child(`+${labels.length - 2}`)),
          ),
      )
      .child(
        this.cell(COL.module).child(
          div().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(ticket.module ?? ""),
        ),
      )
      .child(this.cell(COL.priority).child(this.priorityControl(t, ticket, true)))
      .child(this.cell(COL.due).child(this.due(t, ticket)))
      .child(this.cell(COL.status).child(this.statusControl(t, ticket, "top_right")));
  }

  row(t, ticket, nested) {
    return this.isCompact() ? this.compactCard(t, ticket, nested) : this.tableRow(t, ticket, nested);
  }

  ticketView(t, ticket, first) {
    return v_flex()
      .id(`hf-wrap-${ticket.id}`)
      .when(!first, (el) => el.border_t(1).border_color(t.border))
      .child(this.row(t, ticket, false))
      .when(this.expanded.has(ticket.id), (el) => el.child(this.subtasksBlock(t, ticket)));
  }

  subtasksBlock(t, ticket) {
    const group = this.subtasks[ticket.id];
    const block = v_flex().pb(4).bg(alpha(t.raised, "55"));
    const line = (text, color) =>
      block.child(div().pl(this.isCompact() ? 40 : 86).py(7).text_size(11.5).text_color(color).child(text));
    if (!group || (group.state === "loading" && !group.items.length)) return line("Loading subtasks…", t.dim);
    if (group.state === "error") return line(`Couldn't load subtasks: ${group.error}`, t.blocked);
    if (!group.items.length) return line("No open subtasks", t.dim);
    return block.children(group.items.map((child) => this.row(t, child, true)));
  }

  // ---- body ----

  notice(t, id, text, action, onClick) {
    return h_flex()
      .flex_none()
      .gap(8)
      .items_center()
      .pl(10)
      .pr(4)
      .py(4)
      .rounded(7)
      .bg(alpha(t.blocked, "1c"))
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(text))
      .child(
        div()
          .id(id)
          .flex_none()
          .px(8)
          .py(3)
          .rounded(5)
          .text_size(12)
          .text_color(t.foreground)
          .cursor_pointer()
          .role("button")
          .accessibility_label(action)
          .hover((s) => s.bg(t.hover))
          .on_click(onClick)
          .child(action),
      );
  }

  renderBody(t) {
    if (this.tickets.length) {
      return v_flex().children(this.tickets.map((ticket, i) => this.ticketView(t, ticket, i === 0)));
    }
    const text = this.loading
      ? "Loading tickets…"
      : this.error || this.queryError
        ? ""
        : this.hasFilters() || this.search.trim()
          ? "No tickets match"
          : "No open tickets";
    return h_flex().justify_center().py(36).text_size(12.5).text_color(t.dim).child(text);
  }

  renderFooter(t) {
    const count =
      this.total > this.tickets.length
        ? `${this.tickets.length} of ${this.total} tickets`
        : `${this.total} ${this.total === 1 ? "ticket" : "tickets"}`;
    const pad = (n) => String(n).padStart(2, "0");
    const at = this.updatedAt;
    return h_flex()
      .flex_none()
      .px(2)
      .justify_between()
      .text_size(11)
      .text_color(t.dim)
      .child(at ? (this.queryError ? `${count} from the last valid query` : count) : "")
      .child(at ? `Updated ${pad(at.getHours())}:${pad(at.getMinutes())}` : "");
  }

  render(cx) {
    // The side panel follows the shown space. Swapped after this draw, not during it.
    if (this.bare && this.at && this.viewKey().tab !== this.at.tab) {
      cx.timer.after(0, (cx) => {
        if (this.viewKey().tab === this.at.tab) return;
        this.restoreView();
        this.menu = null;
        this.queryError = null;
        this.tickets = [];
        this.update(cx);
      });
    }
    const t = theme();
    const compact = this.isCompact();
    return v_flex()
      .id("hf-tasks")
      .size_full()
      .min_h(0)
      .p(this.bare ? 10 : 14)
      .gap(10)
      .bg(t.background)
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        if (this.width !== size.width) {
          this.width = size.width;
          cx.notify();
        }
      })
      .child(this.renderHeader(t))
      .child(this.renderFilterBar(t))
      .when(!!this.actionError, (el) =>
        el.child(
          this.notice(t, "hf-action-error-close", this.actionError, "Dismiss", (_e, cx) => {
            this.actionError = null;
            cx.notify();
          }),
        ),
      )
      .when(!!this.error, (el) =>
        el.child(
          this.notice(
            t,
            "hf-retry",
            `${this.tickets.length ? "Refresh failed" : "Couldn't load tickets"}: ${this.error}`,
            "Retry",
            (_e, cx) => {
              cx.spawn(async (cx) => {
                await this.refreshAll(cx);
              });
            },
          ),
        ),
      )
      .child(
        v_flex()
          .id("hf-table")
          .flex_1()
          .min_h(0)
          .rounded(9)
          .border_1()
          .border_color(t.border)
          .bg(t.surface)
          .overflow_hidden()
          .when(!compact, (el) => el.child(this.renderTableHeader(t)))
          .child(
            v_flex()
              .id("hf-rows")
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .child(this.renderBody(t)),
          ),
      )
      .child(this.renderFooter(t));
  }
}
