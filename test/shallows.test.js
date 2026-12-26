import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap } from 'dungeon-mapper';
import { cellsIn, dig, empty, inside } from 'dungeon-mapper/plan';
import { debris } from '../src/planart.js';
import { shallows } from '../src/shallows.js';

const starts = (d) => [...d.matchAll(/M([-\d.]+) ([-\d.]+)/g)].map((m) => [m[1] / 20, m[2] / 20]);
const pool = (x0, y0, x1, y1) => ({ what: 'pool', points: [[x0, y0], [(x0 + x1) / 2, y0 - 0.5], [x1, y0], [x1 + 0.5, (y0 + y1) / 2], [x1, y1], [(x0 + x1) / 2, y1 + 0.5], [x0, y1], [x0 - 0.5, (y0 + y1) / 2]] });

test("a lake's lines keep near its shore and leave its middle calm", () => {
  const plan = { ...empty(), water: [pool(2, 2, 14, 14)] };
  const [{ shore, lines }] = shallows(plan);
  assert.ok(shore && starts(lines).length > 5);
  assert.ok(starts(lines).every((p) => inside(p, plan.water[0].points)));
  assert.ok(!starts(lines).some(([x, y]) => x > 4 && x < 12 && y > 4 && y < 12));
});

test('a stream has a line by each bank, and none turning back across its ends', () => {
  const plan = { ...empty(), water: [{ what: 'stream', width: 1, points: [[1, 5], [6, 5.4], [12, 5], [18, 5]] }] };
  const at = starts(shallows(plan)[0].lines);
  assert.ok(at.some(([, y]) => y < 5) && at.some(([, y]) => y > 5.2));
  assert.ok(at.every(([x]) => x > 1.4 && x < 17.6));
});

test('a straight channel keeps its ruled banks', () => {
  const plan = { ...empty(), water: [{ what: 'stream', width: 2, straight: true, points: [[1, 5], [12, 5]] }] };
  const [{ shore, lines }] = shallows(plan);
  assert.equal(shore, null);
  assert.ok(starts(lines).length > 3);
});

test('only Ink and Parchment inks its water so', () => {
  const plan = empty();
  dig(plan, cellsIn([[0, 0], [15, 15]]));
  plan.water.push(pool(3, 3, 12, 12));
  for (const style of ['ink', 'classic', 'crosshatch', 'stipple', 'carved-stone']) {
    assert.equal(drawDungeonMap(plan, { style }).svg.includes('data-part="shallows"'), style === 'crosshatch', style);
  }
});

test("a cave's squares run on over its water, and its pebbles are few beside them", () => {
  const cave = { what: 'cave', points: [[0, 0], [16, 0], [16, 16], [0, 16]], gaps: [], doors: [] };
  const wet = drawDungeonMap({ ...empty(), caves: [cave], water: [pool(4, 4, 12, 12)] }, { style: 'crosshatch' }).svg;
  assert.equal(wet.split('data-part="wet-grid"').length, 2);
  const dry = { ...empty(), caves: [cave] };
  assert.ok(!drawDungeonMap(dry, { style: 'crosshatch' }).svg.includes('wet-grid'));
  const strewn = (sparse) => { const { stones, grit } = debris(dry, undefined, false, sparse); return starts(stones + grit).length; };
  assert.ok(strewn(true) > 10 && strewn(true) < strewn(false) * 0.75, `${strewn(true)} of ${strewn(false)}`);
});
