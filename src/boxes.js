// The box round each cave and water of a plan being drawn. Drawing asks
// thousands of times which outline a point is in, and most points are
// outside most boxes, which is far quicker to tell than walking an outline.
// The boxes are only ever put on a copy made for one drawing, since the
// points of a plan may be moved in place.

import { boxAround, inside } from './plan.js';

export const inBox = ([x, y], [x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

/** A plan to draw from: the same, its outlines with their boxes. */
export function boxed(plan) {
  const put = (thing) => ({ ...thing, box: boxAround(thing.points) });
  return { ...plan, caves: plan.caves.map(put), water: plan.water.map(put) };
}

/** Whether a point is inside a cave's or a pool's outline. */
export function inOutline(point, thing) {
  return (!thing.box || inBox(point, thing.box)) && inside(point, thing.points);
}
