// A map drawn by hand with a ballpoint on graph paper (Pen and Paper, a
// style's `walls: 'pen'`), as someone at the table would: walls that stray
// from the grid and run past their corners, gone over again here and there;
// lumpy caves; wavy lines for water; and stamps a little askew.
//
// Every line is a stroke of the pen: an outline as wide as the pen presses,
// filled with ink. Nothing is painted over to hide what is under it, so the
// printed grid shows through everything: a stroke stops where something
// drawn later stands.
//
// How a stroke strays comes from its place on the paper, so nothing already
// drawn moves as the map grows, but for the end of a wall made longer.

import { inOutline } from './boxes.js';
import { UNIT } from './geometry.js';
import { boxAround, dist, inside, key, onFloor } from './plan.js';
import { noise, scatter } from './planart.js';
import { parted, runsBeside } from './rivers.js';
import { PALETTE, stampParts, stampTitle } from './stamps.js';
import { el, escape } from './svg.js';
import { bodies } from './water.js';

const U = UNIT;
const SWAY = 2.2;                                // units a line drifts from true,
const JITTER = 0.5;                              // and trembles as it goes
const PAST = 6;                                  // the most a wall runs past its corner
const LUMPS = 11;                                // how far a cave's edge is from its outline
const ASKEW = 0.24;                              // radians: the most between two stamps' turns
const AGAIN = 0.7;                               // the chance a stretch of wall is gone over
const STRETCH = 110;                             // units of wall to each such chance
const PRESS = 0.5;                               // how much the line swells and thins
const IN_WALL = new Set(PALETTE[0][1]);

const n2 = (v) => Math.round(v * 100) / 100;
const mixed = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const near = (value) => Math.round(value * 10);

// ── paths as points ───────────────────────────────────────────────────────

/** A path's lines: [{points, closed}]. It reads what planArt and the stamps
 *  write: straight lines, curves, and half circles. */
export function flatten(d) {
  const out = [];
  let line = null;
  let at = [0, 0];
  const go = (p) => { line.points.push(p); at = p; };
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const v = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const kind = letter.toUpperCase();
    const from = (i) => (letter === kind ? [v[i], v[i + 1]] : [at[0] + v[i], at[1] + v[i + 1]]);
    if (kind === 'M') {
      at = from(0);
      line = { points: [at], closed: false };
      out.push(line);
      for (let i = 2; i + 1 < v.length; i += 2) go(from(i));
    } else if (kind === 'L') for (let i = 0; i + 1 < v.length; i += 2) go(from(i));
    else if (kind === 'H') for (const x of v) go([letter === 'H' ? x : at[0] + x, at[1]]);
    else if (kind === 'V') for (const y of v) go([at[0], letter === 'V' ? y : at[1] + y]);
    else if (kind === 'Q' || kind === 'C') {
      const size = kind === 'Q' ? 4 : 6;
      for (let i = 0; i + size <= v.length; i += size) {
        const held = [at, ...Array.from({ length: size / 2 }, (_, k) => from(i + k * 2))];
        const steps = kind === 'Q' ? 5 : 9;
        for (let s = 1; s <= steps; s += 1) {
          let points = held;
          while (points.length > 1) points = points.slice(1).map((p, k) => mixed(points[k], p, s / steps));
          line.points.push(points[0]);
        }
        at = held.at(-1);
      }
    } else if (kind === 'A') {
      for (let i = 0; i + 7 <= v.length; i += 7) {
        const [a, b] = [at, from(i + 5)];
        const c = mixed(a, b, 0.5);
        const steps = Math.max(10, Math.ceil(v[i]));
        const start = Math.atan2(a[1] - c[1], a[0] - c[0]);
        for (let s = 1; s <= steps; s += 1) {
          const t = start + ((v[i + 4] ? 1 : -1) * Math.PI * s) / steps;
          line.points.push([c[0] + Math.cos(t) * v[i], c[1] + Math.sin(t) * v[i]]);
        }
        at = b;
      }
    } else if (kind === 'Z') {
      line.closed = true;
      const [first] = line.points;
      if (dist(first, at) > 0.01) go(first);
      at = first;
    }
  }
  for (const l of out) if (l.points.length > 3 && dist(l.points[0], l.points.at(-1)) < 0.05) l.closed = true;
  return out;
}

const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + dist(points[i - 1], p) : 0), 0);

/** A line as points about `step` apart, both its ends kept. */
function spaced(points, step) {
  const whole = lengthOf(points);
  if (!(whole > 0)) return [];
  const n = Math.max(1, Math.ceil(whole / step));
  const out = [points[0]];
  let done = 0;
  for (let i = 1; i < points.length; i += 1) {
    const long = dist(points[i - 1], points[i]);
    while (out.length < n && (out.length * whole) / n <= done + long) out.push(mixed(points[i - 1], points[i], ((out.length * whole) / n - done) / (long || 1)));
    done += long;
  }
  out.push(points.at(-1));
  return out;
}

/** A line in the strokes a hand makes it in: a new one at each sharp corner. */
function strokesOf({ points, closed }) {
  const out = [];
  let from = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    let turn = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]));
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (turn > 0.7) { out.push(points.slice(from, i + 1)); from = i; }
  }
  out.push(points.slice(from));
  // a round thing is one stroke, its end run on past its start
  if (closed && out.length === 1) return [[...points, ...points.slice(1, 1 + Math.max(1, Math.round(points.length * 0.12)))]];
  return out;
}

/** The parts of a line where `keep` holds: [{points, from, to}], `from` and
 *  `to` telling whether each end is the line's own. */
function kept(points, keep) {
  const out = [];
  let run = null;
  let was = false;
  points.forEach((p, i) => {
    const now = keep(p);
    if (i && now !== was) {
      let [a, b] = [points[i - 1], p];
      for (let k = 0; k < 5; k += 1) { const m = mixed(a, b, 0.5); if (keep(m) === was) a = m; else b = m; }
      if (now) run = { points: [b], from: false, to: false };
      else { run.points.push(a); out.push(run); run = null; }
    }
    if (now) { run ??= { points: [], from: true, to: false }; run.points.push(p); }
    was = now;
  });
  if (run) { run.to = true; out.push(run); }
  return out.filter((r) => lengthOf(r.points) > 0.8);
}

// ── the pen ───────────────────────────────────────────────────────────────

/** A point as far from true as the hand is there; `pass` for going over it. */
function shaken([x, y], pass = 0) {
  const [a, b] = [x / U, y / U];
  const off = (often, by, salt) => (noise(a * often + pass * 7.3, b * often + pass * 5.1, salt) - 0.5) * 2 * by;
  return [x + off(0.55, SWAY, 20) + off(2.4, JITTER, 21), y + off(0.55, SWAY, 22) + off(2.4, JITTER, 23)];
}

/** One stroke's outline. `past`: how far it runs on beyond each end. */
function ink(points, width, { past = [0, 0], pass = 0, true: still = false } = {}) {
  if (points.length < 2) return '';
  const on = (a, b, most, salt) => {
    if (!most) return [];
    const by = (scatter(near(a[0]), near(a[1]), salt + pass)() - 0.15) * most;
    const l = dist(a, b) || 1;
    return by > 0 ? [[a[0] + ((a[0] - b[0]) / l) * by, a[1] + ((a[1] - b[1]) / l) * by]] : [];
  };
  let line = [...on(points[0], points[1], past[0], 60), ...points, ...on(points.at(-1), points.at(-2), past[1], 64)];
  if (!still) line = line.map((p) => shaken(p, pass));
  const n = line.length;
  const [left, right] = [[], []];
  line.forEach((p, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(n - 1, i + 1)]];
    const l = dist(a, b) || 1;
    // lighter as the pen lands and lifts
    const half = (width / 2) * (i === 0 || i === n - 1 ? 0.55 : 1) * (1 + (noise(p[0] * 0.13, p[1] * 0.13, 77 + pass) - 0.5) * PRESS);
    const [dx, dy] = [((b[1] - a[1]) / l) * half, ((b[0] - a[0]) / l) * half];
    left.push(`${n2(p[0] + dx)} ${n2(p[1] - dy)}`);
    right.push(`${n2(p[0] - dx)} ${n2(p[1] + dy)}`);
  });
  return `M${left.join('L')}L${right.reverse().join('L')}Z`;
}

/** A line in short dashes. */
function dashes(points, width, [on, off] = [2.6, 3]) {
  const whole = lengthOf(points);
  const fine = spaced(points, 0.7);
  const step = whole / (fine.length - 1 || 1);
  let d = '';
  for (let t = 0; t < whole; t += on + off) d += ink(fine.slice(Math.round(t / step), Math.round((t + on) / step) + 1), width);
  return d;
}

/** Straight lines at `angle`, `gap` apart, wherever `within` holds in `box`:
 *  for rock coloured in, and the waves on a pool (`wave`, how high they are). */
function ruled([x0, y0, x1, y1], within, { angle, gap, wave = 0, salt }) {
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
  const across = corners.map(([x, y]) => y * ux - x * uy);
  const far = corners.map(([x, y]) => x * ux + y * uy);
  const out = [];
  for (let j = Math.floor(Math.min(...across) / gap); j * gap < Math.max(...across); j += 1) {
    const off = (j + (scatter(j, 3, salt)() - 0.5) * 0.45) * gap;
    const line = [];
    for (let i = Math.floor(Math.min(...far) / 2); i * 2 < Math.max(...far) + 2; i += 1) {
      const o = off + wave * Math.sin(i * 0.66 + j);
      line.push([i * 2 * ux - o * uy, i * 2 * uy + o * ux]);
    }
    out.push(...kept(line, within).map((r) => r.points));
  }
  return out;
}

/** The ring drawn round a room's number. */
export function penCircle(x, y, r) {
  const points = Array.from({ length: 30 }, (_, i) => {
    const a = -2 + (i / 26) * 2 * Math.PI;
    return [x + Math.cos(a) * (r + i * 0.03), y + Math.sin(a) * (r + i * 0.03) * 0.95];
  });
  return ink(points, 0.95);
}

/** How far a word written there leans, in degrees. */
export const penTilt = (x, y, most = 12) => n2((scatter(near(x), near(y), 8)() - 0.5) * most);

// ── the map ───────────────────────────────────────────────────────────────

/** Straight pieces that carry on from each other, joined: [[from, to]]. */
function joined(d) {
  const lines = new Map();
  for (const { points } of flatten(d)) {
    for (let i = 1; i < points.length; i += 1) {
      let [a, b] = [points[i - 1], points[i]];
      if (dist(a, b) < 0.01) continue;
      if (b[0] < a[0] - 0.001 || (Math.abs(b[0] - a[0]) <= 0.001 && b[1] < a[1])) [a, b] = [b, a];
      const l = dist(a, b);
      const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const off = a[1] * ux - a[0] * uy;
      const id = `${Math.round(ux * 500)},${Math.round(uy * 500)},${Math.round(off * 2)}`;
      if (!lines.has(id)) lines.set(id, []);
      lines.get(id).push([a[0] * ux + a[1] * uy, b[0] * ux + b[1] * uy, a, b]);
    }
  }
  const out = [];
  for (const list of lines.values()) {
    list.sort((p, q) => p[0] - q[0]);
    let run = null;
    for (const [from, to, a, b] of list) {
      if (run && from <= run.to + 0.2) { if (to > run.to) { run.to = to; run.b = b; } continue; }
      if (run) out.push([run.a, run.b]);
      run = { to, a, b };
    }
    out.push([run.a, run.b]);
  }
  return out;
}

/** Where along a wall it is gone over again: [[from, to, pass]], in units
 *  from `at`, its place on the line it lies on. */
function again(at, long, salt) {
  const out = [];
  for (const pass of [1, 2]) {
    for (let k = Math.floor((at - STRETCH) / STRETCH); k * STRETCH < at + long; k += 1) {
      const next = scatter(k, salt, 90 + pass);
      if (next() > AGAIN) continue;
      const from = k * STRETCH + next() * 50;
      const [a, b] = [Math.max(0, from - at), Math.min(long, from + 40 + next() * 80 - at)];
      if (b - a > 9) out.push([a, b, pass]);
    }
  }
  return out;
}

/** The stretch of a line of evenly spaced points from `a` to `b` of its length. */
function stretch(points, a, b, long) {
  const n = points.length - 1;
  return points.slice(Math.floor((a / long) * n), Math.ceil((b / long) * n) + 1);
}

/** A stamp's strokes: {ink, text, outline, hides}: what it covers, as outlines. */
function handStamp(s, width) {
  const inWall = IN_WALL.has(s.name);
  const turn = (((s.turn ?? 0) + (s.flip && inWall ? 180 : 0)) * Math.PI) / 180;
  const next = scatter(Math.round(s.x), Math.round(s.y), 71);
  const lean = (next() - 0.5) * ASKEW;
  const grow = 1 + (next() - 0.5) * 0.12;
  const [dx, dy] = [next(), next()].map((v) => (v - 0.5) * (inWall ? 0.6 : 2));
  const spun = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  // turned, then as crooked as this one came out
  const place = (level) => (p) => {
    const [x, y] = spun(level ? p : spun(p, turn), lean);
    const [a, b] = [s.x + dx + x * grow, s.y + dy + y / grow];
    return [a + (noise(a * 0.16, b * 0.16, 81) - 0.5) * ASKEW * 9, b + (noise(a * 0.16, b * 0.16, 82) - 0.5) * ASKEW * 9];
  };
  const step = Math.min(3, Math.max(1.2, (Math.max(s.width ?? 1, s.length ?? 1) * U) / 60));
  const drawn = [];
  const hides = [];
  const text = [];
  let solid = '';
  for (const part of stampParts(s)) {
    const at = place(part.level);
    if (part.text) { text.push({ at: [s.x + part.x, s.y + part.y + 0.6], text: part.text, size: part.size * 1.25 }); continue; }
    const lines = flatten(part.d).map((l) => ({ ...l, points: l.points.map(at) }));
    if (part.fill.startsWith('paper')) {
      const over = lines.filter((l) => l.closed).map((l) => ({ points: l.points, box: boxAround(l.points) }));
      for (const line of drawn) line.runs = line.runs.flatMap((r) => kept(r, (p) => !over.some((o) => inOutline(p, o))).map((k) => k.points));
      hides.push(...over);
    }
    if (part.fill === 'paper-only') continue;
    const w = width * (part.bold ? 0.95 : part.thin ? 0.6 : 0.78);
    if (part.fill === 'ink') for (const l of lines) solid += `M${l.points.map((p) => shaken(p).map(n2).join(' ')).join('L')}Z`;
    drawn.push({ w, dash: part.dash, runs: lines.flatMap((l) => (lengthOf(l.points) < 14 ? [l.points] : strokesOf(l))).map((r) => spaced(r, step)) });
  }
  const strokes = drawn.map(({ w, dash, runs }) => runs.map((r) => {
    if (dash) return dashes(r, w, dash.split(' ').map(Number));
    const most = lengthOf(r) > 7 ? PAST * 0.45 : 0;
    return ink(r, w, { past: [most, most] });
  }).join('')).join('');
  return { ink: strokes + solid, text, hides, box: hides.length ? boxAround(hides.flatMap((h) => h.points)) : null };
}

/** The whole map in pen, as SVG: what drawLayers puts over the grid. */
export function penned(plan, art, style, { keep }) {
  const { ink: colour, inkWidth: width, labelFont: font } = style;
  const out = [];
  const caves = plan.caves.filter((c) => c.what !== 'rock');
  const rocks = plan.caves.filter((c) => c.what === 'rock');
  const squares = ([x, y]) => [x / U, y / U];
  const boxOf = (points, by = 0) => boxAround(points).map((v, i) => (i < 2 ? v / U - by : v / U + by));

  // doors and stamps first: every other line stops at them
  const stamps = [...art.doors, ...art.stamps].map((s) => {
    const r = Math.max(s.width ?? 1, s.length ?? 1);
    const [x, y] = squares([s.x, s.y]);
    return { s, ...keep('pen-stamp', JSON.stringify(s), [x - r, y - r, x + r, y + r], () => handStamp(s, width)) };
  });
  const covering = (box, list = stamps) => list.filter((k) => k.box && k.box[0] < box[2] && k.box[2] > box[0] && k.box[1] < box[3] && k.box[3] > box[1]).flatMap((k) => k.hides);
  const clear = (points, list) => {
    const over = covering(boxAround(points), list);
    return (p) => !over.some((o) => inOutline(p, o));
  };

  // ── water: its banks, and a few waves ──
  const found = bodies(plan);
  art.water.forEach((w, n) => {
    const waters = (found[n]?.parts ?? []).map((i) => plan.water[i]);
    const d = keep('pen-water', `${w.what} ${w.width} ${w.inside} ${w.d} ${waters.length > 1 ? waters.map((o) => `${o.what} ${o.width} ${o.points}`) : ''}`, boxOf(flatten(w.d).flatMap((l) => l.points), w.width / U), () => {
      const lines = flatten(w.d);
      const all = boxAround(lines.flatMap((l) => l.points)).map((v, i) => (i < 2 ? v - w.width : v + w.width));
      const dry = clear([[all[0], all[1]], [all[2], all[3]]]);
      const shown = (p) => dry(p) && (w.inside ? onFloor(plan, squares(p)) : !rocks.some((c) => inOutline(squares(p), c)));
      let made = '';
      const draw = (points, by) => { for (const r of kept(points, shown)) made += ink(r.points, width * by); };
      const shift = (line, off) => line.map((p, i) => {
        const [a, b] = [line[Math.max(0, i - 2)], line[Math.min(line.length - 1, i + 2)]];
        const l = dist(a, b) || 1;
        const o = off(i);
        return [p[0] + ((b[1] - a[1]) / l) * o, p[1] - ((b[0] - a[0]) / l) * o];
      });
      /** Broken waves down a stream, `off` from a line, to one `side` of its middle. */
      const waves = (line, off, side) => {
        const wave = (p) => noise(p[0] * 0.07 + side * 9, p[1] * 0.07, 31) > 0.42;
        for (const r of kept(shift(line, (i) => off + Math.sin(i * 0.8) * 0.9), (p) => wave(p) && shown(p))) if (lengthOf(r.points) > 9) made += ink(r.points, width * 0.6);
      };
      if (w.what === 'pool') {
        const { still, streams } = parted(waters);
        // a stream's end is left open, as it is when it stands alone
        const banks = (p) => { const [x, y] = squares(p); return shown(p) && !streams.some((s) => s.ends.some(({ at, way }) => dist([x, y], at) < (s.w.width ?? 1) / 2 + 0.15 && (x - at[0]) * way[0] + (y - at[1]) * way[1] > -0.03)); };
        for (const l of lines) for (const r of strokesOf(l)) for (const b of kept(spaced(r, 2.4), banks)) made += ink(b.points, width * 0.85);
        for (const s of streams) for (const side of [0.2, -0.2]) for (const run of runsBeside(s, (s.w.width ?? 1) * side)) waves(spaced(run.map(([x, y]) => [x * U, y * U]), 2), 0, side);
        const wet = (p) => lines.reduce((odd, l) => odd !== inside(p, l.points), false) && (!streams.length || still(squares(p)));
        const deep = (p) => shown(p) && wet(p) && noise(p[0] * 0.05, p[1] * 0.2, 32) > 0.38 && [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([a, b]) => wet([p[0] + a, p[1] + b]));
        for (const r of ruled(all, deep, { angle: 0, gap: 7.5, wave: 1.1, salt: 105 })) made += ink(r, width * 0.6);
        return made;
      }
      const [{ points }] = lines;
      const middle = spaced(points, 2);
      for (const side of [1, -1]) draw(shift(middle, () => (side * w.width) / 2), 0.85);
      for (const side of [0.2, -0.2]) waves(middle, w.width * side, side);
      return made;
    });
    out.push(el('g', { 'data-water': w.what, 'data-part': 'water' }, el('path', { d })));
  });

  // ── walls ──
  /** A wall and what is gone over of it: [first, again]. */
  const wall = (points, at, salt, ends, past = PAST) => {
    const long = lengthOf(points);
    const most = [ends[0] ? past : 0, ends[1] ? past : 0];
    return [ink(points, width, { past: most }), again(at, long, salt).map(([a, b, pass]) => ink(stretch(points, a, b, long), width * 0.8,
      { pass, past: [a > 0 ? 0 : most[0], b < long ? 0 : most[1]] })).join('')];
  };
  const straight = (d, kind, apart, make) => joined(d).map(([a, b]) => keep(kind, `${apart} ${a} ${b}`, boxOf([a, b], 0.5), () => {
    const points = spaced([a, b], 3);
    const over = clear([a, b].map((p, i) => p.map((v) => v + (i ? 1 : -1))));
    const near2 = apart ? caves.filter((c) => { const [x0, y0, x1, y1] = boxOf([a, b]); return !c.box || (c.box[0] <= x1 && c.box[2] >= x0 && c.box[1] <= y1 && c.box[3] >= y0); }) : [];
    return kept(points, (p) => over(p) && !near2.some((c) => inOutline(squares(p), c))).map(make);
  })).flat();
  const built = (r) => {
    const [a, b] = [r.points[0], r.points.at(-1)];
    const l = dist(a, b) || 1;
    const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return wall(r.points, a[0] * ux + a[1] * uy, Math.round((a[1] * ux - a[0] * uy) * 2), [r.from, r.to]);
  };
  const [first, over] = [['', ''], ['', '']];
  for (const [k, [d, apart]] of [[art.rim, true], [art.loose, false]].entries()) {
    for (const [one, two] of straight(d, 'pen-wall', apart, built)) { first[k] += one; over[k] += two; }
  }
  const open = straight(art.open, 'pen-open', true, (r) => dashes(r.points, width * 0.7)).join('');
  if (open) out.push(el('path', { d: open, 'data-part': 'open' }));
  // ink over ink is darker, so what is gone over is a path of its own
  out.push(el('g', { 'data-part': 'walls' }, el('path', { d: first.join('') }), el('path', { d: over.join('') })));

  // ── caves and round rooms, open where a floor or another meets them ──
  const joins = flatten(art.joins ?? '').map((l) => ({ points: l.points, box: boxAround(l.points) }));
  caves.forEach((c, i) => {
    const { d, gaps } = art.caves[i];
    const made = keep('pen-cave', `${i} ${c.what} ${JSON.stringify(gaps)} ${d}`, c.box ?? boxAround(c.points), () => {
      const [line] = flatten(d);
      const spots = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
      const dug = (p) => {
        const cell = key(Math.floor(p[0] / U), Math.floor(p[1] / U));
        const part = plan.parts.get(cell);
        return (plan.floor.has(cell) && (!part || inside(squares(p), part))) || joins.some((j) => inOutline(p, j));
      };
      const hole = clear(line.points);
      const edge = (p) => hole(p) && !spots.some(([x, y]) => dug([p[0] + x, p[1] + y])) && !caves.some((o) => o !== c && inOutline(squares(p), o));
      const gap = (p) => gaps.some((g) => Math.hypot(g.x - p[0], g.y - p[1]) < g.r);
      const lump = (p) => (c.what !== 'cave' ? p : [61, 62].map((salt, k) => p[k] + (noise(p[0] * 0.07, p[1] * 0.07, salt) - 0.5) * LUMPS));
      let [one, two, open2] = ['', '', ''];
      for (const part of strokesOf(line)) {
        const points = spaced(part, 2.5);
        for (const r of kept(points, (p) => edge(p) && !gap(p))) {
          const [a, b] = wall(r.points.map(lump), 0, near(r.points[0][0] + r.points[0][1] * 3), [r.from, r.to], PAST * 0.5);
          one += a;
          two += b;
        }
        if (gaps.length) for (const r of kept(points, (p) => edge(p) && gap(p))) open2 += dashes(r.points.map(lump), width * 0.7);
      }
      return [one, two, open2];
    });
    out.push(el('path', { d: made[0], 'data-cave': c.what }), made[1] && el('path', { d: made[1] }), made[2] && el('path', { d: made[2] }));
  });
  rocks.forEach((c, i) => {
    const { d } = art.rocks[i];
    out.push(el('path', { 'data-cave': 'rock', d: keep('pen-rock', d, c.box ?? boxAround(c.points), () => {
      const [line] = flatten(d);
      const free = clear(line.points);
      return strokesOf(line).flatMap((r) => kept(spaced(r, 2.4), free)).map((r) => ink(r.points, width)).join('')
        + ruled(boxAround(line.points), (p) => inside(p, line.points) && free(p), { angle: -0.8, gap: 2.6, salt: 101 }).map((r) => ink(r, width * 0.75)).join('');
    }) }));
  });

  // ── doors and stamps, each stopping where the next one stands ──
  const hand = { 'font-family': font.family, 'font-weight': font.weight ?? 400 };
  stamps.forEach(({ s, ink: d, text, hides }) => {
    out.push(el('g', { 'data-stamp': s.name, 'data-turn': s.turn ?? 0, 'data-size': `${s.width ?? 1}x${s.length ?? 1}`, 'data-flip': Boolean(s.flip), 'data-trapped': Boolean(s.trapped) },
      `<title>${escape(stampTitle(s))}</title>`,
      hides.length ? el('path', { d: `M${hides[0].points.map((p) => p.map(n2).join(' ')).join('L')}Z`, fill: 'transparent' }) : '',
      el('path', { d }),
      text.map((t) => el('text', { x: n2(t.at[0]), y: n2(t.at[1]), 'font-size': n2(t.size * (font.size / 15)), 'text-anchor': 'middle', ...hand,
        transform: `rotate(${penTilt(...t.at)} ${n2(t.at[0])} ${n2(t.at[1])})` }, escape(t.text)))));
  });
  return el('g', { fill: colour, 'fill-opacity': 0.9, 'data-part': 'pen-and-paper' }, out);
}

/** The top of the page: the map's name underlined, a square's size, and north. */
export function penHead([x0, y0, x1], title, feet, { ink: colour, inkWidth: width, titleFont: font }) {
  const base = y0 + 24;
  const face = { 'font-family': font.family, 'font-weight': font.weight ?? 400 };
  const long = Math.min(x1 - x0 - 150, String(title).length * font.size * 0.36);
  const under = Array.from({ length: Math.max(2, Math.ceil(long / 3)) }, (_, i) => [x0 + 12 + i * 3, base + 5]);
  const nx = x1 - 16;
  const line = (points) => ink(spaced(points, 2.5), width * 0.9);
  return el('g', { fill: colour, 'data-part': 'title' },
    el('text', { x: x0 + 14, y: base, 'font-size': font.size, ...face }, escape(title)),
    el('text', { x: nx - 14, y: base, 'text-anchor': 'end', 'font-size': font.size * 0.62, ...face }, escape(`1 square = ${feet} ft`)),
    el('text', { x: nx, y: base - 13, 'text-anchor': 'middle', 'font-size': font.size * 0.45, ...face }, 'N'),
    el('path', { d: ink(under, width * 0.8) + line([[nx, base + 4], [nx, base - 11]]) + line([[nx - 3.5, base - 6], [nx, base - 11.4]]) + line([[nx + 3.5, base - 6], [nx, base - 11.4]]) }));
}
