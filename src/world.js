// The block world. A cell (x,y,z) is centred on integer x/z and spans y..y+1.

import { add, cross } from './view.js';

export const DIRS = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
/** All six directions, by index. A walker's "up" and heading are both indices into this. */
export const AXES = [...DIRS, [0, 1, 0], [0, -1, 0]];
export const UP = 4;
export const DOWN = 5;
export const opposite = (d) => (d < 4 ? (d + 2) % 4 : 9 - d);
export const axisOf = (v) => AXES.findIndex((a) => a.every((n, i) => Math.abs(n - v[i]) < 0.01));
/** The direction to the left of someone facing `d` with their head towards `up`. */
export const leftOf = (d, up) => axisOf(cross(AXES[up], AXES[d]));
/** The cell that contains a point. */
export const cellAt = (p) => [Math.round(p[0]), Math.floor(p[1]), Math.round(p[2])];
export const keyOf = (x, y, z) => `${x},${y},${z}`;

export class World {
  constructor() {
    this.cells = new Map();
    this.version = 0;
    this._surfaces = [];
  }

  touch() { this.version++; this._surfaces = []; }
  get(x, y, z) { return this.cells.get(keyOf(x, y, z)); }

  put(x, y, z, rest) {
    this.cells.set(keyOf(x, y, z), { x, y, z, turn: false, mark: null, face: UP, up: UP, ...rest });
    this.touch();
  }

  /** With `turn` set it is a Relativity block: walkers can go round its edges and up its sides. */
  block(x, y, z, turn = false) { this.put(x, y, z, { type: 'block', turn }); }

  /** `dir` is the direction in which the stair climbs. */
  stair(x, y, z, dir) { this.put(x, y, z, { type: 'stair', dir }); }

  /** mark: null | 'hole' | 'jump', on the side of the block given by `face`. */
  mark(x, y, z, mark, face = UP) {
    const c = this.get(x, y, z);
    if (c?.type === 'block') { c.mark = mark; c.face = face; this.touch(); }
  }

  setTurn(x, y, z, turn) {
    const c = this.get(x, y, z);
    if (c?.type === 'block') { c.turn = turn; this.touch(); }
  }

  remove(x, y, z) { if (this.cells.delete(keyOf(x, y, z))) this.touch(); }
  clear() { this.cells.clear(); this.touch(); }

  /** What can be stood on under ordinary gravity. */
  get surfaces() { return this.surfacesFor(UP); }

  /** What can be stood on with one's head towards `up`: faces with no other cell against them. */
  surfacesFor(up) {
    if (!this._surfaces[up]) {
      const map = this._surfaces[up] = new Map(), v = AXES[up];
      for (const [k, c] of this.cells) {
        if (this.cells.has(keyOf(c.x + v[0], c.y + v[1], c.z + v[2]))) continue;
        const s = up === UP ? c : asSurface(c, up);
        if (s) map.set(k, s);
      }
    }
    return this._surfaces[up];
  }

  bounds() {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const c of this.cells.values()) {
      const lo = [c.x - 0.5, c.y, c.z - 0.5];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], lo[i]);
        max[i] = Math.max(max[i], lo[i] + 1);
      }
    }
    return this.cells.size ? { min, max } : { min: [-3, 0, -3], max: [3, 1, 3] };
  }
}

/** How a cell looks to someone whose head points towards `up`, or null if it cannot carry them. */
function asSurface(c, up) {
  if (c.type === 'block') return { ...c, up };
  // Seen sideways, the risers of a stair are treads: it climbs down for them.
  if (up === opposite(c.dir)) return { ...c, up, dir: DOWN };
  if (up === c.dir || up === DOWN) return { ...c, up, type: 'block' }; // its flat back and base
  return null;
}

const middle = (s) => [s.x, s.y + 0.5, s.z];

/** Middle of the walkable part of a surface. */
export const centerOf = (s) => (s.type === 'stair' ? middle(s) : add(middle(s), AXES[s.up], 0.5));

/** Where a walker heading `d` leaves the surface, or null if it cannot leave that way. */
export function exitPort(s, d) {
  let level = 0.5;
  if (s.type === 'stair') {
    if (d === opposite(s.dir)) level = -0.5;
    else if (d !== s.dir) return null;
  }
  return add(add(middle(s), AXES[d], 0.5), AXES[s.up], level);
}

/** Where a walker heading `d` comes in: the same spot it would leave from when turning back. */
export const entryPort = (s, d) => exitPort(s, opposite(d));
