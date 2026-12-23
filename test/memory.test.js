import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawLayers, STYLES } from 'dungeon-mapper';
import { Stroke } from 'dungeon-mapper/drafting';
import { cellsIn, copy, dig, empty, even, fill, fromShapes, hall } from 'dungeon-mapper/plan';
import { cellars } from '../examples/cellars.mjs';

const start = () => (Array.isArray(cellars) ? fromShapes(cellars) : copy(cellars));
const stroke = (plan, tool, points, options) => {
  const s = new Stroke(plan, tool, points[0], options);
  points.slice(1).forEach((p) => s.move(p));
  const { options: found, picked } = s.finish();
  assert.ok(found.length, `${tool} did nothing`);
  return found[picked].plan;
};
const loop = (x, y, r) => Array.from({ length: 25 }, (_, i) => [x + r * Math.cos((i / 24) * 2 * Math.PI), y + r * Math.sin((i / 24) * 2 * Math.PI)]);
const cave = (x, y, r) => ({ what: 'cave', points: even(loop(x, y, r)), gaps: [], doors: [] });

/** A map changed a step at a time, in every way that moves a mark. */
const STEPS = [
  (p) => { dig(p, cellsIn([[30, 2], [35, 6]])); return p; },
  (p) => { hall(p, cellsIn([[36, 4], [39, 4]])); return p; },
  (p) => { p.walls.set('v36,4', { name: 'door' }); return p; },
  (p) => { p.walls.set('h31,7', { name: 'double_door', width: 2 }); return p; },
  (p) => { p.walls.delete('h31,7'); p.walls.set('h31,7', 1); return p; },
  (p) => { p.caves.push(cave(34, 16, 4)); return p; },
  (p) => { p.caves.push(cave(37, 17, 3)); return p; },
  (p) => { p.caves.push({ ...cave(34, 16, 1), what: 'rock' }); return p; },
  (p) => { const [a, b] = p.caves.splice(-3, 2); p.caves.push(b, a); return p; },
  (p) => { p.water.push({ what: 'pool', points: even(loop(36, 17, 1.2)), width: 1 }); return p; },
  (p) => { p.water.push({ what: 'stream', points: [[30, 14], [34, 18], [39, 19]], width: 1 }); return p; },
  (p) => { p.stamps.push({ name: 'statue', x: 33.5, y: 14.5, width: 1, length: 1, turn: 0 }); return p; },
  (p) => { p.stamps.at(-1).x += 1; return p; },                              // in place
  (p) => { for (const at of p.caves.at(-1).points) at[1] += 2; return p; },  // and an outline
  (p) => stroke(p, 'wall', [[30, 4], [31, 3], [32, 2]]),                      // a corner cut off
  (p) => { dig(p, cellsIn([[30, 24], [41, 30]])); return p; },
  (p) => stroke(p, 'wall', [[30, 24], [33, 25.5], [36, 27], [42, 30]]),
  (p) => { fill(p, cellsIn([[31, 24], [33, 25]])); return p; },
  (p) => { fill(p, cellsIn([[30, 2], [31, 3]])); return p; },
  (p) => { p.caves.shift(); return p; },
  () => start(),
  () => empty(),
  () => start(),
];

test('drawn with a memory, a map looks the same after every change', () => {
  for (const id of Object.keys(STYLES)) {
    const memory = {};
    let plan = start();
    assert.deepEqual(drawLayers(plan, { style: id, memory }), drawLayers(plan, { style: id }));
    STEPS.forEach((step, i) => {
      plan = step(plan);
      assert.deepEqual(drawLayers(plan, { style: id, memory }), drawLayers(plan, { style: id }), `${id}, step ${i}`);
    });
  }
});

test('one memory serves a map that changes style, and a ghost leaves it alone', () => {
  const memory = {};
  let plan = start();
  for (const [i, style] of ['stipple', 'crosshatch', 'stipple', 'ink', 'stipple'].entries()) {
    plan = copy(plan);
    dig(plan, cellsIn([[30, 2 + i * 4], [33, 4 + i * 4]]));
    drawLayers(empty(), { style, memory, lines: true });
    assert.deepEqual(drawLayers(plan, { style, memory }), drawLayers(plan, { style }), style);
  }
});

test('only what is near a change is worked out again', () => {
  const memory = {};
  const plan = start();
  drawLayers(plan, { style: 'stipple', memory });
  const before = memory.made.stipple;
  dig(plan, cellsIn([[30, 2], [32, 4]]));
  drawLayers(plan, { style: 'stipple', memory });
  const [near, far] = [[], []];
  for (const [square, marks] of memory.made.stipple) (before.get(square) === marks ? far : near).push(square.split(',').map(Number));
  assert.ok(far.length > 100 && near.length > 10);
  assert.ok(near.every(([x, y]) => x >= 25 && x <= 37 && y <= 9), 'a square far from the new room was drawn again');
});
