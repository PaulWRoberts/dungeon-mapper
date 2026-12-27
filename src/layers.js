// A plan drawn in a style, as pieces of SVG: what goes under the page's grid
// (the rock outside the walls, the floors) and what goes over it (water, ink
// and stamps). drawDungeonMap (index.js) puts them on a page; an editor with
// a page of its own can place them itself.
//
// Rock is only ever outside: the band is drawn along every edge between a
// floor and rock, and the floors are laid over its inner half. A column
// standing in a cave is a hole in the floor, so the same rock shows in it.
// Where a floor is open (a passage nobody has followed yet) the rock stops.

import { boxed } from './boxes.js';
import { PAGE, UNIT } from './geometry.js';
import { currents } from './currents.js';
import { recall } from './memory.js';
import { penned } from './pen.js';
import { onFloor } from './plan.js';
import { debris, handGrid, hatching, planArt } from './planart.js';
import { levelTransform, printedParts, stampParts, stampShade, stampTitle, stampTransform } from './stamps.js';
import { shallows } from './shallows.js';
import { bricks, contours, rings, ripples, streamLines, stipple } from './stipple.js';
import { styleOf } from './styles.js';
import { el, escape } from './svg.js';

// the masks cover any paper
const ALL = { x: -100000, y: -100000, width: 200000, height: 200000 };
const ROUND = { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

/** Whether a style lays rock or floors, or only draws lines. */
export const isPainted = (style) => Boolean(style.rock || style.floor);

/** One stamp as SVG, in units, around its (x, y): on a map, or on a
 *  palette's button. */
export function drawStamp(stamp, { ink = '#45484d', paper = '#fbfcfd', title = true, width = 1.4, shade = null, soft = false, gapped = false, printed = false } = {}) {
  const placed = { ...stamp, x: stamp.x ?? 0, y: stamp.y ?? 0 };
  const level = levelTransform(placed);
  const cast = shade && stampShade(placed);
  return (cast ? el('g', { transform: `translate(${soft ? 1.8 : -1.8} 1.8)`, opacity: soft ? 0.45 : null },
    el('path', { d: cast, transform: stampTransform(placed), fill: shade, stroke: shade, 'stroke-width': width })) : '')
    + el('g', { transform: stampTransform(placed), fill: 'none', stroke: ink, 'stroke-width': width, ...ROUND,
      'data-stamp': stamp.name, 'data-turn': stamp.turn ?? 0, 'data-size': `${stamp.width ?? 1}x${stamp.length ?? 1}`,
      'data-flip': Boolean(stamp.flip), 'data-trapped': Boolean(stamp.trapped) },
    title && `<title>${escape(stampTitle(stamp))}</title>`,
    (printed ? printedParts(stamp) : stampParts(stamp, gapped)).map((p) => (p.text
      ? el('text', { x: p.x, y: p.y, 'font-size': p.size, 'text-anchor': 'middle', fill: ink, stroke: 'none', transform: p.level ? level : null,
        'font-family': "'IM Fell English', Georgia, serif", 'font-weight': 700 }, escape(p.text))
      : el('path', { d: p.d, fill: p.fill === 'ink' ? ink : p.fill === 'none' ? 'none' : paper, stroke: p.fill === 'paper-only' ? 'none' : null,
        'stroke-width': p.bold ? width * 1.35 : p.thin ? width * 0.65 : null, 'stroke-dasharray': p.dash, 'stroke-linecap': p.dash ? 'butt' : null,
        transform: p.level ? level : null }))));
}

/**
 * The plan's layers, as SVG text in units:
 *   defs    masks, patterns and filters; put them in the same <svg>
 *   under   the rock and the floors ('' for a style with neither)
 *   over    water, walls, doors and stamps
 *   fills   `grid`, `paper` and `rock`: url(#…) for each pattern in `defs`
 *           (null when the style has no such texture)
 * `id` keeps the ids of several maps on one page apart. `paper` is the box
 * of the page, in units. `lines: true` draws only `over`, with no paint, for
 * a ghost of what a tool would place. `art` is planArt(plan, style.walls),
 * if you have it already. `memory`, an object you keep for this map and pass
 * each time, makes drawing it again quick: only what is near a change is
 * worked out afresh, and the picture is the same.
 */
export function drawLayers(given, { style: wanted, id: name = 'map', paper = PAGE, lines = false, art: made = null, memory = null } = {}) {
  const plan = boxed(given);
  const kept = recall(lines ? null : memory, plan);
  const style = styleOf(wanted);
  const laid = !lines && isPainted(style);
  const art = made ?? planArt(plan, isPainted(style) ? style.walls : 'ruled');
  const prefix = String(name).replace(/[^\w-]/g, '_');
  const id = (part) => `${prefix}-${part}`;
  const url = (part) => `url(#${id(part)})`;
  const page = { x: paper[0], y: paper[1], width: paper[2] - paper[0], height: paper[3] - paper[1] };

  const { ink, inkWidth, shade: shadeColour, rockEdge, floorGrid } = style;
  const textures = lines ? {} : Object.fromEntries(Object.entries(style.textures ?? {}).filter(([, t]) => t?.url));
  const hand = laid && ['hand', 'carved'].includes(style.walls);
  const printed = laid && style.walls === 'printed';
  const carved = laid && rockEdge === 'bevel';
  const solid = isPainted(style) && rockEdge === 'solid';
  const shade = laid ? shadeColour : null;
  const water = style.water ?? '#dbe7ee';
  const waterInk = style.waterInk ?? ink;
  const { caves, rocks } = art;
  // old parchment's water has a shore of its own, drawn by hand
  const inked = laid && rockEdge === 'hatch' ? shallows(plan) : null;
  const waters = inked ? art.water.map((w, i) => (inked[i].shore ? { ...w, what: 'pool', d: inked[i].shore } : w)) : art.water;
  const caveShapes = (attrs = {}) => caves.map((c) => el('path', { d: c.d, ...attrs }));
  const rockShapes = (attrs = {}) => rocks.map((r) => el('path', { d: r.d, ...attrs }));
  const floors = (fill, opacity) => el('g', { fill, opacity }, el('path', { d: art.floor }), caveShapes());
  const walls = () => el('g', { mask: caves.length ? url('rim') : null }, el('path', { d: art.rim }))
    + el('path', { d: art.loose }) + caves.map((c, i) => el('path', { d: c.d, mask: url(`cave-${i}`) })).join('');
  const everywhere = el('rect', { ...ALL, fill: '#fff' });
  const mask = (part, ...children) => el('mask', { id: id(part), maskUnits: 'userSpaceOnUse', ...ALL }, everywhere, children);

  // ── what the layers refer to ────────────────────────────────────────────
  const defs = [];
  if (!lines) {
    defs.push(
      el('pattern', { id: id('squares'), width: UNIT, height: UNIT, patternUnits: 'userSpaceOnUse' },
        el('path', { d: `M${UNIT} 0H0V${UNIT}`, fill: 'none', stroke: style.grid, 'stroke-width': 0.7 })),
      el('pattern', { id: id('grid'), width: UNIT * 5, height: UNIT * 5, patternUnits: 'userSpaceOnUse' },
        el('rect', { width: UNIT * 5, height: UNIT * 5, fill: url('squares') }),
        el('path', { d: `M${UNIT * 5} 0H0V${UNIT * 5}`, fill: 'none', stroke: style.gridMajor, 'stroke-width': style.rockEdge === 'bevel' ? 0.7 : 1.1 })),
    );
    for (const [kind, t] of Object.entries(textures)) {
      if (kind === 'edges') continue;             // stretched over a page, not tiled
      const size = (t.size ?? 4) * UNIT;
      defs.push(el('pattern', { id: id(`texture-${kind}`), width: size, height: size, patternUnits: 'userSpaceOnUse' },
        el('image', { href: t.url, width: size, height: size, preserveAspectRatio: 'none' })));
    }
  }
  const fills = () => {
    const texture = (kind) => (textures[kind] ? url(`texture-${kind}`) : null);
    return { grid: lines ? null : url('grid'), paper: texture('paper'), rock: texture('rock') };
  };
  if (!isPainted(style) && style.walls === 'pen') {
    // drawn by hand, line by line: nothing to mask, and nothing painted over
    const over = penned(plan, art, style, kept);
    kept.done();
    return { defs: defs.join(''), under: '', over, fills: fills() };
  }
  if (laid) {
    defs.push(mask('open', el('path', { d: art.mouths, fill: '#000' }),
      caves.flatMap((c) => c.gaps).map((g) => el('circle', { cx: g.x, cy: g.y, r: g.r * 1.35, fill: '#000' }))));
    if (floorGrid === 'hand' && waters.some((w) => w.what === 'pool')) {
      // set half a square off, so the dashes meet in a cross at every corner
      const half = UNIT / 2;
      defs.push(el('pattern', { id: id('wet-grid'), width: UNIT, height: UNIT, x: -half, y: -half, patternUnits: 'userSpaceOnUse' },
        el('path', { d: `M${half} -1.25V${UNIT}M-1.25 ${half}H${UNIT}`, fill: 'none', stroke: style.gridMajor, 'stroke-width': 1, 'stroke-dasharray': '2.5 2.5' })));
    }
    if (rocks.length) defs.push(mask('rocks', rockShapes({ fill: '#000' })));
    if (shade || floorGrid === 'floors') defs.push(el('clipPath', { id: id('shaded') }, el('path', { d: art.floor }), caveShapes()));
    if (shade && carved) {
      defs.push(
        mask('sunk', rockShapes({ fill: '#000' }), el('path', { d: art.loose, stroke: '#000', 'stroke-width': inkWidth * 1.5, fill: 'none' })),
        // the rock's shade on the floors, deepest by the top and left walls
        el('filter', { id: id('sinks'), filterUnits: 'userSpaceOnUse', ...page, 'color-interpolation-filters': 'sRGB' },
          el('feFlood', { 'flood-color': shade, result: 'shade' }),
          [[2, 1.8, 0.75], [4, 7.5, 0.95]].map(([by, blur, dark], i) => [
            el('feOffset', { in: 'SourceAlpha', dx: by, dy: by }), el('feGaussianBlur', { stdDeviation: blur }),
            el('feComponentTransfer', { result: `rock${i}` }, el('feFuncA', { type: 'linear', slope: -dark, intercept: dark })),
            el('feComposite', { in: 'shade', in2: `rock${i}`, operator: 'in', result: `fall${i}` })]),
          el('feMerge', { result: 'both' }, el('feMergeNode', { in: 'fall0' }), el('feMergeNode', { in: 'fall1' })),
          el('feComposite', { in: 'both', in2: 'SourceAlpha', operator: 'in' })),
      );
    }
  }
  if (caves.length) {
    defs.push(mask('rim', caveShapes({ fill: '#000' })));
    caves.forEach((c, i) => {
      const others = [el('path', { d: art.floor, fill: '#000' }), caves.filter((o) => o !== c).map((o) => el('path', { d: o.d, fill: '#000' }))];
      defs.push(mask(`cave-${i}`, others, c.gaps.map((g) => el('circle', { cx: g.x, cy: g.y, r: g.r, fill: '#000' }))));
      if (c.gaps.length) {
        defs.push(mask(`apart-${i}`, others),
          el('clipPath', { id: id(`gaps-${i}`) }, c.gaps.map((g) => el('circle', { cx: g.x, cy: g.y, r: g.r + 0.5 }))));
      }
    });
  }
  if (waters.length) {
    defs.push(el('clipPath', { id: id('floors') }, el('path', { d: art.floor }), caveShapes()),
      carved && el('filter', { id: id('banks'), filterUnits: 'userSpaceOnUse', ...page }, el('feGaussianBlur', { stdDeviation: 3 })),
      waters.map((w, i) => (w.what === 'pool' ? el('clipPath', { id: id(`pool-${i}`) }, el('path', { d: w.d, 'clip-rule': 'evenodd' })) : '')));
  }

  // ── the rock and the floors ─────────────────────────────────────────────
  const edge = (stroke, width, opacity, part) => el('g', { fill: 'none', stroke, 'stroke-width': width, ...ROUND, opacity, 'data-part': part },
    el('path', { d: art.rim }), caveShapes(), rockShapes({ fill: stroke }));
  const rock = () => {
    const out = [];
    if (style.rock && !['hatch', 'stipple', 'bevel', 'solid'].includes(rockEdge)) out.push(edge(style.rock, style.rockWidth, style.rockOpacity, 'rock'));
    if (textures.rock && !solid) out.push(edge(url('texture-rock'), style.rockWidth, textures.rock.opacity));
    if (rockEdge === 'hatch') {
      const { strokes, stones, shade: blots } = hatching(plan, kept);
      out.push(el('g', { stroke: style.rock, 'stroke-linecap': 'round', fill: 'none', opacity: style.rockOpacity },
        blots.map(([d, width]) => el('path', { d, 'stroke-width': width }))),
      el('path', { d: strokes, stroke: ink, 'stroke-width': 1.35, 'stroke-linecap': 'round', fill: 'none', 'data-part': 'hatching' }),
      el('path', { d: stones, stroke: ink, 'stroke-width': 0.9, fill: style.paper }));
    }
    if (carved) {
      // the cut edge of the rock: a pale rim, brightest where it faces the light
      out.push(el('g', { fill: 'none', 'stroke-linejoin': 'round', 'stroke-width': style.rockWidth, 'data-part': 'bevel' },
        [[-1.2, 0.3], [1.5, 1]].map(([by, bright]) => el('g',
          { transform: `translate(${by} ${by})`, stroke: style.rock, opacity: style.rockOpacity * bright }, walls()))));
    }
    if (rockEdge === 'stipple') {
      const { dots, stones } = stipple(plan, kept);
      out.push(dots.map(([d, width], i) => el('path', { d, stroke: style.rock, 'stroke-width': width, 'stroke-linecap': 'round', fill: 'none', 'data-part': i ? null : 'stipple' })),
        el('path', { d: stones, stroke: ink, 'stroke-width': 1, 'stroke-linejoin': 'round', fill: style.paper }),
        el('path', { d: bricks(plan, kept), stroke: ink, 'stroke-width': 0.75, 'stroke-linecap': 'round', fill: 'none', 'data-part': 'bricks' }));
    }
    return out;
  };
  const ground = () => {
    const out = [floors(style.floor, 1)];
    if (textures.floor) out.push(floors(url('texture-floor'), textures.floor.opacity));
    if (shade && !carved) {
      out.push(el('g', { 'clip-path': url('shaded'), 'data-part': 'shade' },
        el('g', { transform: 'translate(-2 2)', fill: 'none', stroke: shade, 'stroke-width': 3.6, 'stroke-linejoin': 'round' },
          walls(), rockShapes({ fill: shade }))));
    }
    if (floorGrid === 'hand') {
      const { ruled, dotted } = handGrid(plan);
      out.push(el('path', { d: ruled, stroke: style.gridMajor, 'stroke-width': 1, 'stroke-linecap': 'round', fill: 'none', 'data-part': 'hand-grid' }),
        el('path', { d: dotted, stroke: style.gridMajor, 'stroke-width': 1, 'stroke-dasharray': '2.5 2.5', fill: 'none' }));
    }
    return out;
  };
  const under = laid ? el('g', { 'data-part': 'paint', 'data-rock': rockEdge },
    // Safari only masks a group with something inside it that is a group too
    el('g', { mask: url('open') }, el('g', {}, rock())), el('g', { mask: rocks.length ? url('rocks') : null }, ground())) : '';

  // ── water, ink and stamps ───────────────────────────────────────────────
  const over = [];
  const swirls = carved ? currents(plan, kept) : null;
  const flow = hand && !carved ? ripples(plan) : null;
  const ringed = printed ? rings(plan) : null;
  // the lines down streams that join, for the styles that draw one with dashes
  const courses = swirls || flow || inked ? null : streamLines(plan);
  waters.forEach((w, i) => {
    // the shore, then broken lines following it in, as printed maps draw water
    const { d } = w;
    const path = (attrs) => el('path', { d, ...attrs });
    const shore = { stroke: ink, 'stroke-width': 1.3 };
    const cap = w.straight ? 'butt' : 'round';
    const parts = [];
    if (swirls) {
      // painted, shaded in from its banks, and inked with a brush
      const lay = (colour, opacity) => path(w.what === 'pool' ? { fill: colour, opacity } : { stroke: colour, opacity, 'stroke-width': w.width - 1.3, 'stroke-linecap': cap });
      if (w.what !== 'pool') parts.push(path({ d: w.rim ?? d, stroke: ink, 'stroke-width': w.width + 1.3, 'stroke-linecap': cap }));
      parts.push(lay(water), textures.water && lay(url('texture-water'), textures.water.opacity));
      if (w.what === 'pool') {
        parts.push(el('g', { 'clip-path': url(`pool-${i}`) }, el('g', { filter: url('banks'), stroke: waterInk },
          path({ 'stroke-width': Math.min(11, w.width * 0.3), opacity: 0.38 }), path({ 'stroke-width': Math.min(4, w.width * 0.14), opacity: 0.4, transform: 'translate(1 1)' }))));
      }
      parts.push(el('path', { d: swirls[i].light, fill: '#fff', opacity: 0.38 }), el('path', { d: swirls[i].ink, fill: waterInk, 'data-part': 'currents' }));
      if (w.what === 'pool') {
        // a river through the rock is measured like a floor
        if (!w.inside && floorGrid === 'floors') parts.push(el('rect', { ...ALL, fill: url('grid'), 'clip-path': url(`pool-${i}`) }));
        parts.push(path({ stroke: ink, 'stroke-width': 1.5 }));
      }
    } else if (flow) {
      const wet = textures.water ? url('texture-water') : water;
      if (w.what === 'pool') {
        parts.push(path({ fill: wet, ...shore }));
      } else {
        parts.push(path({ d: w.rim ?? d, stroke: ink, 'stroke-width': w.width + 1.3, 'stroke-linecap': cap }), path({ stroke: wet, 'stroke-width': w.width - 1.3, 'stroke-linecap': cap }));
      }
      parts.push(el('path', { d: flow[i], stroke: waterInk, 'stroke-width': 0.8, 'stroke-linecap': 'round' }));
    } else if (inked) {
      if (w.what === 'pool') parts.push(path({ fill: water, stroke: ink, 'stroke-width': inkWidth * 0.75 }));
      else parts.push(path({ d: w.rim ?? d, stroke: ink, 'stroke-width': w.width + inkWidth * 0.75, 'stroke-linecap': cap }), path({ stroke: water, 'stroke-width': w.width - inkWidth * 0.75, 'stroke-linecap': cap }));
      // its squares are counted like the cave's, so the same dashes run on over it
      if (w.what === 'pool' && floorGrid === 'hand') parts.push(el('rect', { ...ALL, fill: url('wet-grid'), opacity: 0.6, 'clip-path': url(`pool-${i}`), 'data-part': 'wet-grid' }));
      parts.push(el('path', { d: inked[i].lines, stroke: waterInk, 'stroke-width': 1, 'stroke-linecap': 'round', 'data-part': 'shallows' }));
    } else if (w.what === 'pool') {
      parts.push(path({ fill: water, ...shore }));
      if (ringed) parts.push(el('path', { d: ringed[i], stroke: ink, 'stroke-width': 1 }));
      else if (w.lakes) {
        parts.push(el('g', { 'clip-path': url(`pool-${i}`) },
          el('path', { d: w.lakes, stroke: ink, 'stroke-width': 13, 'stroke-dasharray': '16 7 5 9', opacity: 0.8 }), el('path', { d: w.lakes, stroke: water, 'stroke-width': 11.4 }), path(shore)));
      }
      const { sides, middle } = courses[i];
      if (sides) parts.push(el('path', { d: sides, stroke: ink, 'stroke-width': 0.75, 'stroke-dasharray': '17 9 6 12', opacity: 0.8 }));
      if (middle) parts.push(el('path', { d: middle, stroke: ink, 'stroke-width': 0.8, 'stroke-dasharray': '9 13 4 8', opacity: 0.8 }));
    } else {
      parts.push(path({ d: w.rim ?? d, stroke: ink, 'stroke-width': w.width + 1.3, 'stroke-linecap': cap }), path({ stroke: water, 'stroke-width': w.width - 1.3, 'stroke-linecap': cap }));
      if (w.width > UNIT * 0.75) {
        parts.push(path({ stroke: ink, 'stroke-width': w.width * 0.5, 'stroke-dasharray': '17 9 6 12', opacity: 0.8 }), path({ stroke: water, 'stroke-width': w.width * 0.5 - 1.5 }));
      }
      parts.push(path({ stroke: ink, 'stroke-width': 0.8, 'stroke-dasharray': '9 13 4 8', opacity: 0.8 }));
    }
    over.push(el('g', { 'clip-path': w.inside ? url('floors') : null, mask: laid && rocks.length ? url('rocks') : null, fill: 'none', 'fill-rule': 'evenodd', 'stroke-linejoin': 'round', 'data-water': art.water[i].what, 'data-part': 'water' }, parts));
  });
  if (laid && floorGrid === 'floors') {
    over.push(el('g', { 'clip-path': url('shaded'), mask: rocks.length ? url('rocks') : null },
      el('rect', { ...ALL, fill: url('grid'), 'data-part': 'floor-grid' })));
    if (shade && carved) over.push(el('g', { filter: url('sinks'), 'data-part': 'shade' }, el('g', { mask: url('sunk') }, floors('#fff', 1))));
  }
  if (hand && !carved) over.push(el('path', { d: contours(plan, kept), stroke: ink, 'stroke-width': 0.7, ...ROUND, fill: 'none' }));
  if (laid && style.debris) {
    const { grit, stones, specks } = debris(plan, kept, carved, floorGrid === 'hand');
    over.push(el('path', { d: grit, stroke: ink, 'stroke-width': 1.1, 'stroke-linecap': 'round', fill: 'none' }),
      specks && el('path', { d: specks, fill: ink, 'data-part': 'specks' }),
      el('path', { d: stones, stroke: ink, 'stroke-width': 0.8, fill: style.floor, 'data-part': 'debris' }));
  }
  over.push(el('g', { fill: 'none', stroke: ink, 'stroke-width': inkWidth, ...ROUND },
    el('g', { mask: caves.length ? url('rim') : null },
      el('path', { d: art.open, 'stroke-width': inkWidth * 0.55, 'stroke-dasharray': '2 3', 'data-part': 'open' }),
      el('path', { d: art.rim, 'data-part': 'walls' })),
    // on solid rock the ink is the rock's own colour, and stands out by a white edge
    solid && el('path', { d: art.bare, stroke: style.floor, 'stroke-width': inkWidth * 2 + 2.6 }),
    el('path', { d: art.loose, 'stroke-width': carved ? inkWidth * 1.5 : printed ? inkWidth * 2 : null }),
    caves.map((c, i) => [el('path', { d: c.d, mask: url(`cave-${i}`), 'data-cave': c.what }),
      c.gaps.length ? el('g', { mask: url(`apart-${i}`) },
        el('path', { d: c.d, 'clip-path': url(`gaps-${i}`), 'stroke-width': inkWidth * 0.55, 'stroke-dasharray': '2 3' })) : '']),
    rockShapes({ 'data-cave': 'rock' })));
  const paperColour = style.floor ?? style.paper;
  const look = { ink, gapped: hand, shade, soft: carved, printed };
  over.push(art.doors.map((s) => drawStamp(s, { ...look, paper: carved ? '#fdfbf6' : paperColour })));
  if (solid) {
    over.push(art.stamps.filter((s) => !onFloor(plan, [s.x / UNIT, s.y / UNIT]))
      .map((s) => drawStamp(s, { title: false, ink: style.floor, paper: style.floor, width: 4.2 })));
  }
  over.push(art.stamps.map((s) => drawStamp(s, { ...look, paper: carved ? style.labelHalo : paperColour })));

  kept.done();
  return { defs: defs.flat(Infinity).join(''), under, over: over.flat(Infinity).join(''), fills: fills() };
}
