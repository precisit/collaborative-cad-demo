// Hashes that depend only on the bits hashed: same input, same answer in every JS engine.
// Not cryptographic. It finds accidents, not attackers (use SHA-256 from WebCrypto for those).

/** 64 bits as 16 hex digits, from a string. */
export function hashText(text) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return hex(mix(a ^ text.length)) + hex(mix(b + text.length));
}

function mix(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');

const view = new DataView(new ArrayBuffer(8));
/** A number as its exact 64 bits. Every NaN is one NaN: WebAssembly does not fix NaN payloads. */
export function bits(x) {
  if (Number.isNaN(x)) return 'nan';
  view.setFloat64(0, x);
  return hex(view.getUint32(0)) + hex(view.getUint32(4));
}

/** JSON with sorted keys and numbers as bits, so 0.1+0.2 and 0.3 do not look alike and -0 is not 0. */
export function canonical(v) {
  if (typeof v === 'number') return '#' + bits(v);
  if (v === null || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (typeof v === 'object') {
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  throw new TypeError('cannot hash a ' + typeof v);
}

/** Order-free hash of a set, kept up to date one member at a time: the XOR of the members' hashes. */
export function xorHex(x, y) {
  let out = '';
  for (let i = 0; i < 16; i += 8) {
    out += hex(parseInt(x.slice(i, i + 8), 16) ^ parseInt(y.slice(i, i + 8), 16));
  }
  return out;
}
export const EMPTY = '0'.repeat(16);

/** Small seeded generator (mulberry32), so every simulated run can be repeated. */
export function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (xs) => xs[next.int(xs.length)];
  return next;
}
