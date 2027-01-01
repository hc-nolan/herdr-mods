// Draws the laid-out graph. World coordinates are the layout's pixels at 100%,
// inset from the canvas by MARGIN; the screen shows them at `view.view`.

import { View, div, PathBuilder } from "gpui-kit";
import { colorOf, sideOf, weightOf, withOpacity } from "./display.js";
import { CHAR } from "./theme.js";

export const MARGIN = 6;
// GPUI indexes a path's vertices with 16 bits, so big batches are split.
const BATCH = 500;
const MAX_LABELS = 46;
// Placing names must not run into the deadline on a render.
const LABEL_TRIES = 600;
// How one project relates to another, set with `agent-brain projects link`.
const RELATIONS = new Set(["SUCCEEDS", "PART_OF", "RELATED"]);
const LARGE = new Set(["Session", "Project"]);

// Handing a big path to the host costs milliseconds each time, so each one lives
// in its own view, which is not rendered again when the graph pans or zooms.
class PathLayer extends View {
  init(layer) {
    this.layer = layer;
  }

  render() {
    const { path, color } = this.layer;
    return div()
      .size_full()
      .relative()
      .child(globalThis.window.paint_path(path, color).absolute().top(0).left(0).size_full());
  }
}

// The host's builder is a plain object whose methods refer back to it, so each
// one, with every point it was given, stays in the script heap until the engine
// collects cycles, which is when the heap is nearly full. Emptying it frees it
// at once.
function take(builder) {
  const path = builder.build();
  for (const key of Object.keys(builder)) delete builder[key];
  return path;
}

// Paths of one colour, split into batches.
function batches(create) {
  const paths = [];
  let builder = null;
  let count = 0;
  const flush = () => {
    if (builder) paths.push(take(builder));
    builder = null;
    count = 0;
    return paths;
  };
  return {
    flush,
    next(size = 1) {
      if (count >= BATCH) flush();
      builder ||= create();
      count += size;
      return builder;
    },
  };
}

function layers() {
  const byColor = new Map();
  return {
    // Shapes share a path only if `kind` matches too: a path has one width and
    // one dash pattern, those of the builder that started it.
    at(color, create, kind = "", size = 1) {
      const key = `${color} ${kind}`;
      let item = byColor.get(key);
      if (!item) byColor.set(key, (item = { color, ...batches(create) }));
      return item.next(size);
    },
    entities(cx) {
      return [...byColor.values()].flatMap(({ color, flush }) => flush().map((path) => cx.new(PathLayer, { path, color })));
    },
  };
}

const square = (x, y, half, point) => [
  point(x - half, y - half),
  point(x + half, y - half),
  point(x + half, y + half),
  point(x - half, y + half),
];

// Superseded memories are fainter.
const nodeFill = (view, c, node) => {
  const color = colorOf(node, view.display, view.stats, c);
  return node.closed ? withOpacity(color, 0.4) : color;
};

// Right angles between tiles, a shallow curve between circles.
function route(builder, shape, a, b, point) {
  builder.move_to(...point(a.x, a.y));
  if (shape === "circles") {
    const cx = (a.x + b.x) / 2 + (b.y - a.y) * 0.14;
    const cy = (a.y + b.y) / 2 - (b.x - a.x) * 0.14;
    builder.curve_to(...point(b.x, b.y), ...point(cx, cy));
  } else {
    const mid = (a.x + b.x) / 2;
    builder.line_to(...point(mid, a.y)).line_to(...point(mid, b.y)).line_to(...point(b.x, b.y));
  }
}

function arrow(shape, a, b, size) {
  const turn = shape === "circles" ? Math.atan2(b.y - a.y, b.x - a.x) : b.x >= a.x ? 0 : Math.PI;
  const at = (back, side) => [
    b.x - Math.cos(turn) * back * size - Math.sin(turn) * side * size,
    b.y - Math.sin(turn) * back * size + Math.cos(turn) * side * size,
  ];
  return [at(3, 0), at(11, 5), at(11, -5)];
}

// A zoom step this big (in log) redraws what is sized in screen pixels.
const ZOOM_STEP = 0.2;

const PARTS = ["grid", "links", "within", "between", "relations", "arrows", "dots", "names"];

// What each part of the picture was drawn from, and how far the zoom may move
// before it is drawn again. A part is kept for as long as its key holds.
function wanted(view, layout, c) {
  const { display, shownVersion } = view;
  const theme = [c.gridDot, c.other, c.supersedes, c.strong, ...Object.values(c.types)].join();
  const { shape, edgeWidth, sizeBy, sizeMin, sizeMax, colorBy } = display;
  const place = `${layout.id}.${layout.moved} ${theme}`;
  const lines = `${place} ${shownVersion} ${edgeWidth} ${shape}`;
  return {
    // Dashes are screen pixels, so the dots drift off the grid unless redrawn.
    grid: [place, 0.005],
    links: [lines, Infinity],
    within: [lines, Infinity],
    between: [lines, Infinity],
    relations: [lines, Infinity],
    arrows: [`${place} ${shownVersion} ${shape}`, ZOOM_STEP],
    dots: [`${place} ${shownVersion} ${sizeBy} ${sizeMin} ${sizeMax} ${colorBy}`, ZOOM_STEP],
    names: [`${place} ${shownVersion} ${sizeBy} ${sizeMin} ${sizeMax}`, Infinity],
  };
}

const holds = (part, [key, step], k) => !!part && part.key === key && Math.abs(Math.log(k / part.k)) <= step;

/** Whether any part of the picture on screen is out of date. */
export function outdated(view, geometry, c) {
  if (!geometry) return true;
  const want = wanted(view, geometry.layout, c);
  return PARTS.some((name) => !holds(geometry.parts[name], want[name], view.view.k));
}

/** The cached paths of one layout, reusing what `old` still has right.
 *  Coordinates are percentages of the layout's box, so panning and zooming only
 *  move and resize that box. Edges are drawn solid, and faded where they are
 *  placed, so zooming never redraws them. Thousands of shapes overrun the script
 *  deadline in one go, so this yields. Null if `stale()` says to give up. */
export async function buildGeometry(view, cx, c, layout, k, stale, old) {
  const { width, height, cells, pos } = layout;
  const point = (x, y) => [`${((x / width) * 100).toFixed(4)}%`, `${((y / height) * 100).toFixed(4)}%`];
  const { display, shown, nodeById } = view;
  const { shape, edgeWidth } = display;
  const want = wanted(view, layout, c);
  const parts = {};
  const fresh = {};
  for (const name of PARTS) {
    if (holds(old?.parts[name], want[name], k)) parts[name] = old.parts[name];
    else fresh[name] = layers();
  }
  let started = Date.now();
  let done = 0;
  // Every pause lets a whole frame go by, so the slices between are not tiny.
  const pause = async () => {
    if (++done % 25 || Date.now() - started <= 16) return true;
    await cx.sleep(1);
    started = Date.now();
    return !stale();
  };

  // A row of dots is one dashed line, a whole number of dashes long so the next
  // row starts in step.
  if (fresh.grid) {
    for (const cell of cells) {
      if (cell.r !== undefined) continue;
      const step = Math.max(1, Math.ceil(7 / (cell.pitch * k)));
      const gap = cell.pitch * step;
      const across = Math.ceil(cell.cols / step);
      for (let j = 0; j < cell.rows; j += step) {
        const y = cell.y0 + j * cell.pitch;
        const left = cell.x0 - 0.5 / k;
        fresh.grid
          .at(c.gridDot, () => PathBuilder.stroke(1).dash_array([1, gap * k - 1]), gap, across)
          .move_to(...point(left, y))
          .line_to(...point(left + across * gap, y));
        if (!(await pause())) return null;
      }
    }
  }

  const stroke = (size) => () => PathBuilder.stroke(size * edgeWidth);
  if (PARTS.slice(1, 6).some((name) => fresh[name])) {
    const cellOf = new Map();
    for (const cell of cells) for (const node of cell.nodes) cellOf.set(node.id, cell.key);
    for (const edge of shown.edges) {
      if (!(await pause())) return null;
      const a = pos.get(edge.source);
      const b = pos.get(edge.target);
      if (!a || !b) continue;
      if (edge.type === "SUPERSEDES") {
        const name = cellOf.get(edge.source) === cellOf.get(edge.target) ? "within" : "between";
        if (fresh[name]) route(fresh[name].at(c.supersedes, stroke(1)), shape, a, b, point);
      } else if (RELATIONS.has(edge.type)) {
        if (fresh.relations) {
          const size = edge.type === "SUCCEEDS" ? 2 : 1;
          route(fresh.relations.at(c.strong, stroke(size), size), shape, a, b, point);
        }
        if (fresh.arrows && edge.type !== "RELATED") {
          fresh.arrows
            .at(c.strong, () => PathBuilder.fill())
            .add_polygon(arrow(shape, a, b, 1 / k).map(([x, y]) => point(x, y)), true);
        }
      } else if (fresh.links) {
        fresh.links.at(c.other, stroke(0.7)).move_to(...point(a.x, a.y)).line_to(...point(b.x, b.y));
      }
    }
  }

  if (fresh.dots) {
    for (const node of shown.nodes) {
      if (!(await pause())) return null;
      const at = pos.get(node.id);
      if (!at) continue;
      const weight = weightOf(nodeById.get(node.id), display, view.stats, shown);
      const half = sideOf(node, weight, display, at.pitch, k) / 2 / k;
      fresh.dots.at(nodeFill(view, c, node), () => PathBuilder.fill()).add_polygon(square(at.x, at.y, half, point), false);
    }
  }

  // Every name that could show, most edges first, and the big squares names
  // keep clear of. Gathering them in a render would overrun its deadline.
  let found = null;
  if (fresh.names) {
    found = { names: [], large: [] };
    for (const cell of cells) {
      for (const item of cell.nodes) {
        if (!(await pause())) return null;
        if (!shown.ids.has(item.id)) continue;
        const node = nodeById.get(item.id);
        const at = pos.get(item.id);
        const entry = {
          node,
          at,
          weight: weightOf(node, display, view.stats, shown),
          edge: cell.x + cell.w,
          degree: shown.degree.get(item.id) || 0,
          full: String(node.text || node.id),
        };
        if (LARGE.has(node.label)) found.large.push(entry);
        else {
          found.names.push(entry);
          // Only these can grow past the size names keep clear of.
          if (sideOf(node, entry.weight, display, at.pitch, 14) > 14) found.large.push(entry);
        }
      }
    }
    found.names.sort((a, b) => b.degree - a.degree);
  }

  for (const [name, item] of Object.entries(fresh)) {
    parts[name] = { key: want[name][0], k, items: item.entities(cx) };
  }
  if (found) Object.assign(parts.names, found);
  return { layout, parts };
}

/** Drops the paths of `geometry` that `keep` does not share. */
export const releaseGeometry = (geometry, keep) => {
  if (!geometry) return;
  for (const name of PARTS) {
    const part = geometry.parts[name];
    if (part && part !== keep?.parts[name]) for (const layer of part.items) layer.release();
  }
};

const screen = (view, x, y) => ({
  x: (x + MARGIN) * view.view.k + view.view.panX,
  y: (y + MARGIN) * view.view.k + view.view.panY,
});

function cells(view, c, layout, cw, ch) {
  const k = view.view.k;
  const output = [];
  for (const cell of layout.cells) {
    const { x, y } = screen(view, cell.x, cell.y);
    const w = cell.w * k;
    const h = cell.h * k;
    if (x > cw || y > ch || x + w < 0 || y + h < 0) continue;
    const hot = view.hover?.cell === cell.key && !view.hover.node;
    output.push(
      div().absolute().left(x).top(y).w(w).h(h).bg(c.cell).border_1()
        .border_color(hot ? c.borderHover : c.border)
        .when(cell.r !== undefined, (el) => el.rounded_full()),
    );
  }
  return output;
}

const cut = (text, room) => {
  const fits = Math.floor(room / CHAR);
  return text.length <= fits ? text : `${text.slice(0, Math.max(1, fits - 1))}…`;
};

// Names stay pinned to the top or left edge of the view when a cell runs off it.
function cellNames(view, c, layout, cw, ch) {
  const k = view.view.k;
  const output = [];
  for (const cell of layout.cells) {
    const { x, y } = screen(view, cell.x, cell.y);
    const w = cell.w * k;
    const h = cell.h * k;
    if (x > cw || y > ch || x + w < 0 || y + h < 0) continue;
    const count = String(cell.nodes.length);
    if (cell.r !== undefined) {
      if (cell.r * k < 24) continue;
      const room = Math.max(w, 90);
      const name = cut(cell.name, room);
      const width = name.length * CHAR + 10;
      output.push(
        div().absolute().left(x + w / 2 - width / 2).top(y - 8).w(width).h(16).px(4).bg(c.graph)
          .font_bold().text_color(c.strong).whitespace_nowrap().child(name),
      );
      continue;
    }
    if (cell.head <= 10 && w < 70) continue;
    const name = cut(cell.name, w - 16);
    const both = (name.length + count.length + 1) * CHAR + 10 <= w - 16;
    if (x + w < name.length * CHAR + 40 || y + h < 24) continue;
    output.push(
      div().absolute().left(Math.max(x, 0) + 2).top(Math.max(y, 0) + 4).h(16).px(6).flex().flex_row().gap(8)
        .whitespace_nowrap().when(k > 1.3, (el) => el.bg(c.cell))
        .child(div().font_bold().text_color(c.strong).child(name))
        .when(both, (el) => el.child(div().text_color(c.label).child(count))),
    );
  }
  return output;
}

function labels(view, c, layout, cw, ch) {
  const { display, selectedId } = view;
  const k = view.view.k;
  if (display.labels === "off" || (display.labels === "auto" && k * 100 < display.labelZoom)) return [];
  const { names, large } = view.geometry.parts.names;
  const sizeOf = (item) => sideOf(item.node, item.weight, display, item.at.pitch, k);
  // Boxes by the rows they cross, so a name is checked against near ones only.
  const rows = new Map();
  const span = (y, h) => [Math.floor(y / 32), Math.floor((y + h) / 32)];
  const take = (box) => {
    const [from, to] = span(box[1], box[3]);
    for (let row = from; row <= to; row += 1) {
      const list = rows.get(row);
      if (list) list.push(box);
      else rows.set(row, [box]);
    }
  };
  const free = (x, y, w, h) => {
    const [from, to] = span(y, h);
    for (let row = from; row <= to; row += 1) {
      for (const q of rows.get(row) || []) {
        if (x < q[0] + q[2] && x + w > q[0] && y < q[1] + q[3] && y + h > q[1]) return false;
      }
    }
    take([x, y, w, h]);
    return true;
  };
  const { panX, panY } = view.view;
  const left = (at) => (at.x + MARGIN) * k + panX;
  const top = (at) => (at.y + MARGIN) * k + panY;
  const off = (x, y) => x < 0 || y < 0 || x > cw || y > ch;
  for (const item of large) {
    const x = left(item.at);
    const y = top(item.at);
    if (off(x, y)) continue;
    const side = sizeOf(item);
    if (LARGE.has(item.node.label) || side > 14) take([x - side / 2, y - side / 2, side - 1, side]);
  }
  const seen = new Set();
  const output = [];
  let tries = 0;
  const place = (item) => {
    const x = left(item.at);
    const y = top(item.at);
    if (off(x, y)) return;
    tries += 1;
    const side = sizeOf(item);
    const room = Math.min((item.edge + MARGIN) * k + panX - 4, cw) - x - side / 2 - 14;
    if (room < 44) return;
    const selected = item.node.id === selectedId;
    if (seen.has(item.full) && !selected) return;
    const text = cut(item.full.replace(/\s+/g, " "), room);
    const width = text.length * CHAR + 8;
    if (!free(x + side / 2 + 3, y - 9, width + 2, 18)) return;
    seen.add(item.full);
    output.push(
      div().absolute().left(x + side / 2 + 4).top(y - 8).w(width).h(16).px(4).bg(withOpacity(c.cell, 0.9))
        .whitespace_nowrap().overflow_hidden().text_color(selected ? c.strong : c.nodeLabel).child(text),
    );
  };
  // The selected node's name comes first.
  const chosen = selectedId && names.find((item) => item.node.id === selectedId);
  if (chosen) place(chosen);
  for (let i = 0; i < names.length && output.length < MAX_LABELS && tries < LABEL_TRIES; i += 1) {
    if (names[i] !== chosen) place(names[i]);
  }
  return output;
}

const paint = (builder, color) =>
  globalThis.window.paint_path(take(builder), color).absolute().top(0).left(0).size_full();

// The selected node's own edges and neighbours, drawn each frame at full strength.
function selection(view, c, layout, cw, ch) {
  const id = view.selectedId;
  const at = view.shown.ids.has(id) && layout.pos.get(id);
  if (!at) return [];
  const { display, shown, nodeById } = view;
  const k = view.view.k;
  const point = (x, y) => {
    const p = screen(view, x, y);
    return [p.x, p.y];
  };
  const output = [];
  const near = new Map();
  const lines = new Map();
  const add = (map, color, create) => {
    let item = map.get(color);
    if (!item) map.set(color, (item = { builders: [], count: 0, create }));
    if (item.count % BATCH === 0) item.builders.push(item.create());
    item.count += 1;
    return item.builders[item.builders.length - 1];
  };
  for (const edge of shown.edgesOf.get(id) || []) {
    const a = layout.pos.get(edge.source);
    const b = layout.pos.get(edge.target);
    if (!a || !b) continue;
    const supersedes = edge.type === "SUPERSEDES";
    const color = supersedes ? withOpacity(c.supersedes, 1, display.edgeOpacity) : withOpacity(c.strong, 0.32, display.edgeOpacity);
    route(add(lines, color, () => PathBuilder.stroke((supersedes ? 1.6 : 1) * display.edgeWidth)), display.shape, a, b, point);
    const other = edge.source === id ? edge.target : edge.source;
    near.set(other, nodeById.get(other));
  }
  for (const [color, item] of lines) for (const builder of item.builders) output.push(paint(builder, color));
  const dots = new Map();
  for (const node of near.values()) {
    const where = layout.pos.get(node.id);
    if (!where) continue;
    const { x, y } = screen(view, where.x, where.y);
    if (x < -12 || y < -12 || x > cw + 12 || y > ch + 12) continue;
    const side = sideOf(node, weightOf(node, display, view.stats, shown), display, where.pitch, k);
    add(dots, nodeFill(view, c, node), () => PathBuilder.fill())
      .add_polygon(square(x, y, Math.max(4, Math.min(12, side)) / 2, (px, py) => [px, py]), true);
  }
  for (const [color, item] of dots) for (const builder of item.builders) output.push(paint(builder, color));
  const { x, y } = screen(view, at.x, at.y);
  const node = nodeById.get(id);
  output.push(div().absolute().left(x - 4).top(y - 4).w(8).h(8).bg(c.types[node.label] || c.none));
  output.push(div().absolute().left(x - 8).top(y - 8).w(16).h(16).border_1().border_color(c.strong));
  return output;
}

/** Everything inside the canvas, back to front. `cw` and `ch` are what the
 *  inspector leaves uncovered. */
export function graphChildren(view, c, cw = view.canvas.width, ch = view.canvas.height) {
  const geometry = view.geometry;
  if (!geometry) return [];
  const { layout, parts } = geometry;
  const k = view.view.k;
  const { edgeOpacity } = view.display;
  const origin = screen(view, 0, 0);
  // A selection dims everything it does not reach.
  const selected = view.shown.ids.has(view.selectedId);
  const place = (name, opacity = 1, dim = 1) => {
    const alpha = Math.min(1, opacity) * (selected ? dim : 1);
    return (parts[name]?.items || []).map((layer) =>
      div().absolute().left(origin.x).top(origin.y).w(layout.width * k).h(layout.height * k)
        .when(alpha < 1, (el) => el.opacity(alpha))
        .child(layer),
    );
  };
  return [
    ...cells(view, c, layout, cw, ch),
    ...place("grid"),
    ...place("links", 0.034 * Math.min(3, k) * edgeOpacity, 0.53),
    ...place("within", 0.24 * Math.min(2, k) * edgeOpacity, 0.5),
    ...place("between", 0.75 * edgeOpacity, 0.5),
    ...place("relations", edgeOpacity, 0.5),
    ...place("arrows", edgeOpacity, 0.5),
    ...place("dots", 1, 0.62),
    ...selection(view, c, layout, cw, ch),
    ...cellNames(view, c, layout, cw, ch),
    ...labels(view, c, layout, cw, ch),
  ];
}

/** The cell and shown node under a canvas point. */
export function hitTest(view, point) {
  const layout = view.geometry?.layout;
  if (!layout) return { cell: null, node: null };
  const k = view.view.k;
  const x = (point.x - view.view.panX) / k - MARGIN;
  const y = (point.y - view.view.panY) / k - MARGIN;
  const cell = layout.cells.find(
    (q) => x >= q.x && y >= q.y && x <= q.x + q.w && y <= q.y + q.h
      && (q.r === undefined || Math.hypot(x - q.x - q.r, y - q.y - q.r) <= q.r),
  );
  if (!cell) return { cell: null, node: null };
  let node = null;
  let best = Math.max(6 / k, cell.pitch * 0.7);
  for (const item of cell.nodes) {
    if (!view.shown.ids.has(item.id)) continue;
    const at = layout.pos.get(item.id);
    const distance = Math.hypot(at.x - x, at.y - y);
    if (distance < best) {
      best = distance;
      node = view.nodeById.get(item.id);
    }
  }
  return { cell, node };
}
