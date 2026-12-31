import { add, cross, dot, project } from './view.js';
import { AXES, DOWN, UP, cellAt, centerOf, entryPort, exitPort, keyOf, leftOf, opposite } from './world.js';
import { findLanding, hiddenFraction, markWorks, route } from './ole.js';

const SPEED = 1.7;
const GRAVITY = 16;
const MAX_FALL = 13;
const JUMP_HEIGHT = 5;
const LOST_AFTER = 32;
const SLOPE = Math.SQRT2;

export class Walker {
  /** `surface` is a cell, or any entry of world.surfacesFor(up) to start with another gravity. */
  constructor(surface, heading = 0) {
    const { up } = surface;
    // A heading has to lie along the surface.
    if (heading === up || heading === opposite(up)) heading = up < UP ? DOWN : 0;
    this.home = { pos: centerOf(surface), heading, up };
    this.stride = Math.random() * 6;
    this.offset = [0, 0]; // leftover screen misalignment, eased away after a jump in depth
    this.shift = 0; // draw this much nearer to the camera, so a seam does not cut the body
    this.pose = null;
    this.dropIn();
  }

  dropIn() {
    this.heading = this.home.heading;
    this.up = this.home.up;
    this.pos = add(this.home.pos, AXES[this.up], 1.2);
    this.offset = [0, 0];
    this.startFall(null, 0);
  }

  startFall(source, vy) {
    this.state = 'fall';
    this.source = source; // key of the mark that launched us
    this.vy = vy;
    this.fallen = 0;
    this.shift = 0;
    this.surface = null;
  }

  settle(surface) {
    this.state = 'walk';
    this.surface = surface;
    this.up = surface.up;
    this.key = keyOf(surface.x, surface.y, surface.z);
  }

  /** Move to a new 3D position while staying put on screen. */
  hop(view, to) {
    const a = project(view, this.pos), b = project(view, to);
    this.offset[0] += a[0] - b[0];
    this.offset[1] += a[1] - b[1];
    this.pos = [...to];
  }

  update(dt, world, view) {
    const ease = Math.exp(-dt * 7);
    this.offset[0] *= ease;
    this.offset[1] *= ease;
    if (this.state === 'fall') this.fall(dt, world, view);
    else this.walk(dt, world, view);
    return this;
  }

  fall(dt, world, view) {
    this.vy = Math.max(this.vy - GRAVITY * dt, -MAX_FALL);
    const up = AXES[this.up];
    const next = add(this.pos, up, this.vy * dt);
    this.stride += dt * 9;
    if (this.vy < 0) {
      this.fallen -= this.vy * dt;
      const hit = findLanding(world, view, this.pos, next, this.up);
      if (hit) {
        const source = this.source;
        this.pos = next;
        this.hop(view, centerOf(hit));
        this.settle(hit);
        this.shift = 0;
        this.arrive(world, view, source);
        return;
      }
      // Take on the depth of the place we are about to land, so it does not cover us.
      const ahead = findLanding(world, view, next, add(next, up, -1.6), this.up);
      if (ahead) {
        const d = project(view, centerOf(ahead))[2] - project(view, next)[2];
        const clear = this.fallen > 2 || !this.source || d > 0;
        this.shift = clear ? Math.max(0, d + 1) : 0;
      }
    }
    this.pos = next;
    if (this.fallen > LOST_AFTER) this.dropIn();
  }

  walk(dt, world, view) {
    if (this.surface.type === 'virtual') {
      // Only solid while nobody can see that it is not.
      if (hiddenFraction(world, view, centerOf(this.surface), 1, this.up) < 0.4) return this.startFall(null, 0);
    } else {
      this.surface = world.surfacesFor(this.up).get(this.key);
      if (!this.surface && !this.climbOut(world)) return this.startFall(null, 0);
    }

    let left = SPEED * dt;
    for (let guard = 0; left > 0 && guard < 8 && this.state === 'walk'; guard++) {
      if (this.phase === 'idle') {
        this.wait -= dt;
        if (this.wait <= 0) this.arrive(world, view, this.key);
        return;
      }
      const goal = this.phase === 'in' ? centerOf(this.surface) : exitPort(this.surface, this.heading);
      // The stair under us was turned around.
      if (!goal) { this.arrive(world, view, this.key); return; }
      const delta = add(goal, this.pos, -1);
      const dist = Math.hypot(...delta);
      const reach = this.surface.type === 'stair' ? left / SLOPE * 1.2 : left;
      if (dist > reach) {
        this.pos = add(this.pos, delta, reach / dist);
        this.stride += left * 5.2;
        return;
      }
      this.pos = goal;
      this.stride += dist * 5.2;
      left -= dist;
      if (this.phase === 'in') this.arrive(world, view, null);
      else this.cross(world, view);
    }
  }

  /** A block was put on top of us: stand on it instead. */
  climbOut(world) {
    let c = this.key.split(',').map(Number);
    if (!world.get(...c)) return false;
    while (world.get(...add(c, AXES[this.up]))) c = add(c, AXES[this.up]);
    const top = world.surfacesFor(this.up).get(keyOf(...c));
    if (!top) return false;
    this.settle(top);
    this.pos = centerOf(this.surface);
    this.phase = 'in';
    return true;
  }

  /** At the middle of a cell: react to marks and choose where to go. */
  arrive(world, view, ignoreMark) {
    const s = this.surface;
    this.shift = 0;
    if (s.mark && this.key !== ignoreMark && markWorks(world, view, s)) {
      return this.startFall(this.key, s.mark === 'jump' ? Math.sqrt(2 * GRAVITY * JUMP_HEIGHT) : 0);
    }
    const h = this.heading;
    const left = leftOf(h, this.up);
    const order = s.type === 'virtual' ? [h] : [h, left, opposite(left), opposite(h)];
    for (const d of order) {
      const port = exitPort(s, d);
      const link = port && route(world, view, port, d, s);
      if (!link) continue;
      this.heading = d;
      this.phase = 'out';
      if (link.seen && !link.real) this.shift = Math.max(0, link.depth);
      return;
    }
    if (s.type === 'virtual') return this.startFall(null, 0);
    this.phase = 'idle';
    this.wait = 0.3;
  }

  /** At the edge of a cell. The view may have changed since we set off, so look again. */
  cross(world, view) {
    const s = this.surface;
    const link = route(world, view, this.pos, this.heading, s);
    this.shift = 0;
    if (!link) {
      if (s.type === 'virtual') return this.startFall(null, 0);
      this.heading = opposite(this.heading);
      this.phase = 'in';
      return;
    }
    if (link.gap) {
      const [x, y, z] = cellAt(add(link.gap, AXES[this.up], -0.5));
      this.settle({ type: 'virtual', x, y, z, up: this.up });
    } else {
      this.heading = link.heading ?? this.heading;
      this.hop(view, entryPort(link.surface, this.heading));
      this.settle(link.surface);
      if (link.seen && !link.real) this.shift = Math.max(0, -link.depth);
    }
    this.phase = 'in';
  }

  /** Where to draw the walker's feet. */
  drawPosition(view) {
    let p = add(this.pos, view.right, this.offset[0]);
    p = add(p, view.up, this.offset[1]);
    return add(p, view.toCam, this.shift);
  }

  /** Ease the body towards where it should stand and face. Returns its up, forward and left. */
  turn(dt) {
    const u = AXES[this.up], f = AXES[this.heading];
    if (!this.pose) this.pose = { up: u, fwd: f };
    const k = 1 - Math.exp(-dt * 12);
    let up = add(this.pose.up, add(u, this.pose.up, -1), k);
    up = Math.hypot(...up) < 0.1 ? u : unit(up);
    const flat = (v) => add(v, up, -dot(v, up));
    const want = flat(f);
    let now = flat(this.pose.fwd);
    if (Math.hypot(...now) < 0.1) now = want;
    // Turn on the spot, around the body's own axis.
    const angle = Math.atan2(dot(cross(now, want), up), dot(now, want)) * k;
    now = unit(now);
    const fwd = add(now.map((n) => n * Math.cos(angle)), cross(up, now), Math.sin(angle));
    this.pose = { up, fwd };
    return { up, fwd, left: cross(up, fwd) };
  }
}

const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };
