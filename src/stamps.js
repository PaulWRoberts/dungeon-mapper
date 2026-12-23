// The map stamps: the symbols mappers have drawn since the first printed
// dungeon maps.
//
// A stamp is drawn around its middle (0, 0) in 1/20 squares, `width` squares
// across and `length` along, before `turn` turns it (a door's wall runs left
// to right; stairs lead up the page). A part is { d, fill }: 'paper' covers
// what is under it, 'paper-only' does so with no outline, 'ink' is solid and
// 'none' is a line; `dash` breaks the line. { text, x, y, size } writes a
// letter and `level` keeps a part upright however the stamp is turned. The
// same small arrow, up or down, says which way every kind of stairs goes.

import { UNIT } from './geometry.js';

export const STAMP_NAMES = {
  door: 'Door', double_door: 'Double door', secret_door: 'Secret door', locked_door: 'Locked door',
  one_way_door: 'One-way door', false_door: 'False door', archway: 'Archway', portcullis: 'Portcullis',
  stairs: 'Stairs', spiral_stairs: 'Spiral stairs', trap_door: 'Trap door', pit: 'Pit', covered_pit: 'Covered pit',
  trap: 'Trap', pillar: 'Pillar', statue: 'Statue', altar: 'Altar', fountain: 'Fountain', well: 'Well', chest: 'Chest',
  rubble: 'Rubble', bridge: 'Bridge', place: 'Place',
};
export const STAMPS = Object.keys(STAMP_NAMES);

/** Stamps offered on the palette, in two rows of kinds: in a wall, on the floor. */
export const PALETTE = [
  ['In a wall', ['door', 'double_door', 'secret_door', 'locked_door', 'one_way_door', 'false_door', 'archway', 'portcullis']],
  ['On the floor', ['stairs', 'spiral_stairs', 'trap_door', 'pit', 'trap', 'pillar', 'statue', 'altar', 'fountain', 'well', 'chest',
    'rubble', 'bridge', 'place']],
];

/** Stamps that can be trapped (a small triangle beside them). */
export const TRAPPABLE = new Set(['door', 'double_door', 'secret_door', 'locked_door', 'one_way_door', 'false_door', 'chest', 'stairs']);
/** Stamps with a way they face, set by the drag. */
export const TURNED = new Set(['stairs', 'bridge', 'altar', 'chest']);
/** The most squares a door spans. */
export const WIDEST_DOOR = 6;

const box = (w, h, x = 0, y = 0) => `M${x - w} ${y - h}h${2 * w}v${2 * h}h${-2 * w}Z`;
const ring = (r, x = 0, y = 0) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const n1 = (v) => Math.round(v * 10) / 10;

/** The arrow every kind of stairs carries: up, or down. */
const arrow = (up, r = 5.6) => {
  const s = up ? -1 : 1;
  return [
    { d: ring(r), fill: 'paper', level: true, thin: true },
    { d: `M0 ${-3.4 * s}V${3 * s}M${-2.6} ${0.6 * s}L0 ${3.4 * s}L2.6 ${0.6 * s}`, fill: 'none', level: true, bold: true },
  ];
};
const triangle = (x, y, r = 4.4) => [
  { d: `M${x} ${y - r}L${n1(x + r)} ${n1(y + r * 0.75)}H${n1(x - r)}Z`, fill: 'paper' },
  { d: `M${x} ${n1(y - r * 0.35)}v${n1(r * 0.45)}M${x} ${n1(y + r * 0.42)}v0.1`, fill: 'none', bold: true },
];

const leaf = (half) => ({ d: box(Math.max(4, half - 4), 3.5), fill: 'paper' });
/** Stamps that stand up off the floor and so cast a shade. */
const RAISED = new Set(['pillar', 'statue', 'altar', 'fountain', 'well', 'chest']);
/** Leaves drawn as small slabs in a gap in the wall (a style's `walls: 'hand'`). */
const slab = (from, to) => ({ d: `M${from} -1.9H${to}V1.9H${from}Z`, fill: 'paper' });
const GAPPED = {
  door: (h) => [slab(4.8 - h, h - 4.8)],
  double_door: (h) => [slab(4 - h, -0.9), slab(0.9, h - 4)],
  locked_door: (h) => [slab(4.8 - h, h - 4.8), { d: ring(0.9), fill: 'ink' }],
  one_way_door: (h) => [slab(4.8 - h, h - 4.8), { d: 'M0 -3.5V-10M-2.6 -7.4L0 -10L2.6 -7.4', fill: 'none' }],
};
const IN_WALL = {
  door: (h) => [leaf(h)],
  double_door: (h) => [{ d: box(h - 1.5, 3.5), fill: 'paper' }, { d: 'M0 -3.5V3.5', fill: 'none' }],
  secret_door: () => [{ d: box(4.8, 6), fill: 'paper-only', level: true }, { text: 'S', x: 0, y: 5, size: 15, level: true }],
  locked_door: (h) => [leaf(h), { d: ring(1.5), fill: 'ink' }, { d: `M${-Math.max(4, h - 4)} 0H-1.5M1.5 0H${Math.max(4, h - 4)}`, fill: 'none' }],
  one_way_door: (h) => [leaf(h), { d: 'M0 -3.5V-11M-3 -8L0 -11L3 -8', fill: 'none' }],
  false_door: (h) => [leaf(h), { d: `M${-Math.max(4, h - 4)} -3.5L${Math.max(4, h - 4)} 3.5M${-Math.max(4, h - 4)} 3.5L${Math.max(4, h - 4)} -3.5`, fill: 'none' }],
  archway: (h) => [{ d: box(h - 2.5, 2), fill: 'paper-only' }, { d: `M${2.5 - h} -3.5V3.5M${h - 2.5} -3.5V3.5`, fill: 'none', bold: true },
    { d: `M${2.5 - h} 0H${h - 2.5}`, fill: 'none', dash: '2 2.4' }],
  portcullis: (h) => {
    const n = Math.max(5, Math.round((h * 2) / 4));
    return [{ d: box(h - 0.5, 2), fill: 'paper-only' },
      ...Array.from({ length: n }, (_, i) => ({ d: ring(1.2, n1(((i + 0.5) / n) * 2 * h - h), 0), fill: 'ink' }))];
  },
};

function stairs(w, l, up) {
  // the treads narrow towards the lower end, as printed maps draw them
  const steps = Math.max(5, Math.round((l * 2) / 4));
  let d = '';
  for (let i = 0; i < steps; i += 1) {
    const at = i / (steps - 1);
    const half = (w - 1.5) * (up ? 0.45 + 0.55 * at : 1 - 0.55 * at);
    d += `M${n1(-half)} ${n1(l - 2 - at * (2 * l - 4))}H${n1(half)}`;
  }
  return [{ d, fill: 'none' }, ...arrow(up)];
}

function spiral(w, l, up) {
  const r = Math.min(w, l) - 1;
  let d = '';
  for (let i = 0; i < 12; i += 1) {
    const a = (Math.PI * i) / 6;
    d += `M${n1(Math.cos(a) * 5)} ${n1(Math.sin(a) * 5)}L${n1(Math.cos(a) * r)} ${n1(Math.sin(a) * r)}`;
  }
  return [{ d: ring(r), fill: 'paper' }, { d, fill: 'none', thin: true }, ...arrow(up, 5)];
}

function star(r) {
  let d = '';
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (Math.PI * i) / 5;
    const q = i % 2 ? r * 0.42 : r;
    d += `${i ? 'L' : 'M'}${n1(Math.cos(a) * q)} ${n1(Math.sin(a) * q)}`;
  }
  return `${d}Z`;
}

/** Stones strewn over a box, the same every time. */
function rubble(w, l) {
  let seed = 48271;
  const next = () => { seed = (seed * 48271 + 11) % 2147483647; return seed / 2147483647; };
  const n = Math.min(120, Math.round((w * l) / 11));
  let d = '';
  for (let i = 0; i < n; i += 1) {
    const [x, y, r] = [(next() * 2 - 1) * (w - 3), (next() * 2 - 1) * (l - 3), 0.9 + next() * 1.9];
    const a = next() * 6;
    d += [0, 1, 2, 3].map((k) => `${k ? 'L' : 'M'}${n1(x + Math.cos(a + k * 1.6) * r)} ${n1(y + Math.sin(a + k * 1.6) * r * (k % 2 ? 0.7 : 1))}`).join('');
    d += 'Z';
  }
  return d;
}

const ON_FLOOR = {
  stairs: (w, l, s) => stairs(w, l, Boolean(s.flip)),
  spiral_stairs: (w, l, s) => spiral(w, l, Boolean(s.flip)),
  trap_door: (w, l, s) => [{ d: box(w - 2, l - 2), fill: 'paper' }, { d: `M${2 - w} ${2 - l}L${w - 2} ${l - 2}M${w - 2} ${2 - l}L${2 - w} ${l - 2}`, fill: 'none', thin: true },
    { d: ring(5), fill: 'paper-only', level: true }, { text: s.flip ? 'C' : 'T', x: 0, y: 3.4, size: 10, level: true }],
  pit: (w, l) => [{ d: box(w - 1.5, l - 1.5), fill: 'paper' }, { d: box(w * 0.55, l * 0.55), fill: 'none' },
    { d: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${n1(a * (w - 1.5))} ${n1(b * (l - 1.5))}L${n1(a * w * 0.55)} ${n1(b * l * 0.55)}`).join(''), fill: 'none' }],
  covered_pit: (w, l) => [{ d: box(w - 1.5, l - 1.5), fill: 'paper-only' }, { d: box(w - 1.5, l - 1.5), fill: 'none', dash: '3 2.4' },
    { d: `M${1.5 - w} ${1.5 - l}L${w - 1.5} ${l - 1.5}M${w - 1.5} ${1.5 - l}L${1.5 - w} ${l - 1.5}`, fill: 'none', dash: '3 2.4' }],
  trap: (w, l) => triangle(0, 1, Math.min(w, l) - 3.5),
  pillar: (w, l) => [{ d: ring(Math.min(w, l) * 0.55), fill: 'paper', bold: true }, { d: ring(Math.min(w, l) * 0.28), fill: 'none', thin: true }],
  statue: (w, l) => { const r = Math.min(w, l) - 2; return [{ d: ring(r), fill: 'paper' }, { d: star(r * 0.82), fill: 'ink' }]; },
  altar: (w, l) => [{ d: box(w * 0.8, l * 0.42), fill: 'paper', bold: true }, { d: box(w * 0.8 - 2.5, l * 0.42 - 2.2), fill: 'none', thin: true }],
  fountain: (w, l) => { const r = Math.min(w, l) - 1.5; return [{ d: ring(r), fill: 'paper' }, { d: ring(r - 2.4), fill: 'none', thin: true }, { d: `M0 ${-r * 0.5}C${r * 0.45} 0 ${r * 0.3} ${r * 0.42} 0 ${r * 0.42}C${-r * 0.3} ${r * 0.42} ${-r * 0.45} 0 0 ${-r * 0.5}Z`, fill: 'none' }]; },
  well: (w, l) => { const r = Math.min(w, l) * 0.68; return [{ d: ring(r), fill: 'paper' }, { d: ring(r * 0.62), fill: 'ink' }]; },
  chest: (w, l) => [{ d: box(w * 0.6, l * 0.42), fill: 'paper' }, { d: `M${n1(-w * 0.6)} ${n1(-l * 0.1)}H${n1(w * 0.6)}M0 ${n1(-l * 0.1)}v${n1(l * 0.2)}`, fill: 'none', bold: true }],
  rubble: (w, l) => [{ d: rubble(w, l), fill: 'paper', thin: true }],
  bridge: (w, l) => {
    const planks = Math.max(3, Math.round((2 * l) / 4));
    return [{ d: box(w * 0.7, l), fill: 'paper-only' },
      { d: Array.from({ length: planks }, (_, i) => `M${n1(-w * 0.7)} ${n1(-l + ((i + 0.5) * 2 * l) / planks)}H${n1(w * 0.7)}`).join(''), fill: 'none', thin: true },
      { d: `M${n1(-w * 0.7)} ${-l}V${l}M${n1(w * 0.7)} ${-l}V${l}`, fill: 'none', bold: true }];
  },
  place: (w, l) => [{ d: ring(Math.min(w, l)), fill: 'paper' }],
};

/** The parts of a stamp ({name, width, length, flip, trapped}), unturned; a
 *  name it doesn't know draws a small ring. `gapped` breaks the wall
 *  round a door. */
export function stampParts(stamp, gapped = false) {
  const w = ((stamp.width ?? 1) * UNIT) / 2;
  const l = ((stamp.length ?? 1) * UNIT) / 2;
  const make = gapped && GAPPED[stamp.name] ? [{ d: box(w - 2.8, 2.2), fill: 'paper-only' }, ...GAPPED[stamp.name](w)] : IN_WALL[stamp.name] ? IN_WALL[stamp.name](w) : ON_FLOOR[stamp.name]?.(w, l, stamp) ?? [{ d: ring(4), fill: 'none' }];
  if (!stamp.trapped) return make;
  return [...make, ...(IN_WALL[stamp.name] ? triangle(0, 9.5) : triangle(w - 4, l - 4))];
}

/** A stamp as a one-colour printed map draws it: pillars are solid. */
const PRINTED = { pillar: (w, l) => [{ d: ring(Math.min(w, l) * 0.46), fill: 'ink' }] };
export const printedParts = (stamp) => PRINTED[stamp.name]?.(((stamp.width ?? 1) * UNIT) / 2, ((stamp.length ?? 1) * UNIT) / 2) ?? stampParts(stamp);

/** The outline a raised stamp's shade takes, or null. */
export const stampShade = (stamp) => (RAISED.has(stamp.name) ? stampParts(stamp)[0].d : null);

/** The SVG transform that places a stamp whose middle is at (x, y) units. */
export function stampTransform({ x, y, turn = 0, flip = false, name }) {
  return `translate(${n1(x)} ${n1(y)})${turn ? ` rotate(${turn})` : ''}${flip && IN_WALL[name] ? ' rotate(180)' : ''}`;
}

/** What turns an upright part (a letter, an arrow) back level. */
export function levelTransform({ turn = 0, flip = false, name }) {
  const by = turn + (flip && IN_WALL[name] ? 180 : 0);
  return by % 360 ? `rotate(${-by})` : undefined;
}

/** A stamp in words, for its title: "Stairs going up, trapped". */
export function stampTitle(stamp) {
  const name = STAMP_NAMES[stamp.name] ?? stamp.name;
  const way = stamp.name.endsWith('stairs') ? (stamp.flip ? ' going up' : ' going down') : stamp.name === 'trap_door' && stamp.flip ? ' in the ceiling' : '';
  return `${name}${way}${stamp.trapped ? ', trapped' : ''}`;
}
