// Draws the example map in every style to an .svg file:
//   node examples/draw.mjs [folder]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawDungeonMap, STYLES } from 'dungeon-mapper';
import { cellars } from './cellars.mjs';

const folder = process.argv[2] ?? 'out';
// the pictures go inside the file, so it stands on its own
const inline = (file) => `data:image/webp;base64,${readFileSync(new URL(`../textures/${file}`, import.meta.url)).toString('base64')}`;
mkdirSync(folder, { recursive: true });
for (const style of Object.keys(STYLES)) {
  const file = join(folder, `${style}.svg`);
  writeFileSync(file, drawDungeonMap(cellars, { style, title: 'The Flooded Cellars', size: 32, textures: inline }).svg);
  console.log(file);
}
