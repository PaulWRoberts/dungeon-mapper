// Draws a dungeon map as SVG: a page of graph paper with the rock, floors,
// walls, water, stamps, labels and pen lines on it, in one of five styles.
//
// A map is a plan (plan.js) or the list of shapes a plan is stored as. The
// answer is text, so it works the same in a browser and in Node. The same map
// always draws the same picture, and nothing already drawn moves as a map
// grows: every hand-drawn mark comes from its own place on the paper.

import { LIMIT, PAGE, UNIT, extent, smoothPath, unpack } from './geometry.js';
import { penCircle, penHead, penTilt } from './pen.js';
import { drawLayers, isPainted } from './layers.js';
import { fromShapes, toShapes } from './plan.js';
import { styleOf } from './styles.js';
import { el, escape } from './svg.js';

export { drawLayers, drawStamp } from './layers.js';
export { penCircle, penTilt } from './pen.js';
export { planArt } from './planart.js';
export { PALETTE, STAMPS, STAMP_NAMES, TRAPPABLE, TURNED, WIDEST_DOOR, stampTitle } from './stamps.js';
export { STYLES } from './styles.js';

const HEAD = 34;                                 // units the title band takes

/** Whether a label is a room's number (3, 12a, W4), for a style's `badges`. */
const isNumber = (text) => /^[A-Za-z]?\d{1,3}[A-Za-z]?$/.test(text);

const lettering = (font, size = font.size) => ({
  'font-family': font.family, 'font-weight': font.weight ?? 400, 'font-style': font.italic ? 'italic' : null,
  'font-size': size, 'letter-spacing': font.spacing ? font.spacing * size : null,
});
const words = (font, text) => escape(font.caps ? String(text).toUpperCase() : text);

function drawLabel({ x, y, text }, style) {
  const font = style.labelFont;
  const said = String(text).trim();
  if (style.walls === 'pen' && !isPainted(style)) {
    const numbered = style.badges && isNumber(said);
    const across = numbered ? x + 5 : x;
    return (numbered ? el('path', { d: penCircle(across, y - 5, 6 + said.length * 2.2), fill: style.ink, 'data-part': 'badge' }) : '')
      + el('text', { x: across, y, 'text-anchor': numbered ? 'middle' : null, fill: style.label, ...lettering(font), transform: `rotate(${penTilt(x, y, numbered ? 12 : 4)} ${across} ${y})` }, words(font, said));
  }
  if (style.badges && isNumber(said)) {
    const r = Math.max(7, font.size * 0.38 * (0.7 + said.length * 0.28));
    return el('circle', { cx: x + r * 0.75, cy: y - font.size * 0.32, r, fill: '#fbf8f1', stroke: style.ink, 'stroke-width': 1.1, 'data-part': 'badge' })
      + el('text', { x: x + r * 0.75, y, 'text-anchor': 'middle', fill: style.label, ...lettering(font, font.size * 0.9), 'letter-spacing': null }, words(font, said));
  }
  return el('text', { x, y, fill: style.label, ...lettering(font), 'paint-order': 'stroke', stroke: style.labelHalo, 'stroke-width': 3, 'stroke-linejoin': 'round' },
    words(font, text));
}

/** The title band: the map's name, a north arrow and a scale bar three squares long. */
function drawHead([x0, y0, x1], title, feet, style) {
  if (style.walls === 'pen' && !isPainted(style)) return penHead([x0, y0, x1], title, feet, style);
  const { ink, titleFont: font } = style;
  const bar = 3 * UNIT;
  const bx = x1 - 14 - bar - 62;
  const base = y0 + HEAD - 12;
  return el('g', { 'data-part': 'title' },
    el('text', { x: x0 + 14, y: base, fill: ink, ...lettering(font) }, words(font, title)),
    el('path', { d: `M${bx - 14} ${base - 13}L${bx - 10} ${base + 2}L${bx - 14} ${base - 1}L${bx - 18} ${base + 2}Z`, fill: ink }),
    el('rect', { x: bx, y: base - 8, width: bar, height: 7, fill: 'none', stroke: ink }),
    [0, 2].map((i) => el('rect', { x: bx + (bar * i) / 3, y: base - 8, width: bar / 3, height: 7, fill: ink })),
    el('text', { x: x1 - 14, y: base, 'text-anchor': 'end', fill: ink, ...lettering(font, 11) }, words(font, `${3 * feet} feet`)));
}

/** A style with each texture's picture found: `from` is the folder they are
 *  served from, or a function from a file's name to its URL. */
function textured(style, from) {
  if (!from) return style;
  const url = typeof from === 'function' ? from : (file) => `${String(from).replace(/\/$/, '')}/${file}`;
  return { ...style, textures: Object.fromEntries(Object.entries(style.textures ?? {}).map(([kind, t]) => [kind, { ...t, url: t.url ?? url(t.file) }])) };
}

/** The page a map needs, in squares: what is drawn and `margin` round it. */
function pageFor(shapes, margin) {
  const drawn = extent(shapes);
  if (!drawn) return PAGE.map((v) => v / UNIT);
  return drawn.map((v, i) => (i < 2 ? Math.max(LIMIT[i] / UNIT, Math.floor(v / UNIT) - margin) : Math.min(LIMIT[i] / UNIT, Math.ceil(v / UNIT) + margin)));
}

/**
 * Draw a map. Options: `style` (an id of STYLES or an object like one),
 * `size` (pixels a square), `page` ([x0, y0, x1, y1] in squares; what is
 * drawn and `margin` squares round it by default), `title`, `feet` (a
 * square's side), `grid` (false leaves off the page's own), `textures`,
 * `fonts` ({label, title}: CSS families) and `id`.
 */
export function drawDungeonMap(map, { style: wanted = 'ink', size = 20, page = null, margin = 2, title = '', feet = 10, grid = true, textures = null, fonts = {}, id = 'map' } = {}) {
  const shapes = Array.isArray(map) ? map : toShapes(map);
  const plan = Array.isArray(map) ? fromShapes(map) : map;
  let style = textured(styleOf(wanted), textures);
  style = { ...style, labelFont: { ...style.labelFont, ...(fonts.label && { family: fonts.label }) }, titleFont: { ...style.titleFont, ...(fonts.title && { family: fonts.title }) } };
  const box = (page ?? pageFor(shapes, margin)).map((v) => v * UNIT);
  const [x0, y0, x1, y1] = box;
  const top = title ? y0 - HEAD : y0;
  const sheet = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const whole = { ...sheet, y: top, height: y1 - top };
  const painted = isPainted(style);
  const solid = painted && style.rockEdge === 'solid';
  const { defs, under, over, fills } = drawLayers(plan, { style, id, paper: [x0, top, x1, y1] });
  const byHand = painted && style.floorGrid === 'hand';
  const printed = grid && !(painted && style.floorGrid === 'floors');
  const pens = plan.pens.map((p) => smoothPath(unpack(p.points)));
  const scale = size / UNIT;
  const [width, height] = [whole.width * scale, whole.height * scale];

  const svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${x0} ${top} ${whole.width} ${whole.height}`, width, height, role: 'img', 'aria-label': title || 'Dungeon map' },
    el('defs', {}, defs),
    el('rect', { ...whole, fill: style.paper }),
    fills.paper && el('rect', { ...whole, fill: fills.paper, opacity: style.textures.paper.opacity }),
    solid && el('rect', { ...sheet, fill: style.rock, opacity: style.rockOpacity, 'data-part': 'solid' }),
    solid && fills.rock && el('rect', { ...sheet, fill: fills.rock, opacity: style.textures.rock.opacity }),
    // a grid ruled by hand lies on the floors; the page's shows faintly under the rock
    printed && byHand && el('rect', { ...sheet, fill: fills.grid, opacity: 0.4 }),
    under,
    // on dotted rock the grid lies under the pen's marks, not across them
    printed && !byHand && el('rect', { ...sheet, fill: fills.grid, 'data-part': 'grid', style: painted && style.rockEdge === 'stipple' ? 'mix-blend-mode:multiply' : null }),
    style.textures.edges?.url && el('image', { ...whole, href: style.textures.edges.url, opacity: style.textures.edges.opacity, preserveAspectRatio: 'none', 'data-part': 'edges' }),
    el('rect', { ...sheet, fill: 'none', stroke: style.gridMajor, 'stroke-width': 1.1 }),
    el('g', { fill: 'none', stroke: style.ink, 'stroke-width': style.inkWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      solid && pens.map((d) => el('path', { d, stroke: style.floor, 'stroke-width': style.inkWidth + 2.4 })),
      pens.map((d) => el('path', { d, 'data-part': 'pen' }))),
    over,
    plan.labels.map((l) => drawLabel({ ...l, x: l.x * UNIT, y: l.y * UNIT }, style)),
    title && drawHead([x0, top, x1], title, feet, style));

  return {
    svg, width, height,
    /** The page, in squares: [x0, y0, x1, y1]. */
    page: box.map((v) => v / UNIT),
    /** A point of the picture, in its own pixels, as a point on the map, in squares. */
    toSquares: (x, y) => [(x / scale + x0) / UNIT, (y / scale + top) / UNIT],
    /** And back again. */
    toPixels: (x, y) => [(x * UNIT - x0) * scale, (y * UNIT - top) * scale],
  };
}
