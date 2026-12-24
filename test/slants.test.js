import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap, planArt, STYLES } from '../src/index.js';
import { Stroke } from '../src/drafting.js';
import { cellsIn, changes, dig, dist, empty, fromShapes, onFloor, ser, shift, stampBox, toShapes, waterAt } from '../src/plan.js';
import { through } from '../src/slants.js';

/** A straight stroke of `tool`, done: {options, picked, note}. */
function draw(plan, tool, from, to = from, more = {}) {
  const stroke = new Stroke(plan, tool, from, more);
  for (let t = 1; t <= 8; t += 1) stroke.move([0, 1].map((i) => from[i] + ((to[i] - from[i]) * t) / 8));
  return stroke.finish();
}
const names = (found) => found.options.map((o) => o.name);
const best = (found) => found.options[found.picked].plan;
const said = (found) => found.options[found.picked].name;
const option = (found, name) => { const o = found.options.find((x) => x.name === name); assert.ok(o, `${name} in ${names(found)}`); return o; };
const kept = (plan) => fromShapes(JSON.parse(JSON.stringify(toShapes(plan))));
const shortcut = { diagonal: true };
/** A room of squares 2 to 7 each way. */
const room = () => { const plan = empty(); dig(plan, cellsIn([[2, 2], [7, 7]])); return plan; };
const cut = () => best(draw(room(), 'wall', [2, 5], [5, 2], shortcut));

test('a wall dragged across the grid is slanted, with a button for square corners', () => {
  const found = draw(room(), 'wall', [2, 5], [5, 2]);
  assert.deepEqual(names(found), ['Diagonal wall', 'Cut the corner off', 'With an opening', 'With a door', 'Square corners']);
  assert.equal(said(found), 'Diagonal wall');
  assert.equal(best(found).slants.length, 3);
  assert.equal(best(found).floor.size, 36);
  // square, it steps along the grid as it goes, with an opening of its own
  const square = option(found, 'Square corners');
  assert.equal(square.plan.slants.length, 0);
  assert.equal(square.plan.walls.size, room().walls.size + 6);
  const more = square.more();
  assert.deepEqual(names(more), names(found));
  assert.equal(said(more), 'Square corners');
  assert.equal(option(more, 'With an opening').plan.walls.size, square.plan.walls.size - 1);
  assert.equal(said(option(more, 'Diagonal wall').more()), 'Diagonal wall');
});

test('a wall traced along the grid, or round a corner of it, still follows it', () => {
  assert.deepEqual(names(draw(room(), 'wall', [4, 2], [4, 8])), ['Wall', 'With an opening', 'With a door']);
  const stroke = new Stroke(empty(), 'wall', [2, 2]);
  for (const p of [[4, 2], [6, 2], [6, 4], [6, 6]]) stroke.move(p);
  assert.equal(best(stroke.finish()).slants.length, 0);
});

test('with the shortcut it cuts the corner off, and the corner can be put back', () => {
  const found = draw(room(), 'wall', [2, 5], [5, 2], shortcut);
  assert.equal(said(found), 'Cut the corner off');
  const plan = best(found);
  assert.ok(!onFloor(plan, [2.5, 2.5]) && !onFloor(plan, [3.2, 3.6]) && onFloor(plan, [3.8, 3.6]));
  assert.equal(plan.floor.size, 33);
  assert.deepEqual([...plan.parts.keys()].sort(), ['2,4', '3,3', '4,2']);
  // tapped, or rubbed out anywhere along it, even once it has been saved
  for (const back of [option(draw(kept(plan), 'floor', [3.5, 3.5]), 'Square the corner').plan, best(draw(kept(plan), 'erase', [4.5, 2.5]))]) {
    assert.equal(ser(back), ser(room()));
  }
  // a door goes in the wall that cut it, and the corner stays off
  for (const from of [found, option(draw(room(), 'wall', [2, 5], [5, 2]), 'Cut the corner off').more()]) assert.equal(option(from, 'With a door').plan.floor.size, 33);
  // on open paper there is no corner to cut
  assert.equal(said(draw(empty(), 'wall', [2, 5], [5, 2], shortcut)), 'Diagonal wall');
});

test('a wall that runs on past the room keeps only what cuts it, and a door goes there', () => {
  const found = draw(room(), 'wall', [2, 5], [9, -2], shortcut);
  const door = option(found, 'With a door').plan;
  const [s] = door.slants.filter((o) => o.doors.length);
  assert.ok(s && s.a[0] >= 2 && s.b[0] <= 5, JSON.stringify(s));
});

test('a wall can slope at any angle, and its squares are part floor', () => {
  const plan = best(draw(room(), 'wall', [2, 4], [8, 2], shortcut));
  assert.equal(plan.slants.length, 2);
  assert.ok(!onFloor(plan, [4.5, 3]) && onFloor(plan, [5.5, 3]));
  assert.ok(onFloor(plan, [7.5, 2.4]) && !onFloor(plan, [7.5, 2.1]));
  assert.deepEqual(through({ a: [2, 4], b: [5, 3] }), [[2, 3], [3, 3], [4, 3]]);
});

test('slanted walls that close a ring on open paper make a room', () => {
  let plan = empty();
  for (const [a, b] of [[[2, 6], [6, 2]], [[6, 2], [10, 6]], [[10, 6], [6, 10]], [[6, 10], [2, 6]]]) plan = best(draw(plan, 'wall', a, b));
  assert.ok(onFloor(plan, [6, 6]) && onFloor(plan, [3, 6.2]) && !onFloor(plan, [2.4, 2.4]));
  assert.equal(plan.floor.size, 40);
  assert.equal(plan.parts.size, 16);
});

test('doors and openings go in a slanted wall', () => {
  const found = draw(cut(), 'stamp', [3.5, 3.5], [3.5, 3.5], { stamp: 'secret_door' });
  assert.equal(said(found), 'Secret door');
  const plan = kept(best(found));
  assert.deepEqual(plan.slants.flatMap((s) => s.doors), [{ name: 'secret_door', width: 1, flip: false, trapped: false, at: 0.5 }]);
  const [door] = planArt(plan).doors;
  assert.deepEqual([door.x / 20, door.y / 20, Math.abs(door.turn) % 90], [3.5, 3.5, 45]);
  const open = option(draw(plan, 'floor', [3.5, 3.5]), 'Way out').plan;
  assert.deepEqual(open.slants.map((s) => [s.gaps.length, s.doors.length]).sort(), [[0, 0], [0, 0], [1, 0]]);
});

test('a slanted passage joins the rooms at its ends', () => {
  const plan = room();
  dig(plan, cellsIn([[12, 12], [16, 16]]));
  const found = draw(plan, 'floor', [7.5, 7.5], [12.5, 12.5], shortcut);
  assert.equal(said(found), 'Diagonal passage');
  assert.equal(said(draw(plan, 'floor', [7.5, 7.5], [12.5, 12.5])), 'Joined');
  const { caves } = best(found);
  assert.deepEqual([caves.length, caves[0].what, caves[0].gaps], [1, 'passage', []]);
  for (const p of [[7.6, 7.6], [8, 8], [10, 10], [12, 12]]) assert.ok(onFloor(best(found), p), p);
  // its switches: a door, half as wide, and an end of its own
  assert.equal(option(found, 'Door').plan.caves[0].doors.length, 1);
  assert.equal(option(found, '5′ wide').on, false);
  // on open paper its ends are open until they are closed
  const alone = draw(empty(), 'floor', [2.5, 2.5], [6.5, 5.5], shortcut);
  assert.equal(best(alone).caves[0].gaps.length, 2);
  assert.equal(option(alone, 'Both ends closed').plan.caves[0].gaps.length, 0);
});

test('a slanted passage beside a corner is opened into the room', () => {
  const plan = best(draw(room(), 'floor', [8.5, 2.5], [11.5, 6.5], shortcut));
  assert.ok(plan.floor.has('8,2') && !plan.walls.has('v8,2'));
});

test('a slanted passage is as straight after it is saved', () => {
  const plan = best(draw(empty(), 'floor', [2.5, 2.5], [9.5, 5.5], shortcut));
  const [stored] = toShapes(plan);
  assert.equal(stored.points.length, 8);
  const { points } = kept(plan).caves[0];
  const [a, b] = [points[0], points[10]];
  for (const p of points.slice(0, 10)) assert.ok(Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / dist(a, b) < 1e-9);
});

test('stairs turn to fit a slanted passage, and lean anywhere with the shortcut', () => {
  const passage = best(draw(empty(), 'floor', [2.5, 2.5], [8.5, 8.5], shortcut));
  const stairs = { stamp: 'stairs' };
  const inIt = (from, to) => best(draw(passage, 'stamp', from, to, stairs)).stamps[0];
  assert.deepEqual([inIt([4.3, 4.6], [6.4, 6.2]).turn, inIt([6.4, 6.2], [4.3, 4.6]).turn], [135, 315]);
  const { x, y, width } = inIt([4.3, 4.6], [6.4, 6.2]);
  assert.ok(Math.abs(x - y) < 1e-6 && Math.abs(width - 1) < 1e-6);
  assert.equal(best(draw(passage, 'stamp', [5, 5], [5, 5], { ...stairs, lean: [-1, -1] })).stamps[0].turn, 315);
  // in a room they are square until asked, whichever other choice is picked first
  const plain = draw(room(), 'stamp', [3.5, 3.5], [5.5, 6.5], stairs);
  assert.equal(best(plain).stamps[0].turn, 180);
  assert.equal(option(option(plain, 'Going up').more(), 'Diagonal').plan.stamps[0].turn, 146);
  const leaning = draw(room(), 'stamp', [3.5, 3.5], [5.5, 6.5], { ...stairs, ...shortcut });
  assert.deepEqual(names(leaning), ['Going down', 'Going up', 'Turn round', 'Trapped', 'Square to the grid']);
  // touched again, anywhere on it, it offers its choices
  const again = draw(kept(best(leaning)), 'floor', [4, 4.3]);
  assert.equal(option(again, 'Turn round').plan.stamps[0].turn, 326);
  assert.equal(option(again, 'Remove').plan.stamps.length, 0);
  assert.ok(stampBox(best(leaning).stamps[0])[2] > 5.5);
});

test('water has no slanted reading, and a channel already on a map keeps its square ends', () => {
  const drag = [room(), 'water', [2.5, 3.5], [7.5, 6.5]];
  assert.deepEqual(names(draw(...drag, shortcut)), names(draw(...drag)));
  assert.ok(!names(draw(...drag)).some((n) => /channel/i.test(n)));
  const plan = room();
  plan.water.push(...fromShapes([{ kind: 'water', what: 'stream', points: [50, 70, 100, 60], width: 20, straight: true }]).water);
  const wide = kept(option(draw(plan, 'water', [5, 5]), 'Channel 20′ wide').plan);
  assert.deepEqual([wide.water[0].straight, wide.water[0].width], [true, 2]);
  assert.ok(waterAt(wide, [5, 5]) === 0 && toShapes(wide).find((s) => s.kind === 'water').points.length === 4);
  assert.equal(planArt(wide).water[0].d.match(/[ML]/g).length, 2);
});

test('a room moves with its slanted walls', () => {
  const alone = best(draw(cut(), 'move', [6.5, 6.5], [9.5, 7.5]));
  const all = cut();
  assert.ok(shift(all, '5,5', 3, 1));
  for (const plan of [alone, all]) {
    assert.deepEqual([plan.slants.length, plan.parts.size, plan.floor.size], [3, 3, 33]);
    assert.ok(!onFloor(plan, [6.3, 4.4]) && onFloor(plan, [6.8, 4.8]));
    const back = option(draw(plan, 'floor', [6.5, 4.5]), 'Square the corner').plan;
    assert.equal(back.floor.size, 36);
  }
});

test('stored, slanted walls are whole numbers, and only what changed is sent', () => {
  const plan = best(draw(room(), 'wall', [2, 4], [8, 2], shortcut));
  const shapes = toShapes(plan).map((s, i) => ({ id: `s${i}`, ...s }));
  for (const s of shapes) for (const v of [s.points ?? [], s.gaps ?? [], s.was ?? []].flat()) assert.ok(Number.isInteger(v), JSON.stringify(s));
  assert.deepEqual(changes(shapes, fromShapes(shapes)), { add: [], remove: [] });
  const door = best(draw(fromShapes(shapes), 'stamp', [6.4, 2.5], [6.4, 2.5], { stamp: 'door' }));
  const { add, remove } = changes(shapes, door);
  assert.deepEqual([add.map((s) => s.kind), remove.length], [['slant'], 1]);
});

test('every style draws slanted walls, and leaves a map without them as it was', () => {
  const plan = cut();
  plan.water.push({ what: 'stream', straight: true, width: 1, points: [[3, 7], [7, 5]] });
  for (const style of Object.keys(STYLES)) assert.ok(!/NaN|undefined|Infinity/.test(drawDungeonMap(plan, { style }).svg), style);
});
