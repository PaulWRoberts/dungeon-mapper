import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap, drawLayers, drawStamp, STAMPS, STYLES } from 'dungeon-mapper';
import { cellsIn, dig, empty, hall, inside } from 'dungeon-mapper/plan';
import { flatten } from '../src/pen.js';
import { cellars } from '../examples/cellars.mjs';

const part = (svg, name) => svg.match(new RegExp(`<g data-part="${name}">(.*?)</g>`))[1];
const strokes = (markup) => markup.split(/(?=M)|"/).filter((d) => /^M[-\d]/.test(d));
/** Every point the pen puts down, in squares. */
const points = (markup) => strokes(markup).flatMap((d) => flatten(d)).flatMap((l) => l.points.map((p) => p.map((v) => v / 20)));
const room = () => { const plan = empty(); dig(plan, cellsIn([[2, 2], [7, 6]])); return plan; };

test('a path is read as the points along it', () => {
  const [ring, bar] = flatten('M-5 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M1 1h2v3H1Z');
  assert.ok(ring.closed && ring.points.every(([x, y]) => Math.abs(Math.hypot(x, y) - 5) < 1e-6));
  assert.ok(Math.min(...ring.points.map((p) => p[1])) < -4.9 && Math.max(...ring.points.map((p) => p[1])) > 4.9);
  assert.deepEqual(bar, { closed: true, points: [[1, 1], [3, 1], [3, 4], [1, 4], [1, 1]] });
  assert.deepEqual(flatten('M0 0Q10 0 10 10')[0].points.at(-1), [10, 10]);
});

test('Pen and Paper paints over nothing: the grid shows through its stamps', () => {
  const { svg } = drawDungeonMap(cellars, { title: 'Cellars' });
  const over = svg.slice(svg.indexOf('data-part="pen-and-paper"'));
  assert.deepEqual([...new Set([...over.matchAll(/ fill="([^"]+)"/g)].map((m) => m[1]))].sort(), ['#24389a', 'transparent']);
  assert.ok(!svg.includes('mask'));
});

test('walls run past their corners, and stay near their line', () => {
  const walls = points(part(drawLayers(room()).over, 'walls'));
  const off = walls.map(([x, y]) => Math.min(Math.abs(x - 2), Math.abs(x - 8), Math.abs(y - 2), Math.abs(y - 7)));
  assert.ok(Math.max(...off) < 0.25 && Math.max(...off) > 0.03);
  assert.ok(walls.some(([x, y]) => x < 1.95 || y < 1.95 || x > 8.05 || y > 7.05));
});

test('a wall stops at a door, and where a cave opens onto it', () => {
  const plan = room();
  const at = () => points(part(drawLayers(plan).over, 'walls')).filter(([x, y]) => Math.abs(x - 4.5) < 0.2 && Math.abs(y - 2) < 0.3).length;
  assert.ok(at() > 0);
  plan.walls.set('h4,2', { name: 'door', width: 1 });
  assert.equal(at(), 0);
});

test('nothing already drawn moves as the map grows', () => {
  const plan = room();
  const before = strokes(part(drawLayers(plan).over, 'walls'));
  dig(plan, cellsIn([[20, 10], [25, 14]]));
  hall(plan, cellsIn([[8, 4], [11, 4]]));
  const after = new Set(strokes(part(drawLayers(plan).over, 'walls')));
  // but for the wall the passage opens
  assert.ok(before.filter((d) => !after.has(d)).length <= 3);
});

test('a column in a pool stays dry', () => {
  const plan = room();
  plan.water.push({ what: 'pool', points: [[2, 2], [8, 2], [8, 7], [2, 7]], width: 1 });
  const wet = () => points(drawLayers(plan).over.match(/data-part="water">(.*?)<\/g>/)[1]);
  const column = [[4, 3.5], [6, 3.5], [6, 5.5], [4, 5.5]];
  const well = (list) => list.filter(([x, y]) => inside([x, y], [[4.5, 4], [5.5, 4], [5.5, 5], [4.5, 5]]));
  plan.water[0].points = [[2.4, 2.4], [7.6, 2.4], [7.6, 6.6], [2.4, 6.6]];
  assert.ok(well(wet()).length > 0);
  plan.caves.push({ what: 'rock', points: column, gaps: [], doors: [] });
  assert.equal(well(wet()).length, 0);
});

test('every stamp is drawn by hand in any size, and none of it is lost', () => {
  for (const name of STAMPS) {
    for (const size of [1, 4]) {
      const plan = empty();
      plan.stamps.push({ name, x: 10, y: 10, width: size, length: size, turn: 30, flip: true, trapped: true });
      const { over } = drawLayers(plan);
      assert.ok(!/NaN|undefined|Infinity/.test(over), name);
      const drawn = points(over);
      assert.ok(drawn.length > 10 && drawn.every(([x, y]) => Math.hypot(x - 10, y - 10) < size * 1.3 + 0.5), `${name} ${size}`);
    }
  }
  // a button's stamps are drawn true
  assert.ok(drawStamp({ name: 'door' }).includes('h12'));
});

test('a style with rock is never drawn in pen, and any without can be', () => {
  assert.ok(!drawLayers(room(), { style: { ...STYLES.stipple, walls: 'pen' } }).over.includes('pen-and-paper'));
  const brown = drawLayers(room(), { style: { ink: '#5a3a1a' } }).over;
  assert.ok(brown.includes('pen-and-paper') && brown.includes('fill="#5a3a1a"'));
  assert.ok(!drawLayers(room(), { style: { walls: 'ruled' } }).over.includes('pen-and-paper'));
});
