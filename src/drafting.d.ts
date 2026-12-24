import type { Box, Point } from './geometry.js';
import type { Edge, Label, Plan, StampName } from './plan.js';

export type Tool = 'floor' | 'cave' | 'wall' | 'water' | 'stamp' | 'erase' | 'move';

/** One reading of a stroke. */
export interface Option {
  /** What to call it, in English: 'Room', 'With a door', '←'. */
  name: string;
  /** The same in words, when `name` is a sign. */
  says?: string;
  /** The whole map as this reading leaves it. */
  plan: Plan;
  /** Set for a switch (Trapped, which way it faces): whether it is on. */
  on?: boolean;
  /** What to offer once this one is picked, when that differs. */
  more?: () => Found;
}
export interface Found {
  options: Option[];
  /** The likeliest, as an index into `options`. */
  picked: number;
  /** Said when nothing came of the stroke. */
  note: string;
}

export interface StrokeOptions {
  /** The stamp the stamp tool places. Default 'door'. */
  stamp?: StampName;
  /** The way the pointer was going as it came down, in squares. */
  lean?: Point | null;
  /** Read the stroke at a slant first: a slanted passage, stairs or bridge, a cut corner. With Water, a lake that fills the box; with Move, just the part held. For a shortcut key. */
  diagonal?: boolean;
  /** A square's side in feet. Default 10. */
  feet?: number;
  /** The box a label's words cover, in squares, for rubbing out and moving labels. */
  labelBox?: (label: Label) => Box;
}

/** What to draw while the pointer is down. */
export interface Showing {
  /** The map as letting go now would leave it; null when nothing would change. */
  plan?: Plan | null;
  /** Squares to mark, by two corners. */
  box?: [Point, Point] | null;
  /** The box is being taken away. */
  red?: boolean;
  /** The box a lake fills: [x0, y0, x1, y1], anywhere between the grid's lines. */
  area?: Box;
  /** The box's size is worth showing. */
  size?: boolean;
  /** The corners a wall would run through. */
  path?: Point[];
  /** The line drawn so far. */
  trail?: Point[];
}

/** One gesture with a tool, in squares. The plan it is given is never changed. */
export class Stroke {
  constructor(plan: Plan, tool: Tool, from: Point, options?: StrokeOptions);
  readonly tapped: boolean;
  /** As in the options; it can change while the pointer is down. */
  diagonal: boolean;
  move(point: Point): void;
  shows(): Showing;
  finish(): Found;
}

/** A move shorter than this, in squares, is a tap. */
export const TAP: number;
export function cellAt(point: Point): Point;

export interface Choice { name: string; says?: string; on?: boolean; apply(plan: Plan): unknown; more?: (plan: Plan) => Found }
/** Try each choice on a copy of the plan, dropping any that come out alike. */
export function offer(plan: Plan, list: Choice[], picked?: number): Found;
/** What a box of squares can become, best first. */
export function boxOptions(plan: Plan, box: [Point, Point], options?: { feet?: number; slant?: [Point, Point] | null }): Choice[];
/** What a stamp in a box of squares can be. */
export function stampOptions(plan: Plan, what: { name: StampName; turn?: number; flip?: boolean; trapped?: boolean }, box: Box, standing?: number): Found;
/** What a tap on a wall, a door, a stamp or a cave's edge offers; null elsewhere. */
export function tapOptions(plan: Plan, point: Point): Found | null;
/** The way a stamp tapped into a square faces, in degrees. */
export function facing(plan: Plan, cell: Point, lean?: Point | null): number;
/** The squares of a room of a given size: behind the door at `edge`, else with its corner at `at`. */
export function roomOfSize(plan: Plan, size: { width: number; height: number }, at: Point, edge?: Edge | null): [Point, Point] | null;
