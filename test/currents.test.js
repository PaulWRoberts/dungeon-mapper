import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currents } from '../src/currents.js';
import { drawDungeonMap, planArt } from 'dungeon-mapper';
import { cellsIn, dig, empty, even, inside, onFloor } from 'dungeon-mapper/plan';

const starts = (d) => [...d.matchAll(/M([-\d.]+) ([-\d.]+)/g)].map(([, x, y]) => [x / 20, y / 20]);
const pool = (...points) => ({ what: 'pool', points: even(points), width: 1 });
const ring = (x, y, r) => even(Array.from({ length: 24 }, (_, i) => [x + r * Math.cos((i / 12) * Math.PI), y + r * Math.sin((i / 12) * Math.PI)]));

test('a pool is stroked inside its shore, thickest beside it', () => {
  const plan = empty();
  plan.water.push(pool([10, 10], [22, 10], [22, 20], [10, 20]));
  const [{ ink, light }] = currents(plan);
  assert.ok(starts(ink).length > 40 && starts(light).length > 10);
  assert.ok(starts(ink).every((p) => inside(p, plan.water[0].points)));
  const middle = starts(ink).filter(([x, y]) => x > 12 && x < 20 && y > 12 && y < 18);
  assert.ok(middle.length > 3 && middle.length < starts(ink).length / 2);
});

test('a stream has crescents across it, and more of them the longer it is', () => {
  const plan = empty();
  plan.water.push({ what: 'stream', points: [[2, 5], [12, 5]], width: 3 }, { what: 'stream', points: [[2, 25], [32, 25]], width: 3 });
  const across = currents(plan).map(({ ink }, i) => starts(ink).filter(([, y]) => Math.abs(y - [5, 25][i]) < 0.9).length);
  assert.ok(across[0] > 5 && across[1] > across[0] + 10, `${across}`);
});

test('water stops at the walls, and runs round a column', () => {
  const plan = empty();
  dig(plan, cellsIn([[4, 4], [13, 13]]));
  plan.caves.push({ what: 'rock', points: ring(9, 9, 1.2), gaps: [], doors: [] });
  plan.water.push(pool([1, 6], [17, 6], [17, 12], [1, 12]));
  const [{ ink }] = currents(plan);
  assert.ok(starts(ink).length > 20 && starts(ink).every((p) => onFloor(plan, p)));
  assert.ok(starts(ink).some(([x, y]) => Math.hypot(x - 9, y - 9) < 1.6));
});

test('a column in a pool shows its rock, in every style that paints rock', () => {
  const plan = empty();
  dig(plan, cellsIn([[4, 4], [13, 13]]));
  plan.water.push(pool([5, 5], [13, 5], [13, 13], [5, 13]));
  const water = (style) => drawDungeonMap(plan, { style }).svg.match(/<g[^>]*data-part="water"/)[0];
  assert.ok(!water('carved-stone').includes('mask'));
  plan.caves.push({ what: 'rock', points: ring(9, 9, 1.2), gaps: [], doors: [] });
  for (const style of ['classic', 'crosshatch', 'stipple', 'carved-stone']) assert.match(water(style), /mask="url\(#map-rocks\)"/);
  assert.ok(!water('ink').includes('mask'));
});

test('carved water has a shore to shade, a stream alone too; a straight channel keeps its line', () => {
  const plan = empty();
  plan.water.push({ what: 'stream', points: [[2, 5], [12, 5]], width: 2 }, { what: 'stream', points: [[2, 15], [12, 15]], width: 2, straight: true });
  assert.deepEqual(planArt(plan, 'carved').water.map((w) => w.what), ['pool', 'stream']);
  assert.deepEqual(planArt(plan, 'hand').water.map((w) => w.what), ['stream', 'stream']);
});
