// The sheet's geometry: units, stored points, boxes, and the views an editor
// zooms and pans. Pure functions.
//
// Shapes are kept in whole units, UNIT to a square, and drawings use the same
// units. A new page is WIDTH x HEIGHT squares (0..MAX_X, 0..MAX_Y); its paper
// grows with the drawing (`paper`), as far as LIMIT: LIMIT_WIDTH x
// LIMIT_HEIGHT squares centred on the first page, negatives included. A box
// is [x0, y0, x1, y1]; a view [x, y, w, h]. A line's points are packed
// [x0, y0, dx1, dy1, …] to keep stored shapes small.

export const UNIT = 20;
export const WIDTH = 40;
export const HEIGHT = 30;
export const MAX_X = WIDTH * UNIT;
export const MAX_Y = HEIGHT * UNIT;
/** A new page's paper, and the smallest it ever is. */
export const PAGE = [0, 0, MAX_X, MAX_Y];
export const LIMIT_WIDTH = 200;
export const LIMIT_HEIGHT = 150;
/** The furthest a page's paper grows. */
export const LIMIT = [-((LIMIT_WIDTH - WIDTH) / 2) * UNIT, -((LIMIT_HEIGHT - HEIGHT) / 2) * UNIT,
  ((LIMIT_WIDTH + WIDTH) / 2) * UNIT, ((LIMIT_HEIGHT + HEIGHT) / 2) * UNIT];
/** Squares of paper beyond the drawing on every side. */
export const MARGIN = 5;

/** Packed points → [[x, y], …] on the page. */
export function unpack(packed) {
  const out = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    if (i === 0) { x = packed[0]; y = packed[1]; } else { x += packed[i]; y += packed[i + 1]; }
    out.push([x, y]);
  }
  return out;
}

/** [[x, y], …] → packed points (each rounded to a whole unit). */
export function pack(points) {
  const out = [];
  let px = 0;
  let py = 0;
  points.forEach(([x, y], i) => {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (i === 0) out.push(rx, ry); else out.push(rx - px, ry - py);
    px = rx;
    py = ry;
  });
  return out;
}

/** A smooth SVG path through [[x, y], …]: straight to the first midpoint,
 *  then quadratic curves through each point to the next midpoint. */
export function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M${x} ${y}l0.01 0`;
  }
  if (points.length === 2) return `M${points[0][0]} ${points[0][1]}L${points[1][0]} ${points[1][1]}`;
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [x, y] = points[i];
    const mx = (x + points[i + 1][0]) / 2;
    const my = (y + points[i + 1][1]) / 2;
    d += `Q${x} ${y} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last[0]} ${last[1]}`;
}

/** Squares along a side of a stored tile of floor. */
export const TILE = 10;

/** Calls `found(x, y)` for each square whose bit is set in a tile's field. */
export function eachBit(text, found) {
  for (let i = 0; i < text.length; i += 1) {
    const digit = parseInt(text[i], 16);
    for (let bit = 0; digit && bit < 4; bit += 1) if (digit & (8 >> bit)) found((i * 4 + bit) % TILE, Math.floor((i * 4 + bit) / TILE));
  }
}

/** The box a shape covers: [x0, y0, x1, y1], or null for an empty tile. */
export function bounds(shape) {
  if (shape.kind === 'tile') {
    let box = null;
    const take = (w, h) => (x, y) => {
      box ??= [Infinity, Infinity, -Infinity, -Infinity];
      box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + w), Math.max(box[3], y + h)];
    };
    eachBit(shape.floor, take(1, 1));
    eachBit(shape.across, take(1, 0));
    eachBit(shape.down, take(0, 1));
    return box && box.map((v, i) => (v + TILE * (i % 2 ? shape.y : shape.x)) * UNIT);
  }
  if (shape.kind === 'part') return [shape.x, shape.y, shape.x + 1, shape.y + 1].map((v) => v * UNIT);
  if (shape.kind === 'pen' || shape.kind === 'cave' || shape.kind === 'water' || shape.kind === 'slant') {
    const pts = unpack(shape.points);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const pad = shape.what === 'stream' ? shape.width / 2 : 0;
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  }
  if (shape.kind === 'label') return labelBox(shape);
  const [w, h] = turnedSize(shape).map((v) => (v * UNIT) / 2);
  return [shape.x - w, shape.y - h, shape.x + w, shape.y + h];
}

/** A stamp's size across and down once it is turned: the box round it, in squares. */
export function turnedSize({ width = 1, length = 1, turn = 0 }) {
  const [c, s] = [Math.cos, Math.sin].map((f) => Math.abs(f((turn * Math.PI) / 180))).map((v) => (v < 1e-9 ? 0 : v));
  return [width * c + length * s, width * s + length * c];
}

/** The box a label's words cover: about 7 units a letter, on its baseline. */
export function labelBox({ x, y, text = '' }) {
  return [x, y - 14, x + 7 * Math.max(1, text.length), y + 4];
}

/** The box [x0, y0, x1, y1] covering every shape and point given, or
 *  null when there are none. */
export function extent(shapes, points = []) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    const box = bounds(s);
    if (!box) continue;
    const [a, b, c, d] = box;
    x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
  }
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}

/** A page's paper: the box [x0, y0, x1, y1]
 *  of what is drawn on it and the stroke in progress (`live`: [[x, y], …]),
 *  MARGIN squares beyond it on every side, in whole squares, never smaller
 *  than the first page and never past LIMIT. Nothing about it is stored:
 *  every screen works it out from the same shapes. */
export function paper(shapes = [], live = []) {
  return paperAround(extent(shapes), live);
}

/** The same paper from the drawing's box (`extent(shapes)`, or null) and
 *  the stroke in progress: so a screen works out the shapes' box once, not
 *  every frame the pen moves. */
export function paperAround(drawn, live = []) {
  const box = extent([], live);
  if (drawn) {
    if (!box) return paperAround(null, [[drawn[0], drawn[1]], [drawn[2], drawn[3]]]);
    box[0] = Math.min(box[0], drawn[0]); box[1] = Math.min(box[1], drawn[1]);
    box[2] = Math.max(box[2], drawn[2]); box[3] = Math.max(box[3], drawn[3]);
  }
  if (!box) return PAGE.slice();
  const out = [Math.floor(box[0] / UNIT) - MARGIN, Math.floor(box[1] / UNIT) - MARGIN,
    Math.ceil(box[2] / UNIT) + MARGIN, Math.ceil(box[3] / UNIT) + MARGIN].map((v) => v * UNIT);
  return [Math.max(LIMIT[0], Math.min(PAGE[0], out[0])), Math.max(LIMIT[1], Math.min(PAGE[1], out[1])),
    Math.min(LIMIT[2], Math.max(PAGE[2], out[2])), Math.min(LIMIT[3], Math.max(PAGE[3], out[3]))];
}

/** The view [x, y, w, h] showing the whole of `box` at the page's shape
 *  (4:3), centred: past the paper on the long way when it is not 4:3. */
export function wholeView(box = PAGE) {
  const [x0, y0, x1, y1] = box;
  const ratio = MAX_X / MAX_Y;
  let w = x1 - x0;
  let h = y1 - y0;
  if (w / h > ratio) h = w / ratio; else w = h * ratio;
  return [(x0 + x1 - w) / 2, (y0 + y1 - h) / 2, w, h];
}

/** Fit: the viewBox [x, y, w, h] framing every shape on the page, with a
 *  square's margin, never smaller than 10 by 7.5 squares and never past
 *  the paper (`box`); the whole paper when nothing is drawn. Keeps the
 *  page's shape (4:3) so nothing is stretched. `points` ([x, y], …) are
 *  framed too. */
export function fit(shapes, box = PAGE, points = []) {
  const drawn = extent(shapes, points);
  if (!drawn) return wholeView(box);
  let [x0, y0, x1, y1] = drawn;
  x0 -= UNIT; y0 -= UNIT; x1 += UNIT; y1 += UNIT;
  let w = Math.max(x1 - x0, MAX_X / 4);
  let h = Math.max(y1 - y0, MAX_Y / 4);
  const ratio = MAX_X / MAX_Y;
  if (w / h > ratio) h = w / ratio; else w = h * ratio;
  const most = wholeView(box);
  w = Math.min(w, most[2]);
  h = Math.min(h, most[3]);
  return keepOnPage([(x0 + x1 - w) / 2, (y0 + y1 - h) / 2, w, h], box);
}

/** The distance from (x, y) to the segment a–b. */
export function toSegment(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/** Thin a freehand line (Ramer–Douglas–Peucker): drop points within
 *  `tolerance` of the line through their neighbours, so the ends and the
 *  corners stay. */
export function thin(points, tolerance = 1.5) {
  if (points.length < 3) return points.slice();
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let far = -1;
    let most = tolerance;
    for (let i = first + 1; i < last; i += 1) {
      const d = toSegment(points[i][0], points[i][1], points[first], points[last]);
      if (d > most) { most = d; far = i; }
    }
    if (far >= 0) {
      keep[far] = true;
      stack.push([first, far], [far, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A point kept inside the furthest a page grows (LIMIT). */
export function clampPoint([x, y]) {
  return [Math.max(LIMIT[0], Math.min(LIMIT[2], x)), Math.max(LIMIT[1], Math.min(LIMIT[3], y))];
}

/** Points for a freehand line as a `pen` shape keeps them: whole units, at
 *  most `max` a line (a longer one is cut into several, each starting
 *  where the last ended). */
export function penLines(points, max = 400) {
  const whole = thin(points).map((p) => clampPoint(p).map(Math.round));
  const out = [];
  if (whole.length === 1) whole.push(whole[0].slice());      // a dot
  for (let start = 0; start < whole.length - 1; start += max - 1) {
    out.push(pack(whole.slice(start, start + max)));
  }
  return out;
}

/** A view [x, y, w, h] zoomed by `factor` about the page point (cx, cy),
 *  between a sixth of the first page and the whole paper (`box`), kept on
 *  the paper. */
export function zoom([x, y, w, h], factor, cx = x + w / 2, cy = y + h / 2, box = PAGE) {
  const nw = Math.max(MAX_X / 6, Math.min(wholeView(box)[2], w / factor));
  const nh = nw * (MAX_Y / MAX_X);
  const nx = cx - ((cx - x) * nw) / w;
  const ny = cy - ((cy - y) * nh) / h;
  return keepOnPage([nx, ny, nw, nh], box);
}

/** A view moved back onto the paper (`box`); centred on it the way it is
 *  wider than the paper. */
export function keepOnPage([x, y, w, h], box = PAGE) {
  const [x0, y0, x1, y1] = box;
  const along = (v, size, lo, hi) => (size >= hi - lo ? (lo + hi - size) / 2 : Math.max(lo, Math.min(hi - size, v)));
  return [along(x, w, x0, x1), along(y, h, y0, y1), w, h];
}

/** A length in page units as feet at the map's scale, to the nearest foot. */
export function feet(units, scale = 10) {
  return Math.round((units / UNIT) * (scale || 10));
}

/** "30 x 40" (or "30×40", "30 by 40", "30' x 40'", "30 ft x 40 ft") → a
 *  room's size in whole squares at the map's scale: {width, height,
 *  feet: [w, h], rounded} (`rounded`: the feet given were not whole
 *  squares), or null when the words are not a size. */
export function parseSize(text, scale = 10) {
  const match = String(text ?? '').trim().toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*(?:'|′|ft|feet)?\s*(?:x|×|by|\*)\s*(\d+(?:\.\d+)?)\s*(?:'|′|ft|feet)?$/);
  if (!match) return null;
  const step = scale || 10;
  const given = [Number(match[1]), Number(match[2])];
  if (!given[0] || !given[1]) return null;
  const squares = given.map((f) => Math.max(1, Math.round(f / step)));
  const whole = squares.map((n) => n * step);
  return {
    width: squares[0], height: squares[1], feet: whole,
    rounded: whole[0] !== given[0] || whole[1] !== given[1],
  };
}

