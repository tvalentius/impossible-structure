import { ISO_AZ, ISO_EL, add } from './view.js';
import { DIRS } from './world.js';

const rad = (d) => (d * Math.PI) / 180;
export const ISO = { az: ISO_AZ, el: ISO_EL };

/** Lay a path with a turtle: F = flat block, U = stair up. Digits 0-3 set the direction. */
function path(world, at, program) {
  let [x, y, z] = at, d = 0;
  for (const op of program) {
    if (op >= '0' && op <= '3') { d = +op; continue; }
    x += DIRS[d][0];
    z += DIRS[d][2];
    if (op === 'U') {
      world.block(x, y, z);
      world.stair(x, ++y, z, d);
    } else world.block(x, y, z);
  }
}

function line(world, from, axis, n) {
  for (let i = 0; i < n; i++) world.block(from[0] + axis[0] * i, from[1] + axis[1] * i, from[2] + axis[2] * i);
}

const elbow = (w, [x, y, z], n = 5) => {
  line(w, [x, y, z], [0, 0, -1], n + 1);
  line(w, [x, y, z], [1, 0, 0], n + 1);
  w.mark(x, y, z - n, 'hole');
};

/** A beam with a trampoline, and a second one behind it that appears to be overhead. */
const springs = (w, o) => {
  line(w, o, [1, 0, 0], 8);
  w.mark(...add(o, [3, 0, 0]), 'jump');
  line(w, add(o, [-1, 1, -2]), [1, 0, 0], 6);
  w.mark(...add(o, [4, 1, -2]), 'hole');
};

/** Two beams that do not meet, and a pillar standing in front of the gap. */
const pillar = (w, o) => {
  line(w, add(o, [0, 0, 1]), [0, 0, 1], 5);
  line(w, add(o, [-2, -2, -3]), [0, 0, -1], 5);
  line(w, add(o, [3, -2, 3]), [0, 1, 0], 10);
};

/** Ground cell a given number of diagonal steps right of and above the middle of the screen. */
const spot = (right, up) => [4 + right - up, 0, 4 - right - up];

// From the isometric view, (x,y,z) and (x+k,y+k,z+k) are drawn in the same place. Every
// structure below that "cannot exist" is built on that coincidence.
//   trick  - the view in which the illusion holds
//   reveal - a view that gives it away, if there is a trick
// `build` returns the walkers to cast: x, y, z, heading and, if not the usual one, up.
export const SCENES = [
  {
    id: 'world',
    name: 'The World',
    text: 'Everyone walks by what you see. Drag to turn the world, and their paths change with it.',
    trick: ISO, reveal: { az: rad(18), el: rad(28) },
    build(w) {
      // Endless stairs: climb the two far sides and arrive where you started.
      path(w, [-1, 0, 0], '0FFFFFFFFF1FFFFFFFF2UFUF3UUF');
      const cast = [[1, 0, 0, 0], [6, 0, 0, 0], [8, 0, 3, 1], [8, 0, 7, 1], [6, 1, 8, 2]];

      const nook = spot(-8, 7);
      elbow(w, nook, 4);
      cast.push([nook[0] + 2, 0, nook[2], 0], [nook[0], 0, nook[2] - 2, 1]);

      // Two separate beams, one far in front of the other, that read as a single long one.
      const beam = spot(1, -8);
      line(w, beam, [1, 0, 0], 4);
      line(w, add(beam, [7, 3, 3]), [1, 0, 0], 5);
      cast.push([...beam, 0], [...add(beam, [10, 3, 3]), 2]);

      const ring = spot(3, 9);
      springs(w, ring);
      cast.push([...add(ring, [6, 0, 0]), 2], [...add(ring, [0, 1, -2]), 0]);

      const post = spot(-9, -7);
      pillar(w, post);
      cast.push([...add(post, [0, 0, 4]), 1]);
      return cast;
    },
  },
  {
    id: 'fall',
    name: 'Illusion 1',
    text: 'If something appears to be below you, you land on it.',
    trick: ISO, reveal: { az: rad(75), el: rad(30) },
    build(w) { elbow(w, [0, 0, 0]); return [[3, 0, 0, 2]]; },
  },
  {
    id: 'stairs',
    name: 'Illusion 2',
    text: 'If two paths appear to meet, they meet. These stairs never stop climbing.',
    trick: ISO, reveal: { az: rad(20), el: rad(25) },
    build(w) { path(w, [-1, 0, 0], '0FFFFFFF1FFFFFF2FUUF3FFF'); return [[3, 0, 0, 0]]; },
  },
  {
    id: 'gap',
    name: 'Illusion 3',
    text: 'If a gap is hidden, there is no gap. Put the pillar in front of it.',
    trick: ISO, reveal: { az: rad(62), el: rad(24) },
    build(w) { pillar(w, [0, 0, 0]); return [[0, 0, 4, 1]]; },
  },
  {
    id: 'hole',
    name: 'Illusion 4',
    text: 'If a hole is hidden, there is no hole. Cover it with the beam above.',
    trick: ISO, reveal: { az: rad(82), el: rad(30) },
    build(w) {
      line(w, [0, 0, -5], [0, 0, 1], 11);
      w.mark(0, 0, -2, 'hole');
      line(w, [-1, 0, 1], [0, 1, 0], 4);
      line(w, [0, 3, 1], [1, 0, 0], 6);
      return [[0, 0, 3, 3]];
    },
  },
  {
    id: 'jump',
    name: 'Illusion 5',
    text: 'If something appears to be above you, you can jump onto it.',
    trick: ISO, reveal: { az: rad(80), el: rad(26) },
    build(w) { springs(w, [0, 0, 0]); return [[6, 0, 0, 2]]; },
  },
  {
    id: 'relativity',
    name: 'Relativity',
    text: 'Grey blocks turn gravity, so walls become floors and one staircase serves two worlds.',
    trick: ISO,
    build(w) {
      // A floor and a wall, with stairs in the corner that can be climbed from both.
      line(w, [-1, 0, 0], [1, 0, 0], 9);
      line(w, [-1, 1, 0], [0, 1, 0], 7);
      w.block(0, 1, 0);
      w.stair(0, 2, 0, 2);
      w.stair(1, 1, 0, 2);
      // A path towards you, and a second wall behind it.
      line(w, [4, 0, 1], [0, 0, 1], 5);
      line(w, [4, 0, -1], [0, 1, 0], 7);
      for (const c of [[-1, 3, 0], [2, 0, 0], [4, 1, -1]]) w.setTurn(...c, true);
      return [[6, 0, 0, 2], [3, 0, 0, 2], [4, 0, 4, 3], [-1, 6, 0, 5, 0], [4, 5, -1, 5, 1]];
    },
  },
];
