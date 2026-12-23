import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellsIn, dig, empty, even, inside, onFloor, round } from '../src/plan.js';
import { planArt } from '../src/planart.js';
import { bricks, contours, rings, ripples, stipple } from '../src/stipple.js';

const room = (plan, a, b) => { dig(plan, cellsIn([a, b])); return plan; };
const starts = (d) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]) / 20, Number(m[2]) / 20]);
const cave = () => ({ what: 'cave', points: even([[10, 10], [20, 10], [20, 18], [10, 18]]), gaps: [], doors: [] });
const dotted = (plan) => stipple(plan).dots.map(([d]) => d).join('');

test('dots and stones keep to the rock by the walls, and stay put as the map grows', () => {
  const plan = room(empty(), [5, 5], [8, 8]);
  const dots = dotted(plan);
  const at = starts(dots);
  assert.ok(at.length > 200);
  assert.ok([...at, ...starts(stipple(plan).stones)].every((p) => !onFloor(plan, p) && p.every((v) => v > 3 && v < 11)));
  const more = new Set(dotted(room(plan, [20, 5], [22, 8])).split('M'));
  assert.ok(dots.split('M').every((s) => more.has(s)));
});

test('built walls have brick outside them; caves, inner walls and doors have none', () => {
  const plan = room(empty(), [5, 5], [8, 8]);
  const at = starts(bricks(plan));
  assert.ok(at.length > 30);
  assert.ok(at.every(([x, y]) => x < 5 || y < 5 || x > 9 || y > 9));
  plan.walls.set('v7,6', 1);
  plan.walls.set('h6,5', { name: 'door', width: 2 });
  assert.ok(starts(bricks(plan)).every(([x, y]) => !(y < 5 && x > 6.1 && x < 7.9)));
  const wild = empty();
  wild.caves.push(cave());
  assert.equal(bricks(wild), '');
  const tower = empty();
  tower.caves.push(round([3, 3, 9, 9]));
  assert.ok(starts(bricks(tower)).length > 30);
  assert.ok(starts(bricks(tower)).every((p) => !inside(p, tower.caves[0].points)));
});

test('water and cave floors are lined along their shores, inside them', () => {
  const plan = empty();
  plan.caves.push(cave());
  plan.water.push({ what: 'pool', points: even([[12, 12], [16, 12], [16, 15], [12, 15]]), width: 1 });
  plan.water.push({ what: 'stream', points: [[18, 10], [18, 14], [17, 18]], width: 1 });
  const [pool, stream] = ripples(plan);
  assert.ok(starts(pool).length > 10 && starts(pool).every((p) => inside(p, plan.water[0].points)));
  assert.ok(starts(stream).length > 5);
  const lie = starts(contours(plan));
  assert.ok(lie.length > 10 && lie.every((p) => inside(p, plan.caves[0].points)));
});

test('walls drawn by hand still meet at their corners', () => {
  const { rim } = planArt(room(empty(), [0, 0], [1, 1]), 'hand');
  const ends = rim.split('M').filter(Boolean).flatMap((w) => { const p = w.split('L'); return [p[0], p.at(-1)]; });
  assert.equal(new Set(ends).size, 8);                             // eight walls, each end shared by two
});

test('carved walls are ruled true, and only natural ones rough', () => {
  const plan = room(empty(), [0, 0], [1, 1]);
  plan.caves.push(round([3, 3, 9, 9]), cave());
  const [carved, ruled] = [planArt(plan, 'carved'), planArt(plan)];
  assert.equal(carved.rim, ruled.rim);
  assert.equal(carved.caves[0].d, ruled.caves[0].d);
  assert.notEqual(carved.caves[1].d, ruled.caves[1].d);
});

test('a printed pool is ringed inside its shore, and a stream is not', () => {
  const plan = empty();
  plan.water.push({ what: 'pool', points: even([[12, 12], [16, 12], [16, 15], [12, 15]]), width: 1 });
  plan.water.push({ what: 'stream', points: [[18, 10], [18, 14]], width: 1 });
  const [pool, stream] = rings(plan);
  assert.equal(stream, '');
  assert.ok(starts(pool).length >= 3 && starts(pool).every((p) => inside(p, plan.water[0].points)));
});
