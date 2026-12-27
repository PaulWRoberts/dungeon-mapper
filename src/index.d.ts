import type { Box, Point } from './geometry.js';
import type { Cave, Door, Plan, Shape, Stamp, StampName } from './plan.js';

export type { Box, Point } from './geometry.js';
export type { Cave, Door, Label, Pen, Plan, Shape, Slant, Stamp, StampName, Wall, Water } from './plan.js';

export type StyleId = 'ink' | 'classic' | 'crosshatch' | 'stipple' | 'carved-stone';

export interface Font {
  /** A CSS font-family. */
  family: string;
  weight?: number;
  italic?: boolean;
  /** Set in capitals. */
  caps?: boolean;
  /** Letter spacing, in ems. */
  spacing?: number;
  /** In units, 20 to a square. */
  size: number;
}
export interface Texture {
  /** One of the package's pictures, found through the `textures` option. */
  file?: string;
  /** Or a picture of your own. */
  url?: string;
  /** Squares it covers before it repeats. Default 4. */
  size?: number;
  opacity?: number;
}

/** A style: plain data. Anything left out is as in Pen and Paper. */
export interface Style {
  name?: string;
  paper?: string;
  /** The page's lines, and every fifth. */
  grid?: string;
  gridMajor?: string;
  ink?: string;
  inkWidth?: number;
  /** The rock outside the walls; null for none. */
  rock?: string | null;
  rockWidth?: number;
  rockOpacity?: number;
  /** A plain band, crosshatching, dots, a cut edge with a pale rim, or the whole page. */
  rockEdge?: 'round' | 'hatch' | 'stipple' | 'bevel' | 'solid';
  floor?: string | null;
  /** The grid all over the page, ruled on the floors by hand, or printed on the floors alone. */
  floorGrid?: 'printed' | 'hand' | 'floors';
  /** Walls true, all a little off true, or only caves rough (`carved`, `printed`).
   *  `pen` draws the whole map by hand, stamps and labels too, on a page with no rock or floors. */
  walls?: 'ruled' | 'hand' | 'carved' | 'printed' | 'pen';
  /** What walls and standing stamps cast on the floor. */
  shade?: string | null;
  /** Pebbles on the floors of caves. */
  debris?: boolean;
  water?: string;
  waterInk?: string | null;
  label?: string;
  labelHalo?: string;
  /** Set room numbers (3, 12a) in discs. */
  badges?: boolean;
  labelFont?: Font;
  titleFont?: Font;
  textures?: { paper?: Texture; rock?: Texture; floor?: Texture; water?: Texture;
    /** Darkened edges: one picture stretched over the whole page by drawDungeonMap, under the ink. Its `size` isn't used. */
    edges?: Texture };
}

export interface DrawOptions {
  /** Default 'ink', which also draws any id it doesn't know. */
  style?: StyleId | Style;
  /** Pixels a square. Default 20. */
  size?: number;
  /** The page, in squares. Default: what is drawn, and `margin` round it. */
  page?: Box | null;
  /** Default 2 squares. */
  margin?: number;
  /** Printed over the map with a north arrow and a scale bar. Default none. */
  title?: string;
  /** A square's side in feet, for the scale bar. Default 10. */
  feet?: number;
  /** Print the page's grid. Default true. Grids that belong to the floors stay. */
  grid?: boolean;
  /** The folder the package's textures are served from, or a function from a file's name to its URL. Without it, flat colours. */
  textures?: string | ((file: string) => string) | null;
  /** CSS font families in place of the style's own. */
  fonts?: { label?: string; title?: string };
  /** Give each map on one page its own, so their SVG ids don't clash. */
  id?: string;
}
export interface DrawnMap {
  /** The picture: a complete <svg> element. */
  svg: string;
  /** Its size in pixels. */
  width: number;
  height: number;
  /** The page shown, in squares. */
  page: Box;
  /** A point of the picture, in its pixels, as a point on the map, in squares; and back. */
  toSquares(x: number, y: number): Point;
  toPixels(x: number, y: number): Point;
}
export function drawDungeonMap(map: Plan | Shape[], options?: DrawOptions): DrawnMap;

export interface LayerOptions {
  style?: StyleId | Style;
  id?: string;
  /** The page, in units. */
  paper?: Box;
  /** Only the ink, with no paint: a ghost of what a tool would place. */
  lines?: boolean;
  /** planArt(plan, style.walls), if you have it already. */
  art?: PlanArt | null;
  /** `{}`, kept for this map and passed each time: only what is near a change is worked out again. */
  memory?: object | null;
}
export interface Layers {
  /** Masks, patterns and filters, for a <defs> in the same <svg>. */
  defs: string;
  /** Rock and floors: goes under your grid. */
  under: string;
  /** Water, walls, doors and stamps: goes over it. */
  over: string;
  /** Fills for your page: url(#…) into `defs`, or null. */
  fills: { grid: string | null; paper: string | null; rock: string | null };
}
/** A map's layers as SVG text in units, to place on a page of your own. Textures need a `url`. */
export function drawLayers(plan: Plan, options?: LayerOptions): Layers;

export interface StampLook {
  ink?: string;
  paper?: string;
  /** Name it in a <title>. Default true. */
  title?: boolean;
  width?: number;
  shade?: string | null;
  soft?: boolean;
  gapped?: boolean;
  printed?: boolean;
}
/** One stamp as SVG text, in units, round its middle: for a palette's buttons. */
export function drawStamp(stamp: Pick<Stamp, 'name'> & Partial<Stamp>, look?: StampLook): string;

/** A plan as SVG paths, in units. */
export interface PlanArt {
  floor: string;
  /** Walls against rock, walls between floors, and those of them on open paper. */
  rim: string;
  loose: string;
  bare: string;
  /** Edges of floor with no wall, and the squares of rock they look out on. */
  open: string;
  mouths: string;
  caves: { d: string; what: Cave['what']; gaps: { x: number; y: number; r: number }[] }[];
  rocks: { d: string }[];
  /** A body each: waters that overlap are one `pool`, its islands loops of their own (fill it `evenodd`). With `carved` walls a stream alone is outlined as a `pool` too. `lakes` is the outline of what in a `pool` is a lake: '' for streams that only meet. */
  water: { d: string; what: 'pool' | 'stream'; width: number; inside: boolean; lakes?: string; straight?: boolean; rim?: string }[];
  doors: (Door & { x: number; y: number; turn: number })[];
  stamps: Stamp[];
  /** The bits of `floor` that reach on into a cave or a round room. */
  joins: string;
}
export function planArt(plan: Plan, walls?: Style['walls']): PlanArt;

/** For labels of your own on a `walls: 'pen'` page, in units: the ring drawn
 *  round a room's number, an outline to fill with ink; and the degrees a word
 *  written at a point leans, `most` (12) being all the way from side to side. */
export function penCircle(x: number, y: number, r: number): string;
export function penTilt(x: number, y: number, most?: number): number;

export const STYLES: Record<StyleId, Style>;
/** Every stamp, and its English name. */
export const STAMPS: StampName[];
export const STAMP_NAMES: Record<StampName, string>;
/** The stamps in two rows for a toolbar: [heading, names]. */
export const PALETTE: [string, StampName[]][];
export const TRAPPABLE: Set<StampName>;
export const TURNED: Set<StampName>;
/** The most squares a door spans. */
export const WIDEST_DOOR: number;
/** A stamp in words: "Stairs going up, trapped". */
export function stampTitle(stamp: Pick<Stamp, 'name'> & Partial<Stamp>): string;
