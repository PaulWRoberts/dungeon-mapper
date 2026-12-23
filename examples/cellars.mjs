// A small dungeon, drawn the way a person would: each stroke of a tool is
// what a pointer does, and `pick` takes another reading of it by name.
import { Stroke } from 'dungeon-mapper/drafting';
import { empty } from 'dungeon-mapper/plan';

let plan = empty();

function draw(tool, points, { pick, ...options } = {}) {
  const stroke = new Stroke(plan, tool, points[0], options);
  for (const p of points.slice(1)) stroke.move(p);
  const found = stroke.finish();
  const option = pick ? found.options.find((o) => o.name === pick) : found.options[found.picked];
  if (!option) throw new Error(`${tool} at ${points[0]}: ${found.note || `no "${pick}" in ${found.options.map((o) => o.name)}`}`);
  plan = option.plan;
}
const stamp = (name, ...points) => draw('stamp', points, { stamp: name });
const label = (x, y, text) => plan.labels.push({ x, y, text });

// rooms, by their corner squares
draw('floor', [[10.5, 2.5], [15.5, 6.5]]);
draw('floor', [[3.5, 3.5], [7.5, 6.5]]);
draw('floor', [[20.5, 2.5], [25.5, 7.5]]);
draw('floor', [[4.5, 9.5], [7.5, 12.5]]);
draw('floor', [[8.5, 10.5], [10.5, 11.5]]);
// passages between them
draw('floor', [[8.5, 4.5], [9.5, 4.5]]);
draw('floor', [[16.5, 4.5], [19.5, 4.5]]);
draw('floor', [[5.5, 7.5], [5.5, 8.5]]);
draw('floor', [[12.5, 7.5], [12.5, 12.5]]);
draw('floor', [[23.5, 8.5], [23.5, 11.5]]);
// a round room, and caves
draw('floor', [[20.5, 12.5], [26.5, 18.5]], { pick: 'Round room' });
draw('cave', [[11.2, 12.4], [14, 12.2], [16.4, 13.4], [17.6, 15.6], [17, 18.4], [14.6, 20.4], [11, 20.8], [7.6, 20.2], [5.4, 18.2], [5, 16], [6.6, 14.6], [9, 14.4], [10.4, 13.4]]);
draw('floor', [[17.5, 15.5], [19.5, 15.5]]);
draw('cave', [[14, 17], [15.2, 16.8], [15.6, 17.8], [14.8, 18.6], [13.8, 18.2]]);
draw('water', [[7, 16.6], [9, 16], [10.4, 17], [10, 18.6], [8, 19], [6.8, 18]]);
draw('water', [[13.8, 11.6], [12.6, 13.4], [12, 15], [12.8, 16.6], [12.2, 18.4], [12.6, 20], [12.2, 21.6]]);
// doors and stamps
stamp('door', [10, 4.5]);
stamp('double_door', [20, 4.5]);
stamp('locked_door', [5.5, 9]);
stamp('secret_door', [8, 11.5]);
for (const [x, y] of [[11.5, 3.5], [14.5, 3.5], [11.5, 5.5], [14.5, 5.5]]) stamp('pillar', [x, y]);
stamp('statue', [21.5, 3.5]);
stamp('statue', [21.5, 6.5]);
stamp('altar', [24.5, 3.5], [24.5, 6.4]);
stamp('chest', [3.5, 3.5]);
stamp('spiral_stairs', [6.5, 11.5]);
stamp('pit', [12.5, 9.5]);
stamp('stairs', [23.5, 9.2], [23.5, 10.8]);
stamp('fountain', [22.6, 14.6], [24.4, 16.4]);
label(12.8, 4.7, '1');
label(5.3, 5.2, '2');
label(22.8, 5.2, '3');
label(4.8, 10.8, '4');
label(24.8, 17.4, '5');
label(8.6, 15.6, '6');
label(9.8, 11.2, '7');

export const cellars = plan;
