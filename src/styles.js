// The looks a map can be drawn in. A style is plain data: pass your own object
// of the same shape to drawDungeonMap or drawLayers, or change one of these:
// { ...STYLES.stipple, ink: '#3a2a1a' }.

const SANS = "'Alegreya Sans SC', 'Gill Sans', sans-serif";
const SERIF = "'IM Fell English', Georgia, serif";
const HAND = "'Reenie Beanie', 'Bradley Hand', 'Segoe Print', cursive";
const CAPS = "'IM Fell English SC', Georgia, serif";

/** What the styles below leave out: plain lines, and no rock. */
const PLAIN = {
  paper: '#fbfcfd', grid: '#b9d3ee', gridMajor: '#86acd8', ink: '#45484d', inkWidth: 1.8,
  rock: null, rockWidth: 0, rockOpacity: 1, rockEdge: 'round',
  floor: null, floorGrid: 'printed', walls: 'ruled', shade: null, debris: false,
  water: '#dbe7ee', waterInk: null,
  label: '#45484d', labelHalo: '#fbfcfd', badges: false,
  labelFont: { family: SERIF, weight: 400, italic: true, size: 14 },
  titleFont: { family: SERIF, weight: 400, italic: true, size: 15 },
  textures: {},
};

export const STYLES = {
  ink: {
    ...PLAIN, name: 'Pen and Paper',
    paper: '#fcfcf6', grid: '#c9d8c6', gridMajor: '#a9c2a6', ink: '#24389a', inkWidth: 1.45, walls: 'pen',
    label: '#24389a', labelHalo: '#fcfcf6', badges: true,
    labelFont: { family: HAND, weight: 400, size: 22.5 },
    titleFont: { family: HAND, weight: 400, size: 29 },
    textures: { paper: { file: 'pad-paper.webp', size: 15 } },
  },
  classic: {
    ...PLAIN, name: 'Classic Module',
    paper: '#fbfaf3', grid: '#7fb2dc', gridMajor: '#7fb2dc', ink: '#2b7bbd',
    rock: '#2b7bbd', rockWidth: 19, rockEdge: 'solid', floor: '#ffffff', floorGrid: 'floors', walls: 'printed',
    water: '#ffffff', label: '#2b7bbd', labelHalo: '#ffffff',
    labelFont: { family: SANS, weight: 800, size: 11.9 },
    titleFont: { family: SANS, weight: 700, caps: true, spacing: 0.12, size: 14 },
    textures: {
      rock: { file: 'ink-grain.webp', size: 9, opacity: 0.55 },
      floor: { file: 'pencil-grain.webp', size: 8, opacity: 0.08 },
    },
  },
  crosshatch: {
    ...PLAIN, name: 'Ink and Parchment',
    paper: '#d4b688', grid: '#bd9c6c', gridMajor: '#76603f', ink: '#120e0a', inkWidth: 2.6,
    rock: '#a8834f', rockWidth: 27, rockOpacity: 0.42, rockEdge: 'hatch', floor: '#f3e6cb', floorGrid: 'hand', shade: '#a98f69', debris: true,
    water: '#e2cca4', label: '#120e0a', labelHalo: '#f3e6cb',
    labelFont: { family: SANS, weight: 700, spacing: 0.04, size: 12.6 },
    titleFont: { family: SANS, weight: 800, caps: true, spacing: 0.14, size: 14 },
    // one sheet of old paper: the floors lie on the same tile, let through a little lighter
    textures: {
      paper: { file: 'aged-paper.webp', size: 24 },
      floor: { file: 'aged-paper.webp', size: 24, opacity: 0.18 },
      edges: { file: 'aged-edges.webp' },
    },
  },
  stipple: {
    ...PLAIN, name: 'Stippled Ink',
    paper: '#ffffff', grid: '#dedede', gridMajor: '#d2d2d2', ink: '#0c0c0c', inkWidth: 2.3,
    rock: '#0c0c0c', rockWidth: 27, rockEdge: 'stipple', floor: '#ffffff', walls: 'hand', shade: '#cfcfcf', debris: true,
    water: '#dcdcdc', label: '#0c0c0c', labelHalo: '#ffffff',
    labelFont: { family: SANS, weight: 700, spacing: 0.04, size: 12.6 },
    titleFont: { family: SANS, weight: 800, caps: true, spacing: 0.12, size: 14 },
  },
  'carved-stone': {
    ...PLAIN, name: 'Modern Module',
    paper: '#948a7b', grid: '#6f675d', gridMajor: '#6f675d', ink: '#17130f', inkWidth: 2.2,
    rock: '#ded2ba', rockWidth: 4, rockOpacity: 0.75, rockEdge: 'bevel', floor: '#e3dcd1', floorGrid: 'floors',
    walls: 'carved', shade: '#1d1712', debris: true,
    water: '#bfe4ec', waterInk: '#16303c', label: '#17130f', labelHalo: '#e9e0cf', badges: true,
    labelFont: { family: SANS, weight: 700, size: 12.6 },
    titleFont: { family: CAPS, weight: 400, spacing: 0.06, size: 19 },
    textures: {
      paper: { file: 'stone-rock.webp', size: 16 },
      floor: { file: 'stone-floor.webp', size: 12 },
      water: { file: 'stone-water.webp', size: 12, opacity: 0.5 },
    },
  },
};

/** A style in full, from its id or an object; an id it doesn't know is Pen and Paper. */
export function styleOf(style = 'ink') {
  if (typeof style === 'string') return Object.hasOwn(STYLES, style) ? STYLES[style] : STYLES.ink;
  return { ...STYLES.ink, ...style };
}
