// Walls that run between any two corners of the grid, and the squares they
// leave only partly floor.
//
//   plan.slants  [{a, b, gaps, doors, open, was}]: one straight piece each,
//                from corner `a` to corner `b`. `gaps` are the places along
//                it (0 to 1) with an opening a square wide, `doors` the doors
//                standing in it ({name, at, …}); an `open` one is no wall,
//                only the edge of the floor. `was`: the squares that were
//                floor before it cut a corner off, for putting them back
//   plan.parts   Map of square → the outline of the part of it that is
//                floor. The square is in `floor` too; the rest of it is rock
//
// What a new wall shuts in, or cuts off, is found by flooding points spread
// over the squares, N by N to each. (plan.js and this module use each other,
// but only once both have loaded.)

import { dig, dist, edges, fill, inside, key, onFloor, parseEdge, sides, xy } from './plan.js';

const N = 8;
/** The most squares a cut corner remembers. */
const MOST_KEPT = 200;

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const crosses = (p, q, s) => cross(p, q, s.a) * cross(p, q, s.b) < 0 && cross(s.a, s.b, p) * cross(s.a, s.b, q) < 0;
const divisor = (a, b) => (b ? divisor(b, a % b) : Math.abs(a));

/** The point `t` of the way along a piece (0 to 1), and `by` squares off it. */
export function onPiece(s, t, by = 0) {
  const l = dist(s.a, s.b);
  const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
  return [s.a[0] + dx * t - (dy / l) * by, s.a[1] + dy * t + (dx / l) * by];
}

/** The same piece, whichever end it starts from. */
export const samePiece = (o, s) => (dist(o.a, s.a) < 1e-6 && dist(o.b, s.b) < 1e-6) || (dist(o.a, s.b) < 1e-6 && dist(o.b, s.a) < 1e-6);

/** The straight line between two corners, in pieces that end wherever it meets another. */
export function pieces(a, b) {
  const n = divisor(b[0] - a[0], b[1] - a[1]) || 1;
  const at = (i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
  return Array.from({ length: n }, (_, i) => ({ a: at(i), b: at(i + 1), gaps: [], doors: [], open: false, was: null }));
}

/** The squares a piece runs through. */
export function through(s) {
  // it leaves a square only where it crosses a line of the grid
  const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
  const stops = [0, 1];
  for (const [from, by] of [[s.a[0], dx], [s.a[1], dy]]) for (let i = 1; i < Math.abs(by); i += 1) stops.push(Math.abs((Math.round(from) + Math.sign(by) * i - from) / by));
  stops.sort((p, q) => p - q);
  return stops.slice(1).flatMap((t, i) => (t - stops[i] > 1e-6 ? [onPiece(s, (t + stops[i]) / 2).map(Math.floor)] : []));
}

/** Whether there is floor on each side of a piece: [one, the other]. */
export const floorBeside = (plan, s) => [1, -1].map((d) => onFloor(plan, onPiece(s, 0.5, d * 0.06)));

/** What stretch [from, to] of a square's side `i` (above, below, left, right) has floor against it. */
function floorAlong(plan, cell, i) {
  if (!plan.floor.has(cell)) return null;
  const part = plan.parts.get(cell);
  if (!part) return [0, 1];
  const [x, y] = xy(cell);
  const on = part.filter((p) => Math.abs([p[1] - y, p[1] - y - 1, p[0] - x, p[0] - x - 1][i]) < 1e-6).map((p) => (i < 2 ? p[0] - x : p[1] - y));
  const [lo, hi] = [Math.min(...on), Math.max(...on)];
  return on.length > 1 && hi - lo > 1e-6 ? [lo, hi] : null;
}

/** The stretches of an edge with floor on one side only. */
export function shore(plan, edge) {
  const level = parseEdge(edge)[0] === 'h';
  const [first, second] = sides(edge);
  const one = floorAlong(plan, first, level ? 1 : 3);
  const two = floorAlong(plan, second, level ? 0 : 2);
  if (!one || !two) return one || two ? [one ?? two] : [];
  // a sliver too thin to have been found by the flood isn't worth a wall
  return [0, 1].map((i) => [Math.min(one[i], two[i]), Math.max(one[i], two[i])]).filter(([a, b]) => b - a > 0.2);
}

/** Every edge of a square that is only partly floor. */
export function partEdges(plan) {
  return new Set([...plan.parts.keys()].flatMap((c) => edges(...xy(c)).map(([edge]) => edge)));
}

// ── flooding ──────────────────────────────────────────────────────────────

// where point (i, j) is: a little off centre, so none lies on a wall
const spot = (i, j) => [(i + 0.5) / N + 0.013, (j + 0.5) / N - 0.021];
const spotsIn = ([x, y]) => Array.from({ length: N * N }, (_, n) => [x * N + (n % N), y * N + Math.floor(n / N)]);

/** Flood the points of a box of squares ([x0, y0, x1, y1]) from `start`,
 *  stopping at walls. With `on(square)` it keeps to floor: true for a whole
 *  square, an outline for a part of one, else none. A square with no slanted
 *  wall or outline in it is all reached at once, so big maps stay quick. */
function flood(plan, [x0, y0, x1, y1], start, on = () => true) {
  const [cols, rows] = [x1 - x0, y1 - y0];
  const cellOf = (x, y) => (x >= x0 && y >= y0 && x < x1 && y < y1 ? (y - y0) * cols + x - x0 : -1);
  const lines = new Map();
  for (const s of plan.slants) for (const c of through(s)) { const n = cellOf(...c); if (n >= 0) lines.set(n, [...(lines.get(n) ?? []), s]); }
  // the walls above and to the left of each square
  const walled = new Uint8Array(cols * rows);
  for (const edge of plan.walls.keys()) { const [way, x, y] = parseEdge(edge); const n = cellOf(x, y); if (n >= 0) walled[n] |= way === 'h' ? 1 : 2; }
  const whole = new Uint8Array(cols * rows);             // squares all reached
  const some = new Map();                                // the rest: square → which of its points
  const floors = new Map();
  const floor = (n) => { if (!floors.has(n)) floors.set(n, on(n)); return floors.get(n); };
  const split = (n) => lines.has(n) || Array.isArray(floor(n));
  const at = (n, k) => spot((x0 + (n % cols)) * N + (k % N), (y0 + Math.floor(n / cols)) * N + Math.floor(k / N));
  const queue = [];
  let size = 0;
  // reach a square, at one of its points when it is split
  const reach = (n, k) => {
    const kind = floor(n);
    if (!kind) return;
    if (!split(n)) {
      if (whole[n]) return;
      whole[n] = 1;
      size += N * N;
      queue.push([n, -1]);
      return;
    }
    if (!some.has(n)) some.set(n, new Uint8Array(N * N));
    if (some.get(n)[k] || (kind !== true && !inside(at(n, k), kind))) return;
    some.get(n)[k] = 1;
    size += 1;
    queue.push([n, k]);
  };
  const barred = (n, to, k, next) => {
    if (!lines.has(n) && !lines.has(to)) return false;
    const [p, q] = [at(n, k), at(to, next)];
    return [n, to].some((c) => lines.get(c)?.some((s) => crosses(p, q, s)));
  };
  const [sx, sy] = start.map((v) => Math.floor(v / N));
  reach(cellOf(sx, sy), (start[1] - sy * N) * N + start[0] - sx * N);
  while (queue.length) {
    const [n, k] = queue.pop();
    const [x, y] = [n % cols, Math.floor(n / cols)];
    const over = [[0, y > 0 && !(walled[n] & 1), n - cols], [1, y < rows - 1 && !(walled[n + cols] & 1), n + cols],
      [2, x > 0 && !(walled[n] & 2), n - 1], [3, x < cols - 1 && !(walled[n + 1] & 2), n + 1]];
    // the point facing point `i` of a side, on this square and the next
    const facing = (way, i) => [[i, (N - 1) * N + i], [(N - 1) * N + i, i], [i * N, i * N + N - 1], [i * N + N - 1, i * N]][way];
    if (k < 0) {
      for (const [way, open, to] of over) {
        if (!open || whole[to]) continue;
        if (!split(to)) { reach(to, 0); continue; }
        for (let i = 0; i < N; i += 1) { const [here, there] = facing(way, i); if (!barred(n, to, here, there)) reach(to, there); }
      }
      continue;
    }
    const [i, j] = [k % N, Math.floor(k / N)];
    for (const [way, open, to] of over) {
      const edge = [j === 0, j === N - 1, i === 0, i === N - 1][way];
      if (edge) {
        if (!open) continue;
        const [, there] = facing(way, way < 2 ? i : j);
        if (!barred(n, to, k, there)) reach(to, there);
      } else {
        const there = k + [-N, N, -1, 1][way];
        if (!barred(n, n, k, there)) reach(n, there);
      }
    }
  }
  return {
    size,
    /** Whether it reached the whole of a square with nothing in it. */
    all: (x, y) => whole[cellOf(x, y)] === 1,
    has: (i, j) => {
      const [x, y] = [Math.floor(i / N), Math.floor(j / N)];
      const n = cellOf(x, y);
      return n >= 0 && (whole[n] === 1 || some.get(n)?.[(j - y * N) * N + i - x * N] === 1);
    },
    /** The squares it reached: square → its points. */
    cells() {
      const out = new Map();
      const name = (n) => key(x0 + (n % cols), y0 + Math.floor(n / cols));
      whole.forEach((reached, n) => { if (reached) out.set(name(n), Array.from({ length: N * N }, (_, k) => at(n, k))); });
      for (const [n, points] of some) if (points.includes(1)) out.set(name(n), [...points.keys()].filter((k) => points[k]).map((k) => at(n, k)));
      return out;
    },
  };
}

/** The open paper round every wall: {box (of squares), all(x, y), has(i, j)}. */
function openPaper(plan) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const see = (x, y) => { x0 = Math.min(x0, x - 1); y0 = Math.min(y0, y - 1); x1 = Math.max(x1, x + 2); y1 = Math.max(y1, y + 2); };
  for (const edge of plan.walls.keys()) see(...parseEdge(edge).slice(1));
  for (const s of plan.slants) { see(...s.a); see(...s.b); }
  if (x0 === Infinity) return { box: [0, 0, 0, 0], all: () => true, has: () => true };
  const { all, has } = flood(plan, [x0, y0, x1, y1], [x0 * N, y0 * N]);
  return { box: [x0, y0, x1, y1], all, has: (i, j) => i < x0 * N || j < y0 * N || i >= x1 * N || j >= y1 * N || has(i, j) };
}

// ── part squares ──────────────────────────────────────────────────────────

/** An outline cut along the line a piece lies on, keeping the side `p` is on. */
function clip(poly, s, p) {
  const side = Math.sign(cross(s.a, s.b, p));
  const off = (q) => cross(s.a, s.b, q) * side;
  const out = [];
  poly.forEach((q, i) => {
    const r = poly[(i + 1) % poly.length];
    const [a, b] = [off(q), off(r)];
    if (a >= -1e-9) out.push(q);
    if ((a > 1e-9 && b < -1e-9) || (a < -1e-9 && b > 1e-9)) out.push([q[0] + ((r[0] - q[0]) * a) / (a - b), q[1] + ((r[1] - q[1]) * a) / (a - b)]);
  });
  return out;
}

/** A square's outline, cut back to the side of its walls where `points` lie. */
function trim(plan, cell, points) {
  const [x, y] = xy(cell);
  let poly = plan.parts.get(cell) ?? [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
  const mid = [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
  for (const s of plan.slants) {
    if (!through(s).some((c) => key(...c) === cell)) continue;
    const next = clip(poly, s, mid);
    if (next.length > 2) poly = next;
  }
  return poly;
}

// ── putting them up and taking them down ──────────────────────────────────

/** Walls along `list` (edges) and `lines` (pieces). A ring of them on open paper is a room. */
export function buildSlants(plan, list, lines) {
  const before = openPaper(plan);
  for (const edge of list) if (!plan.walls.has(edge)) plan.walls.set(edge, 1);
  for (const s of lines) if (!plan.slants.some((o) => samePiece(o, s))) plan.slants.push(s);
  const now = openPaper(plan);
  const [x0, y0, x1, y1] = now.box;
  for (let x = x0; x < x1; x += 1) for (let y = y0; y < y1; y += 1) {
    if (now.all(x, y)) continue;
    const cell = key(x, y);
    const part = plan.parts.has(cell);
    if (plan.floor.has(cell) && !part) continue;
    const shut = spotsIn([x, y]).filter(([i, j]) => !now.has(i, j));
    const fresh = shut.filter(([i, j]) => before.has(i, j));
    if (!fresh.length) continue;
    if (part) { if (shut.length === N * N) plan.parts.delete(cell); continue; }
    plan.floor.add(cell);
    if (fresh.length < N * N) plan.parts.set(cell, trim(plan, cell, fresh.map((p) => spot(...p))));
  }
}

/** The corner that new pieces, already in the plan, shut off from the rest
 *  of a room: its squares, each with the points of it, or null. */
export function cornerOf(plan, lines) {
  const s = lines[lines.length >> 1];
  if (!s || !floorBeside(plan, s).every(Boolean) || !plan.floor.size) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of plan.floor) { const [x, y] = xy(c); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
  // each square's floor: none of it, all of it, or an outline
  const on = (n) => { const c = key(x0 + (n % (x1 - x0)), y0 + Math.floor(n / (x1 - x0))); return plan.floor.has(c) && (plan.parts.get(c) ?? true); };
  const halves = [1, -1].map((d) => {
    // from the nearest point on this side of it
    const from = onPiece(s, 0.5, d * 0.12);
    const [ci, cj] = from.map((v) => Math.floor(v * N));
    let best = null;
    for (let i = ci - 2; i <= ci + 2; i += 1) for (let j = cj - 2; j <= cj + 2; j += 1) {
      const p = spot(i, j);
      const cell = key(Math.floor(i / N), Math.floor(j / N));
      if (!plan.floor.has(cell) || (plan.parts.has(cell) && !inside(p, plan.parts.get(cell)))) continue;
      if (Math.sign(cross(s.a, s.b, p)) !== Math.sign(cross(s.a, s.b, from)) || plan.slants.some((o) => crosses(from, p, o))) continue;
      if (!best || dist(p, from) < best.d) best = { d: dist(p, from), at: [i, j] };
    }
    return best && { at: best.at, ...flood(plan, [x0, y0, x1, y1], best.at, on) };
  });
  if (!halves[0] || !halves[1]) return null;
  if (halves[0].has(...halves[1].at)) return null;         // they still meet round an end
  return halves.sort((a, b) => a.size - b.size)[0].cells();
}

/** That corner made rock, the new pieces remembering what it was. */
export function cutCorner(plan, corner, lines) {
  const whole = [];
  const parts = [];
  for (const [cell, points] of corner) {
    const all = spotsIn(xy(cell)).map((p) => spot(...p)).filter((p) => onFloor(plan, p));
    if (points.length >= all.length) { whole.push(xy(cell)); continue; }
    const gone = new Set(points.map((p) => key(...p)));
    parts.push([cell, trim(plan, cell, all.filter((p) => !gone.has(key(...p))))]);
  }
  const { slants } = plan;
  const loose = slants.filter((s) => !floorBeside(plan, s).some(Boolean));     // walls on open paper stay
  fill(plan, whole);
  for (const [cell, poly] of parts) plan.parts.set(cell, poly);
  plan.slants = slants.filter((s) => loose.includes(s) || floorBeside(plan, s).some(Boolean));
  const kept = plan.slants.filter((s) => lines.some((o) => samePiece(o, s)));
  if (kept.length && corner.size <= MOST_KEPT) kept[kept.length >> 1].was = [...corner.keys()].map(xy);
}

/** The whole of the wall a piece is part of: the pieces in line with it, end to end. */
function inLine(plan, s) {
  const out = [s];
  for (let grown = true; grown;) {
    grown = false;
    for (const o of plan.slants) {
      if (out.includes(o) || Math.abs(cross(s.a, s.b, o.a)) > 1e-6 || Math.abs(cross(s.a, s.b, o.b)) > 1e-6) continue;
      if (out.some((q) => [q.a, q.b].some((p) => dist(p, o.a) < 1e-6 || dist(p, o.b) < 1e-6))) { out.push(o); grown = true; }
    }
  }
  return out;
}

/** The squares a cut corner was, if this piece is part of what cut it, or null. */
export const cutFrom = (plan, s) => inLine(plan, s).find((o) => o.was)?.was ?? null;

/** Rub a piece out: a corner it cut off comes back, a room's own wall is
 *  left open, and one with nothing to part is gone. */
export function rubSlant(plan, piece) {
  const s = plan.slants.find((o) => samePiece(o, piece));
  if (!s) return;
  const wall = inLine(plan, s);
  const was = wall.find((o) => o.was)?.was;
  if (was) {
    plan.slants = plan.slants.filter((o) => !wall.includes(o));
    dig(plan, was);
    const back = new Set(was.map((c) => key(...c)));
    for (const c of was) for (const [edge, beyond] of edges(...c)) if (back.has(beyond) && plan.walls.get(edge) === 1) plan.walls.delete(edge);
  } else if (floorBeside(plan, s).filter(Boolean).length === 1) Object.assign(s, { open: true, doors: [], gaps: [] });
  else plan.slants = plan.slants.filter((o) => o !== s);
}

/** The piece of slanted wall nearest a point: {i, t (how far along)}, or null. */
export function nearSlant(plan, p, reach = 0.4) {
  let best = null;
  plan.slants.forEach((s, i) => {
    const l = dist(s.a, s.b);
    const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * (s.b[0] - s.a[0]) + (p[1] - s.a[1]) * (s.b[1] - s.a[1])) / l ** 2));
    const d = dist(p, onPiece(s, t));
    if (d < reach && (!best || d < best.d)) best = { i, t, d };
  });
  return best;
}

/** Where along a piece something a square wide goes. */
export function seat(s, t) {
  const l = dist(s.a, s.b);
  return l < 2 ? 0.5 : Math.max(0.5 / l, Math.min(1 - 0.5 / l, t));
}

/** Take away the slanted walls standing wholly in squares that have changed. */
export function clearSlants(plan, cells) {
  const gone = new Set(cells);
  plan.slants = plan.slants.filter((s) => !through(s).every((c) => gone.has(key(...c))));
}

/** The slanted walls and part squares of `cells`, as they were in `was`
 *  ({slants, parts}), set down (dx, dy) away, where the floor is now `to`. */
export function carrySlants(plan, was, cells, to, dx, dy) {
  const slid = ([x, y]) => [x + dx, y + dy];
  const held = (s) => through(s).filter((c) => cells.has(key(...c)));
  const fits = (list) => list.every((c) => to.has(key(...slid(c))));
  const moved = was.slants.filter((s) => held(s).length && fits(held(s)))
    .map((s) => ({ ...s, a: slid(s.a), b: slid(s.b), was: s.was && s.was.map(slid) }));
  plan.slants = [...was.slants.filter((s) => !held(s).length), ...moved];
  plan.parts = new Map([...was.parts].flatMap(([c, poly]) => {
    if (!cells.has(c)) return [[c, poly]];
    const there = slid(xy(c));
    return to.has(key(...there)) ? [[key(...there), poly.map(slid)]] : [];
  }));
}
