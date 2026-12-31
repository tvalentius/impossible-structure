import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { add, cross, dot, project } from './view.js';
import { AXES, DIRS, centerOf, opposite } from './world.js';
import { visible } from './ole.js';

// `shade` is for Relativity blocks. Dark is the exact inverse of light.
const THEMES = {
  light: { ink: 0x111111, paper: 0xffffff, shade: 0xd9d9d9 },
  dark: { ink: 0xeeeeee, paper: 0x000000, shade: 0x262626 },
};
const STEPS = 5;
const MAX_WALKERS = 200;
const PARTS = 11; // ellipsoids per mannequin
const CAMERA_DISTANCE = 300;

// ---------------------------------------------------------------- block faces

/** A planar outline: normal, corner loop, and +1/-1 for its winding around the normal. */
function polygon(normal, pts) {
  let area = 0;
  for (let i = 1; i < pts.length - 1; i++) area += dot(cross(add(pts[i], pts[0], -1), add(pts[i + 1], pts[0], -1)), normal);
  return { normal, pts, winding: Math.sign(area) };
}

/** Is the whole side of cell `c` facing `n` covered by its neighbour? */
function covered(world, c, n) {
  const o = world.get(c.x + n[0], c.y + n[1], c.z + n[2]);
  if (!o) return false;
  if (o.type === 'block') return true;
  if (n[1] === 1) return true; // a stair sits flat on the block below it
  const back = DIRS[o.dir]; // a stair is full height at its top end
  return n[0] === -back[0] && n[1] === 0 && n[2] === -back[2];
}

function blockFaces(world, c, out) {
  const { x, y, z } = c, h = 0.5;
  const side = (n, pts) => { if (!covered(world, c, n)) out.push(polygon(n, pts)); };
  side([0, 1, 0], [[x - h, y + 1, z - h], [x - h, y + 1, z + h], [x + h, y + 1, z + h], [x + h, y + 1, z - h]]);
  side([0, -1, 0], [[x - h, y, z - h], [x + h, y, z - h], [x + h, y, z + h], [x - h, y, z + h]]);
  for (const v of DIRS) {
    const w = [v[2], 0, -v[0]];
    const p = (s, dy) => [x + v[0] * h + w[0] * s, y + dy, z + v[2] * h + w[2] * s];
    side(v, [p(-h, 0), p(h, 0), p(h, 1), p(-h, 1)]);
  }
}

function stairFaces(world, c, out) {
  const v = DIRS[c.dir], w = [v[2], 0, -v[0]];
  const p = (s, dy, l) => [c.x + v[0] * (s - 0.5) + w[0] * l, c.y + dy, c.z + v[2] * (s - 0.5) + w[2] * l];
  const low = DIRS[opposite(c.dir)];
  for (let i = 0; i < STEPS; i++) {
    const a = i / STEPS, b = (i + 1) / STEPS;
    out.push(polygon(low, [p(a, a, 0.5), p(a, a, -0.5), p(a, b, -0.5), p(a, b, 0.5)]));
    out.push(polygon([0, 1, 0], [p(a, b, 0.5), p(a, b, -0.5), p(b, b, -0.5), p(b, b, 0.5)]));
  }
  if (!covered(world, c, v)) out.push(polygon(v, [p(1, 0, -0.5), p(1, 0, 0.5), p(1, 1, 0.5), p(1, 1, -0.5)]));
  if (!covered(world, c, [0, -1, 0])) out.push(polygon([0, -1, 0], [p(0, 0, -0.5), p(0, 0, 0.5), p(1, 0, 0.5), p(1, 0, -0.5)]));
  for (const l of [0.5, -0.5]) {
    const n = [w[0] * 2 * l, 0, w[2] * 2 * l];
    if (covered(world, c, n)) continue;
    const pts = [p(0, 0, l), p(1, 0, l), p(1, 1, l)];
    for (let i = STEPS - 1; i >= 0; i--) {
      if (i < STEPS - 1) pts.push(p((i + 1) / STEPS, (i + 1) / STEPS, l));
      pts.push(p(i / STEPS, (i + 1) / STEPS, l));
    }
    out.push(polygon(n, pts));
  }
}

/** Fan triangulation; both the quads and the stair profile (fanned from its foot corner) allow it. */
function triangles(face, out) {
  const { pts, normal } = face;
  const root = pts.length > 4 ? 1 : 0; // the bottom-back corner sees the whole stair profile
  const n = pts.length;
  for (let i = 1; i < n - 1; i++) {
    const a = pts[root], b = pts[(root + i) % n], c = pts[(root + i + 1) % n];
    const up = dot(cross(add(b, a, -1), add(c, a, -1)), normal) >= 0;
    out.push(...a, ...(up ? [...b, ...c] : [...c, ...b]));
  }
}

const pointKey = (p) => p.map((n) => Math.round(n * 100)).join(',');

/** Collect the edges of all faces, each knowing which faces meet there. */
function collectEdges(faces) {
  const edges = new Map();
  for (const f of faces) {
    f.pts.forEach((a, i) => {
      const b = f.pts[(i + 1) % f.pts.length];
      const key = [pointKey(a), pointKey(b)].sort().join('|');
      let e = edges.get(key);
      if (!e) edges.set(key, (e = { a, b, mid: add(add([0, 0, 0], a, 0.5), b, 0.5), sides: [] }));
      const n = f.normal, away = cross(add(b, a, -1), n), len = Math.hypot(...away);
      const out = away.map((q) => Math.round((q / len) * f.winding * 1e3) / 1e3 + 0);
      e.sides.push({ normal: n.map((q) => q + 0), out });
    });
  }
  return [...edges.values()];
}

// ---------------------------------------------------------------- renderer

export class Renderer {
  constructor(canvas) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_DISTANCE * 2);
    this.target = [0, 0, 0];
    this.zoom = 14; // world units from the centre to the top of the screen
    this.edges = [];

    // Faces are pushed back a little so that ink on their borders is never swallowed.
    const paper = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
    this.solid = new THREE.Mesh(new THREE.BufferGeometry(), paper);
    this.solid.frustumCulled = false;
    this.scene.add(this.solid);

    this.ink = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ linewidth: 2 }));
    this.ink.frustumCulled = false;
    this.scene.add(this.ink);
    this.capacity = 0;

    this.marks = new THREE.Group();
    this.scene.add(this.marks);
    const flat = (g) => g.rotateX(-Math.PI / 2);
    this.holeShape = flat(new THREE.CircleGeometry(0.34, 40));
    this.ringShape = flat(new THREE.RingGeometry(0.29, 0.35, 40));
    this.innerRing = flat(new THREE.RingGeometry(0.13, 0.17, 32));
    this.markInk = new THREE.MeshBasicMaterial();

    this.ghosts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.01, 1.01, 1.01),
      new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.35, depthWrite: false }), 64);
    this.ghosts.count = 0;
    this.ghosts.frustumCulled = false;
    this.scene.add(this.ghosts);

    const ball = new THREE.SphereGeometry(1, 14, 10);
    const make = (material) => {
      const m = new THREE.InstancedMesh(ball, material, MAX_WALKERS * PARTS);
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.body = make(new THREE.MeshBasicMaterial());
    this.outline = make(new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
    this.setTheme('light');
  }

  /** Block faces carry their own colour, so call rebuild() afterwards. */
  setTheme(name) {
    this.theme = THEMES[name];
    const { ink, paper } = this.theme;
    this.gl.setClearColor(paper);
    this.body.material.color.set(paper);
    for (const m of [this.ink.material, this.markInk, this.outline.material]) m.color.set(ink);
  }

  resize(w, h) {
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.gl.setSize(w, h, false);
    this.width = w;
    this.height = h;
  }

  setView(view) {
    this.view = view;
    const { camera: c, zoom } = this, aspect = this.width / this.height;
    c.top = zoom; c.bottom = -zoom; c.left = -zoom * aspect; c.right = zoom * aspect;
    c.position.set(...add(this.target, view.toCam, CAMERA_DISTANCE));
    c.lookAt(...this.target);
    c.updateProjectionMatrix();
    // Finer ink when the world is drawn small, so stairs do not clog up.
    this.penWidth = Math.min(2, Math.max(0.8, this.height / (2 * zoom) / 14));
    this.ink.material.linewidth = this.penWidth;
  }

  /** Screen pixel -> ray into the scene. */
  ray(px, py) {
    const s = (2 * this.zoom) / this.height, v = this.view;
    let o = add(this.target, v.right, (px - this.width / 2) * s);
    o = add(o, v.up, (this.height / 2 - py) * s);
    return { origin: add(o, v.toCam, CAMERA_DISTANCE), dir: v.toCam.map((n) => -n) };
  }

  /** World point -> screen pixel. */
  pixel(p) {
    const s = this.height / (2 * this.zoom), q = project(this.view, add(p, this.target, -1));
    return [this.width / 2 + q[0] * s, this.height / 2 - q[1] * s];
  }

  /** Centre the world in `view`, zoomed so that it also stays on screen in `others`. */
  fit(world, view, others = []) {
    const points = [];
    for (const c of world.cells.values()) {
      for (let i = 0; i < 8; i++) points.push([c.x + (i & 1) - 0.5, c.y + ((i >> 1) & 1), c.z + (i >> 2) - 0.5]);
    }
    const corners = points.map((p) => project(view, p));
    if (!corners.length) { this.target = [0, 0.5, 0]; this.zoom = 7; return; }
    const range = (i) => [Math.min(...corners.map((q) => q[i])), Math.max(...corners.map((q) => q[i]))];
    const [x0, x1] = range(0), [y0, y1] = range(1);
    const b = world.bounds(), mid = b.min.map((n, i) => (n + b.max[i]) / 2);
    const m = project(view, mid);
    this.target = add(add(mid, view.right, (x0 + x1) / 2 - m[0]), view.up, (y0 + y1) / 2 - m[1]);
    const aspect = this.width / this.height;
    this.zoom = Math.max(6, ((y1 - y0) / 2) * 1.45 + 0.8, (((x1 - x0) / 2) * 1.35 + 0.8) / aspect);
    for (const v of others) for (const p of points) {
      const q = project(v, add(p, this.target, -1));
      this.zoom = Math.max(this.zoom, Math.abs(q[1]) * 1.2 + 0.8, (Math.abs(q[0]) * 1.12 + 0.5) / aspect);
    }
  }

  rebuild(world) {
    const faces = [], tri = [], tint = [];
    const paper = new THREE.Color(this.theme.paper), shade = new THREE.Color(this.theme.shade);
    for (const c of world.cells.values()) {
      const own = [];
      (c.type === 'stair' ? stairFaces : blockFaces)(world, c, own);
      for (const f of own) triangles(f, tri);
      const color = c.turn ? shade : paper;
      while (tint.length < tri.length) tint.push(color.r, color.g, color.b);
      faces.push(...own);
    }
    this.solid.geometry.dispose();
    this.solid.geometry = new THREE.BufferGeometry();
    this.solid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
    this.solid.geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    this.edges = collectEdges(faces);

    this.marks.clear();
    for (const [k, c] of world.cells) {
      const s = c.mark && world.surfacesFor(c.face).get(k);
      if (!s) continue;
      const n = AXES[c.face];
      for (const shape of c.mark === 'hole' ? [this.holeShape] : [this.ringShape, this.innerRing]) {
        const m = new THREE.Mesh(shape, this.markInk);
        m.position.set(...add(centerOf(s), n, 0.005));
        m.quaternion.setFromUnitVectors(UP, V.set(...n));
        this.marks.add(m);
      }
    }
    if (this.edges.length > this.capacity) {
      this.capacity = Math.ceil(this.edges.length * 1.5) + 200;
      this.ink.geometry.dispose();
      this.ink.geometry = new LineSegmentsGeometry();
      this.ink.geometry.setPositions(new Float32Array(this.capacity * 6));
    }
  }

  /**
   * Ink the edges for the current view. An outline is left out where another face of the same
   * orientation visibly continues it, which is what makes impossible joints look seamless.
   */
  drawInk(world) {
    const { view, edges } = this;
    const draw = [], candidates = [], bins = new Map();
    const cell = (n) => Math.round(n / 0.08);
    for (const e of edges) {
      const front = e.sides.filter((s) => dot(s.normal, view.toCam) > 1e-4);
      if (!front.length) continue;
      if (front.length > 1 && front.every((s) => dot(s.normal, front[0].normal) > 0.5)) continue; // flat surface running on
      const q = project(view, e.mid);
      candidates.push({ e, q, front });
      for (const f of front) {
        const k = `${f.normal}|${f.out}|${cell(q[0])}|${cell(q[1])}`;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push({ e, q });
      }
    }
    const continues = (e, q, f) => {
      const back = f.out.map((n) => -n + 0);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const o of bins.get(`${f.normal}|${back}|${cell(q[0]) + i}|${cell(q[1]) + j}`) ?? []) {
          if (o.e === e || Math.hypot(o.q[0] - q[0], o.q[1] - q[1]) > 0.05) continue;
          const inside = add(add(o.e.mid, f.out, 0.08), f.normal, 0.01);
          if (visible(world, view, inside)) return true;
        }
      }
      return false;
    };
    for (const { e, q, front } of candidates) if (!front.some((f) => continues(e, q, f))) draw.push(e);

    const geometry = this.ink.geometry;
    geometry.instanceCount = draw.length;
    this.ink.visible = draw.length > 0;
    if (!draw.length) return;
    const buffer = geometry.attributes.instanceStart.data;
    draw.forEach((e, i) => { buffer.array.set(e.a, i * 6); buffer.array.set(e.b, i * 6 + 3); });
    buffer.needsUpdate = true;
  }

  showGhosts(cells) {
    const m = new THREE.Matrix4();
    this.ghosts.count = Math.min(cells.length, 64);
    for (let i = 0; i < this.ghosts.count; i++) {
      this.ghosts.setMatrixAt(i, m.makeTranslation(cells[i][0], cells[i][1] + 0.5, cells[i][2]));
    }
    this.ghosts.instanceMatrix.needsUpdate = true;
  }

  drawWalkers(walkers, dt) {
    let n = 0;
    const rim = Math.max(0.018, (0.8 * this.penWidth * 2 * this.zoom) / this.height);
    for (const w of walkers.slice(0, MAX_WALKERS)) n = this.mannequin(w, dt, n, rim);
    this.body.count = this.outline.count = n;
    this.body.instanceMatrix.needsUpdate = this.outline.instanceMatrix.needsUpdate = true;
  }

  /** A jointed wooden figure, posed from its stride. */
  mannequin(w, dt, n, rim) {
    const feet = w.drawPosition(this.view);
    const { left, up, fwd } = w.turn(dt);
    // local: x = to its left, y = up, z = forward
    const at = (x, y, z) => new THREE.Vector3(...add(add(add(feet, left, x), up, y), fwd, z));
    const bone = (a, b, r) => {
      const dir = b.clone().sub(a), len = dir.length();
      Q.setFromUnitVectors(UP, dir.normalize());
      const c = a.clone().add(b).multiplyScalar(0.5);
      this.body.setMatrixAt(n, M.compose(c, Q, S.set(r, len / 2 + r * 0.45, r)));
      this.outline.setMatrixAt(n++, M.compose(c, Q, S.set(r + rim, len / 2 + r * 0.45 + rim, r + rim)));
    };
    const air = w.state === 'fall', idle = w.phase === 'idle' && !air;
    const amp = idle ? 0 : 1;
    const bob = air || idle ? 0 : Math.abs(Math.cos(w.stride)) * 0.025;
    const hip = 0.42 + bob, neck = 0.76 + bob;
    bone(at(0, hip + 0.02, 0), at(0, hip + 0.07, 0), 0.085); // pelvis
    bone(at(0, hip + 0.17, 0.01), at(0, neck - 0.07, 0.015), 0.11); // chest
    bone(at(0, neck + 0.08, 0.02), at(0, neck + 0.17, 0.03), 0.088); // head
    for (const side of [-1, 1]) {
      const swing = Math.sin(w.stride + (side > 0 ? Math.PI : 0)) * amp;
      const lift = Math.max(0, Math.cos(w.stride + (side > 0 ? Math.PI : 0))) * amp;
      const thigh = air ? 0.25 + swing * 0.3 : swing * 0.55;
      const shin = air ? -0.5 : thigh - lift * 0.8;
      const lx = side * 0.065;
      const knee = [hip - Math.cos(thigh) * 0.2, Math.sin(thigh) * 0.2];
      const foot = [knee[0] - Math.cos(shin) * 0.18, knee[1] + Math.sin(shin) * 0.18];
      bone(at(lx, hip, 0), at(lx, ...knee), 0.05);
      bone(at(lx, ...knee), at(lx, Math.max(foot[0], 0.03), foot[1]), 0.042);

      const arm = air ? 2.5 + swing * 0.4 : -swing * 0.6;
      const fore = arm + 0.35;
      const ax = side * 0.14, bx = side * (air ? 0.22 : 0.17);
      const elbow = [neck - 0.04 - Math.cos(arm) * 0.15, Math.sin(arm) * 0.15];
      bone(at(ax, neck - 0.04, 0), at(bx, ...elbow), 0.038);
      bone(at(bx, ...elbow), at(bx, elbow[0] - Math.cos(fore) * 0.15, elbow[1] + Math.sin(fore) * 0.15), 0.033);
    }
    return n;
  }

  render() { this.gl.render(this.scene, this.camera); }
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const S = new THREE.Vector3();
const V = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

