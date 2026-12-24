// Whole waters made in one go: a lake that fills a box, a built pool, or a
// room or cave flooded to its walls.

import { area, edges, even, inside, key, onFloor, roomOf, round, xy } from './plan.js';

const pool = (points) => ({ what: 'pool', points, width: 1 });

/** A number in [0, 1) for each `seed` and `k`. */
const chance = (seed, k) => { const v = Math.sin((seed + 1) * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

/** A lake with a natural shore that fills a box, [x0, y0, x1, y1]. The same
 *  `seed` keeps its shape as the box grows. */
export function lakeIn([x0, y0, x1, y1], seed = 0) {
  const [w, h] = [x1 - x0, y1 - y0];
  const around = 2.6 * Math.max(w, h) + 1.4 * Math.min(w, h);
  const n = Math.round(Math.max(28, Math.min(360, around / 0.32)));
  // broad bays, and small ones as the shore gets longer: [how many, how deep]
  const bays = [[2, 0.07], [3, 0.075], [4, 0.05], [5, 0.045], [7, 0.03], [11, around > 24 ? 0.02 : 0.006],
    [17, around > 44 ? 0.013 : 0], [29, around > 80 ? 0.007 : 0]];
  const points = Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const squarish = (Math.abs(c) ** 2.7 + Math.abs(s) ** 2.7) ** (-1 / 2.7);
    const r = squarish * (1 + bays.reduce((sum, [k, by]) => sum + by * Math.sin(k * t + chance(seed, k) * 2 * Math.PI), 0));
    return [c * r, s * r];
  });
  const reach = (i) => { const all = points.map((p) => p[i]); return [Math.min(...all), Math.max(...all)]; };
  const [[a, c], [b, d]] = [reach(0), reach(1)];
  return pool(points.map(([x, y]) => [x0 + ((x - a) / (c - a)) * w, y0 + ((y - b) / (d - b)) * h]));
}

export const roundIn = (box) => pool(round(box).points);

/** A pool along the grid, over every square the box touches. */
export function squareIn([x0, y0, x1, y1]) {
  const [a, b, c, d] = [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)];
  return pool([[a, b], [c, b], [c, d], [a, d]]);
}

/** The outlines round squares, only their corners: the outer ones and the holes. */
function outlines(cells) {
  const next = new Map();
  const step = (a, b) => next.set(key(...a), [...(next.get(key(...a)) ?? []), b]);
  for (const cell of cells) {
    const [x, y] = xy(cell);
    const [up, down, left, right] = edges(x, y).map(([, beyond]) => !cells.has(beyond));
    if (up) step([x, y], [x + 1, y]);
    if (right) step([x + 1, y], [x + 1, y + 1]);
    if (down) step([x + 1, y + 1], [x, y + 1]);
    if (left) step([x, y + 1], [x, y]);
  }
  const [outer, holes] = [[], []];
  for (const list of next.values()) {
    while (list.length) {
      const loop = [];
      for (let to = list.pop(); to; to = next.get(key(...to))?.pop()) loop.push(to);
      const turned = loop.reduce((sum, [x, y], i) => { const [a, b] = loop[(i + 1) % loop.length]; return sum + x * b - a * y; }, 0);
      (turned > 0 ? outer : holes).push(loop.filter(([x, y], i) => { const [[a, b], [c, d]] = [loop.at(i - 1), loop[(i + 1) % loop.length]]; return !(a === x && x === c) && !(b === y && y === d); }));
    }
  }
  return { outer, holes };
}

/** Pools over these squares. A pool has no hole in it, so round floor of
 *  another room they are two that overlap; rock needs no hole, being dry. */
function over(plan, cells) {
  const { outer, holes } = outlines(cells);
  const other = [...plan.floor].filter((c) => !cells.has(c)).map(xy);
  const hole = holes.find((h) => other.some(([x, y]) => inside([x + 0.5, y + 0.5], h)));
  if (!hole) return outer.map((points) => pool(points.length > 380 ? even(points) : points));
  const across = hole.map((p) => p[0]);
  const mid = Math.floor((Math.min(...across) + Math.max(...across)) / 2);
  return [(x) => x <= mid, (x) => x >= mid].flatMap((on) => over(plan, new Set([...cells].filter((c) => on(xy(c)[0])))));
}

/** An outline a little bigger all round, for its rough shore to lie behind a true wall. */
function swell(points, by) {
  const turned = points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return sum + x * b - a * y; }, 0) > 0 ? by : -by;
  return points.map(([x, y], i) => {
    const [[a, b], [c, d]] = [points.at(i - 1), points[(i + 1) % points.length]];
    const l = Math.hypot(c - a, d - b) || 1;
    return [x + ((d - b) / l) * turned, y - ((c - a) / l) * turned];
  });
}

/** What floods the room or the cave at a point, to its walls: pools, none on rock. */
export function flood(plan, p) {
  if (!onFloor(plan, p)) return [];
  const cell = key(Math.floor(p[0]), Math.floor(p[1]));
  if (plan.floor.has(cell)) return over(plan, roomOf(plan, cell));
  const cave = plan.caves.findLast((c) => c.what !== 'rock' && inside(p, c.points));
  if (!cave || area(cave.points) < 0.1) return [];
  return [pool(cave.what === 'cave' ? cave.points.map((q) => [...q]) : swell(cave.points, 0.15))];
}
