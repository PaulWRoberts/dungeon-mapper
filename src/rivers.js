// What in a body of water is a stream and what is a lake. Streams that join
// have one shore, but each still runs its own way inside it; only pools, and
// places where streams lie side by side into open water, are drawn as a lake.

import { along, dist, inside } from './plan.js';
import { inBox } from './boxes.js';
import { soften } from './planart.js';
import { lakeShore, reach } from './water.js';

const APART = 0.1;                               // squares between the points of a stream's line

const half = (w) => (w.width ?? 1) / 2;

/** How far along a stream its nearest point to `p` is from either end, up to
 *  `most` squares, or null for a point outside it. */
function hold({ line, box, w }, p, most) {
  if (!inBox(p, box)) return null;
  let [near, at] = [Infinity, 0];
  for (let i = 0; i < line.length; i += 1) { const d = dist(p, line[i]); if (d < near) [near, at] = [d, i]; }
  return near < half(w) ? Math.min(most, Math.min(at, line.length - 1 - at) * APART) : null;
}

/** A body of water's `lakes` (their outlines, none for streams alone), whether
 *  a point is `still` (in one of them), and its `streams`: [{w, line, own,
 *  ends}]. `own(p)` is whether that stream's lines show at a point, so where
 *  two meet, the one that runs on goes through and the one that ends stops at
 *  it; `ends` are those that lead to dry land, [{at, way}]. */
export function parted(waters) {
  const lakes = lakeShore(waters);
  const still = (p) => lakes.reduce((on, l) => on !== inside(p, l), false);
  const all = waters.filter((w) => w.what !== 'pool').map((w) => ({ w, box: reach(w), line: along(soften(w.points), APART) }));
  const most = Math.max(0, ...all.map((s) => half(s.w) * 2));
  const streams = all.map((s, i) => {
    const own = (p) => {
      if (still(p)) return false;
      const mine = hold(s, p, most) ?? 0;
      return all.every((o, j) => {
        const theirs = j === i ? null : hold(o, p, most);
        return theirs === null || mine > theirs || (mine === theirs && (half(s.w) - half(o.w) || j - i) > 0);
      });
    };
    const { line } = s;
    const [back, inland] = [3, Math.round((half(s.w) * 2) / APART)].map((n) => Math.min(n, line.length - 1));
    const ends = [line, [...line].reverse()].map((l) => [l[0], l[back], l[inland]])
      // at a lake's own shore, a stream that helps make it has no end
      .filter(([at, , before]) => !still(at) && !still(before) && !all.some((o) => o !== s && hold(o, at, most) !== null))
      .map(([at, from]) => { const l = dist(at, from) || 1; return { at, way: [(at[0] - from[0]) / l, (at[1] - from[1]) / l] }; });
    return { ...s, own, ends };
  });
  return { lakes, still, streams };
}

/** The line `off` squares to the left of a stream's middle, in the runs where
 *  it is the stream's `own`: [[[x, y], …], …]. */
export function runsBeside({ line, own }, off) {
  const runs = [];
  let run = null;
  line.forEach((p, i) => {
    const [a, b] = [line[Math.max(0, i - 2)], line[Math.min(line.length - 1, i + 2)]];
    const l = dist(a, b) || 1;
    const q = [p[0] - ((b[1] - a[1]) / l) * off, p[1] + ((b[0] - a[0]) / l) * off];
    if (!own(q)) { run = null; return; }
    if (!run) runs.push(run = []);
    run.push(q);
  });
  return runs.filter((r) => r.length > 2);
}
