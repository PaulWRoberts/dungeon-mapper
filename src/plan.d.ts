import type { Box, Point } from './geometry.js';

/** A square's key, "x,y". */
export type Cell = string;
/** One side of a square: "hx,y" is the top of (x, y), "vx,y" its left side. */
export type Edge = string;

export type DoorName =
  | 'door' | 'double_door' | 'secret_door' | 'locked_door' | 'one_way_door' | 'false_door' | 'archway' | 'portcullis';
export type StampName = DoorName
  | 'stairs' | 'spiral_stairs' | 'trap_door' | 'pit' | 'covered_pit' | 'trap' | 'pillar' | 'statue' | 'altar'
  | 'fountain' | 'well' | 'chest' | 'rubble' | 'bridge' | 'place';

export interface Door { name: DoorName; width?: number; flip?: boolean; trapped?: boolean }
/** A plain wall, or a door standing in one. A wide door is held by its first edge. */
export type Wall = 1 | Door;

/** A free outline: a cave, a round room, a straight-sided passage, or a column of rock in a floor. */
export interface Cave {
  what: 'cave' | 'round' | 'passage' | 'rock';
  points: Point[];
  /** Where the edge is open. */
  gaps: Point[];
  doors: (Door & { x: number; y: number })[];
}
/** A pool's outline, or the middle of a stream `width` squares wide. */
export interface Water { what: 'pool' | 'stream'; points: Point[]; width?: number }
export interface Stamp {
  name: StampName;
  /** Its middle. */
  x: number;
  y: number;
  /** Squares across and along, before it is turned. */
  width?: number;
  length?: number;
  /** Degrees: 0, 90, 180 or 270. */
  turn?: number;
  /** Stairs go up; a trap door is in the ceiling. */
  flip?: boolean;
  trapped?: boolean;
}
export interface Label { x: number; y: number; text: string }
/** A freehand line: `points` packed in units, `line` the same in squares. */
export interface Pen { points: number[]; line: Point[] }

/** A map, measured in squares. */
export interface Plan {
  floor: Set<Cell>;
  walls: Map<Edge, Wall>;
  caves: Cave[];
  water: Water[];
  stamps: Stamp[];
  labels: Label[];
  pens: Pen[];
}

interface Kept { id?: string }
/** What a plan is stored as: plain JSON, in whole units (20 to a square). */
export type Shape = Kept & (
  | { kind: 'tile'; x: number; y: number; floor: string; across: string; down: string }
  | { kind: 'cave'; what: Cave['what']; points: number[]; gaps?: number[]; doors?: (Door & { x: number; y: number })[] }
  | { kind: 'water'; what: Water['what']; points: number[]; width: number }
  | ({ kind: 'stamp' } & Stamp)
  | { kind: 'label'; x: number; y: number; text: string }
  | { kind: 'pen'; points: number[] });

/** The squares paper can grow to. */
export const BOX: Box;
export const DOORS: Set<DoorName>;
/** Up, down, left, right: the order `edges` answers in. */
export const WAYS: Point[];

// ── making, keeping and comparing plans ──
export function empty(): Plan;
export function copy(plan: Plan): Plan;
export function toShapes(plan: Plan): Shape[];
export function fromShapes(shapes: Shape[]): Plan;
/** What turns stored shapes (each with an `id`) into `plan`. */
export function changes(shapes: (Shape & { id: string })[], plan: Plan): { add: Shape[]; remove: string[] };
export function ser(plan: Plan): string;
export function same(a: Plan, b: Plan): boolean;

// ── squares and edges ──
export function key(x: number, y: number): Cell;
export function xy(cell: Cell): Point;
export function edges(x: number, y: number): [Edge, Cell][];
export function parseEdge(edge: Edge): ['h' | 'v', number, number];
export function sides(edge: Edge): [Cell, Cell];
export function middle(edge: Edge): Point;
export function doorEdges(edge: Edge, door: Door): Edge[];
export function cellsIn(corners: [Point, Point]): Point[];
export function ring(corners: [Point, Point]): Edge[];
export function onPaper(x: number, y: number): boolean;
export function dist(a: Point, b: Point): number;

// ── finding things ──
export function isDoor(wall: Wall | undefined): wall is Door;
export function doorOn(plan: Plan, edge: Edge): [Edge, Door] | null;
export function onFloor(plan: Plan, point: Point): boolean;
export function onCave(plan: Plan, point: Point, reach?: number): { cave: number; at: Point } | null;
export function stampAt(plan: Plan, point: Point): number;
export function stampBox(stamp: Stamp): Box;
export function waterAt(plan: Plan, point: Point): number;
export function near(point: Point, suits: (edge: Edge) => boolean, reach?: number): Edge | null;
/** The open space round a square; the room or passage it is in; all it is joined to. */
export function space(plan: Plan, cell: Cell): Set<Cell>;
export function roomOf(plan: Plan, cell: Cell): Set<Cell>;
export function joined(plan: Plan, cell: Cell): Set<Cell>;

// ── changing a plan, in place ──
/** Floor, walled where it meets rock. */
export function dig(plan: Plan, cells: Point[]): void;
/** A passage one square wide, open at its ends. */
export function hall(plan: Plan, path: Point[]): void;
/** Rock again. */
export function fill(plan: Plan, cells: Point[]): void;
/** Walls; a ring of them on open paper makes a room. */
export function build(plan: Plan, edges: Edge[]): void;
/** Move a room, its passages stretching to stay joined. False, and the plan spoilt, when there is no space. */
export function reshape(plan: Plan, from: Set<Cell>, to: Set<Cell>, dx: number, dy: number): boolean;
/** Move everything joined to a square. */
export function shift(plan: Plan, cell: Cell, dx: number, dy: number): boolean;
export interface Stretch { way: 'h' | 'v'; lo: number; hi: number; side: 0 | 1; inner: boolean; at(i: number, over?: number): Edge }
/** The straight stretch of wall an edge is part of, and pulling it. */
export function stretch(plan: Plan, edge: Edge): Stretch;
export function pull(plan: Plan, run: Stretch, by: number): boolean;
/** Take off walls standing inside a cave drawn over them. */
export function clearCaves(plan: Plan): void;
/** Put doors right after changing walls by hand. */
export function tidy(plan: Plan): Plan;

// ── outlines ──
export function round(box: Box): Cave;
export function strip(a: Point, b: Point, width: number, before?: number, after?: number): Cave;
export function stripWidth(cave: Pick<Cave, 'points'>): number;
export function cut(cave: Cave, box: Box): Cave[];
export function cutWater(water: Water, box: Box): Water[];
export function inside(point: Point, points: Point[]): boolean;
export function area(points: Point[]): number;
export function along(points: Point[], gap: number, closed: boolean): Point[];
export function even(points: Point[], closed?: boolean): Point[];
export function boxAround(points: Point[]): Box;
