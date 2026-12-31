// Agent Brain memory graph for Herdr.
//
// Reads a running agent-brain HTTP API and draws the local memory graph: one
// cell per project (or type) holding its facts, procedures, doctrines and the
// sessions, episodes and entities behind them. Click a node to read where it
// came from. The graph can show one workspace project or every project.
//
// Props: { api?: "http://127.0.0.1:4319", project?: "/path/to/repo", focus?: "knowledge" | "all", limit?: 10000 }

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { props, checking, settings, window, run } from "herdr";
import { layoutSteps } from "./layout.js";
import {
  DEFAULTS,
  LAYOUT_KEYS,
  analyse,
  buildGroups,
  filterGraph,
  parseSettings,
  parseViews,
  saveView,
} from "./display.js";
import { createSliders, renderPanel } from "./panel.js";
import { renderInspector } from "./inspector.js";
import { button, footer, projectMenu, topBar, typeStrip } from "./chrome.js";
import { MARGIN, buildGeometry, graphChildren, hitTest, outdated, releaseGeometry } from "./graph.js";
import { colors, font } from "./theme.js";

const DEFAULT_API = "http://127.0.0.1:4319";
const SETTINGS_KEY = "agent-brain-graph.display";
const VIEWS_KEY = "agent-brain-graph.views";
// Small graphs let a node be dragged to another spot.
const DRAGGABLE = 150;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 14;
// The inspector floats over the graph: its width, or its height when narrow.
const INSPECTOR = 340;
const INSPECTOR_STACKED = 230;
// Settings that change which nodes and edges are drawn.
const FILTER_KEYS = ["hiddenNodes", "hiddenEdges", "minEdges", "hideSuperseded"];

function loadDisplay() {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return parseSettings(null);
  }
}

function saveDisplay(display) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(display));
  } catch {
    // Settings that cannot be saved still apply to this view.
  }
}

function loadViews() {
  try {
    return parseViews(localStorage.getItem(VIEWS_KEY));
  } catch {
    return [];
  }
}

function storeViews(views) {
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
  } catch {
    // Views that cannot be saved still work until the view closes.
  }
}

function errorText(error) {
  return error && error.message ? String(error.message) : String(error);
}

// Event positions and sizes are window pixels; lengths are written at zoom 1.
function appZoom() {
  return Number(settings()?.zoom) || 1;
}

export default class AgentBrainGraph extends View {
  init(_props, cx) {
    const p = props() || {};
    this.bare = !!p.bare;
    this.apiBase = String(p.api || DEFAULT_API).replace(/\/+$/, "");
    this.preferredProject = p.project ? String(p.project) : null;
    this.project = this.preferredProject;
    this.focus = p.focus === "all" ? "all" : "knowledge";
    const limit = Number(p.limit);
    this.limit = Number.isFinite(limit) && limit > 0 ? Math.min(20000, Math.floor(limit)) : 10000;

    this.projects = [];
    this.projectCounts = new Map();
    this.allCount = 0;
    this.embedder = null;
    this.llm = null;
    this.root = null;
    this.nodes = [];
    this.edges = [];
    this.nodeById = new Map();
    this.contentSig = "";
    this.display = loadDisplay();
    this.dragging = {};
    this.sliders = createSliders(this, cx);
    this.views = loadViews();
    // The view last saved or switched to, which can be deleted.
    this.viewName = null;
    this.viewInput = InputState.new({ placeholder: "Name this view" });
    this.viewInput.on("submit", (_e, cx) => this.saveCurrentView(cx));
    this.shownVersion = 0;
    this.counts = { derived: 0, types: new Map(), edges: new Map() };
    this.layoutId = 0;
    this.graphText = null;
    this.stats = analyse([], []);
    this.shown = filterGraph([], [], this.display);
    this.size = { width: 0, height: 0 };
    this.canvas = { width: 0, height: 0 };
    this.view = { panX: 0, panY: 0, k: 1 };
    // The layout wants redoing, and the cached paths that are on screen.
    this.layout = null;
    this.layoutDirty = true;
    this.geometry = null;
    this.building = null;
    this.loading = true;
    this.error = null;
    this.lastHealthAt = 0;

    this.drag = null;
    this.hover = null;
    this.selectedId = null;
    this.selectedNode = null;
    this.expanded = new Set();
    this.provenance = null;
    this.detailLoading = false;
    this.detailError = null;
    this.detailSeq = 0;
    this.graphSeq = 0;

    this.projectMenuOpen = false;
    this.projectQuery = "";
    this.projectInput = InputState.new({ placeholder: "Filter projects" });
    this.projectInput.on("change", (_e, cx) => {
      this.projectQuery = this.projectInput.value();
      cx.notify();
    });
    this.projectInput.on("submit", (_e, cx) => {
      const list = this.filteredProjects();
      if (list.length) this.chooseProject(list[0].id, cx);
    });

    if (checking()) return;

    cx.timer.every(15000, (cx) => {
      if (window()?.visible === false) return;
      if (this.drag) return;
      if (Date.now() - this.lastHealthAt > 60000) this.refresh(cx, true);
      else this.startLoad(cx, true);
    });
    cx.spawn(async (cx) => {
      await this.refresh(cx, false);
    });
    // A theme change only renders the view, which cannot start a build itself.
    cx.timer.every(2000, (cx) => {
      if (window()?.visible !== false && !this.drag) this.draw(cx);
    });
  }

  async getJson(path) {
    return (await this.request(path)).json();
  }

  async request(path) {
    let res;
    try {
      res = await fetch(`${this.apiBase}${path}`, { headers: { Accept: "application/json" } });
    } catch (error) {
      throw new Error(`cannot reach ${this.apiBase}`);
    }
    if (!res.ok) {
      let detail = "";
      try {
        const text = await res.text();
        try {
          const parsed = JSON.parse(text);
          const value = parsed?.error ?? parsed?.message ?? parsed?.detail ?? parsed;
          detail = typeof value === "string" ? value : JSON.stringify(value);
        } catch {
          detail = text;
        }
      } catch {
        detail = "";
      }
      throw new Error(`${res.status}${detail ? ` ${String(detail).replace(/\s+/g, " ").slice(0, 180)}` : ""}`);
    }
    return res;
  }

  startLoad(cx, auto) {
    cx.spawn(async (cx) => {
      await this.loadGraph(cx, auto);
    });
  }

  async refresh(cx, auto) {
    let health;
    try {
      health = await this.getJson("/health");
    } catch (error) {
      this.loading = false;
      const message = errorText(error);
      const changed = this.error !== message;
      this.error = message;
      if (cx && (!auto || changed)) cx.notify();
      return;
    }
    this.lastHealthAt = Date.now();
    const embedder = health?.embedder ?? null;
    const llm = health?.llm ?? null;
    const root = health?.root ?? null;
    const metaChanged =
      embedder !== this.embedder || llm !== this.llm || root !== this.root;
    if (metaChanged) {
      this.embedder = embedder;
      this.llm = llm;
      this.root = root;
    }

    try {
      const data = await this.getJson("/v1/projects");
      const projects = Array.isArray(data?.projects)
        ? data.projects
            .filter((item) => item && typeof item.id === "string")
            .map((item) => ({
              id: String(item.id),
              name: String(item.name ?? item.id),
              root: String(item.root ?? ""),
            }))
        : [];
      if (JSON.stringify(projects) !== JSON.stringify(this.projects)) {
        this.projects = projects;
        if (cx) cx.notify();
      }
    } catch {
      // Project listing is optional for drawing the graph.
    }

    if (this.project && this.projects.length && !this.projects.some((item) => item.id === this.project)) {
      this.project = null;
      this.clearSelection();
      this.contentSig = "";
      this.graphText = null;
    }
    if (metaChanged && auto && cx) cx.notify();
    await this.loadGraph(cx, auto, false);
  }

  async loadGraph(cx, auto = false, forceReset = false) {
    const project = this.project;
    const focus = this.focus;
    const seq = ++this.graphSeq;
    const hadError = this.error;
    if (!auto || forceReset || !this.nodes.length) {
      this.loading = true;
      if (cx) cx.notify();
    }
    const unchanged = () => {
      this.loading = false;
      if (hadError && cx) cx.notify();
    };
    try {
      const query = new URLSearchParams({ limit: String(this.limit), focus });
      if (project) query.set("project", project);
      const text = await (await this.request(`/v1/graph?${query.toString()}`)).text();
      if (seq !== this.graphSeq || project !== this.project || focus !== this.focus) return;
      this.error = null;
      const keep = auto && !forceReset && this.nodes.length > 0;
      // The same bytes need not even be parsed.
      if (keep && text === this.graphText) return unchanged();
      const data = JSON.parse(text);
      const rawNodes = Array.isArray(data?.nodes) ? data.nodes : [];
      const rawEdges = Array.isArray(data?.edges) ? data.edges : [];
      // Rows have no fixed order, so the same graph may come as other bytes.
      const contentSig = this.signatureOf(rawNodes, rawEdges);
      if (keep && contentSig === this.contentSig) {
        this.graphText = text;
        return unchanged();
      }
      this.applyGraph(rawNodes, rawEdges, keep);
      this.graphText = text;
      this.loading = false;
      this.contentSig = contentSig;
      if (cx) {
        this.draw(cx);
        cx.notify();
      }
    } catch (error) {
      if (seq !== this.graphSeq) return;
      this.loading = false;
      const message = errorText(error);
      const changed = this.error !== message;
      this.error = message;
      if (cx && (!auto || changed)) cx.notify();
    }
  }

  signatureOf(rawNodes, rawEdges) {
    const nodes = rawNodes
      .map((node) => `${node.id}\u0001${node.label}\u0001${node.closed ? 1 : 0}\u0001${node.text ?? ""}\u0001${node.at ?? ""}`)
      .sort();
    const edges = rawEdges
      .map((edge) => `${edge.source}\u0001${edge.type ?? ""}\u0001${edge.target}`)
      .sort();
    return `${nodes.join("\u0002")}\u0003${edges.join("\u0002")}`;
  }

  applyGraph(rawNodes, rawEdges, preserve) {
    const nodes = rawNodes.map((raw) => ({
      id: String(raw.id ?? ""),
      label: String(raw.label ?? ""),
      text: String(raw.text ?? raw.id ?? ""),
      closed: !!raw.closed,
      at: String(raw.at ?? ""),
    }));
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    this.edges = rawEdges
      .filter((edge) => nodeById.has(String(edge.source)) && nodeById.has(String(edge.target)))
      .map((edge) => ({ source: String(edge.source), target: String(edge.target), type: String(edge.type ?? "") }));
    this.nodes = nodes;
    this.nodeById = nodeById;
    this.stats = analyse(nodes, this.edges);
    this.counts = { derived: 0, types: new Map(), edges: new Map() };
    const { types, edges } = this.counts;
    for (const { label } of nodes) types.set(label, (types.get(label) || 0) + 1);
    for (const { type } of this.edges) edges.set(type, (edges.get(type) || 0) + 1);
    this.counts.derived = ["Fact", "Procedure", "Doctrine"].reduce((sum, type) => sum + (types.get(type) || 0), 0);
    if (!this.project) {
      this.allCount = nodes.length;
      this.projectCounts = new Map();
      for (const { home } of this.stats.info.values()) {
        if (home) this.projectCounts.set(home, (this.projectCounts.get(home) || 0) + 1);
      }
    }
    this.restyle();
    this.layoutDirty = true;
    this.drag = null;
    this.hover = null;
    if (this.selectedId) {
      const selected = nodeById.get(this.selectedId);
      if (selected) this.selectedNode = selected;
      else this.clearSelection();
    }
    if (!preserve) this.view = { panX: 0, panY: 0, k: 1 };
  }

  // What the filters let through. Positions stay as laid out, so showing a
  // node again puts it back where it was.
  restyle() {
    this.shown = filterGraph(this.nodes, this.edges, this.display);
    this.shownVersion += 1;
  }

  // Brings the picture up to date: lays out if the groups, layout settings or
  // size changed, then redraws the paths that no longer hold. The old picture
  // stays until the new one is whole.
  draw(cx) {
    const { width, height } = this.canvas;
    if (!width || !height || !this.nodes.length) return;
    // A build under way checks again when it ends. One drawing what has since
    // been filtered or restyled is dropped, so it is never shown.
    const { edgeWidth, sizeBy, sizeMin, sizeMax, colorBy } = this.display;
    const drawing = `${this.shownVersion} ${edgeWidth} ${sizeBy} ${sizeMin} ${sizeMax} ${colorBy}`;
    if (this.building && !this.layoutDirty && this.building.drawing === drawing) return;
    if (!this.layoutDirty && !outdated(this, this.geometry, colors())) return;
    const job = (this.building = { drawing });
    cx.spawn(async (cx) => {
      let built = false;
      try {
        built = await this.build(cx, () => this.building !== job);
      } finally {
        if (this.building === job) this.building = null;
      }
      // The zoom or settings may have moved on meanwhile.
      if (built && !this.building) this.draw(cx);
    });
  }

  async build(cx, stale) {
    let layout = this.layout;
    if (this.layoutDirty || !layout) {
      const { display, canvas } = this;
      const width = Math.max(1, canvas.width - MARGIN * 2);
      const height = Math.max(1, canvas.height - MARGIN * 2);
      const groups = buildGroups(this.nodes, this.stats, display.groupBy, (id) => this.projectName(id));
      const steps = layoutSteps(groups, { width, height, shape: display.shape, spacing: display.spacing });
      let started = Date.now();
      let step = steps.next();
      while (!step.done) {
        if (Date.now() - started > 16) {
          await cx.sleep(1);
          if (stale()) return false;
          started = Date.now();
        }
        step = steps.next();
      }
      layout = { ...step.value, width, height, id: ++this.layoutId, moved: 0 };
    }
    const old = this.geometry;
    const geometry = await buildGeometry(this, cx, colors(), layout, this.view.k, stale, old);
    if (!geometry || stale()) {
      releaseGeometry(geometry, old);
      return false;
    }
    this.keepSelected(old?.layout, layout);
    this.layout = layout;
    this.layoutDirty = false;
    this.geometry = geometry;
    cx.notify();
    // Let a frame without the old layers go out before dropping them.
    await cx.sleep(100);
    releaseGeometry(old, geometry);
    return true;
  }

  // A new layout moves nodes, so a moved view follows the selected one.
  keepSelected(before, after) {
    const { panX, panY, k } = this.view;
    if (k === 1 && !panX && !panY) return;
    const a = before?.pos.get(this.selectedId);
    const b = after.pos.get(this.selectedId);
    if (!a || !b) return;
    this.view = { k, panX: panX + (a.x - b.x) * k, panY: panY + (a.y - b.y) * k };
  }

  setDisplay(change, cx) {
    const before = this.display;
    this.display = { ...this.display, ...change };
    saveDisplay(this.display);
    // Settings the paths do not depend on leave them all as they are.
    if (FILTER_KEYS.some((key) => String(before[key]) !== String(this.display[key]))) this.restyle();
    if (LAYOUT_KEYS.some((key) => before[key] !== this.display[key])) {
      this.layoutDirty = true;
      this.view = { panX: 0, panY: 0, k: 1 };
    }
    this.draw(cx);
    cx.notify();
  }

  toggleHidden(key, name, cx) {
    const hidden = this.display[key];
    this.setDisplay({ [key]: hidden.includes(name) ? hidden.filter((other) => other !== name) : [...hidden, name] }, cx);
  }

  // Sets every control to these settings, leaving the panel as it is.
  useSettings(saved, cx) {
    const next = parseSettings(JSON.stringify({ ...saved, open: this.display.open }));
    this.dragging = {};
    for (const [key, { state }] of Object.entries(this.sliders)) state.set_value(next[key]);
    this.setDisplay(next, cx);
  }

  applyView(view, cx) {
    this.viewName = view.name;
    this.viewInput.set_value(view.name);
    this.useSettings(view.settings, cx);
    const { project } = view.settings;
    if (project !== undefined) this.chooseProject(project || null, cx);
  }

  saveCurrentView(cx) {
    const name = this.viewInput.value().trim().slice(0, 32);
    if (!name) return;
    this.views = saveView(this.views, name, this.display, this.project || "");
    this.viewName = name;
    storeViews(this.views);
    cx.notify();
  }

  deleteView(cx) {
    this.views = this.views.filter((view) => view.name !== this.viewName);
    this.viewName = null;
    this.viewInput.set_value("");
    storeViews(this.views);
    cx.notify();
  }

  resetDisplay(cx) {
    this.viewName = null;
    this.viewInput.set_value("");
    this.useSettings(DEFAULTS, cx);
    this.fit(cx);
  }

  fit(cx) {
    this.view = { panX: 0, panY: 0, k: 1 };
    this.draw(cx);
    cx.notify();
  }

  eventPoint(event) {
    const zoom = appZoom();
    const local = event?.local_position;
    if (local && Number.isFinite(local.x) && Number.isFinite(local.y)) {
      return { x: local.x / zoom, y: local.y / zoom };
    }
    const position = event?.position;
    const bounds = event?.bounds;
    if (
      position &&
      bounds &&
      Number.isFinite(position.x) &&
      Number.isFinite(position.y) &&
      Number.isFinite(bounds.x) &&
      Number.isFinite(bounds.y)
    ) {
      return { x: (position.x - bounds.x) / zoom, y: (position.y - bounds.y) / zoom };
    }
    return null;
  }

  canvasCenter() {
    return { x: this.canvas.width / 2, y: this.canvas.height / 2 };
  }

  zoomAt(point, factor) {
    const oldK = this.view.k;
    const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, oldK * factor));
    const ratio = k / oldK;
    this.view = {
      k,
      panX: point.x - (point.x - this.view.panX) * ratio,
      panY: point.y - (point.y - this.view.panY) * ratio,
    };
  }

  // The part of the canvas the inspector does not cover.
  visible() {
    const { width, height } = this.canvas;
    if (!this.selectedNode) return { width, height };
    return this.isNarrow()
      ? { width, height: Math.max(0, height - INSPECTOR_STACKED) }
      : { width: Math.max(0, width - INSPECTOR), height };
  }

  // Under the inspector, which floats over the canvas.
  covered(point) {
    const { width, height } = this.visible();
    return !!this.selectedNode && (point.x > width || point.y > height);
  }

  // Pans just enough that the inspector does not open on top of a node.
  reveal(id) {
    const at = this.layout?.pos.get(id);
    if (!at) return;
    const { width, height } = this.visible();
    // With hardly any graph left showing there is nowhere to move it to.
    if (width < 48 || height < 48) return;
    const { panX, panY, k } = this.view;
    const x = (at.x + MARGIN) * k + panX;
    const y = (at.y + MARGIN) * k + panY;
    this.view = { k, panX: panX - Math.max(0, x - (width - 24)), panY: panY - Math.max(0, y - (height - 24)) };
  }

  zoomCell(cell) {
    const { width, height } = this.visible();
    const k = Math.min(9, width / (cell.w + 16), height / (cell.h + 16));
    this.view = {
      k,
      panX: width / 2 - (cell.x + MARGIN + cell.w / 2) * k,
      panY: height / 2 - (cell.y + MARGIN + cell.h / 2) * k,
    };
  }

  onDown(event, cx) {
    const point = this.eventPoint(event);
    if (!point || this.covered(point)) return;
    if (this.projectMenuOpen) {
      this.projectMenuOpen = false;
      cx.notify();
    }
    const { node } = hitTest(this, point);
    this.drag = {
      start: point,
      panX: this.view.panX,
      panY: this.view.panY,
      moved: false,
      node: node && this.nodes.length <= DRAGGABLE ? node.id : null,
    };
  }

  onMove(event, cx) {
    const point = this.eventPoint(event);
    if (!point) return;
    const drag = this.drag;
    if (drag) {
      if (event.pressed_button !== undefined && event.pressed_button !== "left") {
        this.drag = null;
        cx.notify();
        return;
      }
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;
      if (!drag.moved) return;
      const at = drag.node && this.layout?.pos.get(drag.node);
      if (at) {
        at.x = (point.x - this.view.panX) / this.view.k - MARGIN;
        at.y = (point.y - this.view.panY) / this.view.k - MARGIN;
        this.layout.moved += 1;
        this.draw(cx);
      } else {
        this.view.panX = drag.panX + dx;
        this.view.panY = drag.panY + dy;
      }
      cx.notify();
      return;
    }
    const open = this.visible();
    const inside = point.x >= 0 && point.y >= 0 && point.x <= open.width && point.y <= open.height;
    const hit = inside ? hitTest(this, point) : { cell: null, node: null };
    const hover = hit.cell ? { cell: hit.cell.key, node: hit.node?.id ?? null } : null;
    if (hover?.cell === this.hover?.cell && hover?.node === this.hover?.node) return;
    this.hover = hover;
    cx.notify();
  }

  onUp(event, cx) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    if (!drag.moved) {
      const { cell, node } = hitTest(this, this.eventPoint(event) || drag.start);
      if (node) {
        return this.selectNode(node, cx);
      }
      if (this.selectedId) this.clearSelection();
      else if (cell) {
        this.zoomCell(cell);
        this.draw(cx);
      }
    }
    cx.notify();
  }

  // A positive delta is a scroll up, which zooms in.
  onWheel(event, cx) {
    const point = this.eventPoint(event) || this.canvasCenter();
    if (this.covered(point)) return;
    const raw = event.delta_lines ? Number(event.delta_lines.y || 0) * 40 : Number(event.delta?.y || 0);
    if (!raw) return;
    this.zoomAt(point, Math.exp(Math.max(-200, Math.min(200, raw)) * 0.0012));
    this.draw(cx);
    cx.stop_propagation();
    cx.notify();
  }

  onPinch(event, cx) {
    const point = this.eventPoint(event) || this.canvasCenter();
    if (this.covered(point)) return;
    this.zoomAt(point, Math.max(0.5, Math.min(2, 1 + Number(event.delta || 0))));
    this.draw(cx);
    cx.stop_propagation();
    cx.notify();
  }

  canvasCenter() {
    return { x: this.canvas.width / 2, y: this.canvas.height / 2 };
  }

  clearSelection() {
    this.selectedId = null;
    this.selectedNode = null;
    this.provenance = null;
    this.detailLoading = false;
    this.detailError = null;
    this.detailSeq += 1;
  }

  selectNode(node, cx) {
    this.selectedId = node.id;
    this.selectedNode = node;
    this.reveal(node.id);
    this.provenance = null;
    this.detailLoading = true;
    this.detailError = null;
    this.expanded = new Set();
    const seq = ++this.detailSeq;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const data = await this.getJson(`/v1/node?id=${encodeURIComponent(node.id)}`);
        if (seq !== this.detailSeq) return;
        this.provenance = data;
        this.detailLoading = false;
        cx.notify();
      } catch (error) {
        if (seq !== this.detailSeq) return;
        this.detailLoading = false;
        this.detailError = errorText(error);
        cx.notify();
      }
    });
  }

  retry(cx) {
    this.error = null;
    this.loading = true;
    this.lastHealthAt = 0;
    cx.notify();
    cx.spawn(async (cx) => {
      await this.refresh(cx, false);
    });
  }

  reload(cx) {
    this.lastHealthAt = 0;
    cx.spawn(async (cx) => {
      await this.refresh(cx, false);
    });
  }

  openSession(session, seq) {
    // The CLI reads from the same server as the graph, not the one it would find itself.
    const script = 'AGENT_BRAIN_URL="$4" agent-brain read "$1" "$2" "$3" | less';
    run("terminal.open", {
      argv: ["sh", "-c", script, "sh", session, String(Math.max(0, seq - 20)), String(seq + 20), this.apiBase],
      place: "tab",
    });
  }

  setFocus(focus, cx) {
    if (focus === this.focus) return;
    this.focus = focus;
    this.clearSelection();
    this.startLoad(cx, false);
    cx.notify();
  }

  toggleProjectMenu(cx) {
    this.projectMenuOpen = !this.projectMenuOpen;
    if (this.projectMenuOpen) {
      this.projectQuery = "";
      this.projectInput.set_value("");
    }
    cx.notify();
  }

  // "all projects" first, then the largest.
  filteredProjects() {
    const all = { id: null, name: "all projects", root: "" };
    const query = this.projectQuery.trim().toLowerCase();
    const count = (project) => this.projectCounts.get(project.id) || 0;
    const items = [all, ...[...this.projects].sort((a, b) => count(b) - count(a))];
    if (!query) return items;
    return items.filter(
      (item) => item.name.toLowerCase().includes(query) || (!!item.id && item.id.toLowerCase().includes(query)),
    );
  }

  chooseProject(project, cx) {
    this.projectMenuOpen = false;
    this.projectQuery = "";
    this.projectInput.set_value("");
    if (project === this.project) {
      cx.notify();
      return;
    }
    this.project = project;
    this.clearSelection();
    this.contentSig = "";
    this.graphText = null;
    this.startLoad(cx, false);
    cx.notify();
  }

  // Side panel only: reopen this view as its own tab, then close the panel.
  popOut() {
    const passed = { ...(props() || {}), focus: this.focus };
    delete passed.bare;
    delete passed.project;
    if (this.project) passed.project = this.project;
    run("tab.new", { name: "Memory", mod: "agent-brain-graph", props: passed });
    run("layout.hide", { id: "panel" });
  }

  projectLabel() {
    if (!this.project) return "all projects";
    const found = this.projects.find((item) => item.id === this.project);
    return found ? found.name : this.project;
  }

  projectName(id) {
    if (!id) return "no project";
    return this.projects.find((item) => item.id === id)?.name || this.nodeById.get(id)?.text || id;
  }

  projectLabel() {
    return this.project ? this.projectName(this.project) : "all projects";
  }

  footerText() {
    const node = this.hover?.node && this.nodeById.get(this.hover.node);
    if (node) {
      const project = this.projectName(this.stats.info.get(node.id)?.home);
      const edges = this.shown.degree.get(node.id) || 0;
      return `${node.label.toLowerCase()} · ${node.text.replace(/\s+/g, " ")} · ${project} · ${edges} edges`;
    }
    const cell = this.hover && this.geometry?.layout.cells.find((item) => item.key === this.hover.cell);
    return cell ? `${cell.name} · ${cell.nodes.length} nodes` : "click a node to see where it came from";
  }

  isNarrow() {
    return this.size.width > 0 && this.size.width / appZoom() < 780;
  }

  // One line in the middle of the graph, when there is nothing to draw.
  renderEmptyState(c) {
    const column = v_flex().absolute().inset_0().items_center().justify_center().p(24).gap(8).text_color(c.label);
    if (this.loading) return column.child("…");
    if (this.error) {
      return column
        .child(`could not reach ${this.apiBase}: ${this.error}`)
        .child("start it with: agent-brain serve")
        .child(button(c, "ab-retry", "retry", (_e, cx) => this.retry(cx)));
    }
    return column
      .child("no memories yet")
      .child(button(c, "ab-retry-nodes", "reload", (_e, cx) => this.reload(cx)));
  }

  renderCanvas(c) {
    const container = div()
      .id("ab-canvas")
      .relative()
      .flex_1()
      .w_full()
      .min_w(0)
      .min_h(0)
      .overflow_hidden()
      .bg(c.graph)
      .on_size_change((size, cx) => {
        const zoom = appZoom();
        const width = size.width / zoom;
        const height = size.height / zoom;
        if (this.canvas.width === width && this.canvas.height === height) return;
        this.canvas = { width, height };
        cx.notify();
        const relayout = (cx) => {
          this.layoutDirty = true;
          this.draw(cx);
        };
        if (!this.geometry) return relayout(cx);
        // A window being resized sends a size for every step: wait for the last.
        const resize = (this.resizeSeq = (this.resizeSeq || 0) + 1);
        cx.timer.after(150, (cx) => {
          if (resize === this.resizeSeq) relayout(cx);
        });
      })
      .on_mouse_down("left", (event, cx) => this.onDown(event, cx))
      .on_window_mouse_move((event, cx) => this.onMove(event, cx))
      .on_window_mouse_up("left", (event, cx) => this.onUp(event, cx))
      .on_scroll_wheel((event, cx) => this.onWheel(event, cx))
      .on_pinch((event, cx) => this.onPinch(event, cx));

    if (!this.nodes.length) return container.child(this.renderEmptyState(c));
    const open = this.visible();
    container.children(graphChildren(this, c, open.width, open.height));
    if (this.error) {
      // The stacked inspector covers the bottom of the canvas.
      const above = this.selectedNode && this.isNarrow() ? INSPECTOR_STACKED : 0;
      container.child(
        div().id("ab-reconnecting").absolute().left(8).bottom(above + 8).px(6).bg(c.bar).border_1().border_color(c.border)
          .text_color(c.label).tooltip(this.error).child("reconnecting…"),
      );
    }
    return container;
  }

  renderMain(c) {
    const narrow = this.isNarrow();
    const graph = v_flex().relative().flex_1().min_w(0).min_h(0).when(!narrow, (el) => el.h_full())
      .child(this.renderCanvas(c))
      .child(footer(this, c))
      .when(!!this.selectedNode, (el) => el.child(renderInspector(this, c, narrow)));
    const main = (narrow ? v_flex() : h_flex()).id("ab-main").flex_1().w_full().min_h(0);
    return main
      .when(this.display.open, (el) => el.child(renderPanel(this, c, narrow)))
      .child(graph);
  }

  render() {
    const c = colors();
    return v_flex()
      .id("ab-root")
      .relative()
      .size_full()
      .min_h(0)
      .bg(c.graph)
      .font_family(font())
      .text_size(11)
      .line_height("16px")
      .text_color(c.label)
      .on_size_change((size, cx) => {
        if (this.size.width === size.width && this.size.height === size.height) return;
        this.size = { width: size.width, height: size.height };
        cx.notify();
      })
      .child(topBar(this, c))
      .child(typeStrip(this, c))
      .child(this.renderMain(c))
      .when(this.projectMenuOpen, (el) => el.child(projectMenu(this, c)));
  }
}
