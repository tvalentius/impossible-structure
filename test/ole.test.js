import test from 'node:test';
import assert from 'node:assert/strict';
import { UP, World, centerOf, exitPort, keyOf } from '../src/world.js';
import { makeView, project } from '../src/view.js';
import { hiddenFraction, raycast, route } from '../src/ole.js';
import { Walker } from '../src/walker.js';
import { SCENES } from '../src/scenes.js';

function run(id, viewName, seconds = 30, only) {
  const scene = SCENES.find((s) => s.id === id);
  const world = new World();
  const cast = scene.build(world);
  const view = makeView(scene[viewName].az, scene[viewName].el);
  const [x, y, z, h, up = UP] = cast[only ?? 0];
  const w = new Walker(world.surfacesFor(up).get(keyOf(x, y, z)), h);
  const log = [];
  let falls = 0, lost = 0, last = null, state = null;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const f = w.fallen;
    w.update(1 / 60, world, view);
    assert.ok(w.pos.every(Number.isFinite));
    if (w.state === 'fall' && state === 'walk') falls++;
    if (f > 25 && w.fallen === 0) lost++;
    state = w.state;
    const k = w.state === 'walk' ? (w.surface.type === 'virtual' ? 'gap' : w.key) : w.state;
    if (k !== last) log.push(k);
    last = k;
  }
  return { log, falls, lost, world, view };
}

test('isometric view draws (k,k,k) steps in the same place', () => {
  const v = makeView();
  const a = project(v, [1, 2, 3]), b = project(v, [4, 5, 6]);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9);
  assert.ok(b[2] > a[2]);
});

test('raycast reports the first cell and the face it enters', () => {
  const w = new World();
  w.block(0, 0, 0);
  w.block(0, 2, 0);
  const hit = raycast(w, [0, 10, 0], [0, -1, 0]);
  assert.equal(hit.cell.y, 2);
  assert.deepEqual(hit.normal, [0, 1, 0]);
  assert.equal(raycast(w, [3, 10, 0], [0, -1, 0]), null);
});

test('a nearer block hides the tile it covers', () => {
  const w = new World();
  w.block(0, 0, 0);
  assert.equal(hiddenFraction(w, makeView(), [0, 1, 0]), 0);
  w.block(3, 3, 3);
  assert.equal(hiddenFraction(w, makeView(), [0, 1, 0]), 1);
});

test('a lone beam ends at its edges', () => {
  const w = new World();
  w.block(0, 0, 0);
  w.block(1, 0, 0);
  const c = w.get(1, 0, 0);
  assert.equal(route(w, makeView(), exitPort(c, 0), 0, c), null);
  assert.ok(route(w, makeView(), exitPort(c, 2), 2, c).real);
});

test('illusion 1: falls onto the arm that appears below, only in the right view', () => {
  const good = run('fall', 'trick');
  assert.ok(good.falls > 1);
  assert.equal(good.lost, 0);
  assert.equal(good.log[good.log.indexOf('0,0,-5') + 2], '5,0,0');
  assert.ok(run('fall', 'reveal').lost > 0);
});

test('illusion 2: the stairs close into an endless climb', () => {
  const { log, falls, world } = run('stairs', 'trick', 60);
  assert.equal(falls, 0);
  const tops = [...world.surfaces.keys()];
  assert.deepEqual(tops.filter((k) => !log.includes(k)), []);
  // Always the same way round: the top is always followed by the bottom.
  const next = log.flatMap((k, i) => (k === '2,2,3' && log[i + 1] ? [log[i + 1]] : []));
  assert.ok(next.length > 1 && next.every((k) => k === '0,0,0'), next.join(' '));
  assert.ok(!run('stairs', 'reveal', 60).log.some((k, i, a) => k === '2,2,3' && a[i + 1] === '0,0,0'));
});

test('illusion 3: a hidden gap can be crossed, a visible one cannot', () => {
  const good = run('gap', 'trick', 40);
  assert.ok(good.log.includes('gap') && good.log.includes('-2,-2,-7') && good.log.includes('0,0,5'));
  assert.equal(good.falls, 0);
  const bad = run('gap', 'reveal', 40);
  assert.ok(!bad.log.includes('gap') && !bad.log.includes('-2,-2,-3'));
});

test('illusion 4: a hidden hole is ignored, a visible one is not', () => {
  const good = run('hole', 'trick');
  assert.equal(good.falls, 0);
  assert.ok(good.log.includes('0,0,-5'));
  assert.ok(run('hole', 'reveal').falls > 0);
});

test('illusion 5: jumps to the beam that appears above and drops back', () => {
  const good = run('jump', 'trick', 40);
  assert.equal(good.lost, 0);
  assert.ok(good.log.includes('1,1,-2') && good.log.includes('6,0,0'));
  assert.ok(!run('jump', 'reveal', 40).log.includes('1,1,-2'));
});

test('the world scene keeps all of its walkers', () => {
  const scene = SCENES[0], n = scene.build(new World()).length;
  for (let i = 0; i < n; i++) {
    const r = run('world', 'trick', 60, i);
    assert.equal(r.lost, 0, `walker ${i}: ${r.log.slice(0, 40).join(' ')}`);
    assert.ok(new Set(r.log).size > 6, `walker ${i} is stuck: ${r.log.slice(0, 12).join(' ')}`);
  }
});

test('the world staircase is endless too', () => {
  const { log } = run('world', 'trick', 60);
  assert.equal(log[log.indexOf('4,4,5') + 1], '0,0,0');
});

test('editing the world under a walker', () => {
  const w = new World(), v = makeView();
  for (let i = 0; i < 4; i++) w.block(i, 0, 0);
  const a = new Walker(w.get(1, 0, 0), 0);
  for (let i = 0; i < 60; i++) a.update(1 / 60, w, v);
  const [x, y, z] = a.key.split(',').map(Number);
  w.block(x, y + 1, z);
  a.update(1 / 60, w, v);
  assert.equal(a.key, keyOf(x, y + 1, z));
  assert.equal(centerOf(a.surface)[1], 2);
  w.clear();
  a.update(1 / 60, w, v);
  assert.equal(a.state, 'fall');
});

/** Walk for a while and list the `x,y,z/up` stops. */
function stroll(world, surface, heading, view = makeView(), seconds = 20) {
  const w = new Walker(surface, heading), stops = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    w.update(1 / 60, world, view);
    const k = w.state === 'walk' ? `${w.key}/${w.up}` : w.state;
    if (k !== stops.at(-1)) stops.push(k);
  }
  return stops;
}

test('relativity: a walker goes all the way round a beam with grey ends', () => {
  const w = new World();
  for (let i = 0; i < 4; i++) w.block(i, 0, 0, i % 3 === 0);
  const s = stroll(w, w.get(1, 0, 0), 0);
  assert.deepEqual(s.slice(1, 12), ['1,0,0/4', '2,0,0/4', '3,0,0/4', '3,0,0/0', '3,0,0/5', '2,0,0/5', '1,0,0/5', '0,0,0/5', '0,0,0/2', '0,0,0/4', '1,0,0/4']);
});

test('relativity: plain blocks do not turn gravity', () => {
  const w = new World();
  for (let i = 0; i < 4; i++) w.block(i, 0, 0);
  w.block(4, 1, 0);
  w.block(4, 0, 0);
  assert.ok(stroll(w, w.get(1, 0, 0), 0).slice(1).every((k) => k.endsWith('/4')));
});

test('relativity: a grey wall can be climbed, then plain blocks above it, and back', () => {
  const w = new World();
  for (let i = 0; i < 4; i++) w.block(i, 0, 0);
  for (let i = 0; i < 4; i++) w.block(4, i, 0, i === 1);
  const s = stroll(w, w.get(1, 0, 0), 0);
  assert.deepEqual(s.slice(1, 10), ['1,0,0/4', '2,0,0/4', '3,0,0/4', '4,1,0/2', '4,2,0/2', '4,3,0/2', '4,2,0/2', '4,1,0/2', '3,0,0/4']);
});

test('relativity: one staircase is walked under two gravities', () => {
  const ups = new Set();

  const world = new World();
  const cast = SCENES.find((s) => s.id === 'relativity').build(world);
  for (const [x, y, z, h, up = UP] of cast) {
    const s = stroll(world, world.surfacesFor(up).get(keyOf(x, y, z)), h, makeView(), 60);
    for (const k of s) if (k.startsWith('0,2,0/')) ups.add(k);
  }
  assert.deepEqual([...ups].sort(), ['0,2,0/0', '0,2,0/4']);
  for (let i = 0; i < cast.length; i++) assert.equal(run('relativity', 'trick', 60, i).falls, 0);
});

test('relativity: holes and trampolines work along the walker\'s own gravity', () => {
  // Standing on the +x side of a wall, falling means moving towards -x.
  const w = new World();
  for (let i = 0; i < 5; i++) w.block(0, i, 0);
  w.mark(0, 1, 0, 'jump', 0);
  const s = w.surfacesFor(0).get('0,3,0');
  const a = new Walker(s, 5), v = makeView();
  let far = 0, jumped = false;
  for (let t = 0; t < 10; t += 1 / 60) {
    a.update(1 / 60, w, v);
    if (a.vy > 0) { jumped = true; far = Math.max(far, a.pos[0]); }
  }
  assert.ok(jumped && far > 4, `reached ${far}`);
  assert.equal(a.up, 0);
});
