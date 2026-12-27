// Water that runs together. Each pool and stream of a plan stays its own
// thing, to move, widen or take away, but those that overlap are one body:
// drawn with one shoreline round them all, and a hole for any island they
// leave dry.
//
// The shoreline is traced on a fine grid of how far inside the water each
// point is, so any mix of loops and streams comes out as smooth as it was drawn.

import { inOutline } from './boxes.js';
import { along, area, boxAround, dist, inside, onFloor, xy } from './plan.js';

const STEP = 0.2;                                // squares between the grid's points
const MOST = 200000;                             // points in a grid: a huge lake's is coarser
const KEPT = 40;                                 // answers remembered

/** Remembers the last few answers of `make`, by a text that says what was asked. */
export function remembered(make) {
  const last = new Map();
  return (text, ...given) => {
    const answer = last.has(text) ? last.get(text) : make(...given);
    last.delete(text);
    last.set(text, answer);
    if (last.size > KEPT) last.delete(last.keys().next().value);
    return answer;
  };
}

// ── which waters are one ──────────────────────────────────────────────────

const half = (w) => (w.what === 'pool' ? 0 : (w.width ?? 1) / 2);
/** The box a water reaches over, its width and all. */
export const reach = (w) => { const [x0, y0, x1, y1] = boxAround(w.points); const r = half(w); return [x0 - r, y0 - r, x1 + r, y1 + r]; };

/** Whether two waters overlap. `line` is each one's points, close together. */
function touch(a, b) {
  if (a.box[0] > b.box[2] || b.box[0] > a.box[2] || a.box[1] > b.box[3] || b.box[1] > a.box[3]) return false;
  const holds = (one, other) => one.water.what === 'pool' && other.line.some((p) => inOutline(p, one.outline));
  if (holds(a, b) || holds(b, a)) return true;
  const near = half(a.water) + half(b.water) - 0.05;
  return near > 0 && a.line.some((p) => b.line.some((q) => dist(p, q) < near));
}

/** Whether water lies on a floor, and so keeps to the floors: its line
 *  crosses one, or it is drawn right round one. */
function onFloors(plan, w) {
  if (w.points.some((p) => onFloor(plan, p))) return true;
  if (w.what !== 'pool') return false;
  const outline = { points: w.points, box: boxAround(w.points) };
  for (const cell of plan.floor) { const [x, y] = xy(cell); if (inOutline([x + 0.5, y + 0.5], outline)) return true; }
  return plan.caves.some((c) => c.what !== 'rock' && inOutline(c.points[0], outline));
}

const grouped = remembered((water, inside) => {
  const all = water.map((w) => ({ water: w, box: reach(w), outline: { points: w.points, box: boxAround(w.points) }, line: along(w.points, 0.25, w.what === 'pool') }));
  const left = new Set(water.keys());
  const out = [];
  for (const first of left) {
    left.delete(first);
    const parts = [first];
    for (const i of parts) {                     // grows as it goes
      for (const j of left) if (inside[i] === inside[j] && touch(all[i], all[j])) { left.delete(j); parts.push(j); }
    }
    out.push({ parts: parts.sort((a, b) => a - b), inside: inside[first] });
  }
  return out;
});

/** All that says how a water is drawn. */
export const textOf = (w) => `${w.what}${w.width ?? 1}${w.straight ? 's' : ''}:${w.points}`;

/** The bodies of water on a plan: [{parts, inside}], `parts` the indexes in
 *  `plan.water` of those that run together, `inside` whether it lies on a floor. */
export function bodies(plan) {
  if (!plan.water.length) return [];
  const inside = plan.water.map((w) => onFloors(plan, w));
  return grouped(`${inside}|${plan.water.map(textOf).join('|')}`, plan.water, inside);
}

/** The indexes of every water in one body with this one. */
export function bodyOf(plan, i) {
  return bodies(plan).find((b) => b.parts.includes(i))?.parts ?? [i];
}

// ── shorelines ────────────────────────────────────────────────────────────

function gridOver([x0, y0, x1, y1]) {
  const step = Math.max(STEP, Math.sqrt(((x1 - x0) * (y1 - y0)) / MOST));
  // on whole steps, so a shore stays put as its water grows
  const [left, top] = [Math.floor(x0 / step) - 2, Math.floor(y0 / step) - 2];
  const [wide, high] = [Math.ceil(x1 / step) + 3 - left, Math.ceil(y1 / step) + 3 - top];
  return { step, x: left * step, y: top * step, wide, high };
}

/** Calls `found(index, x, y)` for the grid's points in a box. */
function within(g, [x0, y0, x1, y1], found) {
  const [i0, i1] = [Math.max(0, Math.ceil((x0 - g.x) / g.step)), Math.min(g.wide - 1, Math.floor((x1 - g.x) / g.step))];
  const [j0, j1] = [Math.max(0, Math.ceil((y0 - g.y) / g.step)), Math.min(g.high - 1, Math.floor((y1 - g.y) / g.step))];
  for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) found(j * g.wide + i, g.x + i * g.step, g.y + j * g.step);
}

/** Brings each of the grid's distances down to how far it is from a line. */
function measure(g, far, points, closed, most) {
  for (let n = closed ? 0 : 1; n < points.length; n += 1) {
    const [a, b] = [points.at(n - 1), points[n]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = dx * dx + dy * dy;
    within(g, [Math.min(a[0], b[0]) - most, Math.min(a[1], b[1]) - most, Math.max(a[0], b[0]) + most, Math.max(a[1], b[1]) + most], (at, x, y) => {
      const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
      const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
      if (d < far[at]) far[at] = d;
    });
  }
}

/** Marks the grid's points inside outlines (a hole is an outline too). */
function flood(g, loops) {
  const on = new Uint8Array(g.wide * g.high);
  for (let j = 0; j < g.high; j += 1) {
    const y = g.y + j * g.step;
    const cross = [];
    for (const points of loops) {
      for (let n = 0; n < points.length; n += 1) {
        const [a, b] = [points.at(n - 1), points[n]];
        if ((a[1] > y) !== (b[1] > y)) cross.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
      }
    }
    cross.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      for (let i = Math.max(0, Math.ceil((cross[k] - g.x) / g.step)); i < g.wide && g.x + i * g.step < cross[k + 1]; i += 1) on[j * g.wide + i] = 1;
    }
  }
  return on;
}

/** The outlines where a grid's numbers pass `level`, the higher side always
 *  on the same hand: [[[x, y], …], …]. */
function trace(g, high, level) {
  const next = new Map();
  const spots = new Map();
  const { wide } = g;
  for (let j = 0; j + 1 < g.high; j += 1) {
    for (let i = 0; i + 1 < wide; i += 1) {
      const at = j * wide + i;
      const corners = [at, at + 1, at + wide + 1, at + wide];
      const over = corners.map((c) => high[c] > level);
      if (over[0] === over[1] && over[1] === over[2] && over[2] === over[3]) continue;
      const sides = [2 * at, 2 * (at + 1) + 1, 2 * (at + wide), 2 * at + 1];
      const [outs, ins] = [[], []];
      for (let k = 0; k < 4; k += 1) {
        const [p, q] = [corners[k], corners[(k + 1) % 4]];
        if (over[k] === over[(k + 1) % 4]) continue;
        (over[k] ? outs : ins).push([k, sides[k]]);
        if (!spots.has(sides[k])) {
          const t = (level - high[p]) / (high[q] - high[p]);
          const [px, py, qx, qy] = [p % wide, Math.floor(p / wide), q % wide, Math.floor(q / wide)];
          spots.set(sides[k], [g.x + (px + (qx - px) * t) * g.step, g.y + (py + (qy - py) * t) * g.step]);
        }
      }
      // two corners across from each other: joined through the middle, or not
      const joined = outs.length > 1 && corners.reduce((sum, c) => sum + high[c], 0) / 4 > level;
      for (const [k, out] of outs) {
        const gap = ([m]) => (joined ? (m - k + 4) % 4 : (k - m + 4) % 4);
        next.set(out, ins.reduce((best, e) => (gap(e) < gap(best) ? e : best))[1]);
      }
    }
  }
  const loops = [];
  for (const first of next.keys()) {
    const loop = [];
    for (let e = first; next.has(e);) { loop.push(spots.get(e)); const to = next.get(e); next.delete(e); e = to; }
    if (loop.length > 3 && area(loop) > 0.03) loops.push(loop);
  }
  return loops;
}

/** Points a grid's line passes, spaced alike and its small steps smoothed. */
function settle(loop) {
  const points = along(loop, STEP, true);
  return points.map((p, i) => {
    const [a, b] = [points.at(i - 1), points[(i + 1) % points.length]];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
}

/** Whether an outline runs all along the grid, as a built pool's or a flooded
 *  room's does: it is drawn true, never by hand. */
export function isSquare(points) {
  return points.length > 3 && points.every(([x, y], i) => { const [a, b] = points[(i + 1) % points.length]; return (Math.abs(x - a) < 1e-6) !== (Math.abs(y - b) < 1e-6); });
}

const boxOf = (list) => list.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

/** How far inside some waters each of a grid's points is, up to `most`; less than nothing outside. */
function depthIn(g, waters, most) {
  const deep = new Float32Array(g.wide * g.high).fill(-most);
  for (const w of waters) {
    const r = half(w);
    const far = new Float32Array(g.wide * g.high).fill(r + most);
    measure(g, far, w.points, w.what === 'pool', r + most);
    const on = w.what === 'pool' ? flood(g, [w.points]) : null;
    const [a, b] = [w.points[0], w.points.at(-1)];
    const l = dist(a, b) || 1;
    within(g, reach(w).map((v, i) => v + (i < 2 ? -most : most)), (at, x, y) => {
      let d = on ? Math.min(most, far[at]) * (on[at] ? 1 : -1) : r - far[at];
      if (w.straight) {                          // cut square at its ends
        const along1 = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l;
        d = Math.min(d, along1, l - along1);
      }
      if (d > deep[at]) deep[at] = d;
    });
  }
  return deep;
}

/** The outlines of a grid's water. A gap too small to stand on is no island. */
function shores(g, deep) {
  const loops = trace(g, deep, 0).map(settle);
  return loops.filter((l) => area(l) > 0.5 || !loops.some((o) => o !== l && inside(l[0], o)));
}

const joinedShore = remembered((waters) => {
  const g = gridOver(boxOf(waters.map(reach)));
  return shores(g, depthIn(g, waters, g.step * 2));
});

/** The shoreline round waters that run together: its outer edge, and one
 *  round each island. One pool alone is just as it was drawn. */
export function shoreOf(waters) {
  if (waters.length === 1 && waters[0].what === 'pool') return [waters[0].points];
  return joinedShore(waters.map(textOf).join('|'), waters);
}

// Streams side by side are open water once it is this many times as wide as the
// widest of them, and at least so many squares: two that meet never are.
const OPEN = 2.1;
const LEAST = 2.4;

const joinedLakes = remembered((waters) => {
  const pools = waters.filter((w) => w.what === 'pool');
  const streams = waters.filter((w) => w.what !== 'pool');
  const g = gridOver(boxOf(waters.map(reach)));
  const most = g.step * 2;
  const lake = depthIn(g, pools, most);
  // open water is wherever a disc this big fits
  const disc = Math.max(LEAST / 2, OPEN * Math.max(...streams.map(half)));
  const loops = joinedShore(waters.map(textOf).join('|'), waters);
  const far = new Float32Array(g.wide * g.high).fill(disc + most);
  for (const loop of loops) measure(g, far, loop, true, disc + most);
  const on = flood(g, loops);
  for (let i = 0; i < far.length; i += 1) if (!on[i]) far[i] = -far[i];
  const hearts = trace(g, far, disc);
  if (hearts.length) {
    const from = new Float32Array(g.wide * g.high).fill(disc + most);
    for (const heart of hearts) measure(g, from, heart, true, disc + most);
    for (let i = 0; i < far.length; i += 1) lake[i] = Math.max(lake[i], Math.min(far[i], far[i] > disc ? most : disc - from[i], most));
  }
  return shores(g, lake);
});

/** The outlines of what is a lake in waters that run together: their pools,
 *  and wherever their streams make open water. Streams that only meet or
 *  cross have none. */
export function lakeShore(waters) {
  if (waters.every((w) => w.what === 'pool')) return shoreOf(waters);
  return waters.length > 1 ? joinedLakes(waters.map(textOf).join('|'), waters) : [];
}

/** How far each point is from the nearest shore: `at(point)` in squares, less
 *  than nothing on dry land and never more than about `most`, and
 *  `lines(depth)`, the outlines of what is at least that far out. */
export function soundings(loops, most) {
  const g = gridOver(boxOf(loops.map(boxAround)));
  const far = new Float32Array(g.wide * g.high).fill(most + 2 * g.step);
  for (const loop of loops) measure(g, far, loop, true, most + 2 * g.step);
  const on = flood(g, loops);
  for (let i = 0; i < far.length; i += 1) if (!on[i]) far[i] = -far[i];
  return {
    at([x, y]) {
      const [u, v] = [(x - g.x) / g.step, (y - g.y) / g.step];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      if (i < 0 || j < 0 || i + 1 >= g.wide || j + 1 >= g.high) return -Infinity;
      const [n, a, b] = [j * g.wide + i, u - i, v - j];
      return (far[n] * (1 - a) + far[n + 1] * a) * (1 - b) + (far[n + g.wide] * (1 - a) + far[n + g.wide + 1] * a) * b;
    },
    lines: (depth) => trace(g, far, depth).map(settle),
  };
}

const deeper = remembered((loops, depths) => depths.map(soundings(loops, Math.max(...depths)).lines));

/** The shore of the water that shows on a plan's floors: `loops` cut back to
 *  them, so walls and columns standing in the water have a shore too. */
export function wetShore(plan, loops) {
  const box = boxOf(loops.map(boxAround));
  const g = gridOver(box);
  const on = flood(g, loops);
  // a whole outline at a time: asking after each point is far slower
  const near = plan.caves.filter((c) => { const b = boxAround(c.points); return b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1]; });
  const over = (what) => near.filter((c) => (c.what === 'rock') === what).map((c) => flood(g, [c.points]));
  const [floors, rocks] = [over(false), over(true)];
  const dug = { ...plan, caves: [] };
  let cut = false;
  for (let n = 0; n < on.length; n += 1) {
    if (!on[n]) continue;
    const dry = rocks.some((r) => r[n])
      || !(floors.some((f) => f[n]) || onFloor(dug, [g.x + (n % g.wide) * g.step, g.y + Math.floor(n / g.wide) * g.step]));
    if (dry) { on[n] = 0; cut = true; }
  }
  return cut ? trace(g, on, 0.5).map(settle) : loops;
}

/** The lines a water's depth runs along: for each of `depths` (squares from
 *  the nearest shore), the outlines of what is at least that far out. */
export function depthLines(loops, depths) {
  return deeper(`${depths}|${loops.join('|')}`, loops, depths);
}
