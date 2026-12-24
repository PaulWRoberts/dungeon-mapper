// Water as a mapmaker inks it over parchment (a style's `rockEdge: 'hatch'`):
// a heavy shore drawn by hand, one fine line wandering beside it, broken here
// and there, and now and then a short stroke further out. The middle is left calm.

import { UNIT } from './geometry.js';
import { along, dist, inside } from './plan.js';
import { loop, noise, scatter, soften, wobble } from './planart.js';
import { bodies, depthLines, isSquare, shoreOf } from './water.js';

const U = UNIT;
const n1 = (v) => Math.round(v * 10) / 10;
const STEP = 0.2;                                // squares between a line's points

// how far from the shore each line runs, how far it strays, and about how
// long its strokes and the gaps between them are, all in squares
const LINES = [
  { off: 0.27, stray: 0.1, run: 3.2, rest: 0.3, salt: 70 },
  { off: 0.62, stray: 0.12, run: 1.3, rest: 3.6, salt: 71 },
];

/** A line in strokes, each curved through its points, where `keep` has it. */
function strokes(curve, { stray, run, rest, salt }, { closed = true, keep = () => true } = {}) {
  const n = curve.length;
  if (n * STEP < 1) return '';
  const next = scatter(Math.round(curve[0][0] * 10), Math.round(curve[0][1] * 10), salt);
  const spot = (i) => {
    const [x, y] = curve[i % n];
    return [x + (noise(x * 2.3, y * 2.3, salt) - 0.5) * 2 * stray, y + (noise(x * 2.3, y * 2.3, salt + 5) - 0.5) * 2 * stray];
  };
  const steps = (length) => Math.max(1, Math.round((length * (0.5 + next())) / STEP));
  const last = closed ? n : n - 1;
  let d = '';
  for (let i = 0; i < last;) {
    if (!keep(curve[i % n])) { i += 1; continue; }
    const most = Math.min(last, i + steps(run) + 1);
    let end = i + 1;
    while (end < most && keep(curve[(end + 1) % n])) end += 1;
    const points = [];
    for (let k = i; k <= end; k += 1) points.push(spot(k).map((v) => n1(v * U)));
    if (points.length > 2) {
      d += `M${points[0].join(' ')}`;
      for (let k = 1; k < points.length - 1; k += 1) {
        const [p, q] = [points[k], points[k + 1]];
        d += `Q${p.join(' ')} ${k === points.length - 2 ? q.join(' ') : `${n1((p[0] + q[0]) / 2)} ${n1((p[1] + q[1]) / 2)}`}`;
      }
    }
    i = end + steps(rest);
  }
  return d;
}

/** Each body of water's {shore, lines}, SVG paths. A channel cut straight has
 *  no `shore`: its banks are ruled. */
export function shallows(plan) {
  return bodies(plan).map(({ parts }) => {
    const waters = parts.map((i) => plan.water[i]);
    const [w] = waters;
    if (waters.length === 1 && w.straight) {
      const [a, b] = [w.points[0], w.points.at(-1)];
      const l = dist(a, b) || 1;
      const half = (w.width ?? 1) / 2;
      const beside = (off) => along([a, b].map(([x, y]) => [x - ((b[1] - a[1]) / l) * off, y + ((b[0] - a[0]) / l) * off]), STEP);
      return { shore: null, lines: LINES.flatMap((how) => (how.off < half - 0.08 ? [1, -1].map((side) => strokes(beside(side * (half - how.off)), how, { closed: false })) : [])).join('') };
    }
    const shores = shoreOf(waters).map((points) => (isSquare(points) ? points
      : along(soften(points, true), STEP, true).map((p) => wobble(wobble(p, 0.09, 1.3), 0.03, 4.3))));
    const depths = depthLines(shores, LINES.map((how) => how.off));
    // a stream runs on past its ends: no line turns back across one
    const ends = waters.flatMap((o) => (o.what === 'pool' ? [] : [o.points[0], o.points.at(-1)].map((p) => [p, (o.width ?? 1) / 2 + 0.1])))
      .filter(([p]) => !waters.some((o) => o.what === 'pool' && inside(p, o.points)));
    const keep = (p) => !ends.some(([q, far]) => dist(p, q) < far);
    return {
      shore: shores.map((points) => loop(points, isSquare(points))).join(''),
      lines: LINES.map((how, i) => depths[i].map((line) => strokes(along(line, STEP, true), how, { keep })).join('')).join(''),
    };
  });
}
