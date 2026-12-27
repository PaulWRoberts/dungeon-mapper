# dungeon-mapper

Draws old-school dungeon maps as SVG, and turns the strokes of a pointer into
rooms, passages, doors and caves. It has five styles and no dependencies, needs
no framework, and runs in the browser and in Node 18 or later.

![The same cellars drawn in Classic Module, Ink and Parchment, Stippled Ink and Modern Module](examples/cellars.png)

There are two halves, and you can use either alone:

- **Drawing:** give `drawDungeonMap` a map, get back an SVG.
- **Drafting:** give a `Stroke` the points a pointer passes through, get back
  the map as it would be, along with the other things the stroke could have
  meant ("Room", "Round room", "With a door"…).

## Install

It isn't on npm. Install it from GitHub, which needs no account:

```sh
npm install github:PaulWRoberts/dungeon-mapper
```

Your lock file pins the commit. Add `#` and a commit to choose one yourself.

Without a build step, copy `src/` into your site and import `./src/index.js`
from a `<script type="module">`.

## Draw a map

```js
import { drawDungeonMap } from 'dungeon-mapper';
import { cellsIn, dig, empty, hall } from 'dungeon-mapper/plan';

const plan = empty();
dig(plan, cellsIn([[2, 2], [6, 5]]));             // a room, by two corner squares
dig(plan, cellsIn([[11, 2], [14, 6]]));
hall(plan, cellsIn([[7, 3], [10, 3]]));           // a passage between them
plan.walls.set('v11,3', { name: 'door' });        // a door in the wall at its end
plan.stamps.push({ name: 'statue', x: 13.5, y: 4.5 });
plan.labels.push({ x: 3.5, y: 4, text: '1' });

const map = drawDungeonMap(plan, { style: 'crosshatch', title: 'The Cellars' });
document.querySelector('#map').innerHTML = map.svg;
```

The names and labels you pass are escaped, so the SVG is safe to put in a page.
The same map always draws the same picture, and nothing already drawn moves as
the map grows.

`npm run example` writes the maps above as SVG files.

### Options

| Option | Default | |
|---|---|---|
| `style` | `'ink'` | one of the styles below, or your own |
| `size` | `20` | pixels a square |
| `page` | what is drawn | the part to show, in squares: `[x0, y0, x1, y1]` |
| `margin` | `2` | squares of paper round the drawing, without a `page` |
| `title` | none | printed over the map, with a north arrow and a scale bar |
| `feet` | `10` | a square's side, for the scale bar |
| `grid` | `true` | the grid over the whole page |
| `textures` | none | where the pictures are: see below |
| `fonts` | the style's | `{label, title}`: CSS font families |
| `id` | `'map'` | give each map on one page its own |

You get back `{svg, width, height, page, toSquares, toPixels}`.
`toSquares(x, y)` turns a point of the picture, in its own pixels, into a point
on the map, in squares, and `toPixels` turns it back.

### Styles

**Styles:** `ink` (Pen and Paper), `classic` (Classic Module), `crosshatch`
(Ink and Parchment), `stipple` (Stippled Ink), `carved-stone` (Modern Module).
Pass the id; `STYLES[id].name` is the name for a menu.

A style is plain data, so you can change one or write your own. Anything you
leave out is as in `ink`. `Style` in [`src/index.d.ts`](src/index.d.ts) lists
every field.

```js
import { drawDungeonMap, STYLES } from 'dungeon-mapper';

drawDungeonMap(plan, { style: { ...STYLES.stipple, ink: '#4a2c17', rock: '#4a2c17' } });
```

Pen and Paper is a map as someone at the table would draw it: a ballpoint on green
graph paper, with walls that run past their corners and get gone over twice,
wavy water and ringed room numbers. Any style with no `rock` or `floor` can be
drawn that way with `walls: 'pen'`.

### Textures

Pen and Paper, Modern Module, Classic Module and Ink and Parchment can use the small pictures in `textures/`;
without them they draw in flat colours. Serve that folder from your site and say where:

```js
drawDungeonMap(plan, { style: 'carved-stone', textures: '/textures' });
```

`textures` can also be a function from a file's name to its URL. For an SVG
that is shown through `<img>` or saved as a file, give `data:` URLs, as
[`examples/draw.mjs`](examples/draw.mjs) does.

Ink and Parchment lays pale floors on tan paper, and inks water with a heavy
shore and a line or two trailing it. A cave's squares are dashed, and run on
faintly over its water. Its darkened edges are one picture stretched over the whole page.
`drawDungeonMap` lays it; with `drawLayers`, lay it on your page yourself.

The folder also has pictures no style uses by itself:

| Picture | What it is |
|---|---|
| `vinyl.webp` | a wipe-clean mat, to lay as the paper; it tiles |
| `detail-cup-ring.webp` | a coffee ring, on a clear ground |
| `detail-foxing.webp` | a patch of brown age spots, on a clear ground |
| `detail-paper-fold.webp` | a faint crease, on a clear ground |
| `detail-marker-ghost.webp` | a map badly wiped off a mat, on a clear ground |

The mat goes in a style of your own. Classic Module prints the whole page as rock, so
ask for a band of it instead, or the mat is covered:

```js
const mat = {
  ...STYLES.classic, rockEdge: 'round',
  textures: { ...STYLES.classic.textures, paper: { file: 'vinyl.webp', size: 16 } },
};
```

Lay the others over your page as an `<image>`, at about half opacity with
`mix-blend-mode: multiply`.

### Fonts

The styles name these fonts but don't load or include them. All are free on
Google Fonts under the SIL Open Font License. Without them, the lettering falls
back to a system font.

- **Pen and Paper:** Reenie Beanie, for its stamps' letters too
- **Classic Module, Ink and Parchment, Stippled Ink:** Alegreya Sans SC
- **Modern Module:** IM Fell English SC, and Alegreya Sans SC for labels
- **Every other style:** IM Fell English, for the letters on stamps

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alegreya+Sans+SC:wght@700;800&family=IM+Fell+English:ital@0;1&family=IM+Fell+English+SC&family=Reenie+Beanie&display=swap">
```

A page's fonts don't reach an SVG shown through `<img>` or opened as a file.
There, the fonts must be installed, or embedded in the SVG with `@font-face`.

## The map

A map is a *plan*, measured in squares from the top left. Squares can be
negative, and a map can reach from (-80, -60) to (120, 90).

| Field | What it holds |
|---|---|
| `floor` | a `Set` of squares that are floor, as `'x,y'` |
| `walls` | a `Map` from an edge to `1` (a plain wall) or a door, `{name, width, flip, trapped}`. The edge `'h3,2'` is the top of square (3, 2), and `'v3,2'` its left side |
| `slants` | walls at a slant, `{a, b, gaps, doors, open, was}`, each from one corner of the grid to another. Put them up with a `Stroke`, which also works out `parts` |
| `parts` | a `Map` from a square that is only partly floor to the outline of the part that is. The square is in `floor` too |
| `caves` | free outlines, `{what, points, gaps, doors}`: a `cave`, a `round` room, a slanted `passage`, or `rock` (a column in a floor) |
| `water` | `{what, points, width, straight}`: a `pool`'s outline, or the middle of a `stream`; a `straight` one is a channel. Water that overlaps is drawn as one body, and each keeps its own entry |
| `stamps` | `{name, x, y, width, length, turn, flip, trapped}`, centred on (x, y). `turn` is in whole degrees |
| `labels` | `{x, y, text}` |
| `pens` | freehand lines |

Rock is everything that isn't floor. Floors that touch with no wall between
them are one space, and a floor's edge with no wall is an opening nobody has
followed yet, drawn dashed.

**Doors:** `door`, `double_door`, `secret_door`, `locked_door`, `one_way_door`,
`false_door`, `archway`, `portcullis`.

**Stamps:** `stairs`, `spiral_stairs`, `trap_door`, `pit`, `covered_pit`,
`trap`, `pillar`, `statue`, `altar`, `fountain`, `well`, `chest`, `rubble`,
`bridge`, `place`.

`dungeon-mapper/plan` has the functions that change a plan and keep it sound:

| Function | What it does |
|---|---|
| `dig(plan, squares)` | makes floor, walled where it meets rock |
| `hall(plan, squares)` | makes a passage, open at both ends |
| `fill(plan, squares)` | makes rock again |
| `build(plan, edges)` | puts up walls; a ring of them makes a room |
| `round(box)`, `strip(a, b, width)` | a round room, or a slanted passage, for `caves` |
| `reshape(…)`, `shift(…)`, `pull(…)` | move a room, everything joined to it, or a wall |
| `tidy(plan)` | puts doors right after you change walls by hand |

### Saving

A plan holds a `Set` and a `Map`, so it isn't JSON. `toShapes(plan)` turns it
into a list of small plain objects, and `fromShapes(shapes)` turns it back.
`drawDungeonMap` takes either.

If you store each shape with an `id`, `changes(shapes, plan)` answers
`{add, remove}`: the few shapes to save and the ids to delete to turn what is
stored into `plan`. That is enough for undo steps, or for sending a map between
people as it is drawn.

## Drafting

A `Stroke` is one gesture with one tool. You keep the pointer events, undo and
saving. Points are in squares, which is what `toSquares` gives you.

```js
import { Stroke } from 'dungeon-mapper/drafting';

const stroke = new Stroke(plan, 'floor', [2.5, 2.5]);   // pointer down
stroke.move([6.5, 5.5]);                                // pointer moved
stroke.shows().plan;                                    // what to draw meanwhile
const { options, picked, note } = stroke.finish();      // pointer up

plan = options[picked].plan;                            // the likeliest reading
options.map((option) => option.name);                   // ['Room', 'Round room']
```

`shows().plan` is the map as letting go at that moment would leave it, with every
tool; it is null when nothing would change.

`plan` is never changed; every option carries a whole new one. Offer the others
as buttons, and picking one is only drawing its plan instead. Some options have
`more()`, what to offer next once they are picked, and some are switches, with
`on` set. When nothing came of a stroke, `options` is empty and `note` says why.

| Tool | What it does |
|---|---|
| `floor` | drags out rooms and passages, slanted ones too; a tap on a wall offers doors and openings |
| `cave` | a loop makes a cave, or a rock column inside a floor |
| `wall` | follows the grid, or runs at any slant when dragged straight across it; it can cut a room's corner off |
| `water` | a line is a stream (Modern Module's currents bow the way you draw it), a loop a pool, and a box dragged corner to corner can be a lake; drawn over other water, it joins it, and streams that join stay streams until they lie more than twice as wide as the widest of them. A tap floods a room or a cave to its walls |
| `stamp` | places the `stamp` in its options: doors find a wall, stairs run the way they are dragged, and turn to fit a slanted passage |
| `erase` | rubs out walls, doors and stamps, or takes a box of floor away |
| `move` | drags a wall, a door, a stamp, a cave's edge, or a room, whose passages stretch to stay joined |

Pass `diagonal: true`, for a key held down, and another reading comes first: a
slanted passage, a corner cut off, slanted stairs or bridge, a lake, or with
`move` just the part held (one piece of a body of water, one square of a wall).
`stroke.diagonal` can change while the pointer is down. The same readings are
always among the options, so touch needs no key.

The names, notes and stamp titles are in English.

[`examples/index.html`](examples/index.html) is a small working editor. Serve
this folder (`python3 -m http.server`) and open `/examples/`.

## A page of your own

`drawLayers(plan, {style, id, paper})` gives the pieces that `drawDungeonMap`
puts together, as SVG text in units (20 to a square): `defs`, `under` (rock and
floors), `over` (water, walls and stamps) and `fills` (your page's grid and
textures). Use it to put things between the layers, or to draw your own labels
and paper. `drawStamp` draws one stamp, for a palette's buttons.

While someone draws, the map is drawn again at every move. Keep an object for
each map and pass it as `memory`, and only the marks near a change are worked
out again. The picture is the same, and it is several times quicker on a big
map:

```js
const memory = {};                                      // one for each map
drawLayers(plan, { style: 'stipple', id: 'cellars', memory });
```

`dungeon-mapper/geometry` has what an editor needs to zoom and pan: a page that
grows with the drawing, and views that fit it. It also thins freehand lines
(`penLines`) and reads "30 x 40" as a room's size.

Type definitions are included for all four modules.

## Working on it

`npm test` runs the tests. There is nothing to build or install.

## Licence

MIT, the textures included. See [LICENSE](LICENSE).
