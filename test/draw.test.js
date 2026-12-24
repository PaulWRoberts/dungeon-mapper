import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawDungeonMap, drawLayers, drawStamp, STAMPS, STYLES } from 'dungeon-mapper';
import { cellsIn, dig, empty, fromShapes, hall, toShapes } from 'dungeon-mapper/plan';
import { cellars } from '../examples/cellars.mjs';

const count = (svg, text) => svg.split(text).length - 1;
/** Opened and closed tags pair up, and every url(#…) has its id. */
function wellFormed(svg) {
  const open = [];
  for (const [, close, name, self] of svg.matchAll(/<(\/?)([\w]+)[^<>]*?(\/?)>/g)) {
    if (close) assert.equal(open.pop(), name); else if (!self) open.push(name);
  }
  assert.deepEqual(open, []);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id), id);
  assert.ok(!/NaN|undefined|null|\[object/.test(svg));
}
const room = () => { const plan = empty(); dig(plan, cellsIn([[2, 2], [5, 4]])); hall(plan, [[6, 3], [7, 3]]); return plan; };

test('every style draws the whole example, with and without its textures', () => {
  for (const style of Object.keys(STYLES)) {
    for (const textures of [null, '/textures/']) {
      const { svg } = drawDungeonMap(cellars, { style, textures, title: 'Cellars' });
      wellFormed(svg);
      assert.equal(count(svg, '<image'), textures ? Object.keys(STYLES[style].textures).length : 0, style);
      assert.ok(count(svg, 'data-stamp="pillar"') === 4 && count(svg, 'data-water=') === 2 && svg.includes('CELLARS') === Boolean(STYLES[style].titleFont.caps));
    }
  }
  assert.match(drawDungeonMap(cellars, { style: 'carved-stone', textures: '/t' }).svg, /href="\/t\/stone-rock\.webp"/);
  // Ink and Parchment is one sheet of old paper: its floors lie on the same tile as its page
  const { paper, floor } = STYLES.crosshatch.textures;
  assert.deepEqual([floor.file, floor.size], [paper.file, paper.size]);
  // and its darkened edges are stretched over the whole page, title and all, not tiled
  const { svg, width, height } = drawDungeonMap(cellars, { style: 'crosshatch', textures: '/t', title: 'Cellars', size: 20 });
  const edges = svg.match(/<image [^>]*data-part="edges"[^>]*>/)[0];
  assert.ok(edges.includes(`width="${width}"`) && edges.includes(`height="${height}"`) && edges.includes('/t/aged-edges.webp'), edges);
});

test('each style draws the rock its own way', () => {
  const parts = { classic: 'solid', crosshatch: 'hatching', stipple: 'bricks', 'carved-stone': 'bevel' };
  for (const [style, part] of Object.entries(parts)) {
    const { svg } = drawDungeonMap(room(), { style });
    for (const other of Object.values(parts)) assert.equal(svg.includes(`data-part="${other}"`), other === part, `${style}: ${other}`);
  }
  assert.ok(!drawDungeonMap(room()).svg.includes('data-part="paint"'));
});

test('a map draws the same from its plan and from its stored shapes', () => {
  // the same lines, though perhaps in another order
  const lines = (map) => drawDungeonMap(map).svg.match(/data-part="grid".*/)[0].split(/(?=M)|"/).sort();
  assert.deepEqual(lines(toShapes(room())), lines(room()));
  const kept = JSON.parse(JSON.stringify(toShapes(cellars)));
  assert.equal(drawDungeonMap(kept, { style: 'stipple' }).svg, drawDungeonMap(fromShapes(kept), { style: 'stipple' }).svg);
});

test('the page holds what is drawn, and a point on it is found again', () => {
  const map = drawDungeonMap(room(), { size: 30, margin: 1, title: 'Hall' });
  assert.deepEqual(map.page, [1, 1, 9, 6]);
  assert.equal(map.width, 8 * 30);
  assert.deepEqual(map.toSquares(...map.toPixels(4.5, 3)).map((v) => Math.round(v * 1e6) / 1e6), [4.5, 3]);
  assert.deepEqual(map.toPixels(1, 1), [0, map.height - 5 * 30]);
  assert.deepEqual(drawDungeonMap([]).page, [0, 0, 40, 30]);
  assert.deepEqual(drawDungeonMap(room(), { page: [0, 0, 12, 10] }).page, [0, 0, 12, 10]);
});

test('words and names from outside are escaped', () => {
  const plan = room();
  plan.labels.push({ x: 3, y: 3, text: '<script>"&\u0000' });
  plan.stamps.push({ name: '"><b>', x: 3.5, y: 3.5 });
  const { svg } = drawDungeonMap(plan, { title: '<i>', id: '"><u>', style: { ink: '"><a>' } });
  assert.ok(!/<(script|b|i|u|a)>/.test(svg) && !svg.includes('\u0000'));
  assert.ok(svg.includes('&lt;script&gt;&quot;&amp;</text>'));
  wellFormed(svg);
});

test('a style of your own fills in from Ink, and room numbers can stand in discs', () => {
  const plan = room();
  plan.labels.push({ x: 3, y: 3, text: '12a' }, { x: 3, y: 4, text: 'Hall' });
  const { svg } = drawDungeonMap(plan, { style: { ink: '#123456', badges: true }, fonts: { label: 'Papyrus' } });
  assert.ok(svg.includes('stroke="#123456"') && svg.includes('font-family="Papyrus"'));
  assert.equal(count(svg, 'data-part="badge"'), 1);
});

test('layers for a page of your own keep their ids apart, and a ghost is only ink', () => {
  const one = drawLayers(room(), { style: 'crosshatch', id: 'one' });
  const two = drawLayers(room(), { style: 'crosshatch', id: 'two' });
  const all = (l) => `<svg><defs>${l.defs}</defs>${l.under}${l.over}</svg>`;
  wellFormed(`<svg>${all(one)}${all(two)}</svg>`);
  assert.equal(one.fills.grid, 'url(#one-grid)');
  const ghost = drawLayers(cellars, { style: 'carved-stone', id: 'ghost', lines: true });
  assert.equal(ghost.under, '');
  assert.ok(!ghost.over.includes('debris') && !ghost.over.includes('filter='));
  wellFormed(all(ghost));
});

test('every stamp draws on its own', () => {
  for (const name of STAMPS) for (const printed of [false, true]) wellFormed(drawStamp({ name, trapped: true }, { printed, shade: '#ccc' }));
});
