import { World, AXES, DIRS, UP, axisOf, keyOf } from './world.js';
import { ISO_AZ, ISO_EL, add, dot, makeView } from './view.js';
import { raycast } from './ole.js';
import { Walker } from './walker.js';
import { Renderer } from './render.js';
import { SCENES } from './scenes.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const world = new World();
const renderer = new Renderer(canvas);
const EL_MIN = 0.14, EL_MAX = 1.43;
const MAX_WALKERS = 200;
const MAX_BEAM = 40;

let walkers = [];
let angle = { az: ISO_AZ, el: ISO_EL };
let glide = null; // running camera animation
let scene = null;
let tool = 'rotate';

// ---------------------------------------------------------------- tools

const TOOLS = [
  { id: 'block', label: 'Block', hint: 'Click a face to add a block. Drag to draw a beam.', icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>' },
  { id: 'relativity', label: 'Relativity', hint: 'Click a block to let walkers go round its sides, or empty space to add one.', icon: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M8 14.5a4.5 4.5 0 1 1 4 2.5M12 14.8v4.4L9.4 17z"/>' },
  { id: 'cast', label: 'Cast', hint: 'Click a block to put a walker on it. On a grey block, any side will do.', icon: '<circle cx="12" cy="6" r="3"/><path d="M9 10h6l1 6h-2l-.5 5h-3L10 16H8z"/>' },
  { id: 'hole', label: 'Hole', hint: 'Click a face to open or close a hole.', icon: '<ellipse class="ink" cx="12" cy="12" rx="8" ry="4"/>' },
  { id: 'trampoline', label: 'Trampoline', hint: 'Click a face to add or remove a trampoline, or empty space for a new block with one.', icon: '<ellipse cx="12" cy="16" rx="8" ry="3.5"/><path d="M12 13V3M9 6l3-3 3 3"/>' },
  { id: 'step', label: 'Step', hint: 'Click a top face to add stairs. Click stairs to turn them.', icon: '<path d="M4 19V15h4v-4h4V7h4V4h4v15z"/>' },
  { id: 'delete', label: 'Delete', hint: 'Click a block, hole or walker to remove it.', icon: '<path d="M5 5l14 14M19 5L5 19"/>' },
  { id: 'rotate', label: 'Rotate', hint: 'Drag to turn the world. Scroll to zoom.', icon: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>' },
];

TOOLS.forEach((t, i) => {
  const b = document.createElement('button');
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg>${t.label}`;
  b.title = `${t.hint} (${i + 1})`;
  b.onclick = () => setTool(t.id);
  t.button = b;
  $('tools').append(b);
});
const clear = document.createElement('button');
clear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18H6zM6 3l8 3v18l-8-3"/></svg>Clear';
clear.title = 'Remove everything';
clear.onclick = () => loadScene(null);
$('tools').append(clear);

function setTool(id) {
  tool = id;
  for (const t of TOOLS) t.button.setAttribute('aria-pressed', t.id === id);
  $('status').textContent = TOOLS.find((t) => t.id === id).hint;
  canvas.classList.toggle('orbit', id === 'rotate');
}

// ---------------------------------------------------------------- scenes

for (const s of SCENES) {
  const b = document.createElement('button');
  b.textContent = s.name;
  b.onclick = () => loadScene(s);
  s.button = b;
  $('scenes').append(b);
}

function fit() {
  renderer.fit(world, makeView(angle.az, angle.el), scene?.reveal ? [makeView(scene.reveal.az, scene.reveal.el)] : []);
}

function loadScene(s) {
  scene = s;
  world.clear();
  glide = null;
  const cast = s ? s.build(world) : [];
  angle = s ? { ...s.trick } : { az: ISO_AZ, el: ISO_EL };
  walkers = cast.map(([x, y, z, h, up = UP]) => new Walker(world.surfacesFor(up).get(keyOf(x, y, z)), h));
  fit();
  for (const o of SCENES) o.button.setAttribute('aria-current', o === s);
  $('title').textContent = s ? s.name : 'Empty World';
  $('caption').textContent = s ? s.text : 'Draw a beam with Block, then Cast someone onto it.';
  $('flip').hidden = !s?.reveal;
  setTool(s ? 'rotate' : 'block');
}

const atTrick = () => {
  const to = glide?.to ?? angle;
  return Math.abs(wrap(to.az - scene.trick.az)) < 0.02 && Math.abs(to.el - scene.trick.el) < 0.02;
};
$('flip').onclick = () => glideTo(atTrick() ? scene.reveal : scene.trick, 1.4);

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function glideTo(to, time) {
  const from = { ...angle };
  glide = { from, to: { az: from.az + wrap(to.az - from.az), el: to.el }, t: 0, time };
}

/** Isometric corners are where most illusions line up, so settle into one when close. */
function settleView() {
  const quarter = Math.PI / 2;
  const az = Math.round((angle.az - ISO_AZ) / quarter) * quarter + ISO_AZ;
  if (Math.abs(angle.az - az) < 0.09 && Math.abs(angle.el - ISO_EL) < 0.09) glideTo({ az, el: ISO_EL }, 0.25);
}

// ---------------------------------------------------------------- theme

const isDark = () => document.documentElement.dataset.theme === 'dark';

function setTheme(name) {
  document.documentElement.dataset.theme = name;
  $('theme').textContent = name === 'dark' ? 'Light mode' : 'Dark mode';
  renderer.setTheme(name);
  built = -1; // block faces need repainting
}

function toggleTheme() {
  setTheme(isDark() ? 'light' : 'dark');
  try { localStorage.setItem('theme', isDark() ? 'dark' : 'light'); } catch { /* storage is blocked: fine, just not remembered */ }
}
$('theme').onclick = toggleTheme;

// ---------------------------------------------------------------- pointer

const pointers = new Map();
let action = null; // what the current drag does
let pinch = 0;

const pick = (e) => {
  const r = renderer.ray(e.clientX, e.clientY);
  return raycast(world, r.origin, r.dir);
};

function walkerAt(e) {
  let best = null, bestD = Math.max(14, (0.5 * renderer.height) / (2 * renderer.zoom));
  for (const w of walkers) {
    const p = renderer.pixel(add(w.drawPosition(renderer.view), AXES[w.up], 0.5));
    const d = Math.hypot(p[0] - e.clientX, p[1] - e.clientY);
    if (d < bestD) { best = w; bestD = d; }
  }
  return best;
}

function startBeam(e, hit) {
  let cell;
  if (hit) cell = [hit.cell.x + hit.normal[0], hit.cell.y + hit.normal[1], hit.cell.z + hit.normal[2]];
  else {
    const { origin, dir } = renderer.ray(e.clientX, e.clientY); // on the ground
    const p = add(origin, dir, -origin[1] / dir[1]);
    cell = [Math.round(p[0]), 0, Math.round(p[2])];
  }
  if (world.get(...cell)) return null; // clicked the underside of something occupied
  return { type: 'beam', cell, cells: [cell], x: e.clientX, y: e.clientY };
}

function stretchBeam(a, e) {
  const s = (2 * renderer.zoom) / renderer.height;
  const drag = [(e.clientX - a.x) * s, (a.y - e.clientY) * s];
  let best = null, reach = 0;
  for (const axis of [...DIRS, [0, 1, 0], [0, -1, 0]]) {
    const q = [dot(renderer.view.right, axis), dot(renderer.view.up, axis)];
    const len = Math.hypot(...q);
    if (len < 0.2) continue;
    const along = (drag[0] * q[0] + drag[1] * q[1]) / len;
    if (along > reach + 1e-6) { reach = along; best = { axis, n: along / len }; }
  }
  a.cells = [a.cell];
  for (let i = 1; best && i <= Math.min(Math.round(best.n), MAX_BEAM); i++) {
    const c = add(a.cell, best.axis, i);
    if (world.get(...c)) break;
    a.cells.push(c);
  }
  renderer.showGhosts(a.cells);
}

function click(e) {
  if (tool === 'delete') {
    const w = walkerAt(e);
    if (w) { walkers = walkers.filter((o) => o !== w); return; }
  }
  const hit = pick(e);
  if (!hit) return;
  const face = axisOf(hit.normal);
  const { x, y, z, type, turn, dir } = hit.cell;
  const top = world.surfaces.has(keyOf(x, y, z));
  const free = type === 'block' && world.surfacesFor(face).has(keyOf(x, y, z));
  // The mark on the clicked face, if that is where it is.
  const mark = hit.cell.face === face ? hit.cell.mark : null;
  if (tool === 'cast') {
    const on = turn && free ? world.surfacesFor(face).get(keyOf(x, y, z)) : top && hit.cell;
    if (!on) $('status').textContent = 'No room to stand there. Pick a block with a free top.';
    else if (walkers.length >= MAX_WALKERS) $('status').textContent = `${MAX_WALKERS} walkers is the limit.`;
    else walkers.push(new Walker(on, walkers.length % 4));
  } else if (tool === 'hole') {
    if (free) world.mark(x, y, z, mark === 'hole' ? null : 'hole', face);
  } else if (tool === 'trampoline') {
    if (free) world.mark(x, y, z, mark === 'jump' ? null : 'jump', face);
  } else if (tool === 'relativity') {
    world.setTurn(x, y, z, !turn);
  } else if (tool === 'step') {
    if (type === 'stair') world.stair(x, y, z, (dir + 1) % 4);
    else if (top) {
      // Climb to a neighbouring block, or else start from a neighbouring path.
      const order = [2, 3, 0, 1];
      const beside = (d, up, k) => world.get(x + DIRS[d][0] * k, y + up, z + DIRS[d][2] * k);
      const d = order.find((o) => beside(o, 1, 1)?.type === 'block') ?? order.find((o) => beside(o, 0, -1)) ?? 2;
      world.stair(x, y + 1, z, d);
    }
  } else if (tool === 'delete') {
    if (mark) world.mark(x, y, z, null);
    else world.remove(x, y, z);
  }
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
  if (pointers.size === 2) { action = { type: 'pinch' }; pinch = spread(); renderer.showGhosts([]); return; }
  if (pointers.size > 2) return;
  const turning = tool === 'rotate' || e.button !== 0 || e.shiftKey;
  if (turning) action = { type: 'orbit' };
  else {
    // Block always builds. Relativity and Trampoline build on empty space and change what is there.
    const hit = pick(e);
    const builds = tool === 'block' || (!hit && (tool === 'relativity' || tool === 'trampoline'));
    action = builds ? startBeam(e, hit) : { type: 'click', x: e.clientX, y: e.clientY };
    if (builds && action) renderer.showGhosts(action.cells);
  }
  if (turning) canvas.classList.add('orbiting');
});

canvas.addEventListener('pointermove', (e) => {
  const last = pointers.get(e.pointerId);
  if (!last || !action) return;
  pointers.set(e.pointerId, e);
  if (action.type === 'pinch') {
    const now = spread();
    zoomBy(pinch / now);
    pinch = now;
  } else if (action.type === 'orbit') {
    glide = null;
    angle.az -= (e.clientX - last.clientX) * 0.006;
    angle.el = Math.min(EL_MAX, Math.max(EL_MIN, angle.el + (e.clientY - last.clientY) * 0.006));
  } else if (action.type === 'beam') stretchBeam(action, e);
  // Any other tool turns the world once the pointer is clearly being dragged.
  else if (Math.hypot(e.clientX - action.x, e.clientY - action.y) > 6) action = { type: 'orbit' };
});

function release(e, cancelled) {
  if (!pointers.delete(e.pointerId)) return;
  if (pointers.size) return;
  const a = action;
  action = null;
  canvas.classList.remove('orbiting');
  renderer.showGhosts([]);
  if (!a) return;
  if (a.type === 'orbit') settleView();
  else if (cancelled) return;
  else if (a.type === 'beam') {
    for (const c of a.cells) world.block(...c, tool === 'relativity');
    if (tool === 'trampoline') world.mark(...a.cell, 'jump');
  }
  else if (a.type === 'click') click(e);
}
canvas.addEventListener('pointerup', (e) => release(e, false));
canvas.addEventListener('pointercancel', (e) => release(e, true));

const spread = () => {
  const [a, b] = [...pointers.values()];
  return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
};
const zoomBy = (k) => { renderer.zoom = Math.min(60, Math.max(3, renderer.zoom * k)); };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0015)); }, { passive: false });

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const step = { ArrowLeft: [0.05, 0], ArrowRight: [-0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
  if (step) {
    glide = null;
    angle.az += step[0];
    angle.el = Math.min(EL_MAX, Math.max(EL_MIN, angle.el + step[1]));
    e.preventDefault();
  } else if (e.key.toLowerCase() === 'd' && !e.repeat) toggleTheme();
  else if (TOOLS[+e.key - 1]) setTool(TOOLS[+e.key - 1].id);
});
addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) settleView(); });

// ---------------------------------------------------------------- loop

function resize() { renderer.resize(innerWidth, innerHeight); }
addEventListener('resize', () => {
  resize();
  fit();
});

let before = 0, drawn = '', built = -1;
function frame(now) {
  // Small steps keep falling walkers from skipping past a landing.
  const dt = Math.min((now - before) / 1000, 0.1);
  before = now;
  if (glide) {
    glide.t = Math.min(1, glide.t + dt / glide.time);
    const k = glide.t * glide.t * (3 - 2 * glide.t);
    angle.az = glide.from.az + (glide.to.az - glide.from.az) * k;
    angle.el = glide.from.el + (glide.to.el - glide.from.el) * k;
    if (glide.t === 1) glide = null;
  }
  const view = makeView(angle.az, angle.el);
  const n = Math.max(1, Math.ceil(dt / 0.02));
  for (let i = 0; i < n; i++) for (const w of walkers) w.update(dt / n, world, view);

  renderer.setView(view);
  if (built !== world.version) { renderer.rebuild(world); built = world.version; }
  const state = `${built}/${angle.az}/${angle.el}`;
  if (state !== drawn) { renderer.drawInk(world); drawn = state; }
  if (scene?.reveal) $('flip').textContent = atTrick() ? 'Reveal the trick' : 'Restore the illusion';
  renderer.drawWalkers(walkers, dt);
  renderer.render();
  requestAnimationFrame(frame);
}

resize();
setTheme(isDark() ? 'dark' : 'light');
loadScene(SCENES[0]);
requestAnimationFrame((t) => { before = t; frame(t); });
