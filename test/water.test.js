import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap, planArt, STYLES } from '../src/index.js';
import { Stroke } from '../src/drafting.js';
import { area, cellsIn, dig, empty, even, fromShapes, inside, toShapes, waterAt } from '../src/plan.js';
import { bodies, depthLines, shoreOf } from '../src/water.js';

const circle = (x, y, r) => Array.from({ length: 41 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 20), y + r * Math.sin((i * Math.PI) / 20)]);
const pool = (x, y, r) => ({ what: 'pool', points: even(circle(x, y, r).slice(1)), width: 1 });
const stream = (width, ...points) => ({ what: 'stream', points: even(points, false), width });
const map = (...water) => ({ ...empty(), water });
const room = (...water) => { const plan = map(...water); dig(plan, cellsIn([[0, 0], [29, 19]])); return plan; };
function draw(plan, tool, points) {
  const stroke = new Stroke(plan, tool, points[0]);
  for (const p of points.slice(1)) stroke.move(p);
  return stroke.finish();
}
const names = (found) => found.options.map((o) => o.name);
const pick = (found, name) => found.options.find((o) => o.name === name).plan;
const near = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test('waters that overlap are one body with one shore', () => {
  const plan = map(pool(5, 5, 3), pool(9, 5, 3), pool(20, 5, 2), stream(1, [9, 7], [12, 14]));
  assert.deepEqual(bodies(plan).map((b) => b.parts), [[0, 1, 3], [2]]);
  const [shore, ...more] = shoreOf([plan.water[0], plan.water[1]]);
  assert.equal(more.length, 0);
  // two circles less the lens they share
  const lens = 2 * 9 * Math.acos(2 / 3) - 2 * Math.sqrt(36 - 16);
  near(area(shore), 2 * Math.PI * 9 - lens, 0.8);
  assert.ok(inside([7, 5], shore) && !inside([7, 1.9], shore));
  assert.deepEqual(planArt(plan).water.map((w) => w.what), ['pool', 'pool']);
});

test('a ring of water leaves an island', () => {
  const round = [pool(5, 5, 2), pool(8, 5, 2), pool(8, 8, 2), pool(5, 8, 2)].map((p, i) => ({ ...p, points: even(circle([5, 11, 11, 5][i], [5, 5, 11, 11][i], 3.4).slice(1)) }));
  const loops = shoreOf(round);
  assert.equal(loops.length, 2);
  assert.ok(loops.some((l) => inside([8, 8], l) && area(l) < 6));
  assert.match(drawDungeonMap(map(...round)).svg, /fill-rule="evenodd"/);
});

test('one pool alone keeps the shore it was drawn with', () => {
  const alone = pool(5, 5, 3);
  assert.equal(shoreOf([alone])[0], alone.points);
  assert.equal(planArt(map(alone, pool(20, 5, 3))).water[0].d, planArt(map(alone)).water[0].d);
});

test('depth lines keep inside the shore, whatever its shape', () => {
  const shore = shoreOf([pool(5, 5, 3), stream(2, [5, 5], [16, 6], [16, 14])]);
  const [first, second] = depthLines(shore, [0.5, 2]);
  assert.ok(first.length === 1 && first[0].every((p) => inside(p, shore[0])));
  assert.ok(second.length === 1 && area(second[0]) < 5);
});

test('erasing in the middle of a pool leaves an island, and it keeps', () => {
  const dry = draw(room(pool(10, 10, 6)), 'erase', [[9.5, 9.5], [10.5, 10.5]]);
  const plan = fromShapes(toShapes(pick(dry, 'Erase water')));
  assert.equal(plan.floor.size, 600);
  assert.ok(waterAt(plan, [10, 10]) < 0 && [[10, 6], [10, 14], [6, 10], [14, 10]].every((p) => waterAt(plan, p) >= 0));
  assert.equal(bodies(plan).length, 1);
  assert.equal(shoreOf(plan.water).length, 2);
});

test('one body is moved and rubbed out whole, or a part at a time', () => {
  const plan = room(pool(5, 5, 3), pool(9, 5, 3), pool(20, 5, 2));
  const moved = draw(plan, 'move', [[4, 5], [4, 9]]);
  assert.deepEqual(names(moved), ['Moved', 'Just this part']);
  const down = (p) => p.water.map((w, i) => Math.round(w.points[0][1] - plan.water[i].points[0][1]));
  assert.deepEqual([down(moved.options[0].plan), down(moved.options[1].plan)], [[4, 4, 0], [4, 0, 0]]);
  const gone = draw(plan, 'erase', [[4, 5]]);
  assert.deepEqual([pick(gone, 'Erase water').water.length, pick(gone, 'Just this part').water.length], [1, 2]);
  const tapped = draw(plan, 'water', [[4, 5]]);
  assert.deepEqual([pick(tapped, 'Remove all of it').water.length, pick(tapped, 'Remove this part').water.length], [1, 2]);
});

test('water drawn right round a room fills the room, not the rock', () => {
  const plan = map(pool(5, 5, 5));
  dig(plan, cellsIn([[4, 4], [5, 5]]));
  assert.equal(planArt(plan).water[0].inside, true);
  assert.equal(planArt(map(pool(5, 5, 5))).water[0].inside, false);
});

test('a body draws in every style', () => {
  const plan = room(pool(5, 5, 3), pool(9, 5, 3), stream(1, [9, 7], [12, 14]));
  for (const style of Object.keys(STYLES)) assert.equal(drawDungeonMap(plan, { style }).svg.split('data-water=').length, 2, style);
});

test('a pinhole between waters is not an island', () => {
  const ringOf = (r) => [0, 1, 2, 3].map((i) => pool(10 + r * Math.cos((i * Math.PI) / 2), 10 + r * Math.sin((i * Math.PI) / 2), 3));
  assert.equal(shoreOf(ringOf(3.1)).length, 1);
  assert.equal(shoreOf(ringOf(4)).length, 2);
});
