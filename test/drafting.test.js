import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAP, Stroke, facing, roomOfSize } from '../src/drafting.js';
import { STAMPS, TURNED, stampParts, stampTitle } from '../src/stamps.js';
import { boxAround, changes, doorEdges, empty, fromShapes, isDoor, onFloor, ser, stampBox, toShapes } from '../src/plan.js';

/** A stroke of `tool` through these points, done: {options, picked, note}. */
function draw(plan, tool, points, more = {}) {
  const stroke = new Stroke(plan, tool, points[0], more);
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    for (let t = 1; t <= 6; t += 1) stroke.move([a[0] + ((b[0] - a[0]) * t) / 6, a[1] + ((b[1] - a[1]) * t) / 6]);
  }
  return stroke.finish();
}
const names = (found) => found.options.map((o) => o.name);
const best = (found) => found.options[found.picked].plan;
const pick = (found, name) => { const o = found.options.find((x) => x.name === name); assert.ok(o, `${name} in ${names(found)}`); return o.plan; };
const circle = (x, y, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
const room = () => best(draw(empty(), 'floor', [[2.5, 2.5], [4.5, 5.5]]));              // squares 2-4 by 2-5

test('a box dragged from the first square to the last is a room that size', () => {
  const found = draw(empty(), 'floor', [[2.5, 2.5], [4.5, 5.5]]);
  assert.equal(names(found)[found.picked], 'Room');
  assert.equal(best(found).floor.size, 12);
  // a hand that lands anywhere in the last square gets the same room
  for (const end of [[4.1, 5.1], [4.9, 5.9], [4.1, 5.9]]) assert.equal(best(draw(empty(), 'floor', [[2.5, 2.5], end])).floor.size, 12);
});

test('one square: a tap on open paper, or a drag that stays inside it', () => {
  assert.equal(best(draw(empty(), 'floor', [[2.5, 2.5]])).floor.size, 1);
  assert.equal(best(draw(empty(), 'floor', [[2.2, 2.2], [2.8, 2.8]])).floor.size, 1);
  // beside a room too, though a tap on the room's wall is about the wall
  assert.equal(best(draw(room(), 'floor', [[5.5, 3.5]])).floor.size, 13);
  assert.ok(names(draw(room(), 'floor', [[5.1, 3.5]])).includes('Way out'));
});

test('a box can be a round room, joined to the passage that reaches it', () => {
  const plan = pick(draw(empty(), 'floor', [[2.5, 2.5], [6.5, 6.5]]), 'Round room');
  assert.equal(plan.caves[0].what, 'round');
  assert.ok(onFloor(plan, [4.5, 4.5]) && !onFloor(plan, [2.2, 2.2]));
  // pulled by its side it is still round, in whole squares
  const wider = best(draw(plan, 'move', [[7, 4.5], [9, 4.5]]));
  assert.ok(Math.abs(boxAround(wider.caves[0].points)[2] - 9) < 0.06);
  assert.equal(wider.caves[0].what, 'round');
});

test('a passage out of a room opens into it, or has a door, or is a dead end', () => {
  const found = draw(room(), 'floor', [[4.8, 3.5], [8.5, 3.5]]);
  assert.deepEqual(names(found).slice(0, 4), ['Passage', 'With a door', 'Far end closed', 'Not connected']);
  assert.ok(!best(found).walls.has('v5,3') && !best(found).walls.has('v9,3'));
  assert.equal(pick(found, 'With a door').walls.get('v5,3').name, 'door');
  assert.equal(pick(found, 'Far end closed').walls.get('v9,3'), 1);
  // the narrow one is half a square, straight, and joined to the room
  const narrow = pick(found.options.length > 4 ? found : draw(room(), 'floor', [[5.5, 3.5], [8.5, 3.5]]), '5′ wide');
  assert.equal(narrow.caves[0].what, 'passage');
});

test('a wall is changed where it is tapped, and what it becomes can be changed again', () => {
  const found = draw(room(), 'floor', [[5.05, 3.5]]);
  assert.equal(names(found)[found.picked], 'Way out');
  assert.ok(!best(found).walls.has('v5,3'));
  const option = found.options.find((o) => o.name === 'Secret door');
  const more = option.more();
  const trap = more.options.find((o) => o.name === 'Trapped');
  assert.equal(trap.on, false);
  assert.deepEqual(trap.plan.walls.get('v5,3'), { name: 'secret_door', width: 1, flip: false, trapped: true });
  assert.equal(trap.more().options.find((o) => o.name === 'Trapped').on, true);
});

test('a door dragged along its wall is as wide as the drag', () => {
  const plan = best(draw(room(), 'stamp', [[2.3, 2.05], [3.8, 2.1]], { stamp: 'double_door' }));
  assert.deepEqual([...plan.walls].filter(([, w]) => isDoor(w)).map(([e, w]) => [e, w.width]), [['h2,2', 2]]);
  assert.deepEqual(doorEdges('h2,2', plan.walls.get('h2,2')), ['h2,2', 'h3,2']);
  // rubbed out, all of it goes, and the wall can stay
  const gone = draw(plan, 'erase', [[2.5, 2.1]]);
  assert.deepEqual(names(gone), ['Leave an opening', 'Leave plain wall']);
  assert.ok(!best(gone).walls.has('h2,2') && !best(gone).walls.has('h3,2'));
  assert.equal(pick(gone, 'Leave plain wall').walls.get('h3,2'), 1);
});

test('a one-way door opens the way the pointer went through the wall', () => {
  const dir = (from, to) => best(draw(room(), 'stamp', [from, to], { stamp: 'one_way_door' })).walls.get('v5,3').flip;
  assert.equal(dir([4.8, 3.5], [5.6, 3.5]), false);
  assert.equal(dir([5.2, 3.5], [4.4, 3.5]), true);
});

test('stairs run the way they are dragged, as wide and as long as the drag', () => {
  const plan = best(draw(room(), 'floor', [[2.5, 6.5], [4.5, 12.5]]));
  const turn = (from, to) => {
    const { stamps: [s] } = best(draw(plan, 'stamp', [from, to], { stamp: 'stairs' }));
    return [s.turn, s.width, s.length, s.flip];
  };
  assert.deepEqual(turn([2.5, 7.5], [3.5, 10.5]), [180, 2, 4, false]);
  assert.deepEqual(turn([3.5, 10.5], [2.5, 7.5]), [0, 2, 4, false]);
  assert.deepEqual(turn([2.5, 7.5], [4.5, 7.5]), [90, 1, 3, false]);
  assert.deepEqual(turn([2.8, 7.5], [2.3, 7.5]), [270, 1, 1, false]);           // a flick inside one square
  const up = pick(draw(plan, 'stamp', [[2.5, 7.5], [2.5, 9.5]], { stamp: 'stairs' }), 'Going up').stamps[0];
  assert.deepEqual([up.flip, up.turn], [true, 180]);
  assert.match(stampTitle(up), /going up/);
});

test('stairs only tapped into place face on along the passage, into the wall, or the way the pointer went', () => {
  const plan = best(draw(room(), 'floor', [[4.8, 3.5], [8.5, 3.5]]));
  const end = pick(draw(room(), 'floor', [[4.8, 3.5], [8.5, 3.5]]), 'Far end closed');
  assert.equal(facing(end, [8, 3]), 90);                          // the dead end
  assert.equal(facing(plan, [6, 3], [-3, 0.4]), 270);            // in a passage: the way the pointer was going
  assert.equal(facing(plan, [3, 5]), 180);                       // against the south wall
  assert.equal(facing(plan, [3, 3], [0, -2]), 0);                // the middle of a room
});

test('every stamp has its own look, at any size', () => {
  const ring = JSON.stringify(stampParts({ name: 'nonsense' }));
  for (const name of STAMPS) {
    for (const [width, length] of [[1, 1], [3, 2], [6, 6]]) {
      const parts = JSON.stringify(stampParts({ name, width, length }));
      assert.notEqual(parts, ring, name);
      assert.ok(!/NaN|undefined|Infinity/.test(parts), name);
    }
  }
  // both kinds of stairs carry the same arrow, and it says up or down
  const arrow = (name, flip) => stampParts({ name, flip }).at(-1).d;
  assert.equal(arrow('stairs', true), arrow('spiral_stairs', true));
  assert.notEqual(arrow('stairs', true), arrow('stairs', false));
});

test('caves join what they overlap, and a loop inside a cave is a column', () => {
  const plan = best(draw(room(), 'cave', circle(6, 4, 2.5)));
  assert.equal(plan.caves.length, 1);
  const found = draw(plan, 'cave', circle(6.5, 4, 0.7));
  assert.deepEqual(names(found), ['Rock column', 'Leave as floor']);
  assert.ok(!onFloor(best(found), [6.5, 4]));
  assert.match(draw(empty(), 'cave', [[1, 1], [2, 2]]).note, /loop/);
});

test('water is a pool or a stream, and goes without its floor', () => {
  const plan = best(draw(empty(), 'floor', [[2.5, 2.5], [9.5, 9.5]]));
  const pool = best(draw(plan, 'water', circle(6, 6, 2)));
  assert.equal(pool.water[0].what, 'pool');
  const stream = draw(plan, 'water', [[2, 4], [6, 5], [10, 4]]);
  assert.equal(best(stream).water[0].what, 'stream');
  assert.equal(pick(stream, 'Stream 20′ wide').water[0].width, 2);
  const dry = best(draw(pool, 'erase', [[6, 6]]));
  assert.deepEqual([dry.water.length, dry.floor.size], [0, 64]);
});

test('a label or a stamp is lifted off or moved by itself', () => {
  const plan = room();
  plan.labels.push({ x: 2.2, y: 4.5, text: 'Den' });
  const labelBox = (l) => [l.x, l.y - 0.7, l.x + 1.1, l.y + 0.2];
  assert.deepEqual(best(draw(plan, 'erase', [[2.6, 4.2]], { labelBox })).labels, []);
  const moved = best(draw(plan, 'move', [[2.6, 4.2], [3.6, 3.2]], { labelBox }));
  assert.deepEqual(moved.labels[0], { x: 3.2, y: 3.5, text: 'Den' });
  const stamped = best(draw(plan, 'stamp', [[3.5, 3.5]], { stamp: 'statue' }));
  assert.deepEqual(stampBox(best(draw(stamped, 'move', [[3.5, 3.5], [2.5, 2.5]])).stamps[0]), [2, 2, 3, 3]);
});

test('a room of a typed size goes behind the door just placed', () => {
  const plan = room();
  plan.walls.set('v5,3', { name: 'door', width: 1, flip: false, trapped: false });
  assert.deepEqual(roomOfSize(plan, { width: 4, height: 3 }, [20, 20], 'v5,3'), [[5, 2], [8, 4]]);
  assert.deepEqual(roomOfSize(plan, { width: 4, height: 3 }, [20.4, 20.9]), [[20, 20], [23, 22]]);
  assert.equal(roomOfSize(plan, { width: 201, height: 1 }, [0, 0]), null);
});

test('any stroke leaves a map that keeps, reads back the same, and spoils nothing before it', () => {
  const tools = ['floor', 'floor', 'floor', 'cave', 'wall', 'water', 'stamp', 'stamp', 'erase', 'move', 'move'];
  for (let seed = 1; seed <= 12; seed += 1) {
    let n = seed * 7919;
    const next = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
    let plan = empty();
    for (let i = 0; i < 20; i += 1) {
      const tool = tools[Math.floor(next() * tools.length)];
      const from = [next() * 16, next() * 12];
      const r = 1 + next() * 3;
      const points = next() < TAP ? [from] : tool === 'cave' || (tool === 'water' && next() > 0.5) ? circle(from[0] - r, from[1], r) : [from, [next() * 16, next() * 12]];
      const before = ser(plan);
      const why = `seed ${seed}, stroke ${i}, ${tool}`;
      const found = draw(plan, tool, points, { stamp: STAMPS[Math.floor(next() * STAMPS.length)], lean: [next() - 0.5, next() - 0.5] });
      assert.equal(ser(plan), before, why);
      for (const o of found.options) {
        for (const [edge, w] of o.plan.walls) if (isDoor(w)) assert.ok(doorEdges(edge, w).every((e) => o.plan.walls.has(e)), `${why}: ${o.name}`);
        const shapes = toShapes(o.plan).map((s, k) => ({ id: `s${k}`, ...s }));
        assert.deepEqual(changes(shapes, o.plan), { add: [], remove: [] }, `${why}: ${o.name}`);
        assert.equal(fromShapes(shapes).floor.size, o.plan.floor.size, `${why}: ${o.name}`);
        // the choices that follow a choice begin from the same map
        const more = o.more?.();
        if (more) assert.equal(ser(more.options[more.picked].plan), ser(o.plan), `${why}: ${o.name}`);
      }
      if (found.options.length) plan = found.options[Math.floor(next() * found.options.length)].plan;
    }
  }
  assert.ok(TURNED.has('stairs'));
});

test('while the pointer is down, every tool shows the map as letting go would leave it', () => {
  let plan = best(draw(empty(), 'floor', [[2.5, 2.5], [9.5, 9.5]]));
  plan = best(draw(plan, 'floor', [[9.8, 4.5], [14.5, 4.5]]));
  plan = best(draw(plan, 'cave', circle(18, 6, 2.5)));
  plan = best(draw(plan, 'water', circle(7, 7, 1.2)));
  plan = best(draw(plan, 'wall', [[12, 10], [16, 14]]));
  plan = best(draw(plan, 'stamp', [[4.5, 4.5]], { stamp: 'statue' }));
  plan = best(draw(plan, 'stamp', [[10, 4.5]], { stamp: 'door' }));
  const starts = [[4.5, 4.5], [2.05, 5.5], [10.05, 4.5], [7, 7], [6.5, 3.5], [18, 6], [20.5, 6], [14, 12], [24.5, 14.5], [12.5, 4.5]];
  const ways = [[0, 0], [3.2, 0.1], [0.1, -2.6], [2.7, 2.4], [-3.3, 1.6]];
  const tools = [['floor'], ['cave'], ['wall'], ['water'], ['erase'], ['move'], ['stamp', 'door'], ['stamp', 'statue'], ['stamp', 'stairs']];
  for (const [tool, stamp] of tools) for (const diagonal of [false, true]) for (const from of starts) {
    const lines = ways.map(([x, y]) => [from, [from[0] + x / 3, from[1] + y / 3], [from[0] + x, from[1] + y]]);
    for (const line of [...lines, circle(from[0] - 1.3, from[1], 1.3, 9), circle(from[0] - 3, from[1], 3, 9)]) {
      const stroke = new Stroke(plan, tool, line[0], { stamp, diagonal });
      for (const p of line) {
        stroke.move(p);
        const { options, picked } = stroke.finish();
        const said = `${tool} ${stamp ?? ''} ${diagonal ? 'with the shortcut ' : ''}from ${from} at ${p}`;
        assert.equal(ser(stroke.shows().plan ?? plan), ser(options[picked]?.plan ?? plan), said);
      }
    }
  }
});

test('a cave shows closed as it is drawn, and a column of rock inside a floor', () => {
  const half = new Stroke(empty(), 'cave', [8, 5]);
  for (const p of circle(5, 5, 3).slice(0, 13)) half.move(p);
  assert.ok(onFloor(half.shows().plan, [5, 6.5]) && !onFloor(half.shows().plan, [5, 3.5]));
  assert.ok(half.shows().trail.length > 5);
  const floor = best(draw(empty(), 'floor', [[2.5, 2.5], [9.5, 9.5]]));
  const column = new Stroke(floor, 'cave', [7.5, 6]);
  for (const p of circle(6, 6, 1.5)) column.move(p);
  assert.ok(!onFloor(column.shows().plan, [6, 6]));
});

test('a press on a wall shows the way out it would make, and on a dry room its flood', () => {
  assert.ok(!new Stroke(room(), 'floor', [5.05, 3.5]).shows().plan.walls.has('v5,3'));
  assert.ok(!new Stroke(room(), 'wall', [5.05, 3.5]).shows().plan.walls.has('v5,3'));
  assert.equal(new Stroke(room(), 'water', [3.5, 3.5]).shows().plan.water.length, 1);
});

test('the line shown is its own each time, so a page sees that it grew', () => {
  for (const [tool, line] of [['cave', 'trail'], ['water', 'trail'], ['wall', 'path']]) {
    const stroke = new Stroke(empty(), tool, [2, 2]);
    stroke.move([5, 2]);
    const before = stroke.shows()[line];
    const long = before.length;
    stroke.move([5, 6]);
    assert.ok(stroke.shows()[line].length > long && before.length === long, tool);
  }
});
