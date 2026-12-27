import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap, planArt, STYLES } from '../src/index.js';
import { Stroke } from '../src/drafting.js';
import { area, boxAround, build, cellsIn, changes, dig, empty, even, fromShapes, inside, onFloor, toShapes, waterAt } from '../src/plan.js';
import { parted } from '../src/rivers.js';
import { rings, streamLines } from '../src/stipple.js';
import { bodies, depthLines, lakeShore, shoreOf } from '../src/water.js';

const circle = (x, y, r) => Array.from({ length: 41 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 20), y + r * Math.sin((i * Math.PI) / 20)]);
const pool = (x, y, r) => ({ what: 'pool', points: even(circle(x, y, r).slice(1)), width: 1 });
const stream = (width, ...points) => ({ what: 'stream', points: even(points, false), width });
const map = (...water) => ({ ...empty(), water });
const room = (...water) => { const plan = map(...water); dig(plan, cellsIn([[0, 0], [29, 19]])); return plan; };
function draw(plan, tool, points, more) {
  const stroke = new Stroke(plan, tool, points[0], more);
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

test('streams that join stay streams, and only open water is a lake', () => {
  const [long, across, onward] = [stream(1, [2, 10], [20, 10]), stream(1, [10, 4], [10, 16]), stream(1, [20, 10], [26, 14])];
  const plan = map(long, across, onward);
  assert.deepEqual([bodies(plan).length, lakeShore(plan.water), rings(plan)], [1, [], ['']]);
  assert.ok(streamLines(plan)[0].middle.length > 0);
  assert.equal(planArt(plan).water[0].lakes, '');
  // even two that meet at a sharp angle, or lie side by side
  assert.deepEqual(lakeShore([long, stream(1, [2, 11.5], [20, 10])]), []);
  assert.deepEqual(lakeShore([long, stream(1, [2, 10.9], [20, 10.9])]), []);
  // streams rubbed over a wide patch are one, and the arm that leaves it is not
  const patch = [0, 0.8, 1.6, 2.4, 3.2].map((y) => stream(1, [2, 3 + y], [10, 3 + y]));
  const { lakes, still, streams } = parted([...patch, stream(1, [9, 5], [18, 5])]);
  assert.equal(lakes.length, 1);
  assert.ok(still([6, 4.6]) && !still([14, 5]) && streams.at(-1).own([14, 5]) && !streams.at(-1).own([9.2, 5]));
  assert.deepEqual(streams.flatMap((s) => s.ends.map((e) => e.at)), [[18, 5]]);
});

test('a stream runs up to a lake, and one that ends on another stops at it', () => {
  const lake = pool(5, 5, 3);
  const joined = [lake, stream(1, [5, 5], [16, 5])];
  assert.ok(Math.abs(area(lakeShore(joined)[0]) - area(lake.points)) < 0.8);
  const { streams } = parted(joined);
  assert.ok(!streams[0].own([6, 5]) && streams[0].own([12, 5]));
  const [main, side] = parted([stream(1, [2, 10], [20, 10]), stream(1, [10, 4], [10, 10])]).streams;
  assert.ok(main.own([10, 10]) && !side.own([10, 10]) && side.own([10, 7]));
  assert.deepEqual([main.ends.length, side.ends.length], [2, 1]);
});

test('a line drawn from stream to stream joins them, however it bends', () => {
  const bend = [[5, 5], [8, 6], [10, 9], [8, 12], [5, 8]];
  assert.equal(names(draw(room(), 'water', bend))[0], 'Pool');
  const found = draw(room(stream(1, [2, 5], [6, 5]), stream(1, [2, 8], [6, 8])), 'water', bend);
  assert.match(names(found)[0], /^Stream/);
  assert.ok(names(found).includes('Pool'));
});

test('a ring of water leaves an island', () => {
  const round = [pool(5, 5, 2), pool(8, 5, 2), pool(8, 8, 2), pool(5, 8, 2)].map((p, i) => ({ ...p, points: even(circle([5, 11, 11, 5][i], [5, 5, 11, 11][i], 3.4).slice(1)) }));
  const loops = shoreOf(round);
  assert.equal(loops.length, 2);
  assert.ok(loops.some((l) => inside([8, 8], l) && area(l) < 6));
  assert.match(drawDungeonMap(map(...round), { style: 'classic' }).svg, /fill-rule="evenodd"/);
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

const shortcut = { diagonal: true };
const best = (found) => found.options[found.picked].plan;

test('water dragged corner to corner can be a lake that fills the box', () => {
  const drag = [[3, 3], [10, 8], [20.5, 14.2]];
  const plain = draw(room(), 'water', drag);
  assert.deepEqual([plain.options[plain.picked].name, names(plain)[1]], ['Stream 10′ wide', 'Lake']);
  const asked = draw(room(), 'water', drag, shortcut);
  assert.deepEqual(names(asked), ['Lake', 'Another shore', 'Round pool', 'Square pool', 'Stream']);
  const more = plain.options[1].more();
  assert.deepEqual([names(more), more.picked], [names(asked), 0]);
  for (const name of ['Lake', 'Another shore', 'Round pool']) {
    const [lake] = pick(asked, name).water;
    boxAround(lake.points).forEach((v, i) => near(v, [3, 3, 20.5, 14.2][i], 0.05));
    assert.ok(area(lake.points) > 0.6 * 17.5 * 11.2, name);
  }
  assert.deepEqual(boxAround(pick(asked, 'Square pool').water[0].points), [3, 3, 21, 15]);
  // each other shore is a new one, and a stream has its widths again
  const other = asked.options[1].more();
  assert.notDeepEqual(pick(other, 'Another shore').water, pick(asked, 'Another shore').water);
  assert.ok(names(asked.options[4].more()).includes('Stream 20′ wide'));
  // a thin box is only a stream
  assert.ok(!names(draw(room(), 'water', [[3, 3], [12, 3.6]], shortcut)).includes('Lake'));
});

test('a tap floods a room or a cave to its walls', () => {
  const plan = empty();
  dig(plan, cellsIn([[2, 2], [6, 5]]));
  plan.caves.push({ what: 'cave', points: even(circle(15, 6, 3).slice(1)), gaps: [], doors: [] });
  const wet = best(draw(plan, 'water', [[3.5, 3.5]]));
  assert.deepEqual([wet.water.length, area(wet.water[0].points)], [1, 20]);
  assert.match(planArt(wet, 'hand').water[0].d, /^M[^Q]*Z$/);        // straight, along the walls
  const both = fromShapes(toShapes(best(draw(wet, 'water', [[15, 6]]))));
  assert.ok(both.water.length === 2 && waterAt(both, [17.5, 6]) === 1);
  assert.equal(draw(plan, 'water', [[25, 25]]).options.length, 0);
});

test('a room round another room floods without it', () => {
  const plan = empty();
  dig(plan, cellsIn([[0, 0], [8, 8]]));
  build(plan, ['h3,3', 'h4,3', 'h5,3', 'h3,6', 'h4,6', 'h5,6', 'v3,3', 'v3,4', 'v3,5', 'v6,3', 'v6,4', 'v6,5']);
  const wet = best(draw(plan, 'water', [[1.5, 1.5]]));
  assert.ok(waterAt(wet, [4.5, 4.5]) < 0 && [[0.5, 4.5], [8.5, 4.5], [4.5, 0.5], [4.5, 8.5]].every((p) => waterAt(wet, p) >= 0));
  assert.equal(bodies(wet).length, 1);
});

test('with the shortcut, Move takes just the part held', () => {
  const lakes = room(pool(5, 5, 3), pool(9, 5, 3));
  const moved = draw(lakes, 'move', [[4, 5], [4, 9]], shortcut);
  assert.equal(moved.options[moved.picked].name, 'Just this part');
  assert.equal(best(moved).water[1].points[0][1], lakes.water[1].points[0][1]);
  // one square of a room's wall makes an alcove, or a pier of rock
  const plan = empty();
  dig(plan, cellsIn([[2, 2], [6, 5]]));
  const pullOut = draw(plan, 'move', [[4.5, 2], [4.5, 0]]);
  assert.deepEqual([names(pullOut), pullOut.picked, best(pullOut).floor.size], [['Moved', 'Just this part'], 0, 30]);
  const alcove = best(draw(plan, 'move', [[4.5, 2], [4.5, 0]], shortcut));
  assert.ok(alcove.floor.size === 22 && onFloor(alcove, [4.5, 0.5]) && !alcove.walls.has('h4,2') && alcove.walls.has('v4,1') && alcove.walls.has('h4,0'));
  assert.equal(best(draw(plan, 'move', [[4.5, 2], [4.5, 3]], shortcut)).floor.size, 19);
  // a wall between two floors steps round it, and stays whole
  build(plan, ['v4,2', 'v4,3', 'v4,4', 'v4,5']);
  const step = best(draw(plan, 'move', [[4, 3.5], [5, 3.5]], shortcut));
  assert.ok(!step.walls.has('v4,3') && ['v5,3', 'h4,3', 'h4,4', 'v4,2', 'v4,4'].every((e) => step.walls.has(e)));
  assert.equal(step.floor.size, 20);
});

test('water, walls and moves with the shortcut leave a map that keeps', () => {
  let n = 4242;
  const next = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  let plan = empty();
  for (let i = 0; i < 250; i += 1) {
    if (i % 25 === 0) { plan = empty(); dig(plan, cellsIn([[1, 1], [9, 7]])); dig(plan, cellsIn([[13, 9], [20, 15]])); }
    const tool = ['water', 'water', 'wall', 'cave', 'move', 'move', 'erase'][Math.floor(next() * 7)];
    const points = Array.from({ length: 1 + Math.floor(next() * 5) }, () => [next() * 24, next() * 18]);
    const found = draw(plan, tool, points, { diagonal: next() > 0.4 });
    for (const o of found.options) {
      const shapes = toShapes(o.plan).map((s, k) => ({ id: `s${k}`, ...s }));
      assert.deepEqual(changes(shapes, o.plan), { add: [], remove: [] }, `stroke ${i}, ${tool}: ${o.name}`);
      assert.ok(shapes.every((s) => s.kind !== 'water' || s.points.length <= 800));
    }
    if (found.options.length) plan = found.options[Math.floor(next() * found.options.length)].plan;
  }
});
