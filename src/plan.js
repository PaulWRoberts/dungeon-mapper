// A map as its tools see it: floors, walls, caves, water, stamps and words,
// with the rules for joining, moving and rubbing out. drafting.js turns
// gestures into these changes, and draw.js draws the result.
//
// A plan measures in squares (a stored shape in 1/UNIT square):
//   floor   Set of "x,y": the squares that are floor
//   walls   Map of edge → 1 (a plain wall) or a door. An edge is "hx,y",
//           the top of square (x, y), or "vx,y", its left side
//   slants  walls that run at a slant, corner to corner; and `parts`, the
//           squares they leave only partly floor: see slants.js
//   caves   [{what, points, gaps, doors}]: a free outline. `what` is a
//           `cave`, a `round` room, a straight-sided `passage` (slanted or half
//           a square wide), or `rock` (a column in a floor). `gaps` are the
//           points where the edge is open, `doors` the doors standing in it
//           (one with a `turn` stands across a passage, not in its edge)
//   water   [{what, points, width}]: a `pool`'s outline, or the middle of a
//           `stream` `width` squares wide; a `straight` one is a channel
//           cut from one end to the other
//   stamps  [{name, x, y, width, length, turn, flip, trapped}] centred on
//           (x, y), `width` across and `length` along before it is turned
//   labels  [{x, y, text}]    pens  [{points, line}]
//
// Floors that touch along an edge with no wall are one space, so a wall
// taken away leaves the floor whole on both sides, and the rock is only
// ever drawn outside a floor.

import { inBox, inOutline } from './boxes.js';
import { carrySlants, clearSlants } from './slants.js';
import { LIMIT, TILE, UNIT, eachBit, pack, toSegment, turnedSize, unpack } from './geometry.js';

/** The squares paper can grow to: [x0, y0, x1, y1]. */
export const BOX = LIMIT.map((v) => v / UNIT);

export const key = (x, y) => `${x},${y}`;
export const xy = (cell) => cell.split(',').map(Number);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const isDoor = (wall) => typeof wall === 'object' && wall !== null;
export const onPaper = (x, y) => x >= BOX[0] && y >= BOX[1] && x < BOX[2] && y < BOX[3];

/** Above, below, left, right: the order `edges` answers in. */
export const WAYS = [[0, -1], [0, 1], [-1, 0], [1, 0]];

/** A square's four sides, each [edge, the square beyond it]. */
export const edges = (x, y) => [
  [`h${key(x, y)}`, key(x, y - 1)], [`h${key(x, y + 1)}`, key(x, y + 1)],
  [`v${key(x, y)}`, key(x - 1, y)], [`v${key(x + 1, y)}`, key(x + 1, y)],
];

/** "hx,y" → ['h', x, y]. */
export const parseEdge = (edge) => [edge[0], ...xy(edge.slice(1))];

/** The two squares an edge parts. */
export function sides(edge) {
  const [way, x, y] = parseEdge(edge);
  return way === 'h' ? [key(x, y - 1), key(x, y)] : [key(x - 1, y), key(x, y)];
}

/** An edge's middle. */
export function middle(edge) {
  const [way, x, y] = parseEdge(edge);
  return way === 'h' ? [x + 0.5, y] : [x, y + 0.5];
}

/** The edges a door stands in, from the one that holds it. */
export function doorEdges(edge, door) {
  const [way, x, y] = parseEdge(edge);
  return Array.from({ length: door.width ?? 1 }, (_, i) => (way === 'h' ? `h${key(x + i, y)}` : `v${key(x, y + i)}`));
}

/** The squares of the box between two squares. */
export function cellsIn([a, b]) {
  const out = [];
  for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x += 1) {
    for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y += 1) out.push([x, y]);
  }
  return out;
}

/** The edges round the box between two squares. */
export function ring([a, b]) {
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const out = [];
  for (let x = x0; x <= x1; x += 1) out.push(`h${key(x, y0)}`, `h${key(x, y1 + 1)}`);
  for (let y = y0; y <= y1; y += 1) out.push(`v${key(x0, y)}`, `v${key(x1 + 1, y)}`);
  return out;
}

// ── the plan itself ───────────────────────────────────────────────────────

export function empty() {
  return { floor: new Set(), walls: new Map(), slants: [], parts: new Map(), caves: [], water: [], stamps: [], labels: [], pens: [] };
}

export function copy(plan) {
  return {
    floor: new Set(plan.floor),
    walls: new Map(plan.walls),                  // a door is never changed in place
    slants: plan.slants.map((s) => ({ ...s, gaps: [...s.gaps], doors: s.doors.map((d) => ({ ...d })) })),
    parts: new Map(plan.parts),                  // nor an outline
    caves: plan.caves.map((c) => ({ ...c, points: c.points.map((p) => [...p]), gaps: c.gaps.map((p) => [...p]), doors: c.doors.map((d) => ({ ...d })) })),
    water: plan.water.map((w) => ({ ...w, points: w.points.map((p) => [...p]) })),
    stamps: plan.stamps.map((s) => ({ ...s })),
    labels: plan.labels.map((l) => ({ ...l })),
    pens: plan.pens.slice(),
  };
}

const units = (v) => Math.round(v * UNIT);
const flat = (points) => points.flatMap(([x, y]) => [units(x), units(y)]);
// along a slanted wall, and inside a part square: finer than a unit, so a
// wall and the floor beside it still meet
const FINE = 1000;
const fine = (v) => Math.round(v * FINE);
const pairs = (list) => Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i] / UNIT, list[2 * i + 1] / UNIT]);

/** A straight passage's points as they are kept, its four corners, and drawn,
 *  half a square apart. A kept point is a whole unit, so with every point
 *  kept a slanted side would shake; one pulled out of true keeps them all. */
function cornersOf(points) {
  const n = points.length;
  const kept = points.filter((p, i) => toSegment(...p, points[(i + n - 1) % n], points[(i + 1) % n]) > 1 / UNIT);
  const onSide = (p) => kept.some((c, i) => toSegment(...p, c, kept[(i + 1) % 4]) < 1 / UNIT);
  return kept.length === 4 && points.every(onSide) ? kept : points;
}
/** The points along a straight-sided outline, from its corners: half a square
 *  apart, each side divided evenly so its corners stay corners. */
export function sided(corners) {
  return corners.flatMap((c, i) => {
    const next = corners[(i + 1) % corners.length];
    const n = Math.max(1, Math.ceil(dist(c, next) / 0.5));
    return Array.from({ length: n }, (_, k) => [c[0] + ((next[0] - c[0]) * k) / n, c[1] + ((next[1] - c[1]) * k) / n]);
  });
}

function bits(on) {
  let out = '';
  for (let i = 0; i < on.length; i += 4) {
    out += ((on[i] ? 8 : 0) + (on[i + 1] ? 4 : 0) + (on[i + 2] ? 2 : 0) + (on[i + 3] ? 1 : 0)).toString(16);
  }
  return out;
}

const DOOR_FIELDS = ({ name, width = 1, flip = false, trapped = false }) => ({ name, width, flip, trapped });

/** The plan as the shapes a page keeps (no ids): each of `tile` (ten
 *  squares by ten of floor and wall), `slant`, `part`, `cave`, `water`,
 *  `stamp`, `label` and `pen`, plain JSON. */
export function toShapes(plan) {
  const tiles = new Map();
  const put = (field, x, y) => {
    const at = key(Math.floor(x / TILE), Math.floor(y / TILE));
    if (!tiles.has(at)) {
      tiles.set(at, { floor: new Array(TILE * TILE).fill(false), across: new Array(TILE * TILE).fill(false), down: new Array(TILE * TILE).fill(false) });
    }
    tiles.get(at)[field][((y % TILE) + TILE) % TILE * TILE + (((x % TILE) + TILE) % TILE)] = true;
  };
  for (const cell of plan.floor) put('floor', ...xy(cell));
  const out = [];
  for (const [edge, wall] of plan.walls) {
    const [way, x, y] = parseEdge(edge);
    put(way === 'h' ? 'across' : 'down', x, y);
    if (isDoor(wall)) {
      const half = (wall.width ?? 1) / 2;
      out.push({ kind: 'stamp', ...DOOR_FIELDS(wall), length: 1, turn: way === 'h' ? 0 : 90,
        x: units(way === 'h' ? x + half : x), y: units(way === 'h' ? y : y + half) });
    }
  }
  for (const [at, tile] of tiles) {
    const [x, y] = xy(at);
    out.push({ kind: 'tile', x, y, floor: bits(tile.floor), across: bits(tile.across), down: bits(tile.down) });
  }
  for (const s of plan.slants) {
    out.push({ kind: 'slant', points: pack([s.a, s.b].map((p) => p.map((v) => v * UNIT))), gaps: s.gaps.map(fine),
      doors: s.doors.map((d) => ({ at: fine(d.at), ...DOOR_FIELDS(d) })), open: Boolean(s.open), was: (s.was ?? []).flat() });
  }
  for (const [cell, points] of plan.parts) {
    const [x, y] = xy(cell);
    out.push({ kind: 'part', x, y, points: points.flatMap((p) => [fine(p[0] - x), fine(p[1] - y)]) });
  }
  for (const c of plan.caves) {
    out.push({ kind: 'cave', what: c.what, points: pack((c.what === 'passage' ? cornersOf(c.points) : c.points).map((p) => p.map((v) => v * UNIT))), gaps: flat(c.gaps),
      doors: c.doors.map((d) => ({ x: units(d.x), y: units(d.y), ...DOOR_FIELDS(d), ...(d.turn == null ? {} : { turn: d.turn }) })) });
  }
  for (const w of plan.water) {
    // a channel is kept as its two ends
    out.push({ kind: 'water', what: w.what, points: pack((w.straight ? [w.points[0], w.points.at(-1)] : w.points).map((p) => p.map((v) => v * UNIT))), width: units(w.width ?? 1), ...(w.straight ? { straight: true } : {}) });
  }
  for (const s of plan.stamps) {
    out.push({ kind: 'stamp', name: s.name, x: units(s.x), y: units(s.y), width: units(s.width ?? 1) / UNIT, length: units(s.length ?? 1) / UNIT,
      turn: Math.round(s.turn ?? 0), flip: Boolean(s.flip), trapped: Boolean(s.trapped) });
  }
  for (const l of plan.labels) out.push({ kind: 'label', x: units(l.x), y: units(l.y), text: l.text });
  for (const p of plan.pens) out.push({ kind: 'pen', points: p.points });
  return out;
}

/** The plan a page's shapes hold. */
export function fromShapes(shapes) {
  const plan = empty();
  const stamps = [];
  for (const s of shapes) {
    if (s.kind === 'tile') {
      eachBit(s.floor, (x, y) => plan.floor.add(key(s.x * TILE + x, s.y * TILE + y)));
      eachBit(s.across, (x, y) => plan.walls.set(`h${key(s.x * TILE + x, s.y * TILE + y)}`, 1));
      eachBit(s.down, (x, y) => plan.walls.set(`v${key(s.x * TILE + x, s.y * TILE + y)}`, 1));
    } else if (s.kind === 'slant') {
      const [a, b] = unpack(s.points).map((p) => p.map((v) => v / UNIT));
      const was = Array.from({ length: (s.was?.length ?? 0) / 2 }, (_, i) => [s.was[2 * i], s.was[2 * i + 1]]);
      plan.slants.push({ a, b, gaps: (s.gaps ?? []).map((t) => t / FINE), doors: (s.doors ?? []).map((d) => ({ ...DOOR_FIELDS(d), at: d.at / FINE })),
        open: Boolean(s.open), was: was.length ? was : null });
    } else if (s.kind === 'part') {
      plan.parts.set(key(s.x, s.y), Array.from({ length: s.points.length / 2 }, (_, i) => [s.x + s.points[2 * i] / FINE, s.y + s.points[2 * i + 1] / FINE]));
    } else if (s.kind === 'cave') {
      const points = unpack(s.points).map((p) => p.map((v) => v / UNIT));
      plan.caves.push({ what: s.what, points: s.what === 'passage' && points.length === 4 ? sided(points) : points, gaps: pairs(s.gaps ?? []),
        doors: (s.doors ?? []).map((d) => ({ ...DOOR_FIELDS(d), ...(d.turn == null ? {} : { turn: d.turn }), x: d.x / UNIT, y: d.y / UNIT })) });
    } else if (s.kind === 'water') {
      const points = unpack(s.points).map((p) => p.map((v) => v / UNIT));
      plan.water.push({ what: s.what, points: s.straight ? along(points, 0.25, false) : points, width: s.width / UNIT, ...(s.straight ? { straight: true } : {}) });
    } else if (s.kind === 'stamp') stamps.push(s);
    else if (s.kind === 'label') plan.labels.push({ x: s.x / UNIT, y: s.y / UNIT, text: s.text });
    else if (s.kind === 'pen') plan.pens.push({ points: s.points, line: unpack(s.points).map((p) => p.map((v) => v / UNIT)) });
  }
  for (const s of stamps) {
    if (!DOORS.has(s.name)) {
      plan.stamps.push({ name: s.name, x: s.x / UNIT, y: s.y / UNIT, width: s.width ?? 1, length: s.length ?? 1,
        turn: s.turn ?? 0, flip: Boolean(s.flip), trapped: Boolean(s.trapped) });
      continue;
    }
    const half = (s.width ?? 1) / 2;
    const edge = (s.turn ?? 0) % 180 === 0 ? `h${key(Math.round(s.x / UNIT - half), Math.round(s.y / UNIT))}`
      : `v${key(Math.round(s.x / UNIT), Math.round(s.y / UNIT - half))}`;
    plan.walls.set(edge, DOOR_FIELDS(s));
  }
  return plan;
}

/** Two plans that draw the same map. */
export function same(a, b) {
  return ser(a) === ser(b);
}

/** A plan as text, for telling whether anything changed. */
export function ser(plan) {
  return toShapes(plan).map((s) => JSON.stringify(s)).sort().join('\n');
}

/** What turns the shapes on a page into `plan`: {add: [shapes without
 *  ids], remove: [ids]}, leaving alone every shape that is the same. */
export function changes(shapes, plan) {
  const wanted = new Map();
  for (const s of toShapes(plan)) {
    const text = JSON.stringify(s);
    wanted.set(text, [...(wanted.get(text) ?? []), s]);
  }
  const remove = [];
  for (const shape of shapes) {
    // each shape compared as this code would write it (a door alone brings a wall's tile with it)
    const found = toShapes(fromShapes([shape])).find((s) => s.kind === shape.kind);
    const left = found && wanted.get(JSON.stringify(found));
    if (left?.length) left.pop(); else remove.push(shape.id);
  }
  return { add: [...wanted.values()].flat(), remove };
}

// ── the stamps' kinds, as the plan needs them ─────────────────────────────

/** Stamps that stand in a wall. */
export const DOORS = new Set(['door', 'double_door', 'secret_door', 'locked_door', 'one_way_door', 'false_door', 'archway', 'portcullis']);

/** The box a stamp covers: [x0, y0, x1, y1] (round all of one that stands at a slant). */
export function stampBox(s) {
  const [w, h] = turnedSize(s);
  return [s.x - w / 2, s.y - h / 2, s.x + w / 2, s.y + h / 2];
}
/** Whether a point is on a stamp. */
function onStamp([px, py], s) {
  const turn = ((s.turn ?? 0) * Math.PI) / 180;
  const [dx, dy] = [px - s.x, py - s.y];
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  return Math.abs(dx * c + dy * n) <= (s.width ?? 1) / 2 + 1e-9 && Math.abs(dy * c - dx * n) <= (s.length ?? 1) / 2 + 1e-9;
}


/** The index of the stamp on top at a point, or -1. */
export function stampAt(plan, point) {
  return plan.stamps.findLastIndex((s) => onStamp(point, s));
}

// ── free outlines ─────────────────────────────────────────────────────────

/** Whether a point lies in an outline. */
export function inside([px, py], points) {
  let found = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [a, b] = points[i];
    const [c, d] = points[j];
    if ((b > py) !== (d > py) && px < ((c - a) * (py - b)) / (d - b) + a) found = !found;
  }
  return found;
}

export function area(points) {
  return Math.abs(points.reduce((sum, [x, y], i) => {
    const [a, b] = points[(i + 1) % points.length];
    return sum + x * b - a * y;
  }, 0) / 2);
}

/** Points along a line, `gap` apart; `closed` runs back to the start. */
export function along(points, gap, closed) {
  const line = closed ? [...points, points[0]] : points;
  const out = [];
  let carry = 0;
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = line[i - 1];
    const [c, d] = line[i];
    const length = Math.hypot(c - a, d - b);
    let t = carry;
    for (; t < length; t += gap) out.push([a + ((c - a) * t) / length, b + ((d - b) * t) / length]);
    carry = t - length;
  }
  if (!closed) out.push([...line[line.length - 1]]);
  return out;
}

const MOST_POINTS = 380;                         // a stored outline holds 400

/** A hand-drawn outline evened out: its points spaced alike and its
 *  shakes softened. */
export function even(points, closed = true) {
  let length = 0;
  for (let i = 1; i < points.length + (closed ? 1 : 0); i += 1) length += dist(points[i - 1], points[i % points.length]);
  const out = along(points, Math.max(0.3, length / MOST_POINTS), closed);
  return out.map((p, i) => {
    if (!closed && (i === 0 || i === out.length - 1)) return p;
    const [a, b] = [out.at(i - 1), out[(i + 1) % out.length]];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
  });
}

/** A straight-sided passage from the middle of one square to the middle of
 *  another, `width` squares wide, reaching past them (`before` the first,
 *  `after` the last) and open at both ends. */
export function strip(a, b, width, before = 0.5, after = before) {
  const [p, q] = [[a[0] + 0.5, a[1] + 0.5], [b[0] + 0.5, b[1] + 0.5]];
  const length = dist(p, q) || 1;
  const [ux, uy] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
  const ends = [[p[0] - ux * before, p[1] - uy * before], [q[0] + ux * after, q[1] + uy * after]];
  const [nx, ny] = [(-uy * width) / 2, (ux * width) / 2];
  const corners = [[ends[0][0] + nx, ends[0][1] + ny], [ends[1][0] + nx, ends[1][1] + ny],
    [ends[1][0] - nx, ends[1][1] - ny], [ends[0][0] - nx, ends[0][1] - ny]];
  return { what: 'passage', points: sided(corners), gaps: ends, doors: [] };
}

/** A round room (an oval in a longer box) filling the box [x0, y0, x1, y1]. */
export function round([x0, y0, x1, y1]) {
  const [rx, ry] = [(x1 - x0) / 2, (y1 - y0) / 2];
  const n = Math.max(16, Math.ceil((Math.PI * (rx + ry)) / 0.4));
  const points = Array.from({ length: n }, (_, i) => {
    const turn = (2 * Math.PI * i) / n;
    return [x0 + rx + rx * Math.cos(turn), y0 + ry + ry * Math.sin(turn)];
  });
  return { what: 'round', points, gaps: [], doors: [] };
}

/** The box an outline fills: [x0, y0, x1, y1]. */
export function boxAround(points) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

/** How wide a straight-sided passage is, from its outline's length and area. */
export function stripWidth({ points }) {
  const half = points.reduce((sum, p, i) => sum + dist(p, points[(i + 1) % points.length]), 0) / 2;
  return (half - Math.sqrt(Math.max(0, half * half - 4 * area(points)))) / 2;
}

/** Whether a point is on floor: a square, a cave or a passage, and not a
 *  column standing in one. */
export function onFloor(plan, point) {
  if (plan.caves.some((c) => c.what === 'rock' && inOutline(point, c))) return false;
  const cell = key(Math.floor(point[0]), Math.floor(point[1]));
  const part = plan.parts.get(cell);
  return (plan.floor.has(cell) && (!part || inside(point, part))) || plan.caves.some((c) => c.what !== 'rock' && inOutline(point, c));
}

/** The nearest place on a cave's edge that shows: {cave, at: [x, y]}, or null. */
export function onCave(plan, point, reach = 0.4) {
  let best = null;
  let near = reach;
  plan.caves.forEach((c, cave) => {
    for (const p of c.points) {
      const d = dist(point, p);
      if (d >= near || plan.floor.has(key(Math.floor(p[0]), Math.floor(p[1])))
        || plan.caves.some((o, i) => i !== cave && o.what !== 'rock' && c.what !== 'rock' && inside(p, o.points))) continue;
      near = d;
      best = { cave, at: p };
    }
  });
  return best;
}

/** An outline with a box taken out of it: the caves that are left. */
export function cut(cave, box) {
  const { points } = cave;
  const [x0, y0, x1, y1] = box;
  const taken = ([x, y]) => x > x0 && x < x1 && y > y0 && y < y1;
  if (points.every(taken)) return [];
  if (cave.what === 'rock') {
    const mid = [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
    return taken(mid) ? [] : [cave];
  }
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const crossed = points.some(taken);
  if (!crossed && corners.every((c) => inside(c, points))) return [cave, { what: 'rock', points: even(corners), gaps: [], doors: [] }];
  if (!crossed && !corners.some((c) => inside(c, points)) && !inside([(x0 + x1) / 2, (y0 + y1) / 2], points)) return [cave];
  // paint what is left on a fine grid and trace round it
  const step = 0.125;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [left, top] = [Math.min(...xs) - step, Math.min(...ys) - step];
  const wide = Math.ceil((Math.max(...xs) - left) / step) + 2;
  const high = Math.ceil((Math.max(...ys) - top) / step) + 2;
  const on = new Uint8Array(wide * high);
  for (let j = 0; j < high; j += 1) {
    for (let i = 0; i < wide; i += 1) {
      const p = [left + (i + 0.5) * step, top + (j + 0.5) * step];
      on[j * wide + i] = !taken(p) && inside(p, points) ? 1 : 0;
    }
  }
  const at = (i, j) => i >= 0 && j >= 0 && i < wide && j < high && on[j * wide + i];
  const next = new Map();
  const step1 = (a, b, c, d) => { const from = key(a, b); next.set(from, [...(next.get(from) ?? []), key(c, d)]); };
  for (let j = 0; j < high; j += 1) {
    for (let i = 0; i < wide; i += 1) {
      if (!at(i, j)) continue;
      if (!at(i, j - 1)) step1(i, j, i + 1, j);
      if (!at(i + 1, j)) step1(i + 1, j, i + 1, j + 1);
      if (!at(i, j + 1)) step1(i + 1, j + 1, i, j + 1);
      if (!at(i - 1, j)) step1(i, j + 1, i, j);
    }
  }
  const out = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop = [];
      for (let from = start, to = next.get(from)?.pop(); to; from = to, to = next.get(from)?.pop()) {
        const [i, j] = xy(to);
        loop.push([left + i * step, top + j * step]);
      }
      if (loop.length < 4 || area(loop) < 0.5) continue;
      const found = even(even(loop));
      const kept = (p) => found.some((q) => dist(q, p) < 0.4);
      out.push({ what: cave.what, points: found, gaps: cave.gaps.filter(kept), doors: cave.doors.filter((d) => kept([d.x, d.y])) });
    }
  }
  return out;
}

/** Water with a box taken out of it. A box in the middle of a pool leaves an
 *  island: the pool in two halves, that run together above and below it. */
export function cutWater(water, box) {
  if (water.what === 'pool') {
    const pool = (c) => ({ what: 'pool', points: c.points, width: 1 });
    const left = cut({ ...water, gaps: [], doors: [], what: 'cave' }, box);
    if (!left.some((c) => c.what === 'rock')) return left.map(pool);
    const mid = (box[0] + box[2]) / 2;
    const FAR = 1e6;
    return [[mid + 0.5, -FAR, FAR, FAR], [-FAR, -FAR, mid - 0.5, FAR]]
      .flatMap((side) => cut(left[0], side)).flatMap((c) => cut(c, box)).filter((c) => c.what !== 'rock').map(pool);
  }
  const runs = [[]];
  for (const p of along(water.points, 0.25, false)) {
    if (inBox(p, box)) runs.push([]); else runs.at(-1).push(p);
  }
  return runs.filter((r) => r.length > 3).map((points) => ({ ...water, points: water.straight ? points : even(points, false) }));
}

/** The index of the water on top at a point, or -1. */
export function waterAt(plan, point) {
  return plan.water.findLastIndex((w) => (w.what === 'pool' ? inOutline(point, w)
    : w.points.some((p) => dist(p, point) <= w.width / 2 + 0.1)));
}

// ── floors and walls ──────────────────────────────────────────────────────

/** Take off walls that would stand inside a cave drawn over them. */
function clearIn(plan, points) {
  const box = boxAround(points);
  for (const [edge, wall] of [...plan.walls]) {
    if (isDoor(wall)) continue;
    const at = middle(edge);
    if (inBox(at, box) && sides(edge).every((c) => plan.floor.has(c)) && inside(at, points)) plan.walls.delete(edge);
  }
}

export function clearCaves(plan) {
  for (const c of plan.caves) if (c.what !== 'rock') clearIn(plan, c.points);
}

/** Squares made floor, walled where they meet rock and open to one
 *  another. A wall already standing between two old floors stays, unless
 *  the new floor runs over it. */
export function dig(plan, cells) {
  const box = new Set(cells.map(([x, y]) => key(x, y)));
  const old = new Set(plan.floor);
  for (const c of box) if (plan.parts.has(c)) old.delete(c);
  clearSlants(plan, [...box].filter((c) => !old.has(c)));
  for (const c of box) { plan.floor.add(c); plan.parts.delete(c); }
  for (const [x, y] of cells) {
    const fresh = !old.has(key(x, y));
    for (const [edge, beyond] of edges(x, y)) {
      if (box.has(beyond)) { if (fresh || !old.has(beyond)) plan.walls.delete(edge); }
      else if (fresh && !old.has(beyond) && !plan.walls.has(edge)) plan.walls.set(edge, 1);
    }
  }
}

/** Squares made rock again, their neighbours walled. */
export function fill(plan, cells) {
  const gone = new Set(cells.map(([x, y]) => key(x, y)));
  for (const c of gone) { plan.floor.delete(c); plan.parts.delete(c); }
  clearSlants(plan, gone);
  for (const [x, y] of cells) {
    for (const [edge, beyond] of edges(x, y)) {
      if (!plan.floor.has(beyond)) plan.walls.delete(edge); else if (!plan.walls.has(edge)) plan.walls.set(edge, 1);
    }
  }
  plan.stamps = plan.stamps.filter((s) => !gone.has(key(Math.floor(s.x), Math.floor(s.y))));
}

/** A passage one square wide along `path`: walled down its sides, open at
 *  its ends. Known walls stay. */
export function hall(plan, path) {
  const old = new Set(plan.floor);
  const before = new Map(plan.walls);
  clearSlants(plan, path.map((c) => key(...c)));
  for (const [x, y] of path) { const c = key(x, y); plan.floor.add(c); if (plan.parts.delete(c)) old.delete(c); }
  for (const [x, y] of path) {
    if (!old.has(key(x, y))) for (const [edge] of edges(x, y)) if (!before.has(edge)) plan.walls.set(edge, 1);
  }
  const between = (a, b) => edges(...a).find(([, c]) => c === key(...b))[0];
  const open = (edge) => { if (!isDoor(before.get(edge))) plan.walls.delete(edge); };
  for (let i = 1; i < path.length; i += 1) open(between(path[i - 1], path[i]));
  if (path.length < 2) return;
  for (const [end, next] of [[path[0], path[1]], [path.at(-1), path.at(-2)]]) {
    if (!old.has(key(...end))) open(between(end, [2 * end[0] - next[0], 2 * end[1] - next[1]]));
  }
}

/** Every square walled in, seen from outside the map. */
function enclosed(walls) {
  if (!walls.size) return new Set();
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const edge of walls.keys()) {
    const [, x, y] = parseEdge(edge);
    x0 = Math.min(x0, x - 1); y0 = Math.min(y0, y - 1); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  const out = new Set([key(x0, y0)]);
  const queue = [[x0, y0]];
  while (queue.length) {
    for (const [edge, beyond] of edges(...queue.pop())) {
      const [a, b] = xy(beyond);
      if (a < x0 || b < y0 || a > x1 || b > y1 || out.has(beyond) || walls.has(edge)) continue;
      out.add(beyond);
      queue.push([a, b]);
    }
  }
  return new Set(cellsIn([[x0, y0], [x1, y1]]).map((c) => key(...c)).filter((c) => !out.has(c)));
}

/** Walls along these edges; a ring of them closed on open paper is a room. */
export function build(plan, list) {
  const before = enclosed(plan.walls);
  for (const edge of list) if (!plan.walls.has(edge)) plan.walls.set(edge, 1);
  for (const c of enclosed(plan.walls)) if (!before.has(c)) plan.floor.add(c);
}

/** Whether an open edge is a doorway: shut in on both sides, so the
 *  spaces it joins are two. */
function narrow(plan, edge) {
  const [way, x, y] = parseEdge(edge);
  const shut = (n) => plan.walls.has(n) || !sides(n).every((c) => plan.floor.has(c));
  return way === 'h' ? shut(`h${key(x - 1, y)}`) && shut(`h${key(x + 1, y)}`) : shut(`v${key(x, y - 1)}`) && shut(`v${key(x, y + 1)}`);
}

function spread(cell, through) {
  const found = new Set([cell]);
  const queue = [cell];
  while (queue.length) {
    for (const [edge, beyond] of edges(...xy(queue.pop()))) {
      if (!found.has(beyond) && through(edge, beyond)) { found.add(beyond); queue.push(beyond); }
    }
  }
  return found;
}

/** The open space round a square, stopping at doorways: one square in a passage. */
export function space(plan, cell) {
  return spread(cell, (edge, beyond) => plan.floor.has(beyond) && !plan.walls.has(edge) && !narrow(plan, edge));
}

/** The room a square is in, without what opens off it; or the passage. */
export function roomOf(plan, cell) {
  const room = space(plan, cell);
  if (room.size > 1) return room;
  return spread(cell, (edge, beyond) => plan.floor.has(beyond) && !plan.walls.has(edge) && space(plan, beyond).size === 1);
}

/** Everything a square is joined to, through openings and doors. */
export function joined(plan, cell) {
  return spread(cell, (edge, beyond) => plan.floor.has(beyond) && (!plan.walls.has(edge) || isDoor(plan.walls.get(edge))));
}

const slide = (points, dx, dy) => { for (const p of points) { p[0] += dx; p[1] += dy; } };

/** What stands on these squares, to move with them. */
function carried(plan, cells) {
  const on = (thing) => cells.has(key(Math.floor(thing.x), Math.floor(thing.y)));
  const under = (w) => w.points.filter(([x, y]) => cells.has(key(Math.floor(x), Math.floor(y)))).length > w.points.length / 2;
  return { stamps: plan.stamps.filter(on), labels: plan.labels.filter(on), water: plan.water.filter(under) };
}

/** Moves a room (`from`, squares) to `to` by (dx, dy), or trims it to `to`
 *  where it stands. Whatever opened into it is stretched, shortened or slid
 *  to stay joined. False when there is no space, and nothing is to be used
 *  of the plan then. */
export function reshape(plan, from, to, dx, dy) {
  for (const c of to) {
    if (!onPaper(...xy(c)) || (plan.floor.has(c) && !from.has(c) && space(plan, c).size > 1)) return false;
  }
  const keep = [];
  const joints = [];
  for (const c of from) {
    const [x, y] = xy(c);
    const there = edges(x + dx, y + dy);
    edges(x, y).forEach(([edge, beyond], i) => {
      const wall = plan.walls.get(edge);
      if (!from.has(beyond) && plan.floor.has(beyond)) {
        if (wall !== 1) joints.push({ at: xy(beyond), way: i ^ 1, wall });
      } else if (to.has(key(x + dx, y + dy)) && (!from.has(beyond) || to.has(there[i][1]))) keep.push([...there[i], wall]);
    });
  }
  const was = { slants: plan.slants, parts: new Map(plan.parts) };
  const { stamps, labels, water } = carried(plan, from);
  plan.stamps = plan.stamps.filter((s) => !stamps.includes(s));
  fill(plan, [...from].map(xy));
  for (const c of to) plan.floor.add(c);
  for (const c of to) for (const [edge, beyond] of edges(...xy(c))) if (to.has(beyond)) plan.walls.delete(edge); else plan.walls.set(edge, 1);
  const put = (edge, wall) => { if (wall) plan.walls.set(edge, wall); else plan.walls.delete(edge); };
  for (const [edge, beyond, wall] of keep) if (to.has(beyond) || !plan.floor.has(beyond)) put(edge, wall);
  plan.stamps.push(...stamps.map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })).filter((s) => to.has(key(Math.floor(s.x), Math.floor(s.y)))));
  for (const l of labels) { l.x += dx; l.y += dy; }
  for (const w of water) slide(w.points, dx, dy);
  const dug = new Set();
  for (const { at, way, wall } of joints) {
    const [a, b] = WAYS[way];
    const ahead = (c) => edges(...c)[way][0];
    let c = at;
    if (to.has(key(...c))) {                     // the room came over the passage: shorter now
      while (to.has(key(...c))) c = [c[0] - a, c[1] - b];
      if (plan.floor.has(key(...c))) put(ahead(c), wall);
      continue;
    }
    const path = [];
    let met = false;
    for (let p = [at[0] + a, at[1] + b]; onPaper(...p); p = [p[0] + a, p[1] + b]) {
      if (to.has(key(...p))) { met = true; break; }
      if (plan.floor.has(key(...p)) && !dug.has(key(...p))) break;
      path.push(p);
    }
    const slid = [at[0] + dx, at[1] + dy];
    if (met) {                                   // the room went on: longer now
      for (const p of path) {
        plan.floor.add(key(...p));
        dug.add(key(...p));
        for (const [edge] of edges(...p)) if (!plan.walls.has(edge)) plan.walls.set(edge, 1);
      }
      for (const p of [at, ...path]) plan.walls.delete(ahead(p));
      put(ahead(path.at(-1) ?? at), wall);
    } else if (plan.floor.has(key(...slid)) && !to.has(key(...slid)) && to.has(key(slid[0] + a, slid[1] + b))) put(ahead(slid), wall);
    else if (!plan.floor.has(key(at[0] + a, at[1] + b))) plan.walls.delete(ahead(at));
  }
  for (const c of dug) for (const [edge, beyond] of edges(...xy(c))) if (dug.has(beyond)) plan.walls.delete(edge);
  carrySlants(plan, was, from, to, dx, dy);
  return true;
}

/** Moves everything joined to a square by (dx, dy); false when it won't go. */
export function shift(plan, cell, dx, dy) {
  const from = joined(plan, cell);
  const to = [...from].map((c) => { const [x, y] = xy(c); return key(x + dx, y + dy); });
  if (to.some((c) => !onPaper(...xy(c)) || (plan.floor.has(c) && !from.has(c)))) return false;
  const walls = [];
  for (const c of from) {
    const [x, y] = xy(c);
    edges(x, y).forEach(([edge], i) => { if (plan.walls.has(edge)) walls.push([edges(x + dx, y + dy)[i][0], plan.walls.get(edge)]); });
  }
  const { stamps, labels, water } = carried(plan, from);
  for (const w of water) slide(w.points, dx, dy);
  for (const c of from) {
    plan.floor.delete(c);
    for (const [edge, beyond] of edges(...xy(c))) if (from.has(beyond) || !plan.floor.has(beyond)) plan.walls.delete(edge); else if (isDoor(plan.walls.get(edge))) plan.walls.set(edge, 1);
  }
  for (const c of to) plan.floor.add(c);
  for (const [edge, wall] of walls) plan.walls.set(edge, wall);
  for (const thing of [...stamps, ...labels]) { thing.x += dx; thing.y += dy; }
  carrySlants(plan, { slants: plan.slants, parts: plan.parts }, from, new Set(to), dx, dy);
  return true;
}

/** The straight stretch of wall an edge is part of, for pulling it. */
export function stretch(plan, edge) {
  const [way, x, y] = parseEdge(edge);
  const at = (i, over = 0) => (way === 'h' ? `h${key(x + i, y + over)}` : `v${key(x + over, y + i)}`);
  const [first, second] = sides(edge);
  const inner = plan.floor.has(first) && plan.floor.has(second);
  const side = plan.floor.has(second) ? 1 : 0;
  const goesOn = (i, dir) => {
    const cells = sides(at(i));
    if (inner) return plan.walls.has(at(i)) && cells.every((c) => plan.floor.has(c));
    if (!plan.floor.has(cells[side])) return false;
    const [cx, cy] = xy(cells[side]);
    const back = way === 'h' ? `v${key(dir > 0 ? cx : cx + 1, cy)}` : `h${key(cx, dir > 0 ? cy : cy + 1)}`;
    return !plan.walls.has(back);
  };
  let [lo, hi] = [0, 0];
  while (goesOn(hi + 1, 1)) hi += 1;
  while (goesOn(lo - 1, -1)) lo -= 1;
  while (hi > 0 && !plan.walls.has(at(hi))) hi -= 1;
  while (lo < 0 && !plan.walls.has(at(lo))) lo += 1;
  return { way, lo, hi, side, inner, at };
}

/** Pulls a stretch of wall `by` squares: right or down when more than 0. A
 *  wall stops at the next room, and never uses up its own. */
export function pull(plan, run, by) {
  const { lo, hi, side, inner, at } = run;
  const dir = Math.sign(by);
  const cell = (i, over) => sides(at(i, over))[1];      // the square past the line at `over`
  const growing = !inner && (side ? dir < 0 : dir > 0);
  let reach = 0;
  while (reach !== by) {
    const next = reach + dir;
    let clear = true;
    for (let i = lo; i <= hi; i += 1) {
      const open = !plan.walls.has(at(i));
      const over = cell(i, dir > 0 ? reach : next);
      if (growing) {
        if (!onPaper(...xy(over)) || (plan.floor.has(over) && !open)) clear = false;
      } else if (!plan.floor.has(cell(i, dir > 0 ? next : next - 1)) || plan.walls.has(at(i, next))) clear = false;
    }
    if (!clear) break;
    reach = next;
  }
  if (!reach) return false;
  const was = [];
  for (let i = lo; i <= hi; i += 1) was.push(plan.walls.get(at(i)));
  if (inner) {
    for (let i = lo; i <= hi; i += 1) plan.walls.delete(at(i));
    was.forEach((wall, i) => { if (wall) plan.walls.set(at(lo + i, reach), wall); });
    // part of a longer wall: a side at each end joins it to the rest
    for (const [i, end] of [[lo - 1, lo], [hi + 1, hi + 1]]) {
      if (!plan.walls.has(at(i)) || !sides(at(i)).every((c) => plan.floor.has(c))) continue;
      const [, x, y] = parseEdge(at(end));
      for (let r = Math.min(0, reach); r < Math.max(0, reach); r += 1) {
        const edge = run.way === 'h' ? `v${key(x, y + r)}` : `h${key(x + r, y)}`;
        if (!plan.walls.has(edge)) plan.walls.set(edge, 1);
      }
    }
    return true;
  }
  if (growing) {
    // dug from the row inside the wall to the row inside where it now stands
    const inside1 = side ? 0 : -1;
    dig(plan, cellsIn([xy(cell(lo, inside1)), xy(cell(hi, side ? reach : reach - 1))]));
    was.forEach((wall, i) => { if (wall) plan.walls.set(at(lo + i, reach), wall); else plan.walls.delete(at(lo + i, reach)); });
    return true;
  }
  const beyond = (i) => plan.floor.has(sides(at(i))[1 - side]);
  const gone = [];
  for (let i = lo; i <= hi; i += 1) {
    if (!was[i - lo] && beyond(i)) continue;     // a passage in reaches on to meet the wall
    for (let r = Math.min(0, reach); r < Math.max(0, reach); r += 1) gone.push(xy(cell(i, r)));
  }
  fill(plan, gone);
  was.forEach((wall, i) => {
    if (isDoor(wall)) plan.walls.set(at(lo + i, reach), wall);
    else if (!wall && !beyond(lo + i)) plan.walls.delete(at(lo + i, reach));
  });
  return true;
}

/** Puts a changed plan right: doors only where there is a wall to hold
 *  them, and never one over another. */
export function tidy(plan) {
  // a passage's open end that something now joins is open no more
  for (const c of plan.caves) {
    if (c.what !== 'passage') continue;
    c.gaps = c.gaps.filter(([x, y]) => ![[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([a, b]) => plan.floor.has(key(Math.floor(x + a), Math.floor(y + b)))));
  }
  const taken = new Set();
  for (const [edge, wall] of [...plan.walls].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!isDoor(wall)) continue;
    const span = doorEdges(edge, wall);
    let width = 0;
    while (width < span.length && plan.walls.has(span[width]) && !taken.has(span[width]) && (!width || !isDoor(plan.walls.get(span[width])))) width += 1;
    if (!width) { plan.walls.set(edge, 1); continue; }
    if (width < span.length) plan.walls.set(edge, { ...wall, width });
    for (const e of span.slice(0, width)) taken.add(e);
  }
  return plan;
}

/** The edge within reach of a point that suits, nearest first, or null. */
export function near(point, suits, reach = 0.45) {
  let best = null;
  let most = reach;
  for (const [edge] of edges(Math.floor(point[0]), Math.floor(point[1]))) {
    const [way, x, y] = parseEdge(edge);
    const d = Math.abs(way === 'h' ? point[1] - y : point[0] - x);
    if (d < most && suits(edge)) { best = edge; most = d; }
  }
  return best;
}

/** The door an edge is part of: [the edge that holds it, the door], or null. */
export function doorOn(plan, edge) {
  const [way, x, y] = parseEdge(edge);
  for (let i = 0; i < 6; i += 1) {
    const from = way === 'h' ? `h${key(x - i, y)}` : `v${key(x, y - i)}`;
    const wall = plan.walls.get(from);
    if (isDoor(wall) && (wall.width ?? 1) > i) return [from, wall];
  }
  return null;
}
