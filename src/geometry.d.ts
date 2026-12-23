import type { Shape } from './plan.js';

/** [x, y] */
export type Point = [number, number];
/** [x0, y0, x1, y1] */
export type Box = [number, number, number, number];
/** An SVG viewBox: [x, y, width, height] */
export type View = [number, number, number, number];

/** Units to a square: stored shapes and drawings count in these. */
export const UNIT: 20;
/** A new page, in squares and in units. */
export const WIDTH: 40;
export const HEIGHT: 30;
export const MAX_X: number;
export const MAX_Y: number;
export const PAGE: Box;
/** The furthest a page grows, in squares and in units. */
export const LIMIT_WIDTH: 200;
export const LIMIT_HEIGHT: 150;
export const LIMIT: Box;
/** Squares of paper kept beyond the drawing. */
export const MARGIN: number;
/** Squares along a side of a `tile` shape. */
export const TILE: 10;

/** Packed points ([x0, y0, dx1, dy1, …]) and back. */
export function unpack(packed: number[]): Point[];
export function pack(points: Point[]): number[];
export function smoothPath(points: Point[]): string;
export function eachBit(text: string, found: (x: number, y: number) => void): void;

/** Boxes, in units. */
export function bounds(shape: Shape): Box | null;
/** A stamp's size across and down once it is turned, in squares. */
export function turnedSize(stamp: { width?: number; length?: number; turn?: number }): Point;
export function labelBox(label: { x: number; y: number; text?: string }): Box;
export function extent(shapes: Shape[], points?: Point[]): Box | null;

/** The page a drawing needs: it grows as the drawing does. */
export function paper(shapes?: Shape[], live?: Point[]): Box;
export function paperAround(drawn: Box | null, live?: Point[]): Box;

/** Views of a page, for zooming and panning. */
export function wholeView(box?: Box): View;
export function fit(shapes: Shape[], box?: Box, points?: Point[]): View;
export function zoom(view: View, factor: number, cx?: number, cy?: number, box?: Box): View;
export function keepOnPage(view: View, box?: Box): View;
export function clampPoint(point: Point): Point;

/** Freehand lines. */
export function toSegment(x: number, y: number, a: Point, b: Point): number;
export function thin(points: Point[], tolerance?: number): Point[];
/** The `points` of each `pen` shape a freehand line makes. */
export function penLines(points: Point[], max?: number): number[][];

/** Units as feet, and "30 x 40" as a room's size in squares. */
export function feet(units: number, scale?: number): number;
export function parseSize(text: string, scale?: number): { width: number; height: number; feet: [number, number]; rounded: boolean } | null;
