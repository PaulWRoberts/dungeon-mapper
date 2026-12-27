// A plan (plan.js) as the lines and areas draw.js draws, in units (UNIT to a
// square).
//
// The hand-inked look (a style's `rockEdge: 'hatch'`, `floorGrid: 'hand'`,
// `debris: true`) is drawn from the walls themselves rather than a tiling
// picture: bundles of short strokes round every wall, a broken ruled grid on
// the floors, and pebbles along the walls of natural caves. Each mark comes
// from its own place on the paper, so nothing already drawn moves as the
// map grows.

import { UNIT, smoothPath } from './geometry.js';
import { along, dist, edges, isDoor, key, middle, onFloor, parseEdge, sides, stripWidth, waterAt, xy, area, boxAround } from './plan.js';
import { boxed, inOutline } from './boxes.js';
import { recall } from './memory.js';
import { floorBeside, onPiece, partEdges, shore } from './slants.js';
import { bodies, isSquare, lakeShore, shoreOf } from './water.js';

const U = UNIT;
const n1 = (v) => Math.round(v * 10) / 10;
const straightSeg = (edge) => { const [way, x, y] = parseEdge(edge); return `M${x * U} ${y * U}${way === 'h' ? 'h' : 'v'}${U}`; };
const square = (cell) => { const [x, y] = xy(cell); return `M${x * U} ${y * U}h${U}v${U}h${-U}z`; };

/** A closed outline as an SVG path: curved through its points, or straight. */
export function loop(points, straight = false) {
  if (straight) return `M${points.map(([x, y]) => `${n1(x * U)} ${n1(y * U)}`).join('L')}Z`;
  const mid = (a, b) => `${n1(((a[0] + b[0]) / 2) * U)} ${n1(((a[1] + b[1]) / 2) * U)}`;
  return `M${mid(points.at(-1), points[0])}${points.map((p, i) => `Q${n1(p[0] * U)} ${n1(p[1] * U)} ${mid(p, points[(i + 1) % points.length])}`).join('')}Z`;
}

/** A channel cut straight: its line, and a longer one for its shore to show at the ends. */
function straightWater(w) {
  const [a, b] = [w.points[0], w.points.at(-1)];
  const l = dist(a, b) || 1;
  const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const line = (more) => `M${n1(a[0] * U - ux * more)} ${n1(a[1] * U - uy * more)}L${n1(b[0] * U + ux * more)} ${n1(b[1] * U + uy * more)}`;
  return { straight: true, d: line(-0.65), rim: line(0.65) };
}

/** Smooth numbers in [0, 1) over the paper: near places get near numbers. */
export function noise(x, y, salt = 0) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const ease = (t) => t * t * (3 - 2 * t);
  const [u, v] = [ease(x - i), ease(y - j)];
  const value = (a, b) => scatter(a, b, salt)();
  const top = value(i, j) * (1 - u) + value(i + 1, j) * u;
  return top * (1 - v) + (value(i, j + 1) * (1 - u) + value(i + 1, j + 1) * u) * v;
}

/** A point moved as a hand would shake there, up to `by` squares. */
export function wobble([x, y], by, often = 2.1) {
  return [x + (noise(x * often, y * often, 5) - 0.5) * 2 * by, y + (noise(x * often, y * often, 6) - 0.5) * 2 * by];
}

/** A line's corners rounded off, as smoothPath and loop draw it. */
export function soften(points, closed = false) {
  let line = points;
  for (let k = 0; k < 2 && line.length > 2; k += 1) {
    const cut = [];
    for (let i = 0; i < line.length - (closed ? 0 : 1); i += 1) {
      const [a, b] = [line[i], line[(i + 1) % line.length]];
      cut.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    line = closed ? cut : [line[0], ...cut, line.at(-1)];
  }
  return line;
}

const SHAKE = 0.022;                             // squares a built wall strays from true
/** An edge drawn by hand: walls that meet still meet. */
function handSeg(edge) {
  const [way, x, y] = parseEdge(edge);
  return `M${[0, 0.25, 0.5, 0.75, 1].map((t) => wobble(way === 'h' ? [x + t, y] : [x, y + t], SHAKE).map((v) => n1(v * U)).join(' ')).join('L')}`;
}
/** A cave's edge as if chipped out: knobs of floor worn into the rock, with
 *  sharp points of rock left between them. */
function chippedLoop(points) {
  const line = along(soften(points, true), 0.13, true);
  const n = line.length;
  const out = line.reduce((sum, [x, y], i) => { const [a, b] = line[(i + 1) % n]; return sum + x * b - a * y; }, 0) > 0 ? 1 : -1;
  return loop(line.map((p, i) => {
    const [a, b] = [line[(i + n - 2) % n], line[(i + 2) % n]];
    const l = dist(a, b) || 1;
    const by = (Math.abs(noise(p[0] * 1.35, p[1] * 1.35, 7) - 0.5) * 0.5 + Math.abs(noise(p[0] * 3.1, p[1] * 3.1, 8) - 0.5) * 0.2 - 0.1) * out;
    return wobble([p[0] + ((b[1] - a[1]) / l) * by, p[1] - ((b[0] - a[0]) / l) * by], 0.07, 1.5);
  }));
}
/** An outline by hand: a natural one lumpy, a built one nearly true. */
const handLoop = (points, rough) => loop(along(soften(points, true), rough ? 0.2 : 0.3, true)
  .map((p) => (rough ? wobble(wobble(p, 0.1, 1.5), 0.045, 4.3) : wobble(p, SHAKE))));

/** Squares joined into one path, a run at a time (a big floor stays short). */
function squares(floor, parts = new Map()) {
  const rows = new Map();
  for (const cell of floor) { if (parts.has(cell)) continue; const [x, y] = xy(cell); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(x); }
  let d = '';
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i < xs.length;) {
      let j = i;
      while (xs[j + 1] === xs[j] + 1) j += 1;
      d += `M${xs[i] * U} ${y * U}h${(xs[j] - xs[i] + 1) * U}v${U}h${-(xs[j] - xs[i] + 1) * U}z`;
      i = j + 1;
    }
  }
  for (const points of parts.values()) d += loop(points, true);
  return d;
}

/** A slanted wall's own line, in runs between its openings: [[from, to]], each 0 to 1. */
function runs(s) {
  const half = 0.5 / dist(s.a, s.b);
  let list = [[0, 1]];
  for (const t of s.gaps) list = list.flatMap(([a, b]) => [[a, Math.min(b, t - half)], [Math.max(a, t + half), b]].filter(([p, q]) => q - p > 1e-6));
  return list;
}

/**
 * What to draw: `floor` (the squares), `rim` (walls between floor and rock,
 * the rock band's edge), `loose` (walls inside a floor, or on open paper;
 * these last alone in `bare`),
 * `open` (edges of floor with no wall), `mouths` (squares of rock an open
 * edge looks out on), `caves` ([{d, what, gaps: [{x, y, r}]}], rock columns
 * apart in `rocks`), `joins` (the bits of `floor` that reach a cave), `water` ([{d, what, width, inside}], a body each: waters
 * that overlap are one `pool`, any island in it a loop of its own to fill
 * `evenodd`, and `lakes` the outline of what in it is a lake, '' for streams that only meet, and with `carved` walls a stream alone is one too, for its shore;
 * a straight channel's with `rim`, its shore's longer line), `doors` and
 * `stamps` (as stamps.js draws them, x and y in units). `hand` is a
 * style's `walls` (`pen` takes them `ruled`, and strays from them itself, in
 * pen.js): `hand` draws walls and shores as a pen would, a little
 * off true, and `carved` and `printed` only the natural ones.
 */
export function planArt(given, walls = 'ruled') {
  const plan = boxed(given);
  const hand = !['ruled', 'pen'].includes(walls);
  const seg = walls === 'hand' ? handSeg : straightSeg;
  const natural = (points) => (walls === 'carved' ? chippedLoop(points) : handLoop(points, true));
  let [rim, loose, bare, open] = ['', '', '', ''];
  const mouths = new Set();
  const doors = [];
  const torn = partEdges(plan);
  // beside a part square, a wall runs only as far as its floor does
  const bit = (edge, [from, to]) => {
    const [way, x, y] = parseEdge(edge);
    return way === 'h' ? `M${n1((x + from) * U)} ${y * U}h${n1((to - from) * U)}` : `M${x * U} ${n1((y + from) * U)}v${n1((to - from) * U)}`;
  };
  for (const edge of torn) {
    const bits = shore(plan, edge);
    for (const run of bits) rim += bit(edge, run);
    if (plan.walls.has(edge) && !bits.length && sides(edge).every((c) => plan.floor.has(c)) && onFloor(plan, middle(edge).map((v) => v + 0.01))) loose += seg(edge);
  }
  for (const s of plan.slants) {
    const beside = floorBeside(plan, s).filter(Boolean).length;
    const steps = walls === 'hand' ? 5 : 1;
    const line = ([from, to]) => `M${Array.from({ length: steps + 1 }, (_, i) => onPiece(s, from + ((to - from) * i) / steps))
      .map((p) => (steps > 1 ? wobble(p, SHAKE) : p).map((v) => n1(v * U)).join(' ')).join('L')}`;
    if (s.open) { if (beside === 1) open += line([0, 1]); continue; }
    for (const run of runs(s)) {
      if (beside === 1) rim += line(run); else loose += line(run);
      if (!beside) bare += line(run);
    }
    const half = 0.5 / dist(s.a, s.b);
    if (beside === 1) for (const t of s.gaps) open += line([t - half, t + half]);
    for (const { at, ...d } of s.doors) { const [x, y] = onPiece(s, at); doors.push({ ...d, turn: Math.round((Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180) / Math.PI), x: x * U, y: y * U }); }
  }
  for (const [edge, wall] of plan.walls) {
    if (torn.has(edge)) { if (!isDoor(wall)) continue; }        // its line is drawn above
    else if (sides(edge).filter((c) => plan.floor.has(c)).length === 1) rim += seg(edge);
    else {
      loose += seg(edge);
      if (!onFloor(plan, middle(edge)) && !sides(edge).some((c) => plan.floor.has(c))) bare += seg(edge);
    }
    if (!isDoor(wall)) continue;
    const [way, x, y] = parseEdge(edge);
    const half = (wall.width ?? 1) / 2;
    doors.push({ ...wall, turn: way === 'h' ? 0 : 90, x: (way === 'h' ? x + half : x) * U, y: (way === 'h' ? y : y + half) * U });
  }
  let joins = '';
  const slanted = plan.caves.filter((c) => c.what === 'passage');
  for (const cell of plan.floor) {
    const [x, y] = xy(cell);
    for (const [i, [edge, beyond]] of edges(x, y).entries()) {
      if (torn.has(edge)) continue;
      if (plan.floor.has(beyond) || (plan.walls.has(edge) && !isDoor(plan.walls.get(edge)))) continue;
      // a cave or a round room just past it: floor laid across to it, with its sides
      const [dx, dy] = [[0, -1], [0, 1], [-1, 0], [1, 0]][i];
      const reached = [0.2, 0.4].find((d) => onFloor(plan, [x + 0.5 + dx * (0.5 + d), y + 0.5 + dy * (0.5 + d)]));
      if (reached) {
        const [ax, ay] = [dx > 0 ? x + 1 : x, dy > 0 ? y + 1 : y];
        const [bx, by] = dx ? [0, 1] : [1, 0];
        const out = [dx * reached * U, dy * reached * U];
        joins += `M${ax * U} ${ay * U}l${out[0]} ${out[1]}l${bx * U} ${by * U}l${-out[0]} ${-out[1]}z`;
        rim += `M${ax * U} ${ay * U}l${out[0]} ${out[1]}M${(ax + bx) * U} ${(ay + by) * U}l${out[0]} ${out[1]}`;
        continue;
      }
      // a slanted passage: each side reaches on until it meets it
      const [ax, ay] = [dx > 0 ? x + 1 : x, dy > 0 ? y + 1 : y];
      const far = [0.02, 0.98].map((t) => {
        for (let d = 0.05; d < 1.3; d += 0.05) if (slanted.some((c) => inOutline(dx ? [ax + dx * d, y + t] : [x + t, ay + dy * d], c))) return d + 0.08;
        return null;
      });
      if (far[0] && far[1] && Math.min(...far) < 0.6) {
        const [bx, by] = dx ? [ax, ay + 1] : [ax + 1, ay];
        const at = (px, py, d) => `${n1((px + dx * d) * U)} ${n1((py + dy * d) * U)}`;
        joins += `M${at(ax, ay, 0)}L${at(ax, ay, far[0])}L${at(bx, by, far[1])}L${at(bx, by, 0)}z`;
        rim += `M${at(ax, ay, 0)}L${at(ax, ay, far[0])}M${at(bx, by, 0)}L${at(bx, by, far[1])}`;
        continue;
      }
      if (plan.walls.has(edge)) continue;
      open += seg(edge);
      mouths.add(beyond);
    }
  }
  const caves = [];
  const rocks = [];
  for (const c of plan.caves) {
    if (c.what === 'rock') { rocks.push({ d: hand ? natural(c.points) : loop(c.points) }); continue; }
    const straight = c.what === 'passage';
    const r = straight ? Math.min(0.45, stripWidth(c) / 2 - 0.02) : 0.45;
    caves.push({ d: hand && c.what === 'cave' ? natural(c.points) : walls === 'hand' && !straight ? handLoop(c.points) : loop(c.points, straight), what: c.what, gaps: c.gaps.map(([x, y]) => ({ x: x * U, y: y * U, r: r * U })) });
    for (const d of c.doors) {
      if (d.turn != null) { doors.push({ ...d, x: d.x * U, y: d.y * U }); continue; }
      const n = c.points.length;
      const at = c.points.reduce((best, p, i) => (dist(p, [d.x, d.y]) < dist(c.points[best], [d.x, d.y]) ? i : best), 0);
      const [a, b] = [c.points[(at + n - 1) % n], c.points[(at + 1) % n]];
      doors.push({ ...d, turn: Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI), x: c.points[at][0] * U, y: c.points[at][1] * U });
    }
  }
  const water = bodies(plan).map(({ parts, inside }) => {
    const waters = parts.map((i) => plan.water[i]);
    const [w] = waters;
    // a carved style shades every shore, so a stream alone has an outline too
    if (waters.length > 1 || w.what === 'pool' || (walls === 'carved' && !w.straight)) {
      const outline = (shores) => shores.map((points) => (isSquare(points) ? loop(points, true) : hand ? handLoop(points, true) : loop(points))).join('');
      return { what: 'pool', width: (w.what === 'pool' ? 2 : Math.max(...waters.map((o) => o.width ?? 1))) * U, inside, d: outline(shoreOf(waters)), lakes: outline(lakeShore(waters)) };
    }
    return { what: 'stream', width: (w.width ?? 1) * U, inside,
      d: smoothPath((hand ? along(soften(w.points), 0.3).map((p) => wobble(p, 0.05)) : w.points).map((p) => p.map((v) => n1(v * U)))),
      ...(w.straight && straightWater(w)) };
  });
  return { floor: squares(plan.floor, plan.parts) + joins, joins, rim, loose, bare, open, mouths: [...mouths].map(square).join(''), caves, rocks, water, doors,
    stamps: plan.stamps.map((s) => ({ ...s, x: s.x * U, y: s.y * U })) };
}

// ── the hand-inked look ───────────────────────────────────────────────────

/** A stream of numbers in [0, 1) that belongs to one place on the paper. */
export function scatter(x, y, salt = 0) {
  let h = (Math.imul(x + 5003, 73856093) ^ Math.imul(y + 9001, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points along everything that has rock beyond it, [x, y, built] in squares
 *  (`built`: worked, not a natural cave or a column). */
export function shores(plan) {
  const out = [];
  const torn = partEdges(plan);
  const lone = (p) => !plan.caves.some((c) => c.what !== 'rock' && inOutline(p, c));
  for (const edge of torn) for (const [from, to] of shore(plan, edge)) for (let i = 0; i < 4; i += 1) {
    const [way, x, y] = parseEdge(edge);
    const t = from + ((to - from) * (i + 0.5)) / 4;
    const p = way === 'h' ? [x + t, y, true] : [x, y + t, true];
    if (lone(p)) out.push(p);
  }
  for (const s of plan.slants) {
    if (s.open || floorBeside(plan, s).filter(Boolean).length !== 1) continue;
    const n = Math.max(3, Math.ceil(dist(s.a, s.b) / 0.25));
    for (let i = 0; i < n; i += 1) { const p = [...onPiece(s, (i + 0.5) / n), true]; if (lone(p)) out.push(p); }
  }
  for (const edge of plan.walls.keys()) {
    if (torn.has(edge)) continue;
    if (sides(edge).filter((c) => plan.floor.has(c)).length !== 1) continue;
    const [way, x, y] = parseEdge(edge);
    for (const t of [0.12, 0.37, 0.63, 0.88]) {
      const p = way === 'h' ? [x + t, y, true] : [x, y + t, true];
      if (!plan.caves.some((c) => c.what !== 'rock' && inOutline(p, c))) out.push(p);
    }
  }
  for (const c of plan.caves) {
    const others = plan.caves.filter((o) => o !== c && o.what !== 'rock');
    for (const p of along(c.points, 0.25, true)) {
      if (c.what !== 'rock' && (plan.floor.has(key(Math.floor(p[0]), Math.floor(p[1]))) || others.some((o) => inOutline(p, o)))) continue;
      if (!c.gaps.some((g) => dist(g, p) < 0.45)) out.push([...p, c.what === 'round' || c.what === 'passage']);
    }
  }
  return out;
}

const SPREAD = 0.72;                             // squares between bundles of strokes
const BAND = 1.08;                               // squares the hatching reaches from a wall
const R = BAND + 0.75;                           // and the stones past it

const seedAt = (i, j) => { const next = scatter(i, j); return [(i + 0.5 + (next() - 0.5) * 0.8) * SPREAD, (j + 0.5 + (next() - 0.5) * 0.8) * SPREAD]; };
const dot = ([x, y]) => `M${n1(x * U)} ${n1(y * U)}h0.1`;

/** Crosshatching round every wall: {strokes, shade (blots under them, big ones and
 *  small: [path, width] each), stones}, SVG paths. Every bundle of strokes
 *  fills the ground nearer its own middle than any other's, so bundles meet
 *  at angles and never cross. */
export function hatching(plan, { keep } = recall(null, plan)) {
  const points = shores(plan);
  if (!points.length) return { strokes: '', stones: '', shade: [['', 1.05 * U], ['', 0.27 * U], ['', 1.7]] };
  // how far each bundle is from the nearest wall, squared, on a grid of them all
  const [x0, y0, x1, y1] = boxAround(points);
  const [i0, j0] = [Math.floor((x0 - R) / SPREAD), Math.floor((y0 - R) / SPREAD)];
  const [cols, rows] = [Math.floor((x1 + R) / SPREAD) - i0 + 1, Math.floor((y1 + R) / SPREAD) - j0 + 1];
  const far = new Float64Array(cols * rows).fill(Infinity);
  const middles = [];
  const reached = [];                            // in the order they are met, so they are drawn in it
  for (const [px, py] of points) {
    for (let i = Math.floor((px - R) / SPREAD); i <= (px + R) / SPREAD; i += 1) {
      for (let j = Math.floor((py - R) / SPREAD); j <= (py + R) / SPREAD; j += 1) {
        const n = (j - j0) * cols + i - i0;
        if (far[n] === Infinity) { reached.push([i, j, n]); middles[n] = seedAt(i, j); }
        const d = (middles[n][0] - px) ** 2 + (middles[n][1] - py) ** 2;
        if (d < far[n]) far[n] = d;
      }
    }
  }
  const all = ['', '', '', '', ''];
  for (const [i, j, n] of reached) {
    const p = middles[n];
    keep('hatching', key(i, j), [...p, ...p], () => bundle(plan, { i, j, p, d: Math.sqrt(far[n]) })).forEach((d, k) => { all[k] += d; });
  }
  const [strokes, stones, big, mid, small] = all;
  return { strokes, stones, shade: [[big, 1.05 * U], [mid, 0.27 * U], [small, 1.7]] };
}

/** One bundle of strokes, its middle `p` being `d` from the nearest wall:
 *  [strokes, stones, big blots, middling ones, small ones]. */
function bundle(plan, { i, j, p, d }) {
  let [strokes, stones, big, mid, small] = ['', '', '', '', ''];
  const next = scatter(i, j, 1);
  // neighbours lean across each other
  const [thick, turn, odd] = [next(), (((i + j) % 2 ? 0.5 : 0) + next() * 0.42) * Math.PI, next()];
  if (d < BAND * (0.5 + thick * 0.35)) big += dot(p);
  else if (d < BAND + 0.45 && !onFloor(plan, p)) {
    // the shade's ragged edge, spattered past it
    for (let k = 0; odd > 0.4 && k < 5; k += 1) mid += dot([p[0] + (next() - 0.5) * 0.5, p[1] + (next() - 0.5) * 0.5]);
    for (let k = 0; k < 7; k += 1) { const [a, q] = [next() * 6.3, 0.2 + next() * 0.55]; small += dot([p[0] + Math.cos(a) * q, p[1] + Math.sin(a) * q]); }
  }
  if (d > BAND * (0.72 + thick * 0.28)) {
    if (odd < 0.14 && d < R && !onFloor(plan, p)) stones += pebble(p, 0.05 + thick * 0.07, next);
    return [strokes, stones, big, mid, small];
  }
  const near = [];
  for (let a = -2; a <= 2; a += 1) for (let b = -2; b <= 2; b += 1) if (a || b) near.push(seedAt(i + a, j + b));
  const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  for (let k = -5; k <= 5; k += 1) {
    const off = (k + (next() - 0.5) * 0.35) * 0.142;
    const o = [p[0] - uy * off, p[1] + ux * off];
    let [lo, hi] = [-0.66, 0.66];
    for (const q of near) {
      // the part of the stroke nearer p than q
      const [mx, my] = [q[0] - p[0], q[1] - p[1]];
      const c = (q[0] ** 2 + q[1] ** 2 - p[0] ** 2 - p[1] ** 2) / 2 - (o[0] * mx + o[1] * my);
      const s = ux * mx + uy * my;
      if (Math.abs(s) < 1e-9) { if (c < 0) hi = lo; } else if (s > 0) hi = Math.min(hi, c / s); else lo = Math.max(lo, c / s);
    }
    lo += 0.03 + next() * 0.05;
    hi -= 0.03 + next() * 0.05;
    if (hi - lo < 0.12) continue;
    const bow = (next() - 0.5) * 0.07;
    const at = (t, side = 0) => `${n1((o[0] + ux * t - uy * side) * U)} ${n1((o[1] + uy * t + ux * side) * U)}`;
    strokes += `M${at(lo)}Q${at((lo + hi) / 2, bow)} ${at(hi)}`;
  }
  return [strokes, stones, big, mid, small];
}

function pebble([x, y], r, next) {
  const n = 5;
  const start = next() * 6;
  return `${Array.from({ length: n }, (_, k) => {
    const a = start + (k / n) * 2 * Math.PI;
    const q = r * (0.75 + next() * 0.5);
    return `${k ? 'L' : 'M'}${n1((x + Math.cos(a) * q) * U)} ${n1((y + Math.sin(a) * q) * U)}`;
  }).join('')}Z`;
}

/** Pebbles and grit on the floor of natural caves, thickest by the walls:
 *  {stones, grit, specks}, each an SVG path. `inked` is for printed maps'
 *  floors: flecks of ink of every size, in clusters, and few whole pebbles.
 *  `sparse` keeps the pebbles few, for a floor whose dashed grid they would hide. */
export function debris(plan, { keep } = recall(null, plan), inked = false, sparse = false) {
  const all = ['', '', ''];
  for (const [n, c] of plan.caves.entries()) {
    if (c.what !== 'cave' || area(c.points) < 1) continue;
    const box = boxAround(c.points);
    keep(inked ? 'specks' : sparse ? 'few' : 'debris', `${n} ${c.points}`, box, () => strewn(plan, c, n, box, inked, sparse)).forEach((d, i) => { all[i] += d; });
  }
  return { stones: all[0], grit: all[1], specks: all[2] };
}

/** One cave's: [stones, grit, specks]. Where caves overlap, the first has the floor. */
function strewn(plan, c, n, [x0, y0, x1, y1], inked, sparse) {
  let [stones, grit, specks] = ['', '', ''];
  const dry = (p) => !plan.stamps.some((s) => dist(p, [s.x, s.y]) < 0.55 * Math.max(s.width, s.length));
  const edge = along(c.points, 0.3, true);
  const step = 0.4;
  const most = sparse ? 0.2 : 0.42;
  for (let i = Math.floor(x0 / step); i <= x1 / step; i += 1) {
    for (let j = Math.floor(y0 / step); j <= y1 / step; j += 1) {
      const next = scatter(i, j, 2);
      const [ax, ay, luck, size] = [next(), next(), next(), next()];
      if (luck > most) continue;
      const p = [(i + ax) * step, (j + ay) * step];
      if (!inOutline(p, c) || plan.caves.some((o, k) => k < n && o.what === 'cave' && inOutline(p, o)) || !onFloor(plan, p) || waterAt(plan, p) >= 0 || !dry(p)) continue;
      const d = edge.reduce((least, q) => Math.min(least, dist(p, q)), Infinity);
      if (d < 0.12 || luck > most * Math.exp(-(d - 0.12) * 0.9) + 0.05) continue;
      if (inked) {
        if (size > 0.9) { stones += pebble(p, 0.05 + (size - 0.9) * 0.4, next); continue; }
        specks += pebble(p, 0.022 + size * 0.03, next);
        for (let k = next() * 5; k > 1; k -= 1) {
          const [a, q] = [next() * 6.3, 0.1 + next() * 0.22];
          const by = [p[0] + Math.cos(a) * q, p[1] + Math.sin(a) * q * 0.6];
          if (onFloor(plan, by) && waterAt(plan, by) < 0) specks += pebble(by, 0.012 + next() * 0.02, next);
        }
      } else if (size > 0.62) stones += pebble(p, 0.035 + (size - 0.62) * 0.14, next); else grit += `M${n1(p[0] * U)} ${n1(p[1] * U)}h0.1`;
    }
  }
  return [stones, grit, specks];
}

/** The floors' grid ruled by hand: {ruled (worked floors), dotted (natural
 *  caves)}: each square's side drawn on its own, short of the corners. */
export function handGrid(plan) {
  let [ruled, dotted] = ['', ''];
  const seen = new Set();
  const torn = partEdges(plan);
  const line = (edge, natural) => {
    if (seen.has(edge) || plan.walls.has(edge)) return;
    // beside a square only partly floor: where there is floor each side of its middle
    if (torn.has(edge) && ![0.02, -0.02].every((off) => onFloor(plan, middle(edge).map((v) => v + off)))) return;
    seen.add(edge);
    const [way, x, y] = parseEdge(edge);
    const next = scatter(x, y, way === 'h' ? 3 : 4);
    const at = (t, off) => (way === 'h' ? `${n1((x + t) * U)} ${n1((y + off) * U)}` : `${n1((x + off) * U)} ${n1((y + t) * U)}`);
    const w = () => (next() - 0.5) * 0.05;
    const [a, b] = [0.1 + next() * 0.1, 0.8 + next() * 0.1];
    if (natural) dotted += `M${at(a, w())}L${at(b, w())}`;
    else if (next() < 0.25) { const gap = 0.35 + next() * 0.3; ruled += `M${at(a, w())}L${at(gap, w())}M${at(gap + 0.09, w())}L${at(b, w())}`; }
    else ruled += `M${at(a, w())}Q${at(0.5, w())} ${at(b, w())}`;
  };
  for (const cell of plan.floor) {
    for (const [edge, beyond] of edges(...xy(cell))) if (plan.floor.has(beyond)) line(edge, false);
  }
  const free = plan.caves.filter((c) => c.what !== 'rock');
  for (const c of free) {
    const [xs, ys] = [c.points.map((p) => p[0]), c.points.map((p) => p[1])];
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x += 1) {
      for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y += 1) {
        for (const [edge, ends] of [[`h${key(x, y)}`, [[x + 0.1, y], [x + 0.9, y]]], [`v${key(x, y)}`, [[x, y + 0.1], [x, y + 0.9]]]]) {
          if (ends.every((p) => onFloor(plan, p))) line(edge, c.what === 'cave');
        }
      }
    }
  }
  return { ruled, dotted };
}
