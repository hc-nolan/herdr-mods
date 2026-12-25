import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLayout } from "./layout.js";

const SIZES = [1010, 720, 560, 540, 420, 400, 372, 300, 296, 286, 142, 118, 74, 70, 62, 54, 40, 40, 34, 28, 14, 12, 9, 5, 2, 1, 1];
let id = 0;
const groups = SIZES.map((n, g) => ({ key: `g${g}`, name: `project ${g}`,
  nodes: Array.from({ length: n }, (_, i) => ({ id: id++, rank: i === 0 ? 2 : i === 1 ? 1 : 0, cluster: `g${g}s${i % Math.ceil(n / 60)}` })) }));

for (const shape of ["tiles", "circles"]) {
  for (const [width, height] of [[1000, 820], [600, 900], [1900, 500]]) {
    test(`${shape} ${width}x${height}: every node has its own slot inside its cell`, () => {
      const { cells, pos } = buildLayout(groups, { width, height, shape });
      assert.equal(cells.length, groups.length);
      assert.equal(pos.size, id);
      assert.equal(new Set([...pos.values()].map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`)).size, id);
      for (const c of cells) for (const n of c.nodes) {
        const p = pos.get(n.id);
        if (c.r) assert.ok(Math.hypot(p.x - c.x - c.r, p.y - c.y - c.r) <= c.r);
        else assert.ok(p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y + c.head - 1 && p.y <= c.y + c.h);
      }
      for (const [i, a] of cells.entries()) for (const b of cells.slice(i + 1)) {
        if (a.r) assert.ok(Math.hypot(a.x + a.r - b.x - b.r, a.y + a.r - b.y - b.r) >= a.r + b.r - 0.01);
        else assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01);
      }
    });
  }
  test(`${shape}: the same input gives the same picture`, () => {
    const at = () => [...buildLayout(groups, { width: 1000, height: 820, shape }).pos];
    assert.deepEqual(at(), at());
  });
  test(`${shape}: one project, one node and none`, () => {
    assert.equal(buildLayout([groups[0]], { width: 1000, height: 820, shape }).pos.size, 1010);
    assert.equal(buildLayout([groups.at(-1)], { width: 1000, height: 820, shape }).pos.size, 1);
    assert.equal(buildLayout([], { width: 1000, height: 820, shape }).pos.size, 0);
  });
}
