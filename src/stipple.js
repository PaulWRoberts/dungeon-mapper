// The pen-and-stipple look (a style's `rockEdge: 'stipple'`,
// `walls: 'hand'`), as printed adventures ink their maps: courses of brick outside built
// walls, dots thinning out into the rock with stones among them, and water
// and cave floors in broken lines that follow the shore. Like
// planart.js, it is drawn from the walls: each mark comes from its own place
// on the paper, so nothing already drawn moves as the map grows.

import { UNIT } from './geometry.js';
import { along, boxAround, dist, isDoor, doorEdges, inside, key, onFloor, parseEdge, sides, waterAt, xy } from './plan.js';
import { floorBeside, onPiece, partEdges } from './slants.js';
import { inOutline } from './boxes.js';
import { recall } from './memory.js';
import { loop, noise, scatter, shores, soften, wobble } from './planart.js';
import { parted, runsBeside } from './rivers.js';
import { bodies, depthLines, isSquare, lakeShore, remembered, textOf } from './water.js';

const U = UNIT;
const n1 = (v) => Math.round(v * 10) / 10;
const at = ([x, y]) => `${n1(x * U)} ${n1(y * U)}`;
const line = (points) => `M${points.map((p) => at(wobble(p, 0.018))).join('L')}`;

const COURSES = [0.17, 0.275];                   // squares from a wall's middle to the top of each course
const BRICK = 1 / 3;                             // squares a brick is long
const REACH = 1.3;                               // squares the dots reach from a wall

/** Whether each end of a wall (before, after) turns away from the rock
 *  (1: the bricks run on round the corner), into it (-1) or goes on (0). */
function corners(plan, [way, x, y], out) {
  const cell = (along_, across) => (way === 'h' ? key(x + along_, y + across) : key(x + across, y + along_));
  const [rock, floor] = out < 0 ? [-1, 0] : [0, -1];
  return [-1, 1].map((i) => (plan.floor.has(cell(i, rock)) ? -1 : plan.floor.has(cell(i, floor)) ? 0 : 1));
}

/** Two broken courses of brick outside every built wall (square rooms,
 *  round rooms and passages, never a natural cave), an SVG path. */
export function bricks(plan, { keep } = recall(null, plan)) {
  let d = '';
  const rock = (p) => !onFloor(plan, p);
  const doors = new Set([...plan.walls].flatMap(([edge, wall]) => (isDoor(wall) ? doorEdges(edge, wall) : [])));
  const torn = partEdges(plan);
  for (const s of plan.slants) {
    const sideOf = floorBeside(plan, s);
    if (s.open || sideOf[0] === sideOf[1]) continue;
    const dir = sideOf[0] ? -1 : 1;
    const long = dist(s.a, s.b);
    const next = scatter(Math.round(s.a[0] + s.b[0]), Math.round(s.a[1] + s.b[1]), 17);
    for (const [n, by] of COURSES.entries()) {
      const count = Math.round(long / 0.1);
      const ok = (t) => [...s.gaps, ...s.doors.map((d) => d.at)].every((g) => Math.abs(g - t) * long > 0.5) && rock(onPiece(s, t, dir * by));
      const skip = n ? next() * 0.7 : 9;
      for (let i = 0; i < count; i += 1) {
        const [a, b] = [i / count, (i + 1) / count];
        if (!ok(a + 0.02) || !ok(b - 0.02) || (a > skip && a < skip + 0.3)) continue;
        d += line([onPiece(s, a, dir * by), onPiece(s, b, dir * by)]);
        if (i % 3 === (n ? 1 : 0)) d += line([onPiece(s, a, dir * (n ? COURSES[0] : 0.06)), onPiece(s, a, dir * by)]);
      }
    }
  }
  for (const edge of plan.walls.keys()) {
    if (torn.has(edge)) continue;
    const floored = sides(edge).map((c) => plan.floor.has(c));
    if (floored[0] === floored[1] || doors.has(edge)) continue;
    const [, x, y] = parseEdge(edge);
    d += keep('bricks', edge, [x, y, x, y], () => courses(plan, edge, floored[1] ? -1 : 1));
  }
  for (const c of plan.caves) {
    if (c.what !== 'round' && c.what !== 'passage') continue;
    const curve = along(c.points, BRICK / 3, true);
    const turned = curve.reduce((sum, [x, y], i) => { const [a, b] = curve[(i + 1) % curve.length]; return sum + x * b - a * y; }, 0) > 0 ? 1 : -1;
    const shifted = (i, off) => {
      const p = curve[i % curve.length];
      const [a, b] = [curve[(i + curve.length - 1) % curve.length], curve[(i + 1) % curve.length]];
      const l = dist(a, b) || 1;
      return [p[0] + ((b[1] - a[1]) / l) * off * turned, p[1] - ((b[0] - a[0]) / l) * off * turned];
    };
    const kept = curve.map((p, i) => rock(shifted(i, 0.15)) && rock(shifted(i, 0.3)) && !c.gaps.some((g) => dist(g, p) < 0.5) && !c.doors.some((s) => dist([s.x, s.y], p) < 0.5));
    for (const [n, off] of COURSES.entries()) {
      for (let i = 0; i < curve.length; i += 1) {
        const j = (i + 1) % curve.length;
        if (!kept[i] || !kept[j] || (n && noise(curve[i][0] * 1.3, curve[i][1] * 1.3, 13) < 0.33)) continue;
        d += line([shifted(i, off), shifted(j, off)]);
        if (i % 3 === (n ? 1 : 0)) d += line([shifted(i, n ? COURSES[0] : 0.06), shifted(i, off)]);
      }
    }
  }
  return d;
}

/** One wall's courses, `out` being the side the rock is on. */
function courses(plan, edge, out) {
  let d = '';
  const rock = (p) => !onFloor(plan, p);
  const parsed = parseEdge(edge);
  const [way, x, y] = parsed;
  const ends = corners(plan, parsed, out);
  const next = scatter(x, y, way === 'h' ? 11 : 12);
  const spot = (t, off) => (way === 'h' ? [x + t, y + off * out] : [x + off * out, y + t]);
  for (const [n, off] of COURSES.entries()) {
    const [chance, cut, side] = [next(), 0.25 + next() * 0.5, next()];
    let [a, b] = [-ends[0] * off, 1 + ends[1] * off];
    if (n && chance < 0.3) { if (side < 0.5) a = cut; else b = cut; }   // the outer course is broken here and there
    if (!rock(spot(a + 0.05, off)) || !rock(spot((a + b) / 2, off)) || !rock(spot(b - 0.05, off))) continue;
    const gap = next() < 0.4 ? a + (b - a) * (0.2 + next() * 0.6) : null;
    if (gap === null) d += line([spot(a, off), spot((a + b) / 2, off), spot(b, off)]);
    else d += line([spot(a, off), spot(gap - 0.03, off)]) + line([spot(gap + 0.03, off), spot(b, off)]);
    const inner = n ? COURSES[0] : 0.06;
    for (let t = (n ? 0 : BRICK / 2) - BRICK; t < 1 + BRICK; t += BRICK) {
      const joint = t + (next() - 0.5) * 0.07;
      if (joint > a + 0.03 && joint < b - 0.03) d += line([spot(joint, inner), spot(joint, off)]);
    }
  }
  return d;
}

/** A small rounded stone. */
function stone([x, y], r, next) {
  const [turn, long] = [next() * Math.PI, 1.02 + next() * 0.22];
  return loop(Array.from({ length: 7 }, (_, k) => {
    const a = (k / 7) * 2 * Math.PI;
    const q = r * (0.88 + next() * 0.28);
    const [u, v] = [Math.cos(a) * q * long, (Math.sin(a) * q) / long];
    return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)];
  }));
}

/** The rock as dots, thick by the walls and gone within a square and a
 *  half: {dots: [[path, width] each], stones}, SVG paths. */
export function stipple(plan, { keep } = recall(null, plan)) {
  const near = new Map();                        // the walls' points, by the square they are in
  const squares = new Set();
  for (const p of shores(plan)) {
    const [x, y] = [Math.floor(p[0]), Math.floor(p[1])];
    const k = key(x, y);
    if (!near.has(k)) near.set(k, []);
    near.get(k).push(p);
  }
  for (const k of near.keys()) { const [x, y] = xy(k); for (let a = -2; a <= 2; a += 1) for (let b = -2; b <= 2; b += 1) squares.add(key(x + a, y + b)); }
  const all = ['', '', '', ''];
  const column = plan.caves.some((c) => c.what === 'rock');
  for (const square of squares) {
    if (plan.floor.has(square) && !plan.parts.has(square) && !column) continue;
    const [x, y] = xy(square);
    keep('stipple', square, [x, y, x, y], () => dotted(plan, near, x, y)).forEach((d, i) => { all[i] += d; });
  }
  return { dots: all.slice(0, 3).map((d, i) => [d, [0.8, 1.1, 1.4][i]]), stones: all[3] };
}

const N = 7;                                     // dots across a square, where they are thickest
const M = 2;                                     // and stones

/** One square's: [small dots, middling ones, large ones, stones]. */
function dotted(plan, near, x, y) {
  const dots = ['', '', ''];
  let stones = '';
  const walls = [];
  for (let a = -2; a <= 2; a += 1) for (let b = -2; b <= 2; b += 1) walls.push(...(near.get(key(x + a, y + b)) ?? []));
  // how far the nearest wall is, and whether it is a built one
  const clear = (p) => {
    let [least, room] = [Infinity, Infinity];
    for (const w of walls) {
      const q = (p[0] - w[0]) ** 2 + (p[1] - w[1]) ** 2;   // squared: this runs for every dot
      if (q < least) least = q;
      if (w[2] && q < room) room = q;
    }
    return [Math.sqrt(least), Math.sqrt(room)];
  };
  for (let i = 0; i < N * N; i += 1) {
    const next = scatter(x * N + (i % N), y * N + Math.floor(i / N), 14);
    const p = [x + ((i % N) + 0.16 + next() * 0.68) / N, y + (Math.floor(i / N) + 0.16 + next() * 0.68) / N];
    const [luck, size] = [next(), next()];
    const [d, built] = clear(p);
    if (d > REACH || d < 0.15 || built < 0.34) continue;
    const fade = 1 - (d - 0.15) / (REACH - 0.15);
    if (luck > 0.95 * fade ** 1.5 * (0.65 + 0.7 * noise(p[0] * 0.9, p[1] * 0.9, 15)) || onFloor(plan, p)) continue;
    dots[size < 0.3 ? 0 : size < 0.75 ? 1 : 2] += `M${at(p)}h0.1`;
  }
  for (let i = 0; i < M * M; i += 1) {
    const next = scatter(x * M + (i % M), y * M + Math.floor(i / M), 16);
    const p = [x + ((i % M) + next()) / M, y + (Math.floor(i / M) + next()) / M];
    const [luck, size, more, way] = [next(), next(), next(), next() * 2 * Math.PI];
    const fits = (q, r) => { const [d, built] = clear(q); return d > 0.14 + r && built > 0.33 + r && d < 1.05 && !onFloor(plan, q); };
    const r = 0.065 + size * 0.07;
    if (luck > 0.21 || !fits(p, r)) continue;
    stones += stone(p, r, next);
    // they lie in twos and threes
    for (let k = 0; k < (more < 0.2 ? 2 : more < 0.6 ? 1 : 0); k += 1) {
      const [turn, s] = [way + k * 1.9, r * (0.55 + next() * 0.35)];
      const q = [p[0] + Math.cos(turn) * (r + s) * 1.8, p[1] + Math.sin(turn) * (r + s) * 1.8];
      if (fits(q, s)) stones += stone(q, s, next);
    }
  }
  return [...dots, stones];
}

/** Broken lines beside a curve, `off` squares to its left, each `keep`ing
 *  to its place; `rest` is how long the gaps between them are. */
function beside(curve, off, rest, salt, keep, closed) {
  let d = '';
  const n = curve.length;
  const next = scatter(Math.round(curve[0][0] * 10), Math.round(curve[0][1] * 10), salt);
  const step = 0.1;
  const spot = (i) => {
    const [a, b] = closed ? [curve[(i + n - 2) % n], curve[(i + 2) % n]] : [curve[Math.max(0, i - 2)], curve[Math.min(n - 1, i + 2)]];
    const l = dist(a, b) || 1;
    const o = off + (noise(curve[i][0] * 2, curve[i][1] * 2, salt) - 0.5) * 0.06;
    return [curve[i][0] - ((b[1] - a[1]) / l) * o, curve[i][1] + ((b[0] - a[0]) / l) * o];
  };
  for (let i = Math.floor((next() * rest) / step); i < n;) {
    const run = [];
    for (let k = 2 + Math.floor(next() * 5); k >= 0 && i < n; k -= 1, i += 1) { const p = spot(i); if (keep(p)) run.push(p); else break; }
    if (run.length > 1) d += `M${run.map(at).join('L')}`;
    i += 1 + Math.floor((next() * 1.2 * rest) / step);
  }
  return d;
}

const ringOf = (points) => {
  const curve = along(soften(points, true), 0.1, true);
  const turned = curve.reduce((sum, [x, y], i) => { const [a, b] = curve[(i + 1) % curve.length]; return sum + x * b - a * y; }, 0) > 0 ? 1 : -1;
  return [curve, turned];                        // times an offset, that is inwards
};

// squares from the shore that a lake's lines run at, close together by the
// shore and then further apart; the middle of a big one is left calm
const RIPPLES = [0.55, 0.95, 1.35, 1.75, 2.25, 2.9, 3.7, 4.7];
const RINGS = [0.34, 0.74, 1.14, 1.6, 2.2, 3, 4];

/** Water's lines, an SVG path for each body: along its banks, and sparser
 *  further out. */
export function ripples(plan) {
  return bodies(plan).map(({ parts }) => {
    const waters = parts.map((i) => plan.water[i]);
    const { streams } = parted(waters);
    const shores = lakeShore(waters);
    let d = '';
    if (shores.length) {
      const curves = shores.map((points) => along(isSquare(points) ? points : soften(points, true), 0.1, true));
      const wet = (p) => curves.reduce((on, points) => on !== inside(p, points), false);
      // no bank where a stream runs in
      const banked = (p) => wet(p) && !streams.some(({ w, line }) => line.some((q) => dist(p, q) < (w.width ?? 1) / 2));
      for (const curve of curves) {
        // to whichever side of it the water is
        const [a, b] = [curve[0], curve[2]];
        const l = dist(a, b) || 1;
        const turned = wet([curve[1][0] - ((b[1] - a[1]) / l) * 0.06, curve[1][1] + ((b[0] - a[0]) / l) * 0.06]) ? 1 : -1;
        d += beside(curve, 0.12 * turned, 0.25, 20, banked, true) + beside(curve, 0.25 * turned, 0.8, 21, banked, true);
      }
      depthLines(shores, RIPPLES).forEach((lines, i) => {
        for (const line of lines) { const curve = along(line, 0.1, true); if (curve.length > 5) d += beside(curve, 0, 1.7 + Math.max(0, i - 3) * 0.5, 22 + i, () => true, true); }
      });
    }
    for (const { w, line, own } of streams) {
      const half = (w.width ?? 1) / 2;
      const lanes = Math.max(1, Math.round((half * 2 - 0.2) / 0.17));
      for (let i = 0; i <= lanes; i += 1) {
        const off = -half + 0.1 + ((half * 2 - 0.2) * i) / lanes;
        const bank = half - Math.abs(off);
        d += beside(line, off, bank < 0.14 ? 0.3 : bank < 0.3 ? 0.9 : 1.7, 30 + i, own, false);
      }
    }
    return d;
  });
}

/** Water as old maps print it: rings drawing in from its shore, an SVG
 *  path for each body (streams have none). */
export function rings(plan) {
  return bodies(plan).map(({ parts }) => {
    const shores = lakeShore(parts.map((i) => plan.water[i]));
    if (!shores.length) return '';
    return depthLines(shores, RINGS).map((lines, i) => lines
      .map((line) => loop(along(line, 0.25, true).map((p) => wobble(p, 0.07, 1.6 + i * 0.13)))).join('')).join('');
  });
}

const linesDown = remembered((waters) => {
  const { streams } = parted(waters);
  const lines = (s, off) => runsBeside(s, off).map((run) => `M${run.map(at).join('L')}`).join('');
  return {
    sides: streams.filter(({ w }) => (w.width ?? 1) > 0.75).flatMap((s) => [1, -1].map((side) => lines(s, (side * (s.w.width ?? 1)) / 4))).join(''),
    middle: streams.map((s) => lines(s, 0)).join(''),
  };
});

/** The lines down the streams of each body that has a shore of its own, SVG
 *  paths: `sides`, a pair in the wider ones, and `middle`. */
export function streamLines(plan) {
  return bodies(plan).map(({ parts }) => {
    if (parts.length === 1) return { sides: '', middle: '' };
    const waters = parts.map((i) => plan.water[i]);
    return linesDown(waters.map(textOf).join('|'), waters);
  });
}

/** The lie of a natural cave's floor: broken lines just inside its walls. */
export function contours(plan, { keep } = recall(null, plan)) {
  let d = '';
  for (const [n, c] of plan.caves.entries()) {
    if (c.what !== 'cave') continue;
    d += keep('contours', `${n} ${c.points}`, boxAround(c.points), () => lie(plan, c, n));
  }
  return d;
}

function lie(plan, c, n) {
  const [curve, turned] = ringOf(c.points);
  const on = (p) => inOutline(p, c) && onFloor(plan, p) && !plan.floor.has(key(Math.floor(p[0]), Math.floor(p[1])))
    && waterAt(plan, p) < 0 && !plan.caves.some((o, k) => k !== n && inOutline(p, o));
  return beside(curve, 0.17 * turned, 0.9, 40, on, true) + beside(curve, 0.3 * turned, 2.4, 41, on, true);
}
