import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMIT, UNIT } from '../src/geometry.js';
import {
  build, boxAround, cellsIn, changes, cut, dig, doorEdges, empty, even, fill, fromShapes, hall, isDoor, key, pull, reshape, roomOf, round, same, shift,
  stretch, strip, stripWidth, tidy, toShapes,
} from '../src/plan.js';

const door = (name = 'door', width = 1) => ({ name, width, flip: false, trapped: false });
/** A room of w by h squares with its corner at (x, y). */
const withRoom = (x, y, w, h, plan = empty()) => { dig(plan, cellsIn([[x, y], [x + w - 1, y + h - 1]])); return plan; };
const across = (y, from, to) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y]);
const row = (n) => Array.from({ length: n }, (_, i) => i);

test('floor is walled where it meets rock, and rooms side by side keep the wall between them', () => {
  const plan = withRoom(2, 2, 3, 4);
  assert.equal(plan.floor.size, 12);
  assert.equal(plan.walls.size, 14);                              // once round, and none inside
  withRoom(5, 2, 2, 4, plan);
  assert.equal(plan.walls.get('v5,3'), 1);                        // the wall they share
  withRoom(4, 3, 2, 1, plan);
  assert.equal(plan.walls.has('v5,3'), true);                     // floor over old floor alone changes nothing
});

test('a passage opens at its ends and stays walled down its sides', () => {
  const plan = withRoom(2, 2, 3, 3);
  hall(plan, across(3, 5, 8));
  assert.equal(plan.walls.has('v5,3'), false);                    // it opens into the room it leaves
  assert.equal(plan.walls.has('v9,3'), false);                    // nobody has followed it yet
  assert.ok(row(4).every((i) => plan.walls.has(`h${key(5 + i, 3)}`) && plan.walls.has(`h${key(5 + i, 4)}`)));
});

test('rubbing a wall out leaves the floor on both sides, and floor taken away is walled off', () => {
  const plan = withRoom(5, 2, 2, 2, withRoom(2, 2, 3, 2));
  plan.walls.delete('v5,2');
  assert.equal(plan.floor.size, 10);
  fill(plan, [[4, 2]]);
  assert.equal(plan.floor.size, 9);
  assert.equal(plan.walls.get('v4,2'), 1);
  assert.equal(plan.walls.get('v5,2'), 1);                        // the opening looked on to it: a wall again
});

test('walls closed round open paper make a room; one across a room only parts it', () => {
  const plan = empty();
  build(plan, ['h0,0', 'h1,0', 'h0,2', 'h1,2', 'v0,0', 'v0,1', 'v2,0']);
  assert.equal(plan.floor.size, 0);
  build(plan, ['v2,1']);
  assert.equal(plan.floor.size, 4);
  build(plan, ['v1,0', 'v1,1']);
  assert.equal(roomOf(plan, '0,0').size, 2);
});

test('a room moves with its doors and its passages stretch to stay joined', () => {
  const plan = withRoom(2, 2, 3, 3);
  hall(plan, across(3, 5, 7));
  plan.walls.set('v5,3', door());
  withRoom(8, 2, 3, 3, plan);
  plan.walls.delete('v8,3');
  const room = roomOf(plan, '2,2');
  assert.equal(room.size, 9);
  const to = new Set([...room].map((c) => { const [x, y] = c.split(',').map(Number); return key(x - 1, y); }));
  assert.ok(reshape(plan, room, to, -1, 0));
  assert.ok(isDoor(plan.walls.get('v4,3')));                      // its door came with it
  assert.ok(plan.floor.has('4,3') && !plan.walls.has('v5,3'));    // the passage is a square longer
  // and a room never lands on another
  const again = roomOf(plan, '1,2');
  assert.equal(reshape(plan, again, new Set([...again].map((c) => { const [x, y] = c.split(',').map(Number); return key(x + 6, y); })), 6, 0), false);
});

test('everything joined moves as one, through doors, or not at all', () => {
  const plan = withRoom(5, 2, 2, 2, withRoom(2, 2, 3, 2));
  plan.walls.set('v5,2', door());
  plan.stamps.push({ name: 'statue', x: 2.5, y: 2.5, width: 1, length: 1, turn: 0, flip: false, trapped: false });
  assert.ok(shift(plan, '2,2', 0, 3));
  assert.ok(isDoor(plan.walls.get('v5,5')) && plan.floor.has('6,6') && !plan.floor.has('2,2'));
  assert.equal(plan.stamps[0].y, 5.5);
  assert.equal(shift(plan, '2,5', LIMIT[2], 0), false);           // off the paper
});

test('a wall pulled makes its room bigger or smaller, and stops at the next room', () => {
  const plan = withRoom(2, 2, 3, 3);
  withRoom(8, 2, 2, 3, plan);
  plan.walls.set('v5,3', door());
  assert.ok(pull(plan, stretch(plan, 'v5,2'), 9));
  assert.ok(plan.floor.has('7,2') && isDoor(plan.walls.get('v8,3')));   // as far as the next room's wall, its door along
  assert.ok(pull(plan, stretch(plan, 'h2,5'), -1));
  assert.ok(!plan.floor.has('2,4') && plan.walls.has('h2,4'));
  assert.equal(pull(plan, stretch(plan, 'h2,4'), -9), true);
  assert.ok(plan.floor.has('2,2'));                               // never the last row of it
});

test('a cave with a box taken out keeps what is left, and a box inside it is a column', () => {
  const cave = { what: 'cave', points: even([[2, 2], [10, 2], [10, 8], [2, 8]]), gaps: [], doors: [] };
  assert.equal(cut(cave, [20, 20, 22, 22])[0], cave);
  assert.deepEqual(cut(cave, [0, 0, 12, 12]), []);
  assert.deepEqual(cut(cave, [5, 0, 7, 12]).map((c) => c.what), ['cave', 'cave']);      // cut in two
  assert.deepEqual(cut(cave, [5, 4, 6, 5]).map((c) => c.what), ['cave', 'rock']);
});

test('round rooms fill their box, and a slanted passage is as wide as it was made', () => {
  const [x0, y0, x1, y1] = boxAround(round([2, 2, 5, 6]).points);
  assert.ok(Math.abs(x0 - 2) < 0.06 && Math.abs(y0 - 2) < 0.06 && Math.abs(x1 - 5) < 0.06 && Math.abs(y1 - 6) < 0.06);
  for (const width of [0.5, 1]) assert.ok(Math.abs(stripWidth(strip([0, 0], [7, 5], width)) - width) < 0.02);
});

test('a wide door needs wall all along it', () => {
  const plan = withRoom(2, 2, 4, 3);
  plan.walls.set('h2,2', door('double_door', 2));
  assert.deepEqual(doorEdges('h2,2', plan.walls.get('h2,2')), ['h2,2', 'h3,2']);
  plan.walls.delete('h3,2');
  assert.equal(tidy(plan).walls.get('h2,2').width, 1);
});

test('a plan is kept as shapes and read back the same, negatives too', () => {
  const plan = withRoom(-12, -3, 14, 5);
  plan.walls.set('v2,0', { ...door('one_way_door'), flip: true, trapped: true });
  plan.walls.set('h-5,-3', door('double_door', 3));
  plan.caves.push({ what: 'cave', points: even([[5, 5], [12, 5], [12, 11], [5, 11]]), gaps: [[5, 8]], doors: [{ ...door('secret_door'), x: 12, y: 8 }] });
  plan.water.push({ what: 'stream', points: [[5, 6], [8, 7], [12, 7]], width: 0.5 });
  plan.stamps.push({ name: 'stairs', x: 0.5, y: 0, width: 1, length: 2, turn: 90, flip: true, trapped: false });
  plan.labels.push({ x: 1, y: 1, text: 'Ogre den' });
  const shapes = toShapes(plan);
  assert.ok(shapes.every((s) => JSON.stringify(s) === JSON.stringify(JSON.parse(JSON.stringify(s)))));
  assert.equal(shapes.filter((s) => s.kind === 'tile').length, 6);
  const back = fromShapes(shapes);
  assert.ok(same(back, plan));
  assert.deepEqual([...back.floor].sort(), [...plan.floor].sort());
  assert.deepEqual(back.walls.get('v2,0'), plan.walls.get('v2,0'));
  assert.equal(shapes.find((s) => s.name === 'stairs').x, 0.5 * UNIT);
});

test('only the shapes that changed are sent', () => {
  const plan = withRoom(2, 2, 3, 3);
  plan.walls.set('v5,3', door());
  withRoom(22, 2, 3, 3, plan);
  const kept = toShapes(plan).map((s, i) => ({ id: `s${i}`, page: 1, ...s }));
  assert.deepEqual(changes(kept, plan), { add: [], remove: [] });
  plan.walls.set('v5,3', door('secret_door'));
  const { add, remove } = changes(kept, plan);
  assert.deepEqual(add.map((s) => s.name), ['secret_door']);
  assert.deepEqual(remove, [kept.find((s) => s.kind === 'stamp').id]);
  plan.walls.delete('h2,2');
  assert.deepEqual(changes(kept, plan).add.map((s) => s.kind).sort(), ['stamp', 'tile']);     // the far room's tile stays
});
