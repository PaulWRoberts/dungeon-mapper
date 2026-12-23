// SVG as text.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// what XML can't hold, escaped or not
const UNSAFE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
export const escape = (text) => String(text).replace(UNSAFE, '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** An element: its attributes escaped, those null, undefined or false left
 *  out, and its children (markup already) joined. */
export function el(name, attrs = {}, ...children) {
  let out = `<${name}`;
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    out += ` ${key}="${value === true ? '' : escape(value)}"`;
  }
  const inside = children.flat(Infinity).filter(Boolean).join('');
  return inside ? `${out}>${inside}</${name}>` : `${out}/>`;
}
