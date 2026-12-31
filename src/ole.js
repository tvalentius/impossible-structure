// The OLE rules: what the observer sees decides what the walker can do.
import { project, add, cross, dot } from './view.js';
import { AXES, DIRS, UP, cellAt, centerOf, entryPort, opposite, keyOf } from './world.js';

export const JOIN_TOLERANCE = 0.22; // screen distance at which two edges "look" joined
const GAP_TOLERANCE = 0.3;
const MAX_GAP = 6;
const LATERAL = [-0.3, 0, 0.3];
const GRID = [-0.35, -0.175, 0, 0.175, 0.35];

/** Is a world point below a stair's ramp? */
function underRamp(c, p) {
  const v = DIRS[c.dir];
  const s = (p[0] - c.x) * v[0] + (p[2] - c.z) * v[2] + 0.5;
  return p[1] - c.y < s - 1e-4;
}

/**
 * Walk a ray through the grid. Returns the first solid cell and the face normal it was
 * entered through, or null.
 */
export function raycast(world, origin, dir, maxDist = Infinity) {
  if (!world.cells.size) return null;
  const { min, max } = cacheBounds(world);
  // Clip to the bounding box first, so long empty stretches cost nothing.
  let t0 = 0, t1 = maxDist, axis = -1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (origin[i] < min[i] || origin[i] > max[i]) return null;
      continue;
    }
    let a = (min[i] - origin[i]) / dir[i], b = (max[i] - origin[i]) / dir[i];
    if (a > b) [a, b] = [b, a];
    if (a > t0) { t0 = a; axis = i; }
    t1 = Math.min(t1, b);
  }
  if (t0 >= t1) return null;

  const at = (t) => add(origin, dir, t);
  const start = at(t0 + 1e-7);
  const cell = [Math.round(start[0]), Math.floor(start[1]), Math.round(start[2])];
  const lo = (i) => (i === 1 ? cell[i] : cell[i] - 0.5);
  let t = t0;
  while (t < t1) {
    let next = Infinity, nextAxis = 0;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(dir[i]) < 1e-9) continue;
      const ti = (lo(i) + (dir[i] > 0 ? 1 : 0) - origin[i]) / dir[i];
      if (ti < next) { next = ti; nextAxis = i; }
    }
    const c = world.get(cell[0], cell[1], cell[2]);
    if (c) {
      const solid = c.type === 'block' || underRamp(c, at(t)) || underRamp(c, at(Math.min(next, t1)));
      if (solid) {
        const normal = [0, 0, 0];
        if (axis >= 0) normal[axis] = -Math.sign(dir[axis]);
        return { cell: c, normal, t };
      }
    }
    t = next;
    axis = nextAxis;
    cell[axis] += Math.sign(dir[axis]);
  }
  return null;
}

const boundsCache = new WeakMap();
function cacheBounds(world) {
  let e = boundsCache.get(world);
  if (!e || e.version !== world.version) {
    e = { version: world.version, ...world.bounds() };
    boundsCache.set(world, e);
  }
  return e;
}

/** Can the observer see this point on a surface facing `up`? */
export function visible(world, view, p, up = UP) {
  return !raycast(world, add(add(p, AXES[up], 0.012), view.toCam, 0.01), view.toCam);
}

/** Does a surface facing `up` face the observer at all? */
const facing = (view, up) => dot(AXES[up], view.toCam) > 0.02;

/** Fraction of a flat tile (real or imagined) hidden from the observer. */
export function hiddenFraction(world, view, center, size = 1, up = UP) {
  const [u, v] = AXES.filter((a, i) => i !== up && i !== opposite(up) && a[0] + a[1] + a[2] > 0);
  let hidden = 0;
  for (const a of GRID) for (const b of GRID) {
    if (!visible(world, view, add(add(center, u, a * size), v, b * size), up)) hidden++;
  }
  return hidden / (GRID.length * GRID.length);
}

/** RULE 4: a hole or trampoline only works while it can be seen. */
export const markWorks = (world, view, s) =>
  !!s.mark && s.face === s.up && hiddenFraction(world, view, centerOf(s), 0.7, s.up) < 0.5;

/** Visibility of three points beside a seam; `side` is -1 before the edge and +1 after it. */
function seam(world, view, port, d, side, surface, up) {
  const v = AXES[d], w = cross(AXES[up], v);
  const slope = surface?.type === 'stair' ? (surface.dir === d ? 1 : -1) : 0;
  return LATERAL.map((l) => {
    const p = add(add(add(port, v, 0.1 * side), w, l), AXES[up], slope * 0.1 * side);
    return visible(world, view, p, up);
  });
}

const count = (a) => a.filter(Boolean).length;

/**
 * RULE 2: find the surface that continues from `port` in direction `d`, either because it is
 * really there or because it looks joined from here.
 * `blind` means the walker is behind something, so the near side need not be visible.
 */
function findJoin(world, view, port, d, from, up, blind) {
  const here = project(view, port);
  const tolerance = blind ? GAP_TOLERANCE : JOIN_TOLERANCE;
  let real = null;
  const looks = [];
  for (const s of world.surfacesFor(up).values()) {
    if (s === from) continue;
    const q = entryPort(s, d);
    if (!q) continue;
    const e = project(view, q);
    const err = Math.hypot(e[0] - here[0], e[1] - here[1]);
    if (err > tolerance) continue;
    if (Math.abs(e[2] - here[2]) < 0.01 && err < 0.01) real = { surface: s, port: q, real: true, seen: true, depth: 0 };
    else looks.push({ surface: s, port: q, real: false, seen: true, err, depth: e[2] - here[2] });
  }
  // Nobody can judge the far side of things, so only what is real counts there.
  if (!looks.length || !facing(view, up)) return real;

  const near = seam(world, view, port, d, -1, from, up);
  if (real) {
    // Reality wins unless something else is visibly in its place.
    const far = count(seam(world, view, port, d, 1, real.surface, up));
    if (far >= 2 || count(near) < 2) return real;
  }
  looks.sort((a, b) => b.depth - a.depth);
  let unseen = null;
  for (const c of looks) {
    const far = seam(world, view, c.port, d, 1, c.surface, up);
    if (blind) return { ...c, seen: false };
    const both = count(far.map((f, i) => f && near[i]));
    if (both >= 2) return c;
    // Neither side can be seen: nobody can say they are not joined.
    if (count(far) === 0 && count(near) === 0) unseen ??= { ...c, seen: false };
  }
  return real ?? unseen;
}

/**
 * RELATIVITY: a wall or an edge made with a Relativity block carries the walker onto the next
 * face, and "up" turns with them. In a corner either of the two blocks will do.
 */
function turnUp(world, port, d, from, up, ahead) {
  if (ahead) {
    if (!ahead.turn && !from.turn) return null;
    const to = opposite(d);
    return onto(world.surfacesFor(to).get(keyOf(ahead.x, ahead.y, ahead.z)), port, up);
  }
  if (!from.turn) return null;
  return onto(world.surfacesFor(d).get(keyOf(from.x, from.y, from.z)), port, opposite(up));
}

function onto(surface, port, heading) {
  const q = surface && entryPort(surface, heading);
  if (!q || Math.hypot(...add(q, port, -1)) > 0.01) return null;
  return { surface, port, heading, real: true, seen: true, depth: 0 };
}

/**
 * Where does a walker leaving `from` through `port` go next?
 *  { surface, port, ... }  step onto that surface (with a new `heading` if "up" turns)
 *  { gap: point, ... }     RULE 3: step onto nothing, because the gap is hidden
 *  null                    an edge or a wall
 */
export function route(world, view, port, d, from) {
  const up = from.up, v = AXES[d];
  const cellAhead = (p) => world.get(...cellAt(add(add(p, v, 0.5), AXES[up], 0.5)));

  const direct = findJoin(world, view, port, d, from, up, from.type === 'virtual');
  if (direct?.real) return direct;
  const wall = cellAhead(port);
  const climb = wall && turnUp(world, port, d, from, up, wall);
  if (climb) return climb;
  if (direct) return direct;
  if (wall) return null;
  const over = turnUp(world, port, d, from, up, null);
  if (over) return over;
  if (!facing(view, up)) return null;

  let p = port;
  for (let i = 1; i <= MAX_GAP; i++) {
    if (cellAhead(p)) return null; // a real wall
    if (hiddenFraction(world, view, add(p, v, 0.5), 1, up) < 0.6) return null; // the gap can be seen
    p = add(p, v);
    if (findJoin(world, view, p, d, null, up, true)) return { gap: add(port, v, 0.5), port, seen: false, depth: 0 };
  }
  return null;
}

/**
 * RULES 1 and 5: the first surface that a body falling from `a` to `b` crosses on screen.
 * Down is wherever the walker's feet point.
 */
export function findLanding(world, view, a, b, up = UP) {
  const u = AXES[up], pa = project(view, a), pb = project(view, b), pu = project(view, u);
  const len = Math.hypot(pu[0], pu[1]);
  const height = (q) => (q[0] * pu[0] + q[1] * pu[1]) / len;
  const side = (q) => (q[0] * pu[1] - q[1] * pu[0]) / len;
  let best = null, bestAt = -Infinity;
  for (const s of world.surfacesFor(up).values()) {
    const c = centerOf(s), d = add(a, c, -1), h = dot(d, u);
    const really = h > 0 && Math.hypot(...add(d, u, -h)) < 0.42;
    let at;
    if (len > 0.1) {
      const q = project(view, c);
      at = height(q);
      if (!(height(pa) > at + 1e-6 && height(pb) <= at + 1e-6)) continue;
      if (Math.abs(side(pa) - side(q)) > 0.5) continue;
      if (!really && hiddenFraction(world, view, c, 0.7, up) > 0.5) continue;
    } else {
      // Looking straight along the fall: the picture says nothing, so only reality counts.
      at = dot(c, u);
      if (!really || dot(b, u) > at) continue;
    }
    if (at <= bestAt) continue;
    best = s;
    bestAt = at;
  }
  return best;
}
