// Water as full-colour printed maps ink it (a style's `walls: 'carved'`):
// long brush strokes that swell and taper, close along the shore and broken
// into nested arcs further out, crescents bowed down a stream, and a few wide
// sweeps on open water. Each stroke comes from its own place on the paper, so
// nothing already drawn moves as the map grows.

import { UNIT } from './geometry.js';
import { recall } from './memory.js';
import { boxAround, along, dist, inside } from './plan.js';
import { noise, scatter, soften } from './planart.js';
import { bodies, shoreOf, soundings, wetShore } from './water.js';

const U = UNIT;
const n1 = (v) => Math.round(v * 10) / 10;
const at = ([x, y]) => `${n1(x * U)} ${n1(y * U)}`;
const STEP = 0.11;                               // squares between a stroke's points
const NEAR = 0.06;                               // strokes keep about this far from one another

/** The unit vector along a line at its point `i`. */
function heading(line, i) {
  const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
  const l = dist(a, b) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

/** One stroke of a brush, `wide` squares across at its fullest, as an outline to fill. */
function brush(line, wide, lean = 0.5) {
  if (line.length < 3) return '';
  const last = line.length - 1;
  const [left, right] = [[], []];
  line.forEach((p, i) => {
    const t = (i / last) ** (Math.log(0.5) / Math.log(lean));   // fullest at `lean` of the way
    const half = (wide / 2) * (0.18 + 0.82 * Math.sin(Math.PI * t));
    const [ux, uy] = heading(line, i);
    left.push([p[0] - uy * half, p[1] + ux * half]);
    right.push([p[0] + uy * half, p[1] - ux * half]);
  });
  return `M${[...left, ...right.reverse()].map(at).join('L')}Z`;
}

/** The line moved `by` squares to its left. */
const beside = (line, by) => line.map((p, i) => { const [ux, uy] = heading(line, i); return [p[0] - uy * by, p[1] + ux * by]; });

/** What the strokes are gathered in: `ink`, and the `light` that catches beside them. */
class Strokes {
  ink = '';
  light = '';
  #taken = new Set();

  /** Whether no stroke has passed close by a point yet. */
  free([x, y]) {
    const [i, j] = [Math.floor(x / NEAR), Math.floor(y / NEAR)];
    for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) if (this.#taken.has((i + a) * 4096 + j + b)) return false;
    return true;
  }

  /** A stroke, now and then breaking off into a dot or two past its end. */
  add(line, wide, next, { light = 0, tail = null } = {}) {
    const lean = 0.35 + next() * 0.3;
    for (const [x, y] of line) this.#taken.add(Math.floor(x / NEAR) * 4096 + Math.floor(y / NEAR));
    this.ink += brush(line, wide, lean);
    if (light) this.light += brush(beside(line, light), wide * 2.2, lean);
    if (tail) this.ink += brush(tail, wide * 0.75);
  }
}

/** Strokes along a closed line. `run` and `rest` are how long the strokes and
 *  the gaps between them are; with `bends`, only where the line turns enough. */
function follow(strokes, curve, { off = 0, run, rest, wide, salt, wet, light = 0, bends = 0 }) {
  const n = curve.length;
  if (n * STEP < 2) return;                      // too small a ring to be more than a blot
  const next = scatter(Math.round(curve[0][0] * 4), Math.round(curve[0][1] * 4), salt);
  const spot = (k) => {
    const [a, p, b] = [curve[(k + n - 2) % n], curve[k % n], curve[(k + 2) % n]];
    const l = dist(a, b) || 1;
    const o = off + (noise(p[0] * 1.7, p[1] * 1.7, salt) - 0.5) * 0.1;
    return [p[0] - ((b[1] - a[1]) / l) * o, p[1] + ((b[0] - a[0]) / l) * o];
  };
  const turn = (k, long) => {
    const [a, b, c] = [curve[k % n], curve[(k + (long >> 1)) % n], curve[(k + long) % n]];
    return Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
  };
  for (let k = Math.floor((next() * rest) / STEP); k < n;) {
    const long = Math.max(4, Math.round((run * (0.45 + next() * 1.1)) / STEP));
    const [luck, broken] = [next(), next()];
    if (bends && turn(k, long) < bends * (0.5 + luck)) { k += 3; continue; }
    const line = [];
    for (let i = 0; i <= long && k + i < n + 1; i += 1) { const p = spot(k + i); if (!wet(p) || !strokes.free(p) || turn(k + i, 4) > 0.8) break; line.push(p); }
    const end = k + line.length + 1;
    const tail = broken < 0.45 && end + 2 < n ? [spot(end), spot(end + 1), spot(end + 2)] : null;
    if (line.length > 4) strokes.add(line, wide * (0.8 + luck * 0.45), next, { light, tail: tail?.every((p) => wet(p) && strokes.free(p)) && line.length > 3 ? tail : null });
    k += line.length + (tail ? 3 : 0) + Math.max(2, Math.round((rest * (0.4 + next() * 1.2)) / STEP));
  }
}

/** Crescents across a stream, bowed the way it was drawn. */
function flowing(strokes, w, mine) {
  const curve = along(soften(w.points), 0.1);
  const half = (w.width ?? 1) / 2;
  const next = scatter(Math.round(curve[0][0] * 4), Math.round(curve[0][1] * 4), 60);
  const gap = 0.5 + half * 0.16;
  for (let k = 4 + Math.floor(next() * 4); k < curve.length - 4;) {
    const [side, size, more, light] = [next() - 0.5, next(), next(), next()];
    const [ux, uy] = heading(curve, k);
    const reach = half * (0.3 + size * (half < 0.7 ? 0.2 : 0.28));   // half the crescent's span
    const over = side * 2 * Math.max(0, half * (half < 0.7 ? 0.55 : 0.7) - reach);
    const crescent = (back, span) => {
      const steps = Math.max(5, Math.round((span * 2.4) / STEP));
      return Array.from({ length: steps + 1 }, (_, i) => {
        const a = ((i / steps) * 2 - 1) * 1.15;
        const [fore, across] = [(Math.cos(a) - 0.7) * span * 0.95 - back, over + Math.sin(a) * span * 1.05];
        return [curve[k][0] + ux * fore - uy * across, curve[k][1] + uy * fore + ux * across];
      });
    };
    const first = crescent(0, reach);
    const fits = (p) => mine(p) && strokes.free(p);
    if (first.every(fits)) {
      const second = crescent(0.15, reach * 0.62);
      const paired = more < 0.5 && second.every(fits);
      strokes.add(first, 0.05, next, { light: light < 0.75 ? 0.075 : 0 });
      if (paired) strokes.add(second, 0.038, next);
    }
    k += Math.max(2, Math.round((gap * (0.6 + next() * 0.9)) / 0.1));
  }
}

// arcs on open water, the wide ones where the shore is far off: how far from it
// they start (and end), the squares between them, and the least and most of their radius
const SWEEPS = [{ depth: 1.15, apart: 1.45, least: 0.9, most: 2.1, salt: 61 }, { depth: 0.42, deepest: 1.25, apart: 1.05, least: 0.42, most: 0.7, salt: 63 }];

/** Arcs in twos and threes, away from the shore. */
function sweeping(strokes, [x0, y0, x1, y1], { apart, least, most, salt }, clear) {
  for (let i = Math.floor(x0 / apart); i <= x1 / apart; i += 1) {
    for (let j = Math.floor(y0 / apart); j <= y1 / apart; j += 1) {
      const next = scatter(i, j, salt);
      const [ax, ay, luck, size, more, sway] = [next(), next(), next(), next(), next(), next()];
      const middle = [(i + 0.3 + ax * 0.4) * apart, (j + 0.3 + ay * 0.4) * apart];
      if (luck > 0.85 || !clear(middle)) continue;
      // near ones face alike, as if one swell moved them
      const way = noise(middle[0] * 0.13, middle[1] * 0.13, 62) * 2 * Math.PI + (sway - 0.5) * 0.9;
      const r = least + size * (most - least);
      const heart = [middle[0] - Math.cos(way) * r, middle[1] - Math.sin(way) * r];
      const count = more < 0.2 ? 1 : more < 0.75 ? 2 : 3;
      const arcs = [];
      for (let k = 0; k < count; k += 1) {
        const [q, slip] = [r - k * 0.15, (next() - 0.5) * 0.5];
        const sweep = (0.72 - k * 0.15) * (0.8 + next() * 0.4);
        const steps = Math.max(5, Math.round((q * sweep * 2) / STEP));
        const line = Array.from({ length: steps + 1 }, (_, s) => { const a = way + slip + ((s / steps) * 2 - 1) * sweep; return [heart[0] + Math.cos(a) * q, heart[1] + Math.sin(a) * q]; });
        if (line.every((p) => clear(p) && strokes.free(p))) arcs.push([line, k]);
      }
      for (const [line, k] of arcs) strokes.add(line, k ? 0.038 : 0.05, next, { light: k ? 0 : 0.075 });
    }
  }
}

/** One body's strokes. */
function strokesOf(plan, waters, within) {
  const strokes = new Strokes();
  let loops = shoreOf(waters);
  if (within) loops = wetShore(plan, loops);
  if (!loops.length) return strokes;
  const depth = soundings(loops, 1.4);
  const wet = (p) => depth.at(p) > 0.05;
  const ring = (far, how) => {
    for (const line of depth.lines(far)) follow(strokes, along(soften(line, true), STEP, true), { wet, ...how });
  };
  ring(0.14, { run: 1.6, rest: 0.2, wide: 0.056, salt: 50 });
  const pools = waters.filter((w) => w.what === 'pool');
  // a narrow stream has room for one line by each bank
  const narrow = waters.filter((w) => w.what !== 'pool' && (w.width ?? 1) < 1.4).map((w) => [along(w.points, 0.2), (w.width ?? 1) / 2]);
  const roomy = (p) => wet(p) && (pools.some((w) => inside(p, w.points)) || !narrow.some(([line, half]) => line.some((q) => dist(p, q) < half)));
  ring(0.29, { run: 0.95, rest: 0.6, wide: 0.046, salt: 51, light: -0.07, wet: roomy });
  if (pools.length || waters.length === 1) {
    // arcs nested where the shore bends; a stream's own crescents take this room
    const still = (p) => wet(p) && (!waters.some((w) => w.what !== 'pool') || pools.some((w) => inside(p, w.points)));
    const calm = { wet: still, run: 1.15 };
    ring(0.5, { ...calm, rest: 0.9, wide: 0.05, salt: 52, light: 0.075, bends: 0.14 });
    ring(0.68, { ...calm, rest: 1.1, wide: 0.042, salt: 53, bends: 0.2 });
    ring(0.95, { ...calm, run: 1.2, rest: 1.5, wide: 0.046, salt: 54, light: 0.075, bends: 0.14 });
  }
  waters.forEach((w, i) => {
    if (w.what === 'pool') return;
    const others = waters.filter((o, j) => o !== w && (o.what === 'pool' || j < i)).map((o) => (o.what === 'pool' ? (p) => inside(p, o.points)
      : ((line) => (p) => line.some((q) => dist(p, q) < (o.width ?? 1) / 2))(along(o.points, 0.2))));
    flowing(strokes, w, (p) => wet(p) && !others.some((o) => o(p)));
  });
  if (pools.length) {
    const box = boxAround(pools.flatMap((w) => w.points));
    for (const how of SWEEPS) {
      // the depth is the quicker question
      sweeping(strokes, box, how, (p) => { const d = depth.at(p); return d > how.depth && d < (how.deepest ?? Infinity) && (pools.length === waters.length || pools.some((w) => inside(p, w.points))); });
    }
  }
  return strokes;
}

/** Water's strokes, for each body: {ink, light}, SVG paths to fill. */
export function currents(plan, { keep } = recall(null, plan)) {
  return bodies(plan).map(({ parts, inside: within }) => {
    const waters = parts.map((i) => plan.water[i]);
    const wide = Math.max(...waters.map((w) => (w.what === 'pool' ? 0 : (w.width ?? 1) / 2)));
    const [x0, y0, x1, y1] = boxAround(waters.flatMap((w) => w.points));
    return keep('currents', JSON.stringify([waters, within]), [x0 - wide, y0 - wide, x1 + wide, y1 + wide], () => strokesOf(plan, waters, within));
  });
}
