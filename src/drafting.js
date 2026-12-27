// What a stroke on the map means: each tool turns a drag or a tap into a change to the plan (plan.js), shows
// it as it is drawn, and offers the other things it could have meant. It
// touches no page and handles no events: you feed it points, in squares.
//
// A `Stroke` follows one gesture on a plan that stays as it was. While the
// pointer moves, `shows()` answers what to draw; `finish()` answers what was
// drawn: {options, picked, note}. Each option is {name, says, plan, on, more}:
// what it is called (`says`: in words, when its name is a sign), the whole plan as that reading leaves it, whether it is a switch that is `on`
// (undefined for one of a choice), and `more()`, the options to offer once
// it is picked, when they differ. `note` is said when nothing came of it.

import {
  DOORS, area, build, cellsIn, clearCaves, copy, cut, cutWater, dig, dist, doorEdges, doorOn, edges, even, fill, hall, inside, isDoor,
  key, middle, near, onCave, onFloor, onPaper, parseEdge, pull, reshape, ring, roomOf, round, boxAround, ser, shift, sided, sides, space, stampAt, stampBox,
  stretch, strip, tidy, waterAt, xy, BOX,
} from './plan.js';
import { buildSlants, cornerOf, cutCorner, cutFrom, floorBeside, nearSlant, pieces, rubSlant, samePiece, seat } from './slants.js';
import { flood, lakeIn, roundIn, squareIn } from './lakes.js';
import { bodyOf } from './water.js';
import { STAMP_NAMES, TRAPPABLE, WIDEST_DOOR, TURNED } from './stamps.js';

/** A move shorter than this (in squares) is a tap. */
export const TAP = 0.35;

const clamp = ([x, y]) => [Math.max(BOX[0], Math.min(BOX[2] - 0.001, x)), Math.max(BOX[1], Math.min(BOX[3] - 0.001, y))];
export const cellAt = (p) => clamp(p).map(Math.floor);
const corner = (p) => [Math.max(BOX[0], Math.min(BOX[2], Math.round(p[0]))), Math.max(BOX[1], Math.min(BOX[3], Math.round(p[1])))];
const sizeOf = ([a, b]) => [Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1];
const around = ([a, b]) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1];

/** The option each of `list` makes of `plan`: {name, apply(plan)} → {name,
 *  plan}. The picked one is kept, and any that comes out the same as an
 *  earlier one is dropped. */
export function offer(plan, list, picked = 0) {
  const seen = new Set();
  const out = new Map();
  for (const option of [list[picked], ...list.filter((_, i) => i !== picked)]) {
    const next = copy(plan);
    if (option.apply(next) === false) continue;
    tidy(next);
    const text = ser(next);
    if (option.on === undefined && seen.has(text)) continue;
    seen.add(text);
    out.set(option, { name: option.name, says: option.says, plan: next, on: option.on, more: option.more && (() => option.more(next)) });
  }
  const options = list.filter((o) => out.has(o)).map((o) => out.get(o));
  return { options, picked: Math.max(0, options.indexOf(out.get(list[picked]))), note: '' };
}

// ── a box of floor ────────────────────────────────────────────────────────

/** What a box of squares can become, best first. `slant`: the squares the
 *  drag began and ended on, for a passage that runs straight between them. */
export function boxOptions(plan, box, { feet = 10, slant = null } = {}) {
  const [w, h] = sizeOf(box);
  const [x, y] = around(box);
  const all = cellsIn(box);
  const inBox = new Set(all.map((c) => key(...c)));
  const fresh = all.filter((c) => !plan.floor.has(key(...c)) || plan.parts.has(key(...c)));
  const isNew = new Set(fresh.map((c) => key(...c)));
  const some = all.length > fresh.length;
  const outline = ring(box);
  const one = w * h === 1;
  const wall = (t, edge) => { if (!t.walls.has(edge)) t.walls.set(edge, 1); };

  const room = (join) => (t) => {
    if (fresh.length) dig(t, all);
    if (!join && some) for (const edge of [...t.walls.keys()]) if (sides(edge).every((c) => inBox.has(c))) t.walls.delete(edge);
    if (!join || !fresh.length) for (const edge of outline) wall(t, edge);
    clearCaves(t);
  };
  const across = w >= h;
  const passage = (t) => {
    const lanes = across ? h : w;
    const long = across ? w : h;
    for (let i = 0; i < lanes; i += 1) hall(t, Array.from({ length: long }, (_, j) => (across ? [x + j, y + i] : [x + i, y + j])));
    for (let i = 1; i < lanes; i += 1) {
      for (let j = 0; j < long; j += 1) {
        const edge = across ? `h${key(x + j, y + i)}` : `v${key(x + i, y + j)}`;
        if (!plan.walls.has(edge)) t.walls.delete(edge);
      }
    }
    // a bend: the end left open before it turned is closed
    if (lanes === 1) {
      for (const c of [[x, y], [x + w - 1, y + h - 1]]) {
        if (!plan.floor.has(key(...c))) continue;
        const level = (edge) => (edge[0] === 'h') === across;
        if (!edges(...c).filter(([e]) => !level(e)).every(([e]) => plan.walls.has(e))) continue;
        for (const [edge, beyond] of edges(...c)) if (level(edge) && !plan.floor.has(beyond) && !t.floor.has(beyond)) wall(t, edge);
      }
    }
    clearCaves(t);
  };

  if (!fresh.length) {
    const inner = [...plan.walls.keys()].filter((edge) => sides(edge).every((c) => inBox.has(c)));
    const rock = (t) => fill(t, all);
    const leave = { name: 'Leave as floor', apply: () => {} };
    const open = inner.length ? [{ name: 'Open it up', apply: (t) => { for (const edge of inner) t.walls.delete(edge); } }] : [];
    if (one) return [...open, leave, { name: 'Pillar', apply: rock }, { name: 'Closet', apply: room(true) }];
    return [...open, { name: 'Walled room', apply: room(true) }, ...trimmed(plan, all, inBox), { name: 'Solid rock', apply: rock }, leave];
  }

  // where the new floor meets the old: open already, or through a wall
  const meets = (t) => {
    const open = [];
    const shared = [];
    for (const c of fresh) {
      for (const [edge, beyond] of edges(...c)) {
        if (!plan.floor.has(beyond)) continue;
        if (!t.walls.has(edge)) open.push(edge); else if (t.walls.get(edge) === 1) shared.push(edge);
      }
    }
    return { open, shared };
  };
  const tried = (apply) => { const t = copy(plan); apply(t); return meets(t); };
  const hadDoor = fresh.some((c) => edges(...c).some(([edge, beyond]) => plan.floor.has(beyond) && doorOn(plan, edge)));
  const whole = all.some((c) => {
    if (!plan.floor.has(key(...c))) return false;
    const r = roomOf(plan, key(...c));
    return r.size > 1 && [...r].every((q) => inBox.has(q));
  });
  const withDoor = (apply) => (t) => {
    apply(t);
    const { open, shared } = meets(t);
    let at = open;
    if (!at.length && shared.length) {
      // one door, in the middle of the longest wall shared with one room
      const walls = new Map();
      for (const edge of shared) {
        const beyond = sides(edge).find((c) => !isNew.has(c));
        const which = `${[...roomOf(plan, beyond)].sort()[0]}${edge[0]}`;
        walls.set(which, [...(walls.get(which) ?? []), edge]);
      }
      const longest = [...walls.values()].sort((a, b) => b.length - a.length)[0];
      at = [longest[longest.length >> 1]];
    }
    for (const edge of at) t.walls.set(edge, { name: 'door', width: 1, flip: false, trapped: false });
  };
  const half = { name: `${feet / 2}′ wide`, apply: (t) => {
    if (!slant) return;
    const [from, to] = across ? [[x, y], [x + w - 1, y]] : [[x, y], [x, y + h - 1]];
    t.caves.push(reaching(plan, from, to, 0.5));
    clearCaves(t);
  } };

  if (Math.min(w, h) === 1 && !one) {
    const { open, shared } = tried(passage);
    return [
      { name: 'Passage', apply: passage },
      ...(open.length || (shared.length && !hadDoor) ? [{ name: open.length > 1 ? 'With doors' : open.length ? 'With a door' : 'Door to next room', apply: withDoor(passage) }] : []),
      { name: open.length ? 'Far end closed' : 'Both ends closed', apply: (t) => {
        passage(t);
        for (const c of fresh) for (const [edge, beyond] of edges(...c)) if (!t.floor.has(beyond)) wall(t, edge);
      } },
      ...(open.length ? [{ name: 'Not connected', apply: room(false) }] : []),
      ...(slant && !some ? [half] : []),
    ];
  }
  const { open, shared } = tried(room(true));
  const out = [{ name: some ? 'Joined' : 'Room', apply: room(true) }];
  if (!some && shared.length) {
    out.push({ name: 'Open to next room', apply: (t) => {
      room(true)(t);
      for (const c of fresh) for (const [edge, beyond] of edges(...c)) if (plan.floor.has(beyond)) t.walls.delete(edge);
    } });
  }
  if (!some && (open.length ? open.length < 3 : shared.length && !hadDoor)) {
    out.push({ name: open.length > 1 ? 'With doors' : 'With a door', apply: withDoor(room(true)) });
  }
  if ((some || open.length) && !whole) {
    out.push({ name: 'Not connected', apply: (t) => { room(false)(t); for (const edge of meets(t).open) t.walls.set(edge, 1); } });
  }
  if (Math.min(w, h) > 1) {
    out.push({ name: 'Round room', apply: (t) => {
      t.caves.push(round([x, y, x + w, y + h]));
      clearCaves(t);
    } });
  }
  if (!one && Math.min(w, h) < 4 && Math.max(w, h) >= 2 * Math.min(w, h)) out.push({ name: 'Wide passage', apply: passage });
  if (slant && Math.min(w, h) > 1) out.splice(1, 0, diagonalOption(plan, slant[0], slant[1], [out[0]], feet));
  return out;
}

// ── a passage at a slant ──────────────────────────────────────────────────

const PLAIN = { width: 1, shut: false, door: null };

/** A passage straight between two squares, its sides run on to the walls it
 *  meets: {cave, joined (it reaches a floor)}. `shut`: its loose ends are
 *  closed; `door`: the door standing at the end it is joined by. */
function diagonal(plan, a, b, { width, shut, door: hung }) {
  const [p, q] = [[a[0] + 0.5, a[1] + 0.5], [b[0] + 0.5, b[1] + 0.5]];
  const length = dist(p, q) || 1;
  const [ux, uy] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
  const at = (d, side) => [p[0] + ux * d - uy * side, p[1] + uy * d + ux * side];
  const half = length / 2;
  // from the middle out one way: how far each side goes before it is over floor
  const run = (dir) => {
    const reaches = (side, most) => { for (let d = 0.3; d <= half + most; d += 0.02) if (onFloor(plan, at(half + dir * d, side))) return d; return null; };
    const ends = [1, -1].map((side) => reaches(side * 0.49 * width, 0.5 + 1.15 * width));
    const [ex, ey] = dir < 0 ? p : q;
    const beside = [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => onFloor(plan, [ex + i, ey + j])));
    const mid = reaches(0, beside ? 1.25 : 0.8);
    if (mid === null && !(beside && ends.some((d) => d !== null))) return { meets: false, to: [half + 0.5, half + 0.5] };
    const least = Math.max(...ends.filter((d) => d !== null), mid ?? 0);
    return { meets: true, to: ends.map((d) => (d ?? least) + 0.12) };
  };
  const [back, on] = [run(-1), run(1)];
  const h = width / 2;
  const corners = [at(half - back.to[0], h), at(half + on.to[0], h), at(half + on.to[1], -h), at(half - back.to[1], -h)];
  const gaps = [];
  if (!back.meets && !shut) gaps.push(at(-0.5, 0));
  if (!on.meets && !shut) gaps.push(at(length + 0.5, 0));
  const doors = [];
  if (hung) {
    const [end, dir] = back.meets ? [back, -1] : [on, 1];
    const [x, y] = at(half + dir * Math.max(0, Math.min(...end.to) - 0.35), 0);
    doors.push({ ...hung, x, y, turn: Math.round((Math.atan2(ux, -uy) * 180) / Math.PI) });
  }
  return { cave: { what: 'passage', points: sided(corners), gaps, doors }, joined: back.meets || on.meets };
}

/** Where a slanted passage would start beside a room but run on past its
 *  corner: the end square is dug whole and opened to the room, [square, edge]. */
function landings(plan, a, b) {
  const l = dist(a, b) || 1;
  return [[a, -1], [b, 1]].flatMap(([c, dir]) => {
    const mid = [c[0] + 0.5, c[1] + 0.5];
    const [ux, uy] = [((b[0] - a[0]) / l) * dir, ((b[1] - a[1]) / l) * dir];
    if (onFloor(plan, mid)) return [];
    for (let d = 0.3; d <= 1.25; d += 0.02) if (onFloor(plan, [mid[0] + ux * d, mid[1] + uy * d])) return [];
    const beside = edges(...c).filter(([, beyond]) => plan.floor.has(beyond)).map(([edge, beyond]) => {
      const [x, y] = xy(beyond);
      return { edge, ahead: (x - c[0]) * ux + (y - c[1]) * uy };
    }).filter((e) => e.ahead > 0.1).sort((p, q) => q.ahead - p.ahead);
    return beside.length ? [[c, beside[0].edge]] : [];
  });
}

const layDiagonal = (plan, a, b, how = PLAIN) => (t) => {
  for (const [c, edge] of landings(plan, a, b)) { dig(t, [c]); t.walls.delete(edge); }
  const { cave } = diagonal(t, a, b, how);
  // an open end beside it is shut: the new passage opens it where they meet
  const hits = (p) => inside(p, cave.points) || cave.points.some((q) => dist(p, q) < 0.75);
  for (const c of t.floor) for (const [edge, beyond] of edges(...xy(c))) {
    if (t.floor.has(beyond) || t.walls.has(edge)) continue;
    const [way, x, y] = parseEdge(edge);
    if (hits(middle(edge)) || [0.1, 0.9].some((s) => inside(way === 'h' ? [x + s, y] : [x, y + s], cave.points))) t.walls.set(edge, 1);
  }
  for (const c of t.caves) c.gaps = c.gaps.filter((g) => !hits(g));
  t.caves.push(cave);
  clearCaves(t);
};

/** The slanted passage as a choice, with its own switches once picked.
 *  `others`: the choices to offer before it. */
function diagonalOption(plan, a, b, others, feet) {
  const met = diagonal(plan, a, b, PLAIN).joined || landings(plan, a, b).length > 0;
  const make = (how) => ({ name: 'Diagonal passage', apply: layDiagonal(plan, a, b, how), more: () => {
    const flip = (name, on, change) => ({ ...make({ ...how, ...change }), name, on });
    return offer(plan, [...others, make(how),
      flip(met ? 'Door' : 'Door at the end', Boolean(how.door), { door: how.door ? null : door('door') }),
      flip(`${feet / 2}′ wide`, how.width === 0.5, { width: how.width === 0.5 ? 1 : 0.5 }),
      flip(met ? 'Far end closed' : 'Both ends closed', how.shut, { shut: !how.shut })], others.length);
  } });
  return make(PLAIN);
}

/** A straight-sided passage between two squares, reaching over the wall of
 *  whatever floor stands beyond an end. */
function reaching(plan, a, b, width) {
  const [ux, uy] = [b[0] - a[0], b[1] - a[1]].map((v) => v / (dist(a, b) || 1));
  const beyond = (c, dir) => onFloor(plan, [c[0] + 0.5 + ux * dir * 0.8, c[1] + 0.5 + uy * dir * 0.8]);
  return strip(a, b, width, 0.5, beyond(a, -1) ? 0.65 : 0.5, beyond(b, 1) ? 0.65 : 0.5);
}

/** A box inside a bigger room, along two of its walls: the size it really is. */
function trimmed(plan, all, inBox) {
  const room = roomOf(plan, key(...all[0]));
  if (room.size <= all.length || !all.every((c) => room.has(key(...c)))) return [];
  const onWall = (way) => all.some((c) => !inBox.has(edges(...c)[way][1])) && all.every((c) => {
    const [edge, beyond] = edges(...c)[way];
    return inBox.has(beyond) || plan.walls.has(edge) || !plan.floor.has(beyond) || !room.has(beyond);
  });
  return (onWall(0) || onWall(1)) && (onWall(2) || onWall(3)) ? [{ name: 'Room is this size', apply: (t) => reshape(t, room, inBox, 0, 0) }] : [];
}

// ── doors and openings ────────────────────────────────────────────────────

const door = (name, more = {}) => ({ name, width: 1, flip: false, trapped: false, ...more });

/** Whether a wall carries on from either end of an edge: an opening left in it. */
function besideWall(plan, edge) {
  const [way, x, y] = parseEdge(edge);
  return way === 'h' ? plan.walls.has(`h${key(x - 1, y)}`) || plan.walls.has(`h${key(x + 1, y)}`)
    : plan.walls.has(`v${key(x, y - 1)}`) || plan.walls.has(`v${key(x, y + 1)}`);
}

const holdsDoor = (plan) => (edge) => {
  const [a, b] = sides(edge).map((c) => plan.floor.has(c));
  return plan.walls.has(edge) || a !== b || (a && b && besideWall(plan, edge));
};

/** The edge a door would go in at a point: the wall near it, or across the
 *  passage it is in. */
function doorEdge(plan, p) {
  const c = cellAt(p);
  const e = edges(...c);
  if (plan.floor.has(key(...c))) {
    for (const [a, b, first, last] of [[0, 1, 2, 3], [2, 3, 0, 1]]) {
      if (!plan.walls.has(e[a][0]) || !plan.walls.has(e[b][0])) continue;
      const level = a === 0;
      if (Math.abs((level ? p[1] - c[1] : p[0] - c[0]) - 0.5) < 0.3) {
        return (level ? p[0] - c[0] : p[1] - c[1]) < 0.5 ? e[first][0] : e[last][0];
      }
    }
  }
  return near(p, holdsDoor(plan), 0.5);
}

/** Take the door off an edge, leaving `wall` along the whole of it. */
function undoor(t, edge, wall = 1) {
  const found = doorOn(t, edge);
  for (const e of found ? doorEdges(...found) : [edge]) if (wall) t.walls.set(e, wall); else t.walls.delete(e);
}

/** Put a door in edges of one line. */
function hang(t, list, what) {
  for (const edge of list) undoor(t, edge);
  for (const edge of list) t.walls.set(edge, 1);
  t.walls.set(list[0], { ...what, width: list.length });
}

/** The choices for a wall touched at `edge`. `want`: the door asked for
 *  ({name, flip}), with the edges it is to stand in. */
function wallOptions(plan, edge, want = null, list = [edge]) {
  const found = doorOn(plan, edge);
  const old = found?.[1] ?? null;
  const span = want ? list : found ? doorEdges(...found) : [edge];
  const inner = sides(edge).every((c) => plan.floor.has(c));
  const open = { name: inner ? 'Opening' : 'Way out', apply: (t) => { for (const e of span) undoor(t, e, 0); } };
  const shut = { name: 'Plain wall', apply: (t) => { for (const e of span) undoor(t, e); } };
  const put = (what) => ({ name: STAMP_NAMES[what.name], what, apply: (t) => hang(t, span, what), more: () => switches(what) });
  const names = want ? [want.name] : [...new Set(['door', 'secret_door', 'locked_door', ...(old ? [old.name] : [])])];
  const switches = (what) => (t) => {
    const at = names.includes(what.name) ? names.indexOf(what.name) + 1 : 1;
    return offer(plan, [open, ...names.map((n) => put(n === what.name ? what : { ...what, name: n, flip: false })), shut,
      ...(what.name === 'one_way_door' ? [{ name: 'Other way', on: Boolean(what.flip), apply: (s) => hang(s, span, { ...what, flip: !what.flip }), more: () => switches({ ...what, flip: !what.flip }) }] : []),
      ...(TRAPPABLE.has(what.name) ? [{ name: 'Trapped', on: Boolean(what.trapped), apply: (s) => hang(s, span, { ...what, trapped: !what.trapped }), more: () => switches({ ...what, trapped: !what.trapped }) }] : []),
    ].map((o) => ({ ...o, more: o.more && ((next) => o.more()(next)) })), at);
  };
  if (want) return switches(door(want.name, { flip: want.flip, trapped: old?.name === want.name && old.trapped }))(plan);
  if (old) return switches(old)(plan);
  const list2 = [open, ...names.map((n) => put(door(n))), shut].map((o) => ({ ...o, more: o.more && ((next) => o.more()(next)) }));
  return offer(plan, list2, plan.walls.has(edge) ? 0 : 1);
}

/** The choices for a place on a slanted wall. */
function slantOptions(plan, { i, t: along }, want = null) {
  const here = plan.slants[i];
  const hereIn = (list) => list.find((v) => Math.abs((v.at ?? v) - spot) * dist(here.a, here.b) <= 0.9);
  const spot = seat(here, along);
  const old = hereIn(here.doors) ?? null;
  const at = old?.at ?? hereIn(here.gaps) ?? spot;
  const put = (what) => (t) => {
    const s = t.slants[i];
    s.open = false;
    s.gaps = s.gaps.filter((g) => !hereIn([g]));
    s.doors = s.doors.filter((d) => !hereIn([d]));
    if (what === 'gap') s.gaps.push(at); else if (what) s.doors.push({ ...what, at });
  };
  const names = want ? [want.name] : [...new Set(['door', 'secret_door', 'locked_door', ...(old ? [old.name] : [])])];
  const choose = (what) => {
    const list = [{ name: floorBeside(plan, here).every(Boolean) ? 'Opening' : 'Way out', apply: put('gap') },
      ...names.map((n) => { const d = what?.name === n ? what : door(n); return { name: STAMP_NAMES[n], apply: put(d), more: () => choose(d) }; }),
      { name: 'Plain wall', apply: put(null) }];
    if (cutFrom(plan, here)) list.push({ name: 'Square the corner', apply: (t) => rubSlant(t, here) });
    if (what?.name === 'one_way_door') list.push({ name: 'Other way', on: what.flip, apply: put({ ...what, flip: !what.flip }), more: () => choose({ ...what, flip: !what.flip }) });
    if (what && TRAPPABLE.has(what.name)) list.push({ name: 'Trapped', on: what.trapped, apply: put({ ...what, trapped: !what.trapped }), more: () => choose({ ...what, trapped: !what.trapped }) });
    return offer(plan, list, what ? names.indexOf(what.name) + 1 : 0);
  };
  if (want) return choose(door(want.name, { flip: want.flip, trapped: old?.name === want.name && old.trapped }));
  return choose(old ? door(old.name, { flip: old.flip, trapped: old.trapped }) : hereIn(here.gaps) !== undefined ? door('door') : null);
}

/** The choices for a place on a cave's edge. */
function caveEdgeOptions(plan, { cave, at }, want = null) {
  const close = (p) => dist(Array.isArray(p) ? p : [p.x, p.y], at) <= 0.6;
  const here = plan.caves[cave];
  const old = here.doors.find(close);
  const gap = here.gaps.some(close);
  const spot = old ? [old.x, old.y] : here.gaps.find(close) ?? at;
  const put = (what) => (t) => {
    const c = t.caves[cave];
    c.gaps = c.gaps.filter((p) => !close(p));
    c.doors = c.doors.filter((d) => !close(d));
    if (what === 'gap') c.gaps.push([...spot]);
    else if (what) c.doors.push({ ...what, x: spot[0], y: spot[1] });
  };
  const names = want ? [want.name] : [...new Set(['door', 'secret_door', ...(old ? [old.name] : [])])];
  const choose = (what) => {
    const list = [{ name: 'Way out', apply: put('gap') },
      ...names.map((n) => { const d = what?.name === n ? what : door(n, { trapped: what?.trapped }); return { name: STAMP_NAMES[n], apply: put(d), more: () => choose(d) }; }),
      { name: 'Closed edge', apply: put(null) }];
    if (what?.name === 'one_way_door') list.push({ name: 'Other way', on: what.flip, apply: put({ ...what, flip: !what.flip }), more: () => choose({ ...what, flip: !what.flip }) });
    if (what && TRAPPABLE.has(what.name)) list.push({ name: 'Trapped', on: what.trapped, apply: put({ ...what, trapped: !what.trapped }), more: () => choose({ ...what, trapped: !what.trapped }) });
    return offer(plan, list, what ? names.indexOf(what.name) + 1 : 0);
  };
  if (want) return choose(door(want.name, { flip: want.flip }));
  return choose(old ?? (gap ? door('door') : null));
}

// ── stamps ────────────────────────────────────────────────────────────────

const QUARTERS = [['↑', 0, 'Towards the top'], ['→', 90, 'Towards the right'], ['↓', 180, 'Towards the bottom'], ['←', 270, 'Towards the left']];
const WAY = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] };
const quarter = ([dx, dy]) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 90 : 270) : dy > 0 ? 180 : 0);

/** The way a stamp tapped into a square faces: on along a passage or into
 *  the nearest wall, else the way the pointer was going (`lean`). */
export function facing(plan, c, lean = null) {
  const ways = [0, 90, 180, 270];
  const shut = ways.filter((turn) => {
    const [dx, dy] = WAY[turn];
    const [edge] = edges(...c)[dy < 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3];
    return !plan.floor.has(key(c[0] + dx, c[1] + dy)) || plan.walls.has(edge);
  });
  const leaning = lean && Math.hypot(...lean) > 0.2 ? quarter(lean) : null;
  if (plan.floor.has(key(...c))) {
    if (shut.length === 3) return (ways.find((w) => !shut.includes(w)) + 180) % 360;        // a dead end
    if (shut.length === 2 && (shut[0] + 180) % 360 === shut[1]) {                           // along a passage
      const run = ways.filter((w) => !shut.includes(w));
      return run.includes(leaning) ? leaning : run[0];
    }
    if (shut.includes(leaning)) return leaning;
    if (shut.length === 1 || shut.length === 2) return shut[0];
  }
  return leaning ?? 0;
}

/** The choices for a stamp standing in a box of squares. */
export function stampOptions(plan, what, box, standing = -1) {
  const [x0, y0, x1, y1] = box;
  const on = (stamp) => (t) => {
    if (standing >= 0) t.stamps.splice(standing, 1);
    else {
      const cells = cellsIn([[x0, y0], [x1 - 1, y1 - 1]]);
      if (!cells.every(([x, y]) => onFloor(t, [x + 0.5, y + 0.5]))) boxOptions(t, [[x0, y0], [x1 - 1, y1 - 1]])[0].apply(t);
      t.stamps = t.stamps.filter((s) => !(s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1) && !(() => { const b = stampBox(s); const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]; return cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3]; })());
    }
    const level = (stamp.turn ?? 0) % 180 === 0;
    t.stamps.push({ ...stamp, x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: level ? x1 - x0 : y1 - y0, length: level ? y1 - y0 : x1 - x0 });
  };
  const choose = (stamp) => {
    const list = [];
    const again = (next, name, isOn) => ({ name, on: isOn, apply: on(next), more: () => choose(next) });
    if (stamp.name.endsWith('stairs')) list.push(again({ ...stamp, flip: false }, 'Going down'), again({ ...stamp, flip: true }, 'Going up'));
    else if (stamp.name === 'trap_door') list.push(again({ ...stamp, flip: false }, 'In the floor'), again({ ...stamp, flip: true }, 'In the ceiling'));
    else if (stamp.name === 'pit' || stamp.name === 'covered_pit') list.push(again({ ...stamp, name: 'pit' }, 'Open pit'), again({ ...stamp, name: 'covered_pit' }, 'Covered pit'));
    else list.push(again(stamp, STAMP_NAMES[stamp.name]));
    if (TURNED.has(stamp.name)) for (const [name, turn, says] of QUARTERS) list.push({ ...again({ ...stamp, turn }, name, turn === stamp.turn), says });
    if (TRAPPABLE.has(stamp.name)) list.push(again({ ...stamp, trapped: !stamp.trapped }, 'Trapped', Boolean(stamp.trapped)));
    if (standing >= 0) list.push({ name: 'Remove', apply: (t) => { t.stamps.splice(standing, 1); } });
    return offer(plan, list, stamp.name === 'covered_pit' || (stamp.flip && list.length > 1) ? 1 : 0);
  };
  return choose({ turn: 0, flip: false, trapped: false, ...what });
}

const standingOptions = (plan, i) => {
  const { name, turn, flip, trapped } = plan.stamps[i];
  if ((turn ?? 0) % 90) return slantStampOptions(plan, plan.stamps[i], null, { standing: i });
  return stampOptions(plan, { name, turn, flip, trapped }, stampBox(plan.stamps[i]), i);
};

// ── stamps at a slant ───────────────────────────────────────────

/** The straight-sided passage a point is in, for keeping to: {along(point):
 *  the point on its middle line beside this one, way: the way it runs,
 *  width}, or null. */
function passageAt(plan, p) {
  const c = plan.caves.findLast((o) => o.what === 'passage' && inside(p, o.points));
  if (!c || plan.floor.has(key(...cellAt(p)))) return null;
  const l = dist(c.points[0], c.points[1]) || 1;
  const [ux, uy] = [0, 1].map((i) => (c.points[1][i] - c.points[0][i]) / l);
  const reach = (list) => [Math.min(...list), Math.max(...list)];
  const [first, last] = reach(c.points.map(([x, y]) => x * ux + y * uy));
  const [left, right] = reach(c.points.map(([x, y]) => y * ux - x * uy));
  const mid = (left + right) / 2;
  const along = ([x, y]) => {
    const d = Math.max(first + 0.5, Math.min(last - 0.5, x * ux + y * uy));
    return [d * ux - mid * uy, d * uy + mid * ux];
  };
  return { along, way: [ux, uy], width: Math.max(0.25, right - left) };
}

/** The line a slanted thing runs along, from a drag: {a, b, way, width,
 *  held (it keeps to a passage)}, or null. */
function slantLine(plan, from, to) {
  const held = passageAt(plan, from);
  if (held) {
    const [a, b] = [held.along(from), held.along(to)];
    const back = (b[0] - a[0]) * held.way[0] + (b[1] - a[1]) * held.way[1] < 0;
    return { a, b, way: back ? held.way.map((v) => -v) : held.way, width: held.width, held: true };
  }
  const [a, b] = [cellAt(from), cellAt(to)].map(([x, y]) => [x + 0.5, y + 0.5]);
  const l = dist(a, b);
  return l ? { a, b, way: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], width: 1, held: false } : null;
}

/** The choices for a stamp that stands at a slant, along `line` or already
 *  `standing`. `square`: the choices with it square to the grid instead. */
function slantStampOptions(plan, what, line, { square = null, standing = -1 } = {}) {
  const laid = () => {
    const { a, b, way, width } = line;
    const turn = (Math.round((Math.atan2(way[0], -way[1]) * 180) / Math.PI) + 360) % 360;
    return { ...what, turn, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, width, length: Math.max(1, dist(a, b) + 1) };
  };
  const base = standing >= 0 ? what : laid();
  const on = (stamp) => (t) => {
    if (standing >= 0) { t.stamps[standing] = stamp; return; }
    const { a, b } = line;
    const steps = Math.ceil(dist(a, b) / 0.25) || 1;
    const floored = Array.from({ length: steps + 1 }, (_, i) => [0, 1].map((k) => a[k] + ((b[k] - a[k]) * i) / steps)).every((p) => onFloor(t, p));
    if (!floored) layDiagonal(t, cellAt(a), cellAt(b))(t);
    t.stamps = t.stamps.filter((s) => dist([s.x, s.y], [base.x, base.y]) > 0.6);
    t.stamps.push(stamp);
  };
  const choose = (stamp) => {
    const stairs = stamp.name.endsWith('stairs');
    const again = (change, name, isOn) => ({ name, on: isOn, apply: on({ ...stamp, ...change }), more: () => choose({ ...stamp, ...change }) });
    const list = stairs ? [again({ flip: false }, 'Going down'), again({ flip: true }, 'Going up')] : [again({}, STAMP_NAMES[stamp.name])];
    list.push(again({ turn: (stamp.turn + 180) % 360 }, 'Turn round', false));
    if (TRAPPABLE.has(stamp.name)) list.push(again({ trapped: !stamp.trapped }, 'Trapped', Boolean(stamp.trapped)));
    if (square) {
      const found = square();
      list.push({ name: 'Square to the grid', apply: (t) => { Object.assign(t, copy(found.options[found.picked].plan)); }, more: square });
    }
    if (standing >= 0) list.push({ name: 'Remove', apply: (t) => { t.stamps.splice(standing, 1); } });
    return offer(plan, list, stairs && stamp.flip ? 1 : 0);
  };
  return choose({ flip: false, trapped: false, ...base });
}

/** What a tap with the Floor or Wall tool opens: a stamp's choices, a
 *  wall's, a cave edge's or a pillar's; null on plain floor or paper. */
export function tapOptions(plan, p) {
  const c = cellAt(p);
  const at = key(...c);
  const stamp = stampAt(plan, p);
  const slanted = stamp >= 0 && (plan.stamps[stamp].turn ?? 0) % 90;
  if (stamp >= 0 && (slanted || Math.hypot(p[0] - c[0] - 0.5, p[1] - c[1] - 0.5) < 0.42)) return standingOptions(plan, stamp);
  if (!plan.floor.has(at) && !onFloor(plan, p) && edges(...c).every(([, beyond]) => plan.floor.has(beyond))) {
    return offer(plan, [{ name: 'Pillar', apply: () => {} },
      { name: 'Remove pillar', apply: (t) => { t.floor.add(at); for (const [edge] of edges(...c)) t.walls.delete(edge); } }]);
  }
  // from the rock's side a wall is only its line: a tap there can be a new square
  const slant = nearSlant(plan, p, 0.36);
  if (slant) return slantOptions(plan, slant);
  const edge = near(p, holdsDoor(plan), plan.floor.has(at) ? 0.45 : 0.3);
  if (edge) return wallOptions(plan, edge);
  const cave = onCave(plan, p, onFloor(plan, p) ? 0.5 : 0.3);
  return cave && plan.caves[cave.cave].what !== 'rock' ? caveEdgeOptions(plan, cave) : null;
}

// ── a whole stroke ────────────────────────────────────────────────────────

const NOTES = {
  floor: 'Drag to make floor, or tap for one square. Tap a wall for a way out or a door.',
  cave: 'Draw a loop round the edge of the cave.',
  wall: 'Drag along the grid, or straight across it, to build a wall.',
  water: 'Draw along a stream, or tap inside a room or a cave to flood it.',
  door: 'Doors go on a wall, or across a passage.',
  move: 'Start on a wall, a stamp or a label, or inside a room.',
  full: 'There’s no space for it there.',
};

const nothing = (note) => ({ options: [], picked: 0, note });

export class Stroke {
  /** `tool`: floor, cave, wall, water, stamp, erase or move; `stamp`: the
   *  stamp chosen; `lean`: the way the pointer was going as it came down
   *  ([dx, dy] in squares); `feet`: a square's side; `diagonal`: an
   *  editor's shortcut key is down (it may change while the pointer is):
   *  read the stroke at a slant first, with Water as a lake, and with Move
   *  take just the part held. */
  constructor(plan, tool, from, { stamp = 'door', lean = null, feet = 10, diagonal: slanted = false, labelBox = () => [0, 0, 0, 0] } = {}) {
    Object.assign(this, { diagonal: slanted, plan, tool, from, stamp, lean, feet, labelBox });
    this.at = from;
    this.trail = [from];
    this.far = 0;
    if (tool === 'wall') this.path = [corner(from)];
    if (tool === 'move') this.held = this.#grab();
    if (tool === 'erase') this.#startRubbing();
    this.move(from);
  }

  get tapped() { return this.far < TAP; }

  move(p) {
    this.at = p;
    this.far = Math.max(this.far, dist(p, this.from));
    if (dist(p, this.trail.at(-1)) > 0.12) this.trail.push([Math.max(BOX[0], Math.min(BOX[2], p[0])), Math.max(BOX[1], Math.min(BOX[3], p[1]))]);
    if (this.tool === 'wall') this.#follow(corner(p));
    if (this.tool === 'floor') this.box = this.#boxTo(p);
    if (this.tool === 'erase') this.#rub(p);
  }

  /** What to draw while the pointer is down: {plan, box, red, area, path,
   *  trail}: the map as letting go now would leave it (null: nothing would
   *  change), a box of squares to mark (in red when it is being taken away),
   *  the box a lake fills ([x0, y0, x1, y1]), the corners a wall runs
   *  through, and the line drawn so far. What it answers is never changed
   *  after, so a page can tell a longer line from the last one. */
  shows() {
    const { tool } = this;
    if (tool === 'stamp') {
      const found = this.#stampFound(this.tapped);
      return found ? { plan: found.options[found.picked].plan, box: this.stampBox } : {};
    }
    const tap = this.#tapFound();
    if (tap) return { plan: tap.options[tap.picked]?.plan ?? null };
    const list = this.#list();
    const plan = list ? this.#best(list) : null;
    if (tool === 'floor') return { plan, box: this.box, size: true };
    if (tool === 'erase') return { plan, box: this.rubbed || this.lifted ? null : [cellAt(this.from), cellAt(this.at)], red: true };
    if (tool === 'wall') return { plan, path: [...(list?.path ?? this.path)] };
    if (tool === 'water' && list?.lake) return { plan, area: list.lake, size: true };
    if (tool === 'cave' || tool === 'water') return { plan, trail: [...this.trail] };
    return { plan };
  }

  /** The stroke is done: {options, picked, note}. */
  finish() {
    const { tool } = this;
    if (tool === 'stamp') return this.#stampFound(this.tapped) ?? nothing(DOORS.has(this.stamp) ? NOTES.door : NOTES.floor);
    const tap = this.#tapFound();
    if (tap) return tap;
    const list = this.#list();
    if (!list?.length) return nothing(tool === 'move' && this.held ? NOTES.full : NOTES[tool] ?? '');
    const found = offer(this.plan, list, list.picked ?? 0);
    if (!found.options.length) return nothing(NOTES.full);
    // asked for, a slanted reading offers its own switches at once
    const { more } = found.options[found.picked];
    return this.diagonal && more ? more() : found;
  }

  /** What a tap means where it isn't read as a very short drag, else null. */
  #tapFound() {
    const { tool, plan, at } = this;
    if (!this.tapped) return null;
    if (tool === 'floor') return tapOptions(plan, at);
    if (tool === 'wall') return tapOptions(plan, at) ?? nothing(NOTES.wall);
    if (tool === 'move') return nothing(this.held ? '' : NOTES.move);
    if (tool !== 'water') return null;
    const i = waterAt(plan, at);
    if (i >= 0) return offer(plan, this.#waterOptions(plan.water[i], i));
    const filled = flood(plan, at);
    return !filled.length ? nothing(NOTES.water)
      : offer(plan, [{ name: 'Flood it to the walls', apply: (t) => { t.water.push(...filled); } }, { name: 'Leave it dry', apply: () => {} }]);
  }

  /** The plan `offer` would pick from a list, without making the others. */
  #best(list) {
    const picked = list[list.picked ?? 0];
    for (const { apply } of [picked, ...list.filter((o) => o !== picked)]) {
      const t = copy(this.plan);
      if (apply(t) !== false) return tidy(t);
    }
    return null;
  }

  #list() {
    switch (this.tool) {
      case 'floor': {
        const list = boxOptions(this.plan, this.box, { feet: this.feet, slant: [this.box[0], this.box[1]] });
        if (this.diagonal) list.picked = Math.max(0, list.findIndex((o) => o.name === 'Diagonal passage'));
        return list;
      }
      case 'cave': return this.#cave();
      case 'wall': return this.#wall();
      case 'water': return this.#water();
      case 'erase': return this.#erase();
      case 'move': return this.#moved();
      default: return null;
    }
  }

  // Floor: the box from the first square to this one. The end square holds
  // on a little past its edge, so the size doesn't flicker; and a drag that
  // begins or ends just over a room's wall means beside it.
  #boxTo(p) {
    const a = cellAt(this.from);
    const b = cellAt(p);
    for (const i of [0, 1]) if (this.last && b[i] !== this.last[i] && Math.abs(p[i] - this.last[i] - 0.5) < 0.54) b[i] = this.last[i];
    this.last = [...b];
    for (const [c, q, other] of [[a, this.from, b], [b, p, a]]) {
      for (const i of [0, 1]) {
        if (Math.abs(a[1 - i] - b[1 - i]) < 1 || a[i] === b[i]) continue;
        const way = Math.sign(other[i] - c[i]);
        const next = [...c];
        next[i] += way;
        const over = way > 0 ? c[i] + 1 - q[i] : q[i] - c[i];
        const edge = i ? `h${key(c[0], Math.max(c[1], next[1]))}` : `v${key(Math.max(c[0], next[0]), c[1])}`;
        if (over < 0.3 && this.plan.floor.has(key(...c)) && this.plan.walls.has(edge)) c[i] = next[i];
      }
    }
    return [a, b];
  }

  #cave() {
    if (this.trail.length < 4 || area(this.trail) < 0.8) return null;
    const points = even(this.trail);
    if (points.every((p) => onFloor(this.plan, p))) {
      return [{ name: 'Rock column', apply: (t) => { t.caves.push({ what: 'rock', points, gaps: [], doors: [] }); } }, { name: 'Leave as floor', apply: () => {} }];
    }
    return [{ name: 'Cave', apply: (t) => { t.caves.push({ what: 'cave', points, gaps: [], doors: [] }); clearCaves(t); } }];
  }

  // Wall: along the grid as the pointer goes, back over itself to shorten
  #follow(to) {
    let [x, y] = this.path.at(-1);
    while (x !== to[0] || y !== to[1]) {
      if (Math.abs(to[0] - x) >= Math.abs(to[1] - y)) x += Math.sign(to[0] - x); else y += Math.sign(to[1] - y);
      const i = this.path.findIndex((q) => q[0] === x && q[1] === y);
      if (i === 0 && this.path.length > 3) this.path.push([x, y]);
      else if (i >= 0) this.path.length = i + 1;
      else this.path.push([x, y]);
    }
  }

  #wallEdges() {
    return this.path.slice(1).map(([x, y], i) => {
      const [a, b] = this.path[i];
      return y === b ? `h${key(Math.min(a, x), y)}` : `v${key(x, Math.min(b, y))}`;
    });
  }

  /** The wall as one straight line across the grid, when it was dragged like
   *  one: its two ends, else null. */
  #straight() {
    const [a, b] = [corner(this.from), corner(this.at)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    if (!dx || !dy) return null;
    const stray = (p) => Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.hypot(dx, dy);
    return this.trail.every((p) => stray(p) < 0.75) ? [a, b] : null;
  }

  // Wall: dragged straight across the grid it runs at a slant, and dragged
  // along the grid it follows it. A slanted one can cut off the corner behind
  // it instead (with `diagonal`, that comes first), or keep to square corners.
  #wall() {
    const { plan } = this;
    const ends = this.#straight();
    const grid = this.#gridWall();
    if (!ends) return grid && Object.assign(grid, { path: this.path });
    const lines = pieces(...ends);
    const put = (t) => buildSlants(t, [], lines.map((s) => ({ ...s, gaps: [], doors: [] })));
    // where an opening or a door goes: the middle of what is left of it
    const fit = (t, what) => {
      const left = t.slants.filter((s) => lines.some((o) => samePiece(o, s)));
      const best = left.filter((s) => floorBeside(t, s).some(Boolean));
      const s = (best.length ? best : left).at((best.length || left.length) >> 1);
      if (!s) return false;
      if (what) s.doors.push({ ...what, at: 0.5 }); else s.gaps.push(0.5);
      return true;
    };
    const tried = copy(plan);
    put(tried);
    const shut = cornerOf(tried, lines);
    const lead = [{ name: 'Diagonal wall', apply: put },
      ...(shut ? [{ name: 'Cut the corner off', apply: (t) => { put(t); cutCorner(t, shut, lines); } }] : [])];
    // an opening or a door goes in whichever of the two is picked
    const slanted = (i = 0) => [...lead.map((o, n) => ({ ...o, more: () => offer(plan, slanted(n), n) })),
      { name: 'With an opening', apply: (t) => { lead[i].apply(t); return fit(t); } },
      { name: 'With a door', apply: (t) => { lead[i].apply(t); return fit(t, door('door')); } },
      ...(grid ? [{ ...grid[0], name: 'Square corners', more: squared }] : [])];
    // square, it offers its own opening and door, and the slanted wall again
    const squared = () => {
      const list = [...lead.map((o, i) => ({ ...o, more: () => offer(plan, slanted(i), i) })), ...grid.slice(1), { ...grid[0], name: 'Square corners' }];
      return offer(plan, list, list.length - 1);
    };
    const first = this.diagonal && shut ? 1 : 0;
    return Object.assign(slanted(first), { path: ends, picked: first });
  }

  #gridWall() {
    const list = this.#wallEdges();
    const fresh = list.filter((edge) => !this.plan.walls.has(edge));
    if (!fresh.length) return list.length ? [{ name: 'Wall', apply: () => {} }] : null;
    const mid = fresh[fresh.length >> 1];
    const parts = fresh.length > 1 || sides(mid).every((c) => this.plan.floor.has(c));
    return [{ name: 'Wall', apply: (t) => build(t, list) },
      ...(parts ? [{ name: 'With an opening', apply: (t) => { build(t, list); t.walls.delete(mid); } }] : []),
      { name: 'With a door', apply: (t) => { build(t, list); t.walls.set(mid, door('door')); } }];
  }

  // Water: a line is a stream and a loop a pool; dragged corner to corner it
  // can be a lake that fills the box (with `diagonal`, that comes first)
  #water() {
    const { trail, plan } = this;
    let length = 0;
    for (let i = 1; i < trail.length; i += 1) length += dist(trail[i], trail[i - 1]);
    if (length < 0.7) return null;
    const box = boxAround([trail[0], [0, 1].map((i) => Math.max(BOX[i], Math.min(BOX[i + 2], this.at[i])))]);
    // from stream to stream it joins them, however far it bends between
    const joins = [trail[0], trail.at(-1)].every((p) => plan.water[waterAt(plan, p)]?.what === 'stream');
    const loop = trail.length > 3 && area(trail) > 0.6 && dist(trail[0], trail.at(-1)) < Math.max(0.9, joins ? 0 : length * 0.3);
    const list = this.#waterOptions({ what: loop ? 'pool' : 'stream', points: even(trail, loop), width: 1 });
    // a lake's own choices end with what was drawn by hand
    const drawn = { ...list[0], name: loop ? 'Pool' : 'Stream', more: () => offer(plan, list) };
    const lakes = Math.min(box[2] - box[0], box[3] - box[1]) >= 1.2 ? this.#lakes(box, drawn) : null;
    if (trail.length > 3 && area(trail) > 0.6) {
      const other = loop ? { what: 'stream', points: even(trail, false), width: 1 } : { what: 'pool', points: even(trail), width: 1 };
      list.push({ name: loop ? 'Stream' : 'Pool', apply: (t) => { t.water.push(other); } });
    }
    if (lakes && !loop) list.splice(1, 0, { ...lakes[0], more: () => offer(plan, lakes) });
    return this.diagonal && lakes ? Object.assign(lakes, { lake: box }) : list;
  }

  /** The lakes that fill a box. `drawn` is offered after them each time. */
  #lakes(box, drawn, seed = Math.round(this.from[0] * 7 + this.from[1] * 13)) {
    const put = (name, water) => ({ name, apply: (t) => { t.water.push(water); } });
    return [put('Lake', lakeIn(box, seed)),
      { ...put('Another shore', lakeIn(box, seed + 1)), more: () => offer(this.plan, this.#lakes(box, drawn, seed + 1)) },
      put('Round pool', roundIn(box)), put('Square pool', squareIn(box)), drawn];
  }

  #waterOptions(water, standing = -1) {
    const put = (next) => (t) => { if (standing >= 0) t.water[standing] = next; else t.water.push(next); };
    const body = standing >= 0 ? bodyOf(this.plan, standing) : [];
    const gone = standing >= 0 ? [{ name: body.length > 1 ? 'Remove this part' : 'Remove', apply: (t) => { t.water.splice(standing, 1); } }] : [];
    if (body.length > 1) gone.push({ name: 'Remove all of it', apply: (t) => { t.water = t.water.filter((_, i) => !body.includes(i)); } });
    if (water.what === 'pool') return [{ name: 'Pool', apply: put(water) }, ...gone];
    const widths = [1, 0.5, 2, 3];
    const list = [...widths.filter((w) => w === water.width), ...widths.filter((w) => w !== water.width)]
      .map((width) => ({ name: `${water.straight ? 'Channel' : 'Stream'} ${width * this.feet}′ wide`, apply: put({ ...water, width }) }));
    return [...list, ...gone];
  }

  // Stamps: dragged to size, or tapped into place
  #stampFound(tapped) {
    const { plan, stamp: name, at, from } = this;
    this.stampBox = null;
    if (DOORS.has(name)) {
      const slant = nearSlant(plan, tapped ? at : from, 0.4);
      if (slant) return slantOptions(plan, slant, { name, flip: false });
      const start = doorEdge(plan, tapped ? at : from);
      if (start) {
        const [way, x, y] = parseEdge(start);
        const level = way === 'h';
        const move = [at[0] - from[0], at[1] - from[1]];
        const [along, across] = level ? move : [move[1], move[0]];
        let list = [start];
        if (!tapped && Math.abs(along) > Math.abs(across)) {
          const [lo, hi] = [level ? from[0] : from[1], level ? at[0] : at[1]].map((v) => Math.floor(v)).sort((a, b) => a - b);
          const first = level ? x : y;
          const spot = (i) => (level ? `h${key(i, y)}` : `v${key(x, i)}`);
          let [a, b] = [first, first];
          while (a > lo && b - a + 1 < WIDEST_DOOR && holdsDoor(plan)(spot(a - 1))) a -= 1;
          while (b < hi && b - a + 1 < WIDEST_DOOR && holdsDoor(plan)(spot(b + 1))) b += 1;
          list = Array.from({ length: b - a + 1 }, (_, i) => spot(a + i));
        }
        // a one-way door opens the way the pointer went through the wall
        const through = tapped ? (this.lean ? this.lean[level ? 1 : 0] : 0) : across;
        const flip = name === 'one_way_door' && (level ? through > 0 : through < 0);
        return wallOptions(plan, start, { name, flip }, list);
      }
      const cave = onCave(plan, tapped ? at : from, 0.5);
      return cave && plan.caves[cave.cave].what !== 'rock' ? caveEdgeOptions(plan, cave, { name, flip: false }) : null;
    }
    if (tapped) {
      const i = stampAt(plan, at);
      if (i >= 0 && plan.stamps[i].name === name) return standingOptions(plan, i);
      const c = cellAt(at);
      if (!onPaper(...c)) return null;
      const held = TURNED.has(name) && passageAt(plan, at);
      if (held) {
        // on along it, the way the pointer was going
        const a = held.along(at);
        const back = this.lean && this.lean[0] * held.way[0] + this.lean[1] * held.way[1] < 0;
        return slantStampOptions(plan, { name }, { a, b: a, way: back ? held.way.map((v) => -v) : held.way, width: held.width });
      }
      const turn = TURNED.has(name) ? facing(plan, c, this.lean) : 0;
      return stampOptions(plan, { name, turn }, around([c, c]));
    }
    const box = [cellAt(from), cellAt(at)];
    const turn = TURNED.has(name) ? quarter([at[0] - from[0], at[1] - from[1]]) : 0;
    const square = () => stampOptions(plan, { name, turn }, around(box));
    const line = TURNED.has(name) ? slantLine(plan, from, at) : null;
    if (line?.held) return slantStampOptions(plan, { name }, line);
    const leans = line && box[0][0] !== box[1][0] && box[0][1] !== box[1][1];
    const slanted = () => slantStampOptions(plan, { name }, line, { square });
    if (leans && this.diagonal) return slanted();
    this.stampBox = box;
    const found = square();
    if (!leans) return found;
    // offered beside every other choice, whichever of them is picked
    const first = slanted();
    const option = { name: 'Diagonal', plan: first.options[first.picked].plan, more: slanted };
    const beside = ({ options, picked, note }) => ({ picked: picked + 1, note,
      options: [option, ...options.map((o) => ({ ...o, more: o.more && (() => beside(o.more())) }))] });
    return beside(found);
  }

  // Erase: what the pointer comes down on says what goes. A label, a stamp
  // or water is lifted off; a wall or an edge is rubbed out; else a box of
  // floor, in red
  #startRubbing() {
    const { plan, from } = this;
    this.labels = new Set();
    this.stamps = new Set();
    const wall = near(from, (edge) => plan.walls.has(edge), 0.45) ?? (nearSlant(plan, from, 0.4) ? 'slant' : null);
    const label = this.#labelAt(from);
    const stamp = stampAt(plan, from);
    const centred = stamp >= 0 && (!wall || near(from, (edge) => plan.walls.has(edge), 0.12) == null);
    this.lifted = label >= 0 ? 'label' : centred ? 'stamp' : null;
    this.wet = !this.lifted && !wall ? waterAt(plan, from) : -1;
    const penned = plan.pens.some((pen) => this.#penHit(pen, from));
    this.rubbed = !this.lifted && (wall || penned || (this.wet < 0 && onCave(plan, from))) ? { edges: new Set(), slants: new Set(), spots: [], pens: new Set() } : null;
  }

  #labelAt(p) {
    return this.plan.labels.findLastIndex((l) => { const [x0, y0, x1, y1] = this.labelBox(l); return p[0] >= x0 && p[1] >= y0 && p[0] <= x1 && p[1] <= y1; });
  }

  #penHit(pen, p) { return pen.line.some((q, i) => i && segment(p, pen.line[i - 1], q) < 0.3); }

  #rub(p) {
    const { plan } = this;
    const from = this.rubbedAt ?? p;
    this.rubbedAt = p;
    const steps = Math.max(1, Math.ceil(dist(from, p) / 0.3));
    for (let i = 0; i <= steps; i += 1) {
      const q = [from[0] + ((p[0] - from[0]) * i) / steps, from[1] + ((p[1] - from[1]) * i) / steps];
      if (this.lifted) {
        const label = this.#labelAt(q);
        const stamp = stampAt(plan, q);
        if (label >= 0) this.labels.add(label);
        if (stamp >= 0) this.stamps.add(stamp);
      } else if (this.rubbed) {
        const slant = nearSlant(plan, q, 0.4);
        if (slant) { this.rubbed.slants.add(slant.i); continue; }
        const edge = near(q, (e) => plan.walls.has(e), 0.45);
        if (edge) for (const e of doorOn(plan, edge) ? doorEdges(...doorOn(plan, edge)) : [edge]) this.rubbed.edges.add(e);
        const cave = onCave(plan, q);
        if (cave) this.rubbed.spots.push(cave);
        plan.pens.forEach((pen, n) => { if (this.#penHit(pen, q)) this.rubbed.pens.add(n); });
      }
    }
  }

  #erase() {
    const { plan } = this;
    const box = [cellAt(this.from), cellAt(this.at)];
    const edge4 = around(box);
    const cells = cellsIn(box);
    const floor = { name: 'Erase floor', apply: (t) => { fill(t, cells); t.caves = t.caves.flatMap((c) => cut(c, edge4)); t.water = t.water.flatMap((w) => cutWater(w, edge4)); } };
    if (this.lifted) {
      const [labels, stamps] = [this.labels, this.stamps];
      const what = labels.size && stamps.size ? 'Erase these' : labels.size ? 'Erase label' : 'Erase stamp';
      return [{ name: what, apply: (t) => { t.labels = t.labels.filter((_, i) => !labels.has(i)); t.stamps = t.stamps.filter((_, i) => !stamps.has(i)); } }, floor];
    }
    if (this.rubbed) {
      const { edges: gone, slants, spots, pens } = this.rubbed;
      const rub = (t) => {
        for (const edge of gone) t.walls.delete(edge);
        for (const i of slants) rubSlant(t, plan.slants[i]);
        t.pens = t.pens.filter((_, i) => !pens.has(i));
        for (const { cave, at } of spots) {
          const c = t.caves[cave];
          c.doors = c.doors.filter((d) => dist([d.x, d.y], at) > 0.4);
          if (!c.gaps.some((p) => dist(p, at) < 0.25)) c.gaps.push([...at]);
        }
      };
      const doors = [...gone].filter((edge) => isDoor(plan.walls.get(edge)));
      if (doors.length && !slants.size && [...gone].every((edge) => doorOn(plan, edge))) {
        return [{ name: 'Leave an opening', apply: rub }, { name: 'Leave plain wall', apply: (t) => { for (const edge of doors) undoor(t, edge); } }];
      }
      return [{ name: gone.size || spots.length || slants.size ? 'Erase wall' : 'Erase line', apply: rub }, floor];
    }
    const list = [floor];
    const body = this.wet >= 0 && this.tapped ? bodyOf(plan, this.wet) : [];
    const lift = (gone) => (t) => { t.water = t.water.flatMap((w, i) => (gone.includes(i) ? [] : cutWater(w, edge4))); };
    const water = lift(body);
    const inBox = new Set(cells.map((c) => key(...c)));
    const walls = [...plan.walls.keys()].filter((edge) => sides(edge).every((c) => inBox.has(c)));
    if (walls.length) list.push({ name: 'Just the walls in it', apply: (t) => { for (const edge of walls) t.walls.delete(edge); } });
    if (this.wet >= 0) list.unshift({ name: 'Erase water', apply: water }, ...(body.length > 1 ? [{ name: 'Just this part', apply: (t) => { t.water.splice(this.wet, 1); } }] : []));
    else if (plan.water.length) list.push({ name: 'Just the water', apply: water });
    const old = cells.map((c) => key(...c)).filter((c) => plan.floor.has(c));
    const biggest = old.map((c) => roomOf(plan, c)).sort((a, b) => b.size - a.size)[0];
    if (biggest) {
      const what = space(plan, [...biggest][0]).size > 1 ? 'Whole room' : 'Whole passage';
      list.push({ name: what, apply: (t) => fill(t, [...new Set([...biggest, ...old])].map(xy)) });
    } else {
      const i = plan.caves.findLastIndex((c) => c.what !== 'rock' && cells.some(([x, y]) => inside([x + 0.5, y + 0.5], c.points)));
      if (i >= 0) list.push({ name: plan.caves[i].what === 'cave' ? 'Whole cave' : 'Whole passage', apply: (t) => { t.caves.splice(i, 1); } });
    }
    return list;
  }

  // Move: what the pointer takes hold of
  #grab() {
    const { plan, from } = this;
    const c = cellAt(from);
    const label = this.#labelAt(from);
    if (label >= 0) return { what: 'label', i: label };
    const wall = near(from, (edge) => plan.walls.has(edge), 0.3);
    const stamp = stampAt(plan, from);
    if (stamp >= 0 && !wall) return { what: 'stamp', i: stamp };
    if (wall) return { what: 'wall', edge: wall, run: stretch(plan, wall), door: doorOn(plan, wall) };
    const edge = onCave(plan, from, 0.45);
    if (edge) return { what: 'edge', ...edge };
    const water = waterAt(plan, from);
    if (water >= 0) return { what: 'water', i: water };
    if (plan.floor.has(key(...c))) return { what: 'room', cell: key(...c) };
    const cave = plan.caves.findLastIndex((v) => inside(from, v.points));
    return cave >= 0 ? { what: 'cave', i: cave } : null;
  }

  #moved() {
    const { held, plan } = this;
    if (!held) return null;
    const [mx, my] = [this.at[0] - this.from[0], this.at[1] - this.from[1]];
    const [dx, dy] = [Math.round(mx), Math.round(my)];
    const moved = (apply) => [{ name: 'Moved', apply }];
    // all of it, or only the part held: with `diagonal`, that comes first
    const either = (all, part) => Object.assign([...moved(all), { name: 'Just this part', apply: part }], { picked: this.diagonal ? 1 : 0 });
    const carry = (points) => { for (const p of points) { p[0] += mx; p[1] += my; } };
    switch (held.what) {
      case 'label': return moved((t) => { t.labels[held.i].x += mx; t.labels[held.i].y += my; });
      case 'stamp': return moved((t) => { t.stamps[held.i].x += dx; t.stamps[held.i].y += dy; });
      case 'water': {
        const body = bodyOf(plan, held.i);
        const part = (t) => carry(t.water[held.i].points);
        return body.length > 1 ? either((t) => { for (const i of body) carry(t.water[i].points); }, part) : moved(part);
      }
      case 'cave': return moved((t) => {
        const c = t.caves[held.i];
        // built rooms keep to the grid
        const [mx, my] = c.what === 'round' || c.what === 'passage' ? [dx, dy] : [this.at[0] - this.from[0], this.at[1] - this.from[1]];
        const carry = (points) => { for (const p of points) { p[0] += mx; p[1] += my; } };
        carry(c.points);
        carry(c.gaps);
        for (const d of c.doors) { d.x += mx; d.y += my; }
        for (const s of t.stamps) if (inside([s.x, s.y], plan.caves[held.i].points) && !t.floor.has(key(...cellAt([s.x, s.y])))) { s.x += dx; s.y += dy; }
      });
      case 'edge': return moved((t) => this.#bend(t.caves[held.cave], held.at, mx, my));
      case 'wall': {
        const level = held.edge[0] === 'h';
        const [along, across] = level ? [mx, my] : [my, mx];
        if (held.door && Math.abs(along) >= Math.abs(across)) return moved((t) => slideDoor(t, held.door, Math.round(along)));
        const by = Math.round(across);
        const pulled = (run) => (t) => { if (by) pull(t, run, by); };
        // the squares of wall held: one, or as many as its door spans
        const spans = (held.door ? doorEdges(...held.door) : [held.edge]).map((e) => { const [, x, y] = parseEdge(e); const [, x0, y0] = parseEdge(held.edge); return level ? x - x0 : y - y0; });
        const [lo, hi] = [Math.min(...spans), Math.max(...spans)];
        if (lo <= held.run.lo && hi >= held.run.hi) return moved(pulled(held.run));
        return either(pulled(held.run), pulled({ ...held.run, lo, hi }));
      }
      default: {
        if (!dx && !dy) return [{ name: 'Moved', apply: () => {} }];
        const room = roomOf(plan, held.cell);
        const to = new Set([...room].map((c) => { const [x, y] = xy(c); return key(x + dx, y + dy); }));
        const alone = (t) => reshape(t, room, to, dx, dy);
        const isRoom = space(plan, held.cell).size > 1 || room.size === 1;
        const list = [{ name: isRoom ? 'Just this room' : 'Just this passage', apply: alone },
          { name: 'Everything joined', apply: (t) => shift(t, held.cell, dx, dy) }];
        if (alone(copy(plan))) return list;
        return !this.diagonal && shift(copy(plan), held.cell, dx, dy) ? [list[1]] : null;
      }
    }
  }

  // a round room's side pulled: it stays round, in whole squares
  #resize(cave, at, mx, my) {
    const box = boxAround(cave.points).map(Math.round);
    const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const [ax, ay] = [(at[0] - cx) / (box[2] - box[0]), (at[1] - cy) / (box[3] - box[1])];
    if (Math.abs(ax) > 0.2) { const i = ax > 0 ? 2 : 0; box[i] = ax > 0 ? Math.max(box[0] + 2, box[2] + Math.round(mx)) : Math.min(box[2] - 2, box[0] + Math.round(mx)); }
    if (Math.abs(ay) > 0.2) { const i = ay > 0 ? 3 : 1; box[i] = ay > 0 ? Math.max(box[1] + 2, box[3] + Math.round(my)) : Math.min(box[3] - 2, box[1] + Math.round(my)); }
    const old = boxAround(cave.points);
    const onto = ([x, y]) => [box[0] + ((x - old[0]) / (old[2] - old[0])) * (box[2] - box[0]), box[1] + ((y - old[1]) / (old[3] - old[1])) * (box[3] - box[1])];
    cave.points = round(box).points;
    cave.gaps = cave.gaps.map(onto);
    cave.doors = cave.doors.map((d) => { const [x, y] = onto([d.x, d.y]); return { ...d, x, y }; });
  }

  // a cave's edge pulled: the further it goes, the more of it comes along
  #bend(cave, at, mx, my) {
    if (cave.what === 'round') { this.#resize(cave, at, mx, my); return; }
    const reach = 1.6 + Math.hypot(mx, my) * 0.5;
    const pulled = (p) => {
      const d = dist(p, at);
      const by = d < reach ? (1 + Math.cos((Math.PI * d) / reach)) / 2 : 0;
      return [p[0] + mx * by, p[1] + my * by];
    };
    cave.points = even(cave.points.map(pulled));
    cave.gaps = cave.gaps.map(pulled);
    cave.doors = cave.doors.map((d) => { const [x, y] = pulled([d.x, d.y]); return { ...d, x, y }; });
  }
}

/** Slide a door `by` squares along its wall, as far as there is wall. */
function slideDoor(t, [edge, wall], by) {
  const [way, x, y] = parseEdge(edge);
  const at = (i) => (way === 'h' ? `h${key(x + i, y)}` : `v${key(x, y + i)}`);
  undoor(t, edge);
  let best = 0;
  for (let i = Math.sign(by); by && Math.abs(i) <= Math.abs(by); i += Math.sign(by)) {
    const span = Array.from({ length: wall.width }, (_, n) => at(i + n));
    if (!span.every((e) => t.walls.has(e))) break;
    if (span.every((e) => !doorOn(t, e))) best = i;
  }
  t.walls.set(at(best), wall);
}

function segment(p, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** A room of a typed size (in squares): behind the door last placed
 *  (`edge`), else with its corner at `at`: the box of its squares, moved
 *  back onto the paper, or null when no paper is big enough. */
export function roomOfSize(plan, { width, height }, at, edge = null) {
  if (width > BOX[2] - BOX[0] || height > BOX[3] - BOX[1]) return null;
  const held = ([x, y]) => [Math.max(BOX[0], Math.min(BOX[2] - width, x)), Math.max(BOX[1], Math.min(BOX[3] - height, y))];
  const box = ([x, y]) => [[x, y], [x + width - 1, y + height - 1]];
  const wall = edge && plan.walls.get(edge);
  if (isDoor(wall)) {
    const [way, x, y] = parseEdge(edge);
    const span = wall.width ?? 1;
    const level = way === 'h';
    const [near1, far] = sides(edge).map((c) => plan.floor.has(c));
    const back = level ? [x + Math.floor((span - width) / 2), y - height] : [x - width, y + Math.floor((span - height) / 2)];
    const ahead = level ? [back[0], y] : [x, back[1]];
    if (near1 !== far) return box(held(far ? back : ahead));
  }
  return box(held(at.map(Math.floor)));
}
