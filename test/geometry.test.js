import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMIT, MAX_X, MAX_Y, PAGE, UNIT, bounds, extent, feet, fit, keepOnPage, pack, paper, paperAround, parseSize, penLines, smoothPath, thin,
  unpack, wholeView, zoom,
} from '../src/geometry.js';

test('points pack as the first point then each step, and unpack back', () => {
  const points = [[40, 40], [60, 45], [60, 100], [20, 100]];
  const packed = pack(points);
  assert.deepEqual(packed, [40, 40, 20, 5, 0, 55, -40, 0]);
  assert.deepEqual(unpack(packed), points);
  assert.deepEqual(pack([[10.4, 9.6], [12.5, 9.6]]), [10, 10, 3, 0]);     // whole units
});

test('a smooth path runs from the first point to the last', () => {
  assert.equal(smoothPath([[0, 0], [10, 0]]), 'M0 0L10 0');
  const d = smoothPath([[0, 0], [10, 0], [10, 10]]);
  assert.ok(d.startsWith('M0 0Q10 0 10 5') && d.endsWith('L10 10'));
});

test('Fit frames every shape with a margin and keeps the page shape', () => {
  assert.deepEqual(fit([]), [0, 0, MAX_X, MAX_Y]);
  const wall = { kind: 'pen', points: [100, 100, 400, 0] };
  const door = { kind: 'stamp', x: 300, y: 300, name: 'door' };
  const [x, y, w, h] = fit([wall, door]);
  assert.ok(x <= 100 - UNIT && y <= 100 - UNIT && x + w >= 500 + UNIT && y + h >= 300 + UNIT);
  assert.equal(Math.round((w / h) * 1000), Math.round((MAX_X / MAX_Y) * 1000));
  // one door: at least a quarter page, inside the page
  const [sx, sy, sw, sh] = fit([{ kind: 'stamp', x: 10, y: 10, name: 'door' }]);
  assert.deepEqual([sx, sy, sw, sh], [0, 0, MAX_X / 4, MAX_Y / 4]);
  // a line corner to corner: the whole page, never past it
  assert.deepEqual(fit([{ kind: 'pen', points: [0, 0, MAX_X - 0, MAX_Y - 0] }]), [0, 0, MAX_X, MAX_Y]);
});

test('thinning keeps the ends and the corners of a line', () => {
  const wobbly = [[0, 0], [10, 0.4], [20, -0.3], [30, 0], [30, 10], [30.3, 20], [30, 30]];
  assert.deepEqual(thin(wobbly), [[0, 0], [30, 0], [30, 30]]);
  assert.deepEqual(thin([[1, 1], [2, 2]]), [[1, 1], [2, 2]]);
});

test('a freehand line is whole units, a dot is two points, and a long one is cut', () => {
  assert.deepEqual(penLines([[10.4, 10.6]]), [[10, 11, 0, 0]]);
  const zigzag = Array.from({ length: 30 }, (_, i) => [i * 10, i % 2 ? 40 : 0]);
  const lines = penLines(zigzag, 10);
  assert.equal(lines.length, 4);                              // 30 points, 10 a line, each from the last's end
  assert.deepEqual(unpack(lines[1])[0], unpack(lines[0]).at(-1));
  assert.ok(lines.every((l) => l.length / 2 <= 10));
});

test('zoom stays between a sixth of the page and all of it', () => {
  assert.deepEqual(zoom([0, 0, MAX_X, MAX_Y], 0.5), [0, 0, MAX_X, MAX_Y]);
  const [, , w, h] = zoom([0, 0, MAX_X, MAX_Y], 100);
  assert.equal(w, MAX_X / 6);
  assert.equal(Math.round(h), Math.round(MAX_Y / 6));
  const [x, y] = zoom([0, 0, 400, 300], 2, 0, 0);            // about the corner: the corner stays
  assert.deepEqual([x, y], [0, 0]);
});

test('the size typed for a room, and the feet shown while dragging', () => {
  assert.deepEqual(parseSize('30 x 40', 10), { width: 3, height: 4, feet: [30, 40], rounded: false });
  assert.deepEqual(parseSize("30' × 40'", 10)?.feet, [30, 40]);
  assert.deepEqual(parseSize('30ft by 40 ft', 5), { width: 6, height: 8, feet: [30, 40], rounded: false });
  assert.deepEqual(parseSize('25 x 40', 10), { width: 3, height: 4, feet: [30, 40], rounded: true });
  assert.deepEqual(parseSize('3 x 4', 10), { width: 1, height: 1, feet: [10, 10], rounded: true });   // at least a square
  assert.equal(parseSize('thirty by forty'), null);
  assert.equal(parseSize('0 x 40'), null);
  assert.equal(parseSize(''), null);
  assert.equal(feet(60, 10), 30);
  assert.equal(feet(60, 5), 15);
});

// ── the paper grows with the map ──────────

test('an empty page is the first 40 by 30 squares of paper', () => {
  assert.deepEqual(paper([]), PAGE);
  assert.deepEqual(PAGE, [0, 0, 40 * UNIT, 30 * UNIT]);
  assert.deepEqual(wholeView(paper([])), [0, 0, MAX_X, MAX_Y]);
  assert.deepEqual(fit([]), [0, 0, MAX_X, MAX_Y]);
  // a drawing well inside it keeps it as it is
  assert.deepEqual(paper([{ kind: 'pen', points: [200, 200, 200, 0] }]), PAGE);
});

test('a line drawn past the right edge grows the paper five squares beyond it, and erasing it shrinks it back', () => {
  const wall = { id: 'w', kind: 'pen', points: [700, 200, 300, 10] };   // to square 50, row 10.5
  const grown = paper([wall]);
  assert.deepEqual(grown, [0, 0, (50 + 5) * UNIT, MAX_Y]);
  // the stroke in progress counts, before it is a shape
  assert.deepEqual(paper([], [[700, 200], [1000, 210]]), grown);
  assert.deepEqual(paper([], [[300, -130]]), [0, -12 * UNIT, MAX_X, MAX_Y]);   // up and off the top: -6.5 → -7, then 5 more
  // the same page once the line is erased
  assert.deepEqual(paper([]), PAGE);
  // the view of the whole paper keeps the pad's 4:3, centred, and pans stay on it
  const [x, y, w, h] = wholeView(grown);
  assert.equal(w, 55 * UNIT);
  assert.equal(Math.round((w / h) * 1000), Math.round((4 / 3) * 1000));
  assert.equal(y, (MAX_Y - h) / 2);
  assert.equal(x, 0);
  assert.deepEqual(keepOnPage([2000, -400, 200, 150], grown), [55 * UNIT - 200, 0, 200, 150]);
  // zooming out stops at the whole paper, not the first page
  assert.equal(zoom([0, 0, MAX_X, MAX_Y], 0.1, undefined, undefined, grown)[2], 55 * UNIT);
  // Fit frames the drawing inside the grown paper
  const [fx, , fw] = fit([wall], grown);
  assert.ok(fx >= 0 && fx + fw <= 55 * UNIT && fx + fw >= 1000);
});

test('a page at its limit stops growing at 200 by 150 squares', () => {
  const corners = { id: 'c', kind: 'pen', points: [LIMIT[0], LIMIT[1], LIMIT[2] - LIMIT[0], LIMIT[3] - LIMIT[1]] };
  assert.deepEqual(paper([corners]), LIMIT);
  assert.deepEqual([(LIMIT[2] - LIMIT[0]) / UNIT, (LIMIT[3] - LIMIT[1]) / UNIT], [200, 150]);
  // a stroke dragged past the limit is held at it
  assert.deepEqual(paper([], [[LIMIT[2] + 900, 300]]), [0, 0, LIMIT[2], MAX_Y]);
  assert.deepEqual(wholeView(LIMIT), [LIMIT[0], LIMIT[1], LIMIT[2] - LIMIT[0], LIMIT[3] - LIMIT[1]]);
});

test('the paper from the drawing\'s box and the stroke is the paper from the shapes', () => {
  const shapes = [{ kind: 'pen', points: [-300, 40, 400, 860] }, { kind: 'stamp', name: 'pit', x: 230, y: 120, width: 3, length: 2 }];
  const live = [[1200, -500], [1300, -520]];
  assert.deepEqual(paperAround(extent(shapes), live), paper(shapes, live));
  assert.deepEqual(paperAround(extent(shapes)), paper(shapes));
  assert.deepEqual(paperAround(null, live), paper([], live));
  assert.deepEqual(paperAround(null), PAGE);
  assert.deepEqual(paper(shapes), [-20 * UNIT, -3 * UNIT, MAX_X, 50 * UNIT]);   // grown left, up and down, negatives included
});

test('Fit frames points as well as shapes', () => {
  const [x, y, w, h] = fit([], PAGE, [[200, 200], [260, 240]]);
  assert.ok(x <= 200 - UNIT && y <= 200 - UNIT && x + w >= 260 + UNIT && y + h >= 240 + UNIT);
  assert.ok(w < MAX_X);                      // closer in than the whole page
});

test('each kind of shape covers its own box', () => {
  const none = '0'.repeat(25);
  // square (2, 1) of the tile left of the first page, and a wall down the left of (0, 0)
  assert.deepEqual(bounds({ kind: 'tile', x: -1, y: 0, floor: `000${'8'.padEnd(22, '0')}`, across: none, down: none }), [-8 * UNIT, UNIT, -7 * UNIT, 2 * UNIT]);
  assert.deepEqual(bounds({ kind: 'tile', x: 0, y: 1, floor: none, across: none, down: `8${'0'.repeat(24)}` }), [0, 10 * UNIT, 0, 11 * UNIT]);
  assert.equal(bounds({ kind: 'tile', x: 0, y: 0, floor: none, across: none, down: none }), null);
  assert.deepEqual(bounds({ kind: 'cave', points: pack([[10, 20], [90, 30], [40, 80]]) }), [10, 20, 90, 80]);
  assert.deepEqual(bounds({ kind: 'water', what: 'stream', width: 20, points: pack([[10, 20], [90, 20]]) }), [0, 10, 100, 30]);
  assert.deepEqual(bounds({ kind: 'stamp', x: 100, y: 100, width: 2, length: 4, turn: 90 }), [60, 80, 140, 120]);
});
