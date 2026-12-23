// What the last drawing of a map worked out, kept so that the next one works
// out only what lies near a change. The hand-drawn marks (hatching, dots,
// brick, pebbles) each come from their own place on the paper and the few
// squares round it, so everywhere else the last answer still stands.
//
// A `memory` is a plain object the caller keeps for one map and hands to
// drawLayers each time. The picture is the same with one or without.

import { BOX, boxAround, doorEdges, isDoor, sides, xy } from './plan.js';
import { floorBeside } from './slants.js';

/** Squares past a change that its marks can reach: the dots and stones look
 *  two squares away, for walls that take their side from one square more. */
const REACH = 4;
const [X0, Y0, X1, Y1] = BOX;
const [WIDE, HIGH] = [X1 - X0, Y1 - Y0];

const grown = ([x0, y0, x1, y1], by) => [x0 - by, y0 - by, x1 + by, y1 + by];

/** Everything the marks are drawn from, as it is now: a plan may be changed
 *  in place afterwards. Each list maps what a thing is to the box it covers. */
function snapshot(plan) {
  const list = (things, box, more = () => null) => new Map(things.map((t) => [JSON.stringify([t, more(t)]), box(t)]));
  return {
    floor: new Set(plan.floor),
    walls: new Map([...plan.walls].map(([edge, wall]) => [edge, isDoor(wall) ? JSON.stringify(wall) : 1])),
    parts: new Map([...plan.parts].map(([cell, points]) => [cell, JSON.stringify(points)])),
    lists: [
      list(plan.caves, (c) => boxAround(c.points)),
      list(plan.water, (w) => grown(boxAround(w.points), (w.width ?? 1) / 2)),
      // a long slanted wall is drawn by what lies beside its middle
      list(plan.slants, (s) => boxAround([s.a, s.b]), (s) => floorBeside(plan, s)),
      list(plan.stamps, (s) => grown([s.x, s.y, s.x, s.y], Math.max(s.width ?? 1, s.length ?? 1))),
    ],
  };
}

/** The squares near anything that differs between two snapshots, as a grid
 *  of the whole paper; null when all of them are. */
function changed(was, now) {
  const grid = new Uint8Array(WIDE * HIGH);
  const mark = ([x0, y0, x1, y1]) => {
    const [from, to] = [Math.max(0, Math.floor(x0) - REACH - X0), Math.min(WIDE, Math.floor(x1) + REACH + 1 - X0)];
    for (let y = Math.max(0, Math.floor(y0) - REACH - Y0); y < Math.min(HIGH, Math.floor(y1) + REACH + 1 - Y0); y += 1) {
      if (from < to) grid.fill(1, y * WIDE + from, y * WIDE + to);
    }
  };
  const cell = (at) => { const [x, y] = xy(at); mark([x, y, x, y]); };
  const wall = (edge, kept) => { for (const e of kept === 1 ? [edge] : doorEdges(edge, JSON.parse(kept))) sides(e).forEach(cell); };
  for (const [a, b] of [[was, now], [now, was]]) {
    for (const at of a.floor) if (!b.floor.has(at)) cell(at);
    for (const [edge, kept] of a.walls) if (b.walls.get(edge) !== kept) wall(edge, kept);
    for (const [at, points] of a.parts) if (b.parts.get(at) !== points) cell(at);
    a.lists.forEach((list, i) => { for (const [text, box] of list) if (!b.lists[i].has(text)) mark(box); });
  }
  // where two caves overlap, the first has the floor: another order is another map
  const order = (a, b) => [...a.keys()].filter((text) => b.has(text)).join();
  return was.lists.some((list, i) => order(list, now.lists[i]) !== order(now.lists[i], list)) ? null : grid;
}

/**
 * Begin a drawing of `plan`. `keep(kind, id, box, make)` answers `make()`,
 * or what it answered last time if nothing has changed near `box`
 * ([x0, y0, x1, y1], in squares). `done()` puts this drawing in `memory`.
 * With no memory, everything is made.
 */
export function recall(memory, plan) {
  if (!memory) return { keep: (kind, id, box, make) => make(), done() {} };
  const now = snapshot(plan);
  const grid = memory.was ? changed(memory.was, now) : null;
  const old = grid ? memory.made : {};
  const made = {};
  const still = ([x0, y0, x1, y1]) => {
    const [a, b, c, d] = [Math.floor(x0) - X0, Math.floor(y0) - Y0, Math.floor(x1) - X0, Math.floor(y1) - Y0];
    if (a < 0 || b < 0 || c >= WIDE || d >= HIGH) return false;
    for (let y = b; y <= d; y += 1) for (let x = a; x <= c; x += 1) if (grid[y * WIDE + x]) return false;
    return true;
  };
  return {
    keep(kind, id, box, make) {
      const last = old[kind];
      const answer = last?.has(id) && still(box) ? last.get(id) : make();
      (made[kind] ??= new Map()).set(id, answer);
      return answer;
    },
    // only what this drawing used is kept, so it never grows past one map
    done() { memory.was = now; memory.made = made; },
  };
}
