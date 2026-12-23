import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as drawing from 'dungeon-mapper';
import * as drafting from 'dungeon-mapper/drafting';
import * as geometry from 'dungeon-mapper/geometry';
import * as plan from 'dungeon-mapper/plan';

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const quoted = (text) => [...text.matchAll(/'([a-z_-]+)'/g)].map((m) => m[1]);
const union = (file, type) => quoted(read(file).match(new RegExp(`export type ${type} =([^;]*);`))[1]);

test('the type definitions declare exactly what each module exports', () => {
  for (const [name, module] of Object.entries({ index: drawing, drafting, geometry, plan })) {
    const declared = [...read(`src/${name}.d.ts`).matchAll(/^export (?:function|const|class) (\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(declared.sort(), Object.keys(module).sort(), name);
  }
});

test('the types and the README list every style and stamp', () => {
  assert.deepEqual(union('src/index.d.ts', 'StyleId'), Object.keys(drawing.STYLES));
  assert.deepEqual([...union('src/plan.d.ts', 'DoorName'), ...union('src/plan.d.ts', 'StampName')], drawing.STAMPS);
  assert.deepEqual(union('src/plan.d.ts', 'DoorName'), [...plan.DOORS]);
  const ticked = (heading) => [...read('README.md').match(new RegExp(`\\*\\*${heading}:\\*\\*([^.]*)\\.`))[1].matchAll(/`([\w-]+)`/g)].map((m) => m[1]);
  assert.deepEqual(ticked('Styles'), Object.keys(drawing.STYLES));
  assert.deepEqual([...ticked('Doors'), ...ticked('Stamps')], drawing.STAMPS);
});

test('every picture in the package is a style\'s, or named in the README', () => {
  const named = Object.values(drawing.STYLES).flatMap((s) => Object.values(s.textures).map((t) => t.file));
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const file of fs.readdirSync(new URL('../textures/', import.meta.url))) {
    assert.ok(named.includes(file) || readme.includes(`\`${file}\``), file);
  }
});

test('every texture a style names is in the package', () => {
  const files = Object.values(drawing.STYLES).flatMap((s) => Object.values(s.textures).map((t) => t.file));
  assert.ok(files.length);
  for (const file of files) assert.ok(fs.existsSync(new URL(`../textures/${file}`, import.meta.url)), file);
});
