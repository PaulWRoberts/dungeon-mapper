import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellsIn, dig, empty, even, round } from '../src/plan.js';
import { debris, handGrid, hatching, planArt } from '../src/planart.js';

const room = (plan, a, b) => { dig(plan, cellsIn([a, b])); return plan; };
const points = (d) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]) / 20, Number(m[2]) / 20]);

test('walls by rock and walls inside a floor are told apart, so rock is only drawn outside', () => {
  const plan = room(empty(), [0, 0], [3, 1]);
  plan.walls.set('v2,0', 1);
  const art = planArt(plan);
  assert.equal(points(art.rim).length, 12);
  assert.equal(art.loose, 'M40 0v20');
  assert.equal(art.bare, '');
  plan.walls.set('v9,0', 1);                                      // a wall on open paper
  assert.equal(planArt(plan).bare, 'M180 0v20');
  plan.walls.delete('v9,0');
  assert.equal(art.open, '');
  plan.walls.delete('v4,0');                                       // a way out nobody has followed
  assert.equal(planArt(plan).open, 'M80 0v20');
  assert.equal(planArt(plan).mouths, 'M80 0h20v20h-20z');          // and no rock across it
});

test('a passage that stops just short of a round room is floored across to it', () => {
  const plan = room(empty(), [0, 2], [2, 2]);
  plan.walls.delete('v3,2');
  plan.caves.push(round([3, 1, 6, 4]));
  const art = planArt(plan);
  assert.equal(art.open, '');
  assert.match(art.floor, /M60 40l4 0l0 20l-4 0z$/);
});

test('hatching keeps to the rock by the walls, and stays put as the map grows', () => {
  const plan = room(empty(), [5, 5], [8, 8]);
  const { strokes } = hatching(plan);
  const at = points(strokes);
  assert.ok(at.length > 100);
  assert.ok(at.every(([x, y]) => x > 3 && x < 11 && y > 3 && y < 11));             // no more than about a square from it
  const more = new Set(hatching(room(plan, [20, 5], [22, 8])).strokes.split('M'));
  assert.ok(strokes.split('M').every((s) => more.has(s)));
});

test('caves are strewn and dotted, worked rooms ruled', () => {
  const plan = room(empty(), [0, 0], [3, 3]);
  assert.deepEqual(debris(plan), { stones: '', grit: '', specks: '' });
  assert.equal(handGrid(plan).dotted, '');
  assert.ok(points(handGrid(plan).ruled).length >= 24);
  plan.caves.push({ what: 'cave', points: even([[10, 10], [20, 10], [20, 18], [10, 18]]), gaps: [], doors: [] });
  const { stones, grit } = debris(plan);
  assert.ok(points(stones).length > 5 && points(grit).length > 10);
  assert.ok(points(grit).every(([x, y]) => x > 10 && x < 20 && y > 10 && y < 18));
  assert.ok(handGrid(plan).dotted);
});
