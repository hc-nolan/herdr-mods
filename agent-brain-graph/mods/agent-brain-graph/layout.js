// Where every cell and node goes. No drawing, no Herdr imports, no randomness:
// the same input always gives the same picture. QuickJS interrupts long
// continuations, so `layoutSteps` pauses often for the caller to yield.
//
// buildLayout(groups, { width, height, shape, spacing })
//   groups:  [{ key, name, nodes: [{ id, rank, cluster }] }]
//            rank:    placed first when higher (project 2, session 1, the rest 0)
//            cluster: nodes with the same value are kept near each other (the session id)
//   shape:   "tiles" (default) or "circles"
//   spacing: 1 is 100%
// returns { cells, pos }
//   cells: [{ key, name, nodes, x, y, w, h, r?, head, pitch, x0, y0, cols, rows }]
//   pos:   Map of node id to { x, y, pitch }

const GAP = 3;          // half the space between two tiles, at 100%
const HEAD = 20;        // a tile's name row
const PAD = 5;
const MAX_PITCH = 9;    // grid step, so small projects don't spread out
const FILL = 1.75;      // grid slots per node: under 1.2 the clusters disappear
const MIN_WEIGHT = 58;  // a one-node project still gets a cell that fits its name
const GOLDEN = 2.39996;

function random(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h;
}

/** Squarified treemap. Items are [{ weight }], largest first. */
export function squarify(items, x, y, w, h) {
  const out = [];
  const scale = (w * h) / items.reduce((sum, i) => sum + i.weight, 0);
  let rest = items.map((item) => ({ item, area: item.weight * scale }));
  while (rest.length) {
    const side = Math.min(w, h);
    let row = [];
    let sum = 0;
    let best = Infinity;
    while (rest.length) {
      const next = sum + rest[0].area;
      const worst = Math.max(...[...row, rest[0]].map(({ area }) =>
        Math.max((side * side * area) / (next * next), (next * next) / (side * side * area))));
      if (worst > best) break;
      best = worst;
      sum = next;
      row.push(rest[0]);
      rest = rest.slice(1);
    }
    const depth = sum / side;
    let at = 0;
    for (const { item, area } of row) {
      const length = area / depth;
      out.push(w >= h ? { item, x, y: y + at, w: depth, h: length } : { item, x: x + at, y, w: length, h: depth });
      at += length;
    }
    if (w >= h) { x += depth; w -= depth; } else { y += depth; h -= depth; }
  }
  return out;
}

function tiles(items, width, height, spacing) {
  const gap = GAP * spacing;
  return squarify(items, 0, 0, width, height).map(({ item, x, y, w, h }) => ({
    ...item, x: x + gap, y: y + gap, w: Math.max(8, w - 2 * gap), h: Math.max(8, h - 2 * gap),
  }));
}

/** Largest first, each at the nearest free spot along a spiral, then scaled to fit. */
function circles(items, width, height, spacing) {
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  const unit = Math.sqrt((width * height * 0.5) / Math.PI / total);
  const placed = [];
  for (const item of items) {
    const r = unit * Math.sqrt(item.weight);
    let x = 0;
    let y = 0;
    for (let step = 0; ; step++) {
      const d = 7 * Math.sqrt(step);
      x = Math.cos(step * GOLDEN) * d * 1.18;
      y = Math.sin(step * GOLDEN) * d * 0.9;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) > p.r + r + 6 * spacing)) break;
    }
    placed.push({ item, x, y, r });
  }
  const left = Math.min(...placed.map((p) => p.x - p.r));
  const right = Math.max(...placed.map((p) => p.x + p.r));
  const top = Math.min(...placed.map((p) => p.y - p.r)) - 12; // the first name sits above its circle
  const bottom = Math.max(...placed.map((p) => p.y + p.r));
  const k = Math.min(width / (right - left), height / (bottom - top));
  const dx = (width - (right - left) * k) / 2;
  const dy = (height - (bottom - top) * k) / 2;
  return placed.map(({ item, x, y, r }) => ({
    ...item, x: dx + (x - r - left) * k, y: dy + (y - r - top) * k, w: 2 * r * k, h: 2 * r * k, r: r * k,
  }));
}

/** Gives every node of a cell its own slot on the cell's grid. */
function* fill(cell, pos) {
  const round = cell.r !== undefined;
  const { nodes } = cell;
  cell.head = round ? 0 : cell.w > 64 && cell.h > 40 ? HEAD : 4;
  const pad = round ? 0 : PAD;
  const innerW = cell.w - 2 * pad;
  const innerH = cell.h - cell.head - pad;
  const area = round ? Math.PI * cell.r * cell.r * 0.8 : innerW * innerH;
  // A thin or tiny cell can hold fewer whole rows than its area says: tighten until all fit.
  let pitch = Math.min(MAX_PITCH, Math.sqrt(area / nodes.length / FILL));
  let slots;
  for (;; pitch *= 0.94) {
    const cols = Math.max(1, Math.floor(innerW / pitch));
    const rows = Math.max(1, Math.floor(innerH / pitch));
    const x0 = cell.x + pad + (innerW - (cols - 1) * pitch) / 2;
    const y0 = cell.y + cell.head + (innerH - (rows - 1) * pitch) / 2;
    const ok = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows
      && (!round || Math.hypot(x0 + i * pitch - cell.x - cell.r, y0 + j * pitch - cell.y - cell.r) < cell.r - pitch * 0.9);
    let count = 0;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) if (ok(i, j)) count++;
    if (count >= nodes.length) { Object.assign(cell, { pitch, cols, rows, x0, y0 }); slots = ok; break; }
  }
  const { cols, rows, x0, y0 } = cell;

  const rand = random(hash(cell.key));
  const clusters = [...new Set(nodes.map((n) => n.cluster))];
  const centers = new Map(clusters.map((key, i) => {
    const f = (i + 0.5) / clusters.length;
    if (round) return [key, [0.5 + Math.cos(i * GOLDEN) * 0.36 * Math.sqrt(f), 0.5 + Math.sin(i * GOLDEN) * 0.36 * Math.sqrt(f)]];
    return [key, [0.1 + 0.8 * ((i * 0.618034 + 0.3) % 1), 0.1 + 0.8 * f]];
  }));
  const used = new Set();
  const order = [...nodes].sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
  let done = 0;
  for (const node of order) {
    if (++done % 40 === 0) yield;
    const rank = node.rank ?? 0;
    const [cx, cy] = rank > 1 ? [0.5, 0.5] : centers.get(node.cluster);
    const spread = rank ? 0.01 : 0.05 + 0.22 * rand() * (1 + 3 / clusters.length);
    const angle = rand() * 2 * Math.PI;
    const ci = Math.round((cx + Math.cos(angle) * spread) * (cols - 1));
    const cj = Math.round((cy + Math.sin(angle) * spread) * (rows - 1));
    // The nearest free slot, one ring at a time.
    for (let ring = 0, found = false; !found; ring++) {
      let best = Infinity;
      let at = null;
      for (let i = -ring; i <= ring; i++) {
        const step = Math.abs(i) === ring || ring === 0 ? 1 : 2 * ring;
        for (let j = -ring; j <= ring; j += step) {
          const a = ci + i;
          const b = cj + j;
          if (!slots(a, b) || used.has(a * rows + b)) continue;
          const d = i * i + j * j + rand() * 0.5;
          if (d < best) { best = d; at = [a, b]; }
        }
      }
      if (!at) continue;
      used.add(at[0] * rows + at[1]);
      pos.set(node.id, { x: x0 + at[0] * pitch, y: y0 + at[1] * pitch, pitch });
      found = true;
    }
  }
}

export function* layoutSteps(groups, { width, height, shape = "tiles", spacing = 1 }) {
  const items = groups.filter((g) => g.nodes.length)
    .map((g) => ({ ...g, weight: groups.length > 1 ? Math.max(g.nodes.length, MIN_WEIGHT) : 1 }))
    .sort((a, b) => b.weight - a.weight || b.nodes.length - a.nodes.length || (String(a.key) < String(b.key) ? -1 : 1));
  const pos = new Map();
  if (!items.length || width <= 0 || height <= 0) return { cells: [], pos };
  const cells = (shape === "circles" ? circles : tiles)(items, width, height, spacing);
  for (const cell of cells) {
    yield;
    yield* fill(cell, pos);
  }
  return { cells, pos };
}

/** `layoutSteps` run in one go. */
export function buildLayout(groups, options) {
  const steps = layoutSteps(groups, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
