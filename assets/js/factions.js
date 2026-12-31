// The six faction models. Everything is built in code, so there are no mesh
// files to download. Each builder fills a THREE.Group (feet at y = 0, facing
// +z, about 2.1 units tall) and returns an optional update(t) for idle motion.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/three/RoundedBoxGeometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// ---------- materials ----------
const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const ceramic = (color) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 });
const glow = (color, power = 2) =>
  new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: power * 0.6, roughness: 1 });
const cloth = (color, extra = {}) => std(color, 0.92, 0, { side: THREE.DoubleSide, ...extra });

let haloTexture;
function halo(color, size, opacity = 0.55) {
  if (!haloTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.3, 'rgba(255,255,255,.35)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    haloTexture = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTexture, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  s.scale.setScalar(size);
  return s;
}

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

// ---------- geometry kit ----------
function add(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
const box = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const ball = (r, w = 32, h = 24) => new THREE.SphereGeometry(r, w, h);
const cyl = (a, b, h, n = 28) => new THREE.CylinderGeometry(a, b, h, n);
const ring = (r, tube, n = 48) => new THREE.TorusGeometry(r, tube, 12, n);
const group = (parent, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
};

// Smooth lathe through [radius, y] points.
function lathe(points, segments = 40) {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(points.length * 7).map(p => new THREE.Vector2(Math.max(p.x, 0), p.y));
  return new THREE.LatheGeometry(pts, segments);
}

// A limb from a to b with a muscle belly. radii: [start, belly, end].
function limb(parent, a, b, [r0, r1, r2], material) {
  const len = a.distanceTo(b);
  const m = add(parent, lathe([
    [0, -r0 * 0.9], [r0 * 0.72, -r0 * 0.6], [r0, 0], [r1, len * 0.34], [(r1 + r2) / 2, len * 0.68],
    [r2, len], [r2 * 0.7, len + r2 * 0.6], [0, len + r2 * 0.9]
  ], 24), material);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
const tube = (parent, points, radius, material, n = 40) =>
  add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), n, radius, 8), material);

function strand(parent, points, material) {
  const curve = new THREE.CatmullRomCurve3(points);
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)), material);
  parent.add(l);
  return l;
}

// Sculpted head: a sphere pushed into skull, brow, nose, cheeks and jaw.
function headGeometry({ nose = 1, sockets = 1, jaw = 1 } = {}) {
  const g = new THREE.SphereGeometry(1, 72, 56);
  const p = g.attributes.position;
  const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - (((y - cy) / sy) ** 2));
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const front = Math.max(0, z), ax = Math.abs(x);
    const down = Math.max(0, -y);
    let sx = 0.8 * (1 - 0.34 * down ** 1.6 * jaw), sz = 0.96 * (1 - 0.2 * down ** 2);
    let dz = 0;
    if (front > 0) {
      const f = Math.min(1, front * 1.8);
      dz -= 0.1 * front * (1 - ax * 0.5);
      dz -= 0.15 * sockets * f * bump(ax, y, 0.33, 0.06, 0.17, 0.12);
      dz += 0.07 * sockets * f * bump(ax, y, 0.26, 0.27, 0.32, 0.09);
      dz += 0.2 * nose * f * bump(ax, y, 0, -0.14, 0.09, 0.15);
      dz += 0.08 * nose * f * bump(ax, y, 0, 0.06, 0.08, 0.2);
      dz += 0.06 * f * bump(ax, y, 0.4, -0.18, 0.16, 0.14);
      dz += 0.07 * f * bump(ax, y, 0, -0.5, 0.2, 0.06);
      dz -= 0.05 * nose * f * bump(ax, y, 0, -0.43, 0.2, 0.025);
      dz += 0.1 * f * bump(ax, y, 0, -0.8, 0.22, 0.14);
    } else sz *= 1.06;
    p.setXYZ(i, x * sx, y * 1.12, z * sz + dz);
  }
  g.computeVertexNormals();
  return g;
}

function hand(parent, material, side, { curl = 0.5, spread = 0.1, scale = 1 } = {}) {
  const h = new THREE.Group();
  h.scale.setScalar(scale);
  parent.add(h);
  add(h, box(0.075, 0.085, 0.034, 0.016), material, 0, -0.045, 0);
  for (let f = 0; f < 4; f++) {
    const knuckle = group(h, (f - 1.5) * 0.019, -0.085, 0);
    knuckle.rotation.set(-curl * 0.7, 0, (f - 1.5) * spread);
    const len = 0.036 + (f === 1 || f === 2 ? 0.006 : 0);
    add(knuckle, new THREE.CapsuleGeometry(0.0088, len, 4, 10), material, 0, -len / 2, 0);
    const tip = group(knuckle, 0, -len, 0);
    tip.rotation.x = -curl;
    add(tip, new THREE.CapsuleGeometry(0.0078, len * 0.8, 4, 10), material, 0, -len * 0.45, 0);
  }
  const thumb = group(h, -side * 0.036, -0.03, 0.006);
  thumb.rotation.set(-curl * 0.5, 0, -side * 0.7);
  add(thumb, new THREE.CapsuleGeometry(0.0105, 0.045, 4, 10), material, 0, -0.025, 0);
  return h;
}

function boot(parent, x, z, turn, upper, sole, size = 1) {
  const b = group(parent, x, 0, z);
  b.rotation.y = turn;
  b.scale.setScalar(size);
  for (const [r, z, k] of [[0.062, 0.1, 1.5], [0.052, -0.02, 1.3]]) add(b, cyl(r, r * 1.04, 0.034, 40), sole, 0, 0.017, z).scale.z = k;
  const toe = add(b, ball(0.06), upper, 0, 0.045, 0.115);
  toe.scale.set(0.9, 0.75, 1.35);
  add(b, box(0.095, 0.08, 0.15, 0.035), upper, 0, 0.066, 0.02);
  add(b, lathe([[0.052, 0.05], [0.056, 0.12], [0.06, 0.24], [0.068, 0.32], [0.062, 0.33]], 24), upper);
  add(b, ring(0.062, 0.008), sole, 0, 0.24, 0, Math.PI / 2);
  return b;
}

// Hanging cloth: a lathe whose radius ripples more towards the hem.
function drape(profile, { folds = 11, depth = 0.04, open = 0, seed = 0, segments = 144 } = {}) {
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const g = new THREE.LatheGeometry(curve.getPoints(44), segments, open / 2, TAU - open);
  const p = g.attributes.position;
  const top = profile[0][1], bottom = profile[profile.length - 1][1];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z), t = Math.max(0, (top - y) / (top - bottom));
    const w = Math.sin(a * folds + seed + t * 0.8) + 0.45 * Math.sin(a * (folds * 2 - 3) + seed * 2.1);
    const k = 1 + (w * depth * t ** 1.3) / Math.max(0.05, Math.hypot(x, z));
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}

const eggGeometry = (r) => {
  const g = new THREE.SphereGeometry(r, 40, 32);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / r, k = 1 - 0.16 * y;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * 1.3, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
};

// ---------- character kit ----------
const gem = (color, power = 0.5) => new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: power, roughness: 0.12, clearcoat: 1 });
const skinned = (color, warm = 0xff8a6a) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.52, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(warm) });
const eased = (points, n = 30) => new THREE.SplineCurve(points.map(p => new THREE.Vector2(...p))).getPoints(n);
// An open garment: a lathe with a gap of `open` radians facing the front.
const wrap = (points, open, segments = 72) => new THREE.LatheGeometry(eased(points), segments, open / 2, TAU - open);

// A piped edge that follows the rippled bottom row of a drape.
function hem(parent, geometry, radius, material, scaleZ = 1) {
  const p = geometry.attributes.position, { segments, points } = geometry.parameters, rows = points.length, path = [];
  for (let i = 0; i <= segments; i += 2) path.push(V(p.getX(i * rows + rows - 1), p.getY(i * rows + rows - 1), p.getZ(i * rows + rows - 1) * scaleZ));
  return add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), path.length * 2, radius, 8), material);
}

// Part of an eggshell with a jagged broken rim.
function brokenShell(r, cover = 0.5, teeth = 9, depth = 0.1, tall = 1.2) {
  const g = new THREE.SphereGeometry(r, teeth * 12, 40, 0, TAU, 0, Math.PI * 0.999), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const phi = uv.getX(i) * TAU, k = uv.getX(i) * teeth, saw = Math.abs((k % 1) - 0.5) * 2, big = 0.6 + 0.4 * Math.sin(Math.floor(k) * 2.4);
    const th = (1 - uv.getY(i)) * Math.PI * (cover + depth * (saw * big - 0.4));
    p.setXYZ(i, -Math.cos(phi) * Math.sin(th) * r, Math.cos(th) * r * tall, Math.sin(phi) * Math.sin(th) * r);
  }
  g.computeVertexNormals();
  return g;
}

const irisTexture = (iris, white = '#f7f2ea') => canvasTexture(512, 256, (g, w, h) => {
  g.fillStyle = white; g.fillRect(0, 0, w, h);
  const x = w / 4, y = h / 2, r = g.createRadialGradient(x, y, 8, x, y, 42);
  r.addColorStop(0, '#0b0a10'); r.addColorStop(0.42, '#0b0a10'); r.addColorStop(0.5, iris); r.addColorStop(0.86, iris); r.addColorStop(1, '#1a1420');
  g.fillStyle = r; g.beginPath(); g.arc(x, y, 42, 0, TAU); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 13, y - 16, 10, 0, TAU); g.fill();
});

// Head and face in head units: 1 is the skull radius. Scale the group to fit.
function face(parent, size, { skin, iris = '#5a8f4a', white, lip, brow, lids = 0.32, tilt = 0.12, smile = 0.03, lashes = false, eyes = true, ears = true, lash = brow, head = {} }) {
  const f = group(parent);
  f.scale.setScalar(size);
  add(f, headGeometry({ nose: 1.35, ...head }), skin);
  const blinkers = [];
  for (const s of [-1, 1]) {
    if (eyes) {
      const e = group(f, s * 0.31, 0.03, 0.64); e.rotation.set(0, s * 0.13, s * tilt);
      add(e, ball(0.165), new THREE.MeshPhysicalMaterial({ map: irisTexture(iris, white), roughness: 0.12, clearcoat: 1 })).scale.set(1.05, 0.95, 1);
      const upper = group(e); upper.rotation.x = -0.62 + lids;
      add(upper, new THREE.SphereGeometry(0.182, 28, 14, 0, TAU, 0, Math.PI * 0.5), skin).scale.set(1.06, 1, 1);
      const line = Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.1 + 0.8 * i / 8); return V(-Math.cos(a) * 0.194, 0, Math.sin(a) * 0.186); });
      add(upper, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 24, 0.017, 8), lash);
      if (lashes) for (let i = 0; i < 3; i++) { const a = 0.18 + i * 0.24; tube(upper, [V(s * Math.cos(a) * 0.19, 0, Math.sin(a) * 0.182), V(s * Math.cos(a) * 0.25, 0.035, Math.sin(a) * 0.23), V(s * Math.cos(a) * 0.29, 0.09, Math.sin(a) * 0.25)], 0.013, lash, 8); }
      const lower = group(e); lower.rotation.x = 0.42;
      add(lower, new THREE.SphereGeometry(0.178, 28, 14, 0, TAU, Math.PI * 0.5, Math.PI * 0.5), skin).scale.set(1.06, 1, 1);
      blinkers.push(upper);
    }
    if (brow) tube(f, [V(s * 0.13, lashes ? 0.33 : 0.27, 0.86), V(s * 0.24, 0.335 + tilt * 0.15, 0.85), V(s * 0.38, 0.35 + tilt * 0.45, 0.77), V(s * 0.52, 0.29 + tilt * 0.6, 0.62)], lashes ? 0.026 : 0.036, brow, 30);
    if (ears) { const ear = add(f, ball(0.2), skin, s * 0.79, -0.02, -0.04); ear.scale.set(0.35, 1.05, 0.62); ear.rotation.y = s * 0.35; }
  }
  if (lip) {
    const m = [V(-0.2, -0.47 + smile, 0.72), V(-0.08, -0.455, 0.822), V(0, -0.468, 0.835), V(0.08, -0.455, 0.822), V(0.2, -0.47 + smile, 0.72)];
    tube(f, m, 0.03, lip, 24);
    const low = add(f, ball(0.1), lip, 0, -0.508, 0.76); low.scale.set(1.45, 0.5, 0.75);
  }
  const base = -0.62 + lids;
  f.userData.blink = t => { const k = (t * 0.27) % 1, c = k > 0.965 ? Math.sin((k - 0.965) / 0.035 * Math.PI) : 0; blinkers.forEach(b => { b.rotation.x = base + c * (1.0 - lids); }); };
  return f;
}

// A flat ribbon whose points are moved every frame by `at(u, t)`.
function ribbon(parent, width, material, at, n = 26) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array((n + 1) * 6), idx = [];
  for (let i = 0; i < n; i++) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = add(parent, g, material); m.frustumCulled = false;
  return t => {
    for (let i = 0; i <= n; i++) { const u = i / n, p = at(u, t), w = width * (1 - u * 0.55) * (0.5 + 0.5 * Math.min(1, u * 8)); pos.set([p.x - w * 0.4, p.y + w, p.z, p.x + w * 0.4, p.y - w, p.z], i * 6); }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  };
}

// ---------- 1. The Incubator ----------
// She carries the next generation: a hatchling in hand, a lit egg on her back.
function buildIncubator(root) {
  const skin = skinned(0xa9d08c, 0xffe08a), linen = cloth(0xf3e4c4), pine = std(0x2f5a4a, 0.75), coral = cloth(0xe8674a), leather = std(0x7a4a2c, 0.6);
  const brass = std(0xe2b04c, 0.28, 0.85), shell = ceramic(0xfaf0dc), gold = glow(0xffb43a, 1.5), life = glow(0x4dff9a, 2.2), hair = std(0x1f4038, 0.55);
  shell.side = THREE.DoubleSide;

  boot(root, -0.14, 0, -0.22, leather, hair, 1.15); boot(root, 0.14, 0.06, 0.24, leather, hair, 1.15);
  for (const s of [-1, 1]) {
    const z = s > 0 ? 0.06 : 0;
    limb(root, V(s * 0.11, 0.98, 0), V(s * 0.135, 0.56, z + 0.03), [0.108, 0.106, 0.07], pine);
    limb(root, V(s * 0.135, 0.56, z + 0.03), V(s * 0.14, 0.36, z), [0.074, 0.08, 0.06], pine);
    add(root, ring(0.074, 0.011), brass, s * 0.14, 0.375, z, Math.PI / 2);
  }
  const body = group(root);
  const torso = add(body, lathe([[0, 0.92], [0.16, 0.94], [0.195, 1.0], [0.122, 1.17], [0.142, 1.29], [0.178, 1.46], [0.165, 1.56], [0.085, 1.625], [0.06, 1.67], [0, 1.68]]), linen); torso.scale.z = 0.72;
  // Coral overdress, open at the front, over a linen apron with circuit traces.
  const skirtG = drape([[0.145, 1.15], [0.225, 1.0], [0.3, 0.78], [0.375, 0.5]], { folds: 9, depth: 0.035, open: 1.5, seed: 0.6 });
  add(body, skirtG, coral).scale.z = 0.8; hem(body, skirtG, 0.011, brass, 0.8);
  const apronArt = canvasTexture(256, 384, (g, w, h) => {
    g.fillStyle = '#f3e4c4'; g.fillRect(0, 0, w, h); g.strokeStyle = g.fillStyle = '#c9862a'; g.lineWidth = 7; g.strokeRect(12, -20, w - 24, h + 6);
    g.lineWidth = 5; g.beginPath(); g.ellipse(128, 170, 46, 60, 0, 0, TAU); g.stroke(); g.fillStyle = '#e8674a'; g.beginPath(); g.ellipse(128, 176, 20, 27, 0, 0, TAU); g.fill(); g.fillStyle = '#c9862a';
    for (const s of [-1, 1]) for (const [y, x2, y2] of [[140, 90, 90], [170, 96, 170], [205, 84, 255], [226, 40, 300]]) { g.beginPath(); g.moveTo(128 + s * (y === 226 ? 14 : 44), y); g.lineTo(128 + s * x2 * 0.8, y2); g.stroke(); g.beginPath(); g.arc(128 + s * x2 * 0.8, y2, 9, 0, TAU); g.fill(); }
  });
  const apronG = new THREE.PlaneGeometry(0.3, 0.56, 16, 16);
  { const p = apronG.attributes.position; for (let i = 0; i < p.count; i++) { const d = (0.28 - p.getY(i)) / 0.56, x = p.getX(i) * (0.72 + d * 0.42); p.setXYZ(i, x, p.getY(i), 0.135 + d * 0.13 - x * x * (2.2 - d) + Math.sin(x * 34) * 0.008 * d); } apronG.computeVertexNormals(); }
  add(body, apronG, new THREE.MeshStandardMaterial({ map: apronArt, roughness: 0.9, side: THREE.DoubleSide }), 0, 0.83, 0);
  add(body, ring(0.143, 0.026), leather, 0, 1.14, 0, Math.PI / 2).scale.set(1, 0.78, 1);
  add(body, box(0.085, 0.07, 0.03), brass, 0, 1.14, 0.122);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) { const a = s * (0.75 + i * 0.5); add(body, cyl(0.02, 0.02, 0.09), i ? life : gold, Math.sin(a) * 0.19, 1.1, Math.cos(a) * 0.155); add(body, cyl(0.024, 0.024, 0.02), brass, Math.sin(a) * 0.19, 1.15, Math.cos(a) * 0.155); }
  // Waistcoat, clasped at the core.
  const vest = add(body, wrap([[0.146, 1.12], [0.136, 1.18], [0.157, 1.3], [0.194, 1.46], [0.18, 1.565], [0.115, 1.62]], 0.9), coral); vest.scale.z = 0.76;
  for (const s of [-1, 1]) { const bust = add(body, ball(0.082), coral, s * 0.074, 1.415, 0.07); bust.scale.set(1.02, 1.05, 0.95); }
  for (const s of [-1, 1]) tube(body, [V(s * 0.06, 1.13, 0.105), V(s * 0.052, 1.3, 0.128), V(s * 0.05, 1.43, 0.162), V(s * 0.085, 1.54, 0.118), V(s * 0.065, 1.62, 0.075)], 0.011, brass);
  add(body, ring(0.047, 0.014), brass, 0, 1.47, 0.158); const core = add(body, ball(0.036), life, 0, 1.47, 0.156);
  const coreHalo = halo(0x4dff9a, 0.24, 0.4); coreHalo.position.set(0, 1.47, 0.21); body.add(coreHalo);

  // Arms cradle the hatching egg.
  for (const s of [-1, 1]) {
    const sh = V(s * 0.178, 1.51, 0), el = V(s * 0.275, 1.25, 0.05), wr = V(s * 0.125, 1.17, 0.31);
    add(body, ball(0.066), linen, sh.x, sh.y, sh.z);
    limb(body, sh, el, [0.066, 0.076, 0.056], linen);
    const roll = add(body, ring(0.054, 0.018), linen, ...sh.clone().lerp(el, 0.93).toArray()); roll.quaternion.setFromUnitVectors(V(0, 0, 1), el.clone().sub(sh).normalize());
    limb(body, el, wr, [0.043, 0.046, 0.03], skin);
    const p = k => el.clone().lerp(wr, k); // Veins run down the forearm.
    tube(body, [p(0.1).add(V(s * 0.036, 0.016, 0)), p(0.4).add(V(s * 0.034, 0.03, 0.012)), p(0.65).add(V(s * 0.022, 0.034, 0.014)), p(0.95).add(V(s * 0.008, 0.03, 0.008))], 0.0055, gold);
    const cuff = add(body, cyl(0.038, 0.042, 0.04), brass, ...p(0.93).toArray()); cuff.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    const h = hand(body, skin, s, { curl: 0.55, spread: 0.1, scale: 1.22 }); h.position.copy(wr); h.rotation.set(-1.5, s * -0.5, s * -0.9);
    // Eggshell shoulder plate.
    const plate = add(body, brokenShell(0.128, 0.4, 6, 0.15, 0.95), shell, s * 0.2, 1.508, 0); plate.rotation.set(0, s * 0.4, s * -0.45);
    add(body, ball(0.026), brass, s * 0.25, 1.632, 0.03);
  }
  const egg = group(body, 0, 1.2, 0.36); egg.scale.setScalar(1.18);
  const cup = add(egg, brokenShell(0.115, 0.55, 9, 0.13, 1.15), shell); cup.rotation.x = Math.PI;
  const chick = group(egg, 0, 0.05, 0);
  const fluff = std(0xffc24a, 0.85, 0, { emissive: 0xff8a1a, emissiveIntensity: 0.18 }), bead = std(0x14100c, 0.12);
  add(chick, ball(0.083), fluff).scale.y = 1.05;
  for (const s of [-1, 1]) { add(chick, ball(0.019), bead, s * 0.033, 0.028, 0.073); add(chick, ball(0.006), glow(0xffffff, 2), s * 0.033 + 0.007, 0.036, 0.09); add(chick, ball(0.013), std(0xff7a5a, 0.8), s * 0.056, 0.004, 0.061).scale.z = 0.5; add(chick, ball(0.03), fluff, s * 0.082, -0.012, 0.02).scale.set(0.5, 1, 0.8); }
  add(chick, new THREE.ConeGeometry(0.013, 0.026, 12), std(0xf0702a, 0.5), 0, 0.01, 0.09, Math.PI / 2);
  add(chick, brokenShell(0.079, 0.4, 7, 0.13, 1.1), shell, 0.006, 0.028, -0.008, -0.1, 0, -0.16);
  const motes = Array.from({ length: 8 }, () => { const m = halo(0xc9ffd8, 0.05, 0.9); egg.add(m); return m; });

  // The incubator itself: a lit glass egg carried on the back.
  add(body, box(0.36, 0.36, 0.09, 0.035), leather, 0, 1.36, -0.19);
  const tank = group(body, 0, 1.72, -0.42); tank.scale.setScalar(1.22);
  const fluid = add(tank, eggGeometry(0.255), std(0xffc65a, 0.5, 0, { emissive: 0xff9a2a, emissiveIntensity: 0.55 })); fluid.castShadow = false;
  const glass = add(tank, eggGeometry(0.28), new THREE.MeshPhysicalMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.28, roughness: 0.05, clearcoat: 1, depthWrite: false })); glass.castShadow = false;
  const bowl = add(tank, brokenShell(0.293, 0.4, 11, 0.08, 1.3), shell); bowl.rotation.x = Math.PI;
  for (const y of [-0.05, 0.17]) add(tank, ring(y > 0 ? 0.255 : 0.297, 0.013), brass, 0, y, 0, Math.PI / 2);
  add(tank, cyl(0.04, 0.09, 0.07), brass, 0, 0.375, 0); const beacon = add(tank, ball(0.036), life, 0, 0.425, 0);
  for (const s of [-1, 1]) tube(body, [V(s * 0.27, 1.66, -0.32), V(s * 0.28, 1.74, -0.18), V(s * 0.2, 1.72, -0.02), V(s * 0.15, 1.6, 0.09), V(s * 0.13, 1.45, 0.155)], 0.017, brass);

  limb(body, V(0, 1.58, 0), V(0, 1.74, 0.02), [0.062, 0.048, 0.048], skin);
  add(body, ring(0.066, 0.016), brass, 0, 1.635, 0.005, Math.PI / 2 + 0.1);
  const head = group(body, 0, 1.845, 0.045);
  const f = face(head, 0.158, { skin, iris: '#ff9d2e', lip: std(0xd9604f, 0.35), brow: hair, lids: 0.12, tilt: 0.03, smile: 0.095, lashes: true, head: { nose: 0.95, jaw: 1.08, sockets: 0.75 } });
  for (const s of [-1, 1]) tube(f, [V(s * 0.6, 0.12, 0.6), V(s * 0.66, -0.1, 0.52), V(s * 0.5, -0.3, 0.62), V(s * 0.5, -0.5, 0.5)], 0.022, gold, 24);
  for (const s of [-1, 1]) { const blush = add(f, ball(0.14), new THREE.MeshBasicMaterial({ color: 0xff8a6a, transparent: true, opacity: 0.22, depthWrite: false }), s * 0.47, -0.24, 0.66); blush.scale.set(1, 0.7, 0.3); blush.rotation.y = s * 0.6; blush.castShadow = false; add(body, ball(0.014), life, s * 0.14, 1.76, 0.03); }
  const bob = add(f, new THREE.SphereGeometry(0.98, 40, 28, Math.PI / 2 + 0.95, TAU - 1.9, 0, Math.PI * 0.7), hair, 0, 0.05, -0.1); bob.scale.set(0.95, 1.1, 0.98); hair.side = THREE.DoubleSide;
  const cap = add(f, brokenShell(1.05, 0.42, 11, 0.09, 1.28), shell, 0, 0.12, -0.1); cap.rotation.x = -0.2;
  tube(f, [V(0.35, 1.2, 0.42), V(0.3, 1.0, 0.7), V(0.42, 0.85, 0.76), V(0.32, 0.68, 0.88)], 0.018, life, 24);
  // Two plaits of cable hair.
  for (const s of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([V(s * 0.125, 1.8, 0.0), V(s * 0.17, 1.7, 0.09), V(s * 0.155, 1.56, 0.172), V(s * 0.14, 1.4, 0.19), V(s * 0.145, 1.29, 0.185)]);
    for (let i = 0; i < 17; i++) { const p = path.getPoint(i / 16), k = add(body, ball(0.037 - i * 0.0007, 16, 12), hair, p.x + (i % 2 ? 0.011 : -0.011), p.y, p.z); k.scale.y = 0.95; k.rotation.z = i % 2 ? 0.7 : -0.7; }
    const e = path.getPoint(1); add(body, ring(0.02, 0.008), brass, e.x, e.y - 0.022, e.z, Math.PI / 2); add(body, ball(0.024), life, e.x, e.y - 0.05, e.z);
  }
  // Clutch on the ground, one cracked and lit from within.
  for (const [x, z, r, tilt] of [[-0.46, 0.26, 0.12, 0.18], [0.48, 0.18, 0.135, -0.12]]) { add(root, eggGeometry(r), shell, x, r * 1.25, z, 0, 0, tilt); add(root, ring(r * 1.0, 0.014), brass, x, r * 0.75, z, Math.PI / 2 + 0.02, tilt); }
  tube(root, [V(0.43, 0.29, 0.29), V(0.47, 0.25, 0.312), V(0.44, 0.21, 0.319), V(0.5, 0.17, 0.322)], 0.007, life);

  return t => {
    body.position.y = Math.sin(t * 1.3) * 0.006;
    head.rotation.set(0.16 + Math.sin(t * 0.5) * 0.05, Math.sin(t * 0.4) * 0.12, Math.sin(t * 0.33) * 0.05); f.userData.blink(t);
    chick.position.y = 0.06 + Math.max(0, Math.sin(t * 1.1)) * 0.025; chick.rotation.set(0, Math.sin(t * 0.8) * 0.4, Math.sin(t * 1.7) * 0.07);
    coreHalo.material.opacity = 0.35 + Math.sin(t * 2.4) * 0.12; core.scale.setScalar(1 + Math.sin(t * 2.4) * 0.08); beacon.scale.setScalar(1 + Math.sin(t * 2.4 + 1) * 0.12);
    motes.forEach((m, i) => {
      const a = i * 0.7 + t * (0.5 + i * 0.05), k = (t * 0.16 + i / 8) % 1;
      m.position.set(Math.cos(a) * (0.09 + k * 0.1), 0.06 + k * 0.34, Math.sin(a) * (0.09 + k * 0.1)); m.material.opacity = 0.9 * (1 - k);
    });
  };
}

// ---------- 2. The Spinner ----------
// Posed in flight: body pitched forward, the glide surface woven from filament.
function buildSpinner(root) {
  const suit = std(0x4b3fa0, 0.5, 0.1), pearl = ceramic(0xf1ecff), coral = std(0xff6f91, 0.4, 0.05), dark = std(0x2a2160, 0.5, 0.2), skin = skinned(0x9a5f45);
  const metal = std(0xe9e4ff, 0.22, 0.85), light = glow(0x7ff0ff, 1.9), silk = cloth(0xff7d9c, { emissive: 0xff4a78, emissiveIntensity: 0.12 }), hair = std(0xf6eaff, 0.45);
  pearl.side = THREE.DoubleSide;
  const thread = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  const faint = new THREE.LineBasicMaterial({ color: 0xf0e8ff, transparent: true, opacity: 0.5 });

  const flyer = group(root, 0, 1.2, 0);
  const b = group(flyer, 0, -1.2, 0);
  const torso = add(b, lathe([[0, 0.94], [0.135, 0.96], [0.16, 1.03], [0.115, 1.18], [0.145, 1.34], [0.188, 1.48], [0.17, 1.57], [0.085, 1.64], [0.05, 1.68], [0, 1.69]]), suit); torso.scale.z = 0.7;
  const plate = add(b, lathe([[0.115, 1.24], [0.158, 1.32], [0.2, 1.46], [0.186, 1.565], [0.1, 1.63]]), pearl); plate.scale.z = 0.76;
  for (const s of [-1, 1]) { tube(b, [V(s * 0.014, 1.27, 0.11), V(s * 0.07, 1.36, 0.128), V(s * 0.13, 1.45, 0.122), V(s * 0.16, 1.55, 0.07)], 0.012, coral); tube(b, [V(s * 0.1, 1.26, 0.05), V(s * 0.115, 1.17, 0.045), V(s * 0.14, 1.06, 0.06)], 0.011, coral); }
  add(b, ring(0.04, 0.013), metal, 0, 1.43, 0.153, -0.15); const core = add(b, ball(0.03), light, 0, 1.43, 0.15);
  // Spool belt.
  add(b, ring(0.158, 0.024), dark, 0, 1.03, 0, Math.PI / 2).scale.set(1, 0.76, 1);
  const spools = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU, s = group(b, Math.sin(a) * 0.19, 1.02, Math.cos(a) * 0.15); s.rotation.y = a;
    add(s, cyl(0.036, 0.036, 0.046), i % 2 ? light : coral, 0, 0, 0, Math.PI / 2);
    for (const e of [-1, 1]) add(s, cyl(0.048, 0.048, 0.01), pearl, 0, 0, e * 0.027, Math.PI / 2);
    spools.push(s);
  }
  for (const s of [-1, 1]) { const hip = add(b, new THREE.SphereGeometry(0.1, 28, 14, 0, TAU, 0, Math.PI * 0.45), pearl, s * 0.115, 0.95, 0.01); hip.scale.set(0.8, 1.5, 0.95); hip.rotation.z = s * -0.75; }

  // Legs: one trailing long, one tucked.
  const legs = [
    { s: -1, hip: V(-0.085, 0.98, 0), knee: V(-0.13, 0.57, 0.02), ankle: V(-0.17, 0.2, -0.14) },
    { s: 1, hip: V(0.085, 0.98, 0), knee: V(0.16, 0.63, 0.22), ankle: V(0.15, 0.31, 0.0) }
  ];
  const ankles = [];
  for (const { s, hip, knee, ankle } of legs) {
    limb(b, hip, knee, [0.092, 0.092, 0.06], suit); limb(b, knee, ankle, [0.066, 0.078, 0.05], pearl);
    const k = add(b, ball(0.066), coral, knee.x, knee.y, knee.z + 0.024); k.scale.set(0.9, 1.1, 0.7);
    const band = add(b, ring(0.076, 0.009), dark, ...knee.clone().lerp(ankle, 0.42).toArray()); band.quaternion.setFromUnitVectors(V(0, 0, 1), ankle.clone().sub(knee).normalize());
    const foot = group(b, ankle.x, ankle.y, ankle.z); foot.rotation.set(0.85, s * 0.1, 0);
    const shoe = add(foot, ball(0.07), dark, 0, -0.03, 0.06); shoe.scale.set(0.8, 0.68, 1.65); add(foot, ball(0.05), coral, 0, -0.025, 0.145).scale.set(0.9, 0.7, 0.8);
    add(foot, cyl(0.034, 0.034, 0.09), light, 0, -0.06, 0.05, 0, 0, Math.PI / 2);
    for (const e of [-1, 1]) add(foot, cyl(0.045, 0.045, 0.012), metal, e * 0.05, -0.06, 0.05, 0, 0, Math.PI / 2);
    ankles.push(ankle);
  }

  // Arms out as wing spars, with oversized spinneret gauntlets.
  const wrists = [];
  for (const s of [-1, 1]) {
    const sh = V(s * 0.19, 1.54, 0), el = V(s * 0.45, 1.6, 0.03), wr = V(s * 0.7, 1.74, 0.09);
    const cap = add(b, new THREE.SphereGeometry(0.105, 32, 18, 0, TAU, 0, Math.PI * 0.55), pearl, sh.x + s * 0.02, sh.y + 0.01, 0); cap.rotation.z = s * -0.75; add(b, ball(0.022), coral, sh.x + s * 0.09, sh.y + 0.085, 0.02);
    limb(b, sh, el, [0.062, 0.06, 0.046], suit); limb(b, el, wr, [0.05, 0.054, 0.036], suit);
    add(b, ball(0.05), coral, el.x, el.y, el.z);
    const cuff = group(b, wr.x, wr.y, wr.z); cuff.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    add(cuff, lathe([[0.046, -0.19], [0.07, -0.16], [0.08, -0.06], [0.066, 0.005], [0.05, 0.01]]), pearl);
    for (let i = 0; i < 3; i++) add(cuff, ring(0.077 + (i === 1 ? 0.004 : 0), 0.0085), i === 1 ? coral : light, 0, -0.13 + i * 0.04, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; add(cuff, cyl(0.006, 0.014, 0.08, 10), metal, Math.cos(a) * 0.062, 0.03, Math.sin(a) * 0.062); add(cuff, ball(0.01), light, Math.cos(a) * 0.062, 0.07, Math.sin(a) * 0.062); }
    const h = hand(cuff, dark, s, { curl: 0.12, spread: 0.2, scale: 1.4 }); h.rotation.set(Math.PI, s * 0.6, 0);
    wrists.push(wr);
  }

  // Woven glide surface: spanwise ribs from arm to leg, then cross threads.
  const membrane = new THREE.MeshPhysicalMaterial({ color: 0xcfe9ff, transparent: true, opacity: 0.34, roughness: 0.15, iridescence: 1, iridescenceIOR: 1.6, side: THREE.DoubleSide, depthWrite: false, emissive: 0xa884ff, emissiveIntensity: 0.3 });
  [-1, 1].forEach((s, side) => {
    const N = 14, M = 12;
    const lead = new THREE.CatmullRomCurve3([V(s * 0.17, 1.5, -0.02), V(s * 0.45, 1.57, 0.0), V(s * 0.72, 1.72, 0.07)]);
    const trail = new THREE.CatmullRomCurve3([V(s * 0.13, 1.0, -0.05), V(s * 0.2, 0.6, -0.1), ankles[side].clone().add(V(s * 0.03, 0, -0.03))]);
    const at = (u, v) => {
      const p = lead.getPoint(u).lerp(trail.getPoint(u), v), w = Math.sin(v * Math.PI);
      p.x -= s * w * u * 0.13; p.y += w * u * 0.05; p.z -= w * (0.1 + 0.16 * u);
      return p;
    };
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      strand(b, Array.from({ length: 7 }, (_, k) => at(i / N, k / 6)), i % 7 ? faint : thread);
      for (let j = 0; j <= M; j++) {
        const p = at(i / N, j / M); pos.push(p.x, p.y, p.z);
        if (i < N && j < M) { const q = i * (M + 1) + j; idx.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1); }
      }
    }
    for (let j = 1; j < M; j++) strand(b, Array.from({ length: 7 }, (_, k) => at(k / 6, j / M)), faint);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    b.add(new THREE.Mesh(g, membrane));
    tube(b, Array.from({ length: 9 }, (_, k) => at(1, k / 8)), 0.007, coral);
    for (const u of [0.35, 0.7, 1]) { const m = halo(0xffffff, 0.1, 0.9); m.position.copy(at(u, 0.5)); b.add(m); }
  });

  // Back reel that feeds the wings.
  const reel = group(b, 0, 1.4, -0.21);
  add(reel, cyl(0.1, 0.1, 0.1), light, 0, 0, 0, Math.PI / 2); for (const e of [-1, 1]) add(reel, cyl(0.17, 0.17, 0.016, 48), pearl, 0, 0, e * 0.055, Math.PI / 2); add(reel, ring(0.17, 0.012), coral, 0, 0, -0.06);
  for (let i = 0; i < 6; i++) add(reel, cyl(0.02, 0.02, 0.02, 16), dark, Math.cos(i / 6 * TAU) * 0.115, Math.sin(i / 6 * TAU) * 0.115, -0.063, Math.PI / 2);

  // Head: goggles, pearl flight cap, plume of filament hair.
  limb(b, V(0, 1.6, 0), V(0, 1.76, 0.01), [0.066, 0.052, 0.052], skin); add(b, ring(0.074, 0.024), silk, 0, 1.665, 0.005, Math.PI / 2 - 0.15);
  const head = group(b, 0, 1.865, 0.03);
  const f = face(head, 0.15, { skin, lip: std(0xc4506a, 0.4), brow: null, eyes: false, smile: 0.07, head: { nose: 0.8 } });
  add(f, new THREE.SphereGeometry(1.0, 48, 32, Math.PI / 2 + 0.92, TAU - 1.84, 0, Math.PI * 0.74), pearl, 0, 0.1, -0.06).scale.set(0.93, 1.13, 1.05);
  add(f, new THREE.SphereGeometry(1.03, 48, 20, 0, TAU, 0, Math.PI * 0.33), pearl, 0, 0.1, -0.06).scale.set(0.93, 1.13, 1.05);
  add(f, new THREE.TorusGeometry(1.0, 0.055, 10, 60, Math.PI * 0.74), coral, 0, 0.12, -0.08, 0, Math.PI / 2, 0).scale.set(1.09, 1.2, 1);
  const goggle = add(f, new THREE.SphereGeometry(0.99, 48, 20, Math.PI / 2 - 0.92, 1.84, 1.17, 0.52), gem(0x5fe6ff, 0.65), 0, 0.02, 0.09); goggle.scale.set(0.87, 1, 1.02);
  for (const th of [1.17, 1.69]) tube(f, Array.from({ length: 15 }, (_, i) => { const a = -0.95 + 1.9 * i / 14; return V(Math.sin(a) * Math.sin(th) * 0.86, Math.cos(th) + 0.02, Math.cos(a) * Math.sin(th) * 1.02 + 0.095); }), 0.05, metal, 40);
  for (const s of [-1, 1]) { add(f, cyl(0.25, 0.25, 0.2), coral, s * 0.9, 0.05, -0.05, 0, 0, Math.PI / 2); add(f, cyl(0.14, 0.14, 0.24), light, s * 0.91, 0.05, -0.05, 0, 0, Math.PI / 2); }
  add(head, ring(0.04, 0.014), coral, 0, 0.1, -0.15, 0.5);
  const flows = [];
  for (let i = 0; i < 7; i++) { const o = (i - 3) / 3; flows.push(ribbon(head, 0.017, hair, (u, t) => V(o * (0.02 + u * 0.12) + Math.sin(u * 4 - t * 2.2 + i) * 0.03 * u, 0.1 + Math.sin(u * 2.6) * 0.13 + u * 0.05 + Math.sin(u * 5 - t * 2.6 + i * 0.6) * 0.025 * u - Math.abs(o) * u * 0.05, -0.15 - u * (0.42 - Math.abs(o) * 0.08)))); }
  hair.side = THREE.DoubleSide;
  for (const s of [-1, 1]) flows.push(ribbon(b, 0.05, silk, (u, t) => V(s * (0.05 + u * 0.3) + Math.sin(u * 5 - t * 2.4 + s) * 0.05 * u, 1.67 + u * 0.1 + Math.sin(u * 6 - t * 3 + s) * 0.06 * u, -0.07 - u * 0.62), 34));

  // Lift lines run from the wrists up out of frame; ground lines anchor below.
  const lines = [];
  const anchors = [V(-1.7, 3.3, -0.5), V(-0.75, 3.5, 0.3), V(1.7, 3.3, -0.5), V(0.75, 3.5, 0.3), V(-0.62, 0.0, 0.42), V(0.66, 0.0, 0.36), V(-0.3, 0.0, -0.55), V(0.42, 0.0, -0.5)];
  anchors.forEach((a, i) => {
    const from = i < 2 ? wrists[0] : i < 4 ? wrists[1] : i % 2 ? ankles[1] : ankles[0];
    const g = new THREE.BufferGeometry().setFromPoints([from, a]);
    root.add(new THREE.Line(g, thread)); lines.push({ g, from, a, start: V(0, 0, 0) });
    if (a.y === 0) { add(root, cyl(0.022, 0.04, 0.035, 12), coral, a.x, 0.017, a.z); const m = halo(0xffffff, 0.14); m.position.set(a.x, 0.045, a.z); root.add(m); }
  });
  const bots = Array.from({ length: 8 }, (_, i) => { const m = halo(0xffffff, 0.085, 1); root.add(m); return { m, line: lines[i], o: i * 0.37 }; });

  return t => {
    const bank = Math.sin(t * 0.55);
    flyer.rotation.set(0.2 + Math.sin(t * 0.8) * 0.035, 0, bank * 0.13);
    flyer.position.set(bank * -0.05, 1.27 + Math.sin(t * 1.1) * 0.035, 0);
    flyer.updateMatrix();
    head.rotation.set(-0.16, bank * 0.16, -bank * 0.08);
    lines.forEach(l => { l.start.copy(l.from); l.start.y -= 1.2; l.start.applyMatrix4(flyer.matrix); l.g.attributes.position.setXYZ(0, l.start.x, l.start.y, l.start.z); l.g.attributes.position.needsUpdate = true; });
    bots.forEach(({ m, line, o }) => m.position.lerpVectors(line.start, line.a, (t * 0.12 + o) % 1));
    spools.forEach((s, i) => { s.rotation.z = t * (i % 2 ? 2 : -2); }); reel.rotation.z = -t * 1.4;
    flows.forEach(f => f(t)); core.scale.setScalar(1 + Math.sin(t * 2.2) * 0.1);
  };
}

// ---------- 3. The Larper ----------
function tarotTexture(n) {
  return canvasTexture(128, 208, (g, w, h) => {
    g.fillStyle = '#f3e3bf'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a3414'; g.lineWidth = 5; g.strokeRect(9, 9, w - 18, h - 18);
    g.translate(w / 2, h / 2 - 8); g.fillStyle = g.strokeStyle = '#8a3414'; g.lineWidth = 4;
    if (n === 0) { g.beginPath(); g.arc(0, 0, 24, 0, TAU); g.fill(); for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.fillRect(-2, -50, 4, 18); } }
    if (n === 1) { g.beginPath(); g.arc(0, 0, 36, 0.6, TAU - 0.6); g.arc(16, 0, 26, TAU - 0.9, 0.9, true); g.fill(); }
    if (n === 2) { g.beginPath(); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 / 5) * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 38, Math.sin(a) * 38); } g.closePath(); g.stroke(); g.beginPath(); g.arc(0, 0, 44, 0, TAU); g.stroke(); }
    if (n === 3) { g.beginPath(); g.ellipse(0, 0, 40, 22, 0, 0, TAU); g.stroke(); g.beginPath(); g.arc(0, 0, 12, 0, TAU); g.fill(); }
    if (n === 4) { g.fillRect(-20, -30, 40, 70); g.beginPath(); g.moveTo(-28, -30); g.lineTo(0, -58); g.lineTo(28, -30); g.fill(); g.fillStyle = '#f3e3bf'; g.fillRect(-6, -14, 12, 18); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#8a3414'; g.font = 'bold 20px serif'; g.textAlign = 'center'; g.fillText(['XIX', 'XVIII', 'I', 'II', 'XVI'][n], w / 2, h - 20);
  });
}

function buildLarper(root) {
  const coat = cloth(0xb3261f), lining = cloth(0xf2a63a), trouser = std(0x3d3560, 0.85), leather = std(0x7a4424, 0.55);
  const skin = skinned(0xd99a72), brass = std(0xf0bd55, 0.25, 0.85), shirt = std(0xfaf0d8, 0.85), light = glow(0xff7a1f, 2.2), hair = std(0x4a2316, 0.6);

  boot(root, -0.14, 0.02, -0.3, leather, hair, 1.05); boot(root, 0.13, 0.08, 0.25, leather, hair, 1.05);
  for (const s of [-1, 1]) {
    const z = s > 0 ? 0.08 : 0.02;
    limb(root, V(s * 0.1, 1.0, 0), V(s * 0.125, 0.58, z + 0.02), [0.095, 0.092, 0.064], trouser);
    limb(root, V(s * 0.125, 0.58, z + 0.02), V(s * 0.135, 0.3, z), [0.064, 0.066, 0.052], trouser);
  }
  const body = group(root);
  const torso = add(body, lathe([[0, 0.94], [0.15, 0.96], [0.165, 1.04], [0.145, 1.16], [0.165, 1.33], [0.2, 1.48], [0.185, 1.58], [0.1, 1.65], [0.06, 1.69], [0, 1.7]]), shirt);
  torso.scale.z = 0.68;
  const seat = add(body, lathe([[0, 0.93], [0.153, 0.95], [0.171, 1.04], [0.16, 1.1], [0.14, 1.12]]), trouser); seat.scale.z = 0.72;
  const vest = add(body, new THREE.LatheGeometry(new THREE.SplineCurve([[0.158, 1.0], [0.15, 1.15], [0.172, 1.33], [0.206, 1.48], [0.19, 1.585]].map(p => new THREE.Vector2(...p))).getPoints(30), 60, 0.34, TAU - 0.68), leather);
  vest.scale.z = 0.7;
  vest.material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7, map: canvasTexture(64, 64, g => {
    g.fillStyle = '#2f6f73'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#f0bd55'; for (const [x, y] of [[16, 16], [48, 48]]) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, r = i % 2 ? 3 : 9; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); }
  }, 1) });
  vest.material.map.wrapS = vest.material.map.wrapT = THREE.RepeatWrapping; vest.material.map.repeat.set(9, 5);
  // Coat: open front, tails that flare to mid-calf.
  const tails = add(body, drape([[0.176, 1.16], [0.212, 1.0], [0.265, 0.75], [0.345, 0.44]], { folds: 8, depth: 0.045, open: 1.24, seed: 1 }), coat); tails.scale.z = 0.8; hem(body, tails.geometry, 0.011, brass, 0.8);
  // Ruffled jabot, shoulder tabs and a sash.
  for (let i = 0; i < 5; i++) add(body, new THREE.TorusKnotGeometry(0.03 + i * 0.004, 0.013, 40, 8, 1, 4), shirt, Math.sin(i * 2) * 0.008, 1.61 - i * 0.034, 0.118 + Math.min(i, 2) * 0.014, 0.2).scale.set(1.25, 0.6, 0.6);
  const sash = add(body, ring(0.192, 0.036), std(0x6a3fa8, 0.8), 0, 1.1, 0, Math.PI / 2 + 0.08); sash.scale.set(1, 0.76, 1);
  for (const s of [-1, 1]) { const tab = add(body, box(0.13, 0.022, 0.12, 0.01), brass, s * 0.215, 1.622, 0, 0, 0, s * -0.42); for (let i = 0; i < 6; i++) add(tab, new THREE.CapsuleGeometry(0.008, 0.04, 4, 8), brass, s * 0.066, -0.028, (i - 2.5) * 0.02); }
  const inner = add(body, drape([[0.17, 1.15], [0.205, 1.0], [0.257, 0.75], [0.336, 0.45]], { folds: 8, depth: 0.045, open: 1.27, seed: 1 }), lining); inner.scale.z = 0.8;
  const upper = add(body, new THREE.LatheGeometry(new THREE.SplineCurve([[0.17, 1.11], [0.172, 1.2], [0.192, 1.35], [0.226, 1.49], [0.21, 1.59], [0.12, 1.665]].map(p => new THREE.Vector2(...p))).getPoints(36), 72, 0.62, TAU - 1.24), coat); upper.scale.z = 0.78;
  for (const s of [-1, 1]) tube(body, [V(s * 0.108, 1.12, 0.105), V(s * 0.12, 1.35, 0.132), V(s * 0.122, 1.55, 0.134), V(s * 0.085, 1.66, 0.075)], 0.012, brass);
  const collar = add(body, new THREE.CylinderGeometry(0.135, 0.09, 0.13, 48, 1, true, 0.7, TAU - 1.4), coat, 0, 1.7, -0.01); collar.scale.z = 0.9;
  // Belt, buckle, pouches, d20.
  add(body, ring(0.21, 0.018), leather, 0, 1.05, 0, Math.PI / 2).scale.set(1, 0.78, 1);
  add(body, box(0.075, 0.06, 0.02, 0.01), brass, 0, 1.06, 0.166);
  for (const s of [-1, 1]) add(body, box(0.075, 0.085, 0.05, 0.02), leather, s * 0.16, 1.02, 0.12, 0, s * 0.7);
  const d20 = add(body, new THREE.IcosahedronGeometry(0.045, 0), std(0xff7a1f, 0.25, 0.1, { flatShading: true, emissive: 0xff5a00, emissiveIntensity: 0.5 }), 0.06, 0.98, 0.185);

  // Right arm raises the voice horn; left hand deals the cards.
  const arm = (sh, el, wr, s) => {
    add(body, ball(0.076), coat, sh.x, sh.y, sh.z);
    limb(body, sh, el, [0.068, 0.066, 0.056], coat); limb(body, el, wr, [0.057, 0.06, 0.062], coat);
    const cuff = add(body, cyl(0.068, 0.062, 0.05), lining, wr.x, wr.y, wr.z); cuff.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
  };
  const eR = V(0.44, 1.38, 0.08), wR = V(0.47, 1.6, 0.27);
  arm(V(0.215, 1.545, 0), eR, wR, 1);
  const hR = hand(body, skin, 1, { curl: 1.0, scale: 1.4 }); hR.position.copy(wR); hR.rotation.set(2.7, 0.3, 0.35);
  const eL = V(-0.37, 1.3, 0.05), wL = V(-0.46, 1.25, 0.31);
  arm(V(-0.215, 1.545, 0), eL, wL, -1);
  const hL = hand(body, skin, -1, { curl: 0.2, spread: 0.18, scale: 1.4 }); hL.position.copy(wL); hL.rotation.set(-1.75, 0, 0);

  const horn = group(body, 0.47, 1.73, 0.32);
  horn.rotation.set(Math.PI / 2 - 0.35, 0, -0.75);
  add(horn, lathe([[0.03, -0.14], [0.036, -0.1], [0.03, -0.02], [0.034, 0.08], [0.058, 0.17], [0.13, 0.25], [0.138, 0.25], [0.066, 0.165], [0.026, 0.08]], 48), new THREE.MeshStandardMaterial({ color: 0xe0a94a, roughness: 0.25, metalness: 0.9, side: THREE.DoubleSide }));
  add(horn, cyl(0.045, 0.045, 0.11), leather, 0, -0.04, 0);
  for (let i = 0; i < 3; i++) add(horn, ring(0.047, 0.006), light, 0, -0.075 + i * 0.035, 0, Math.PI / 2);
  add(horn, ball(0.034), light, 0, 0.09, 0);
  const waves = Array.from({ length: 5 }, () => {
    const m = new THREE.Mesh(ring(0.14, 0.005, 64), new THREE.MeshBasicMaterial({ color: 0xffb36b, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = Math.PI / 2; horn.add(m); return m;
  });

  // Head: half mask, feathered hat.
  limb(body, V(0, 1.62, 0), V(0, 1.78, 0.015), [0.06, 0.05, 0.05], skin);
  const head = group(body, 0, 1.87, 0.02); head.rotation.set(-0.04, 0.22, 0.06);
  const f = face(head, 0.15, { skin, iris: '#3f8f6a', lip: std(0xa8483c, 0.45), brow: hair, lids: 0.36, tilt: 0.16, smile: 0.08, ears: false });
  // Half mask, worn over one side of the face.
  const mask = add(f, new THREE.SphereGeometry(1.0, 40, 30, Math.PI / 2 - 1.15, 1.1, 0.95, 0.88), new THREE.MeshPhysicalMaterial({ color: 0xfff1cf, roughness: 0.25, clearcoat: 1, side: THREE.DoubleSide }), 0, 0.02, 0.06); mask.scale.set(0.84, 1.08, 0.98);
  tube(f, Array.from({ length: 13 }, (_, i) => { const th = 0.95 + 0.88 * i / 12; return V(-Math.sin(0.05) * Math.sin(th) * 0.84, Math.cos(th) * 1.08 + 0.02, Math.sin(th) * 0.98 + 0.06); }), 0.022, brass, 30);
  tube(f, Array.from({ length: 13 }, (_, i) => { const a = 0.05 + 1.1 * i / 12, th = 1.83; return V(-Math.sin(a) * Math.sin(th) * 0.84, Math.cos(th) * 1.08 + 0.02, Math.cos(a) * Math.sin(th) * 0.98 + 0.06); }), 0.022, brass, 30);
  const peep = add(f, ball(0.1), hair, -0.33, 0.06, 0.9); peep.scale.set(1.3, 0.75, 0.25); peep.rotation.y = -0.32;
  const lens = add(f, ball(0.15), light, 0.31, 0.04, 0.8); lens.scale.set(1, 1, 0.5); add(f, ring(0.16, 0.035), brass, 0.31, 0.04, 0.84, 0, 0.3, 0);
  const goatee = add(f, lathe([[0, -0.42], [0.07, -0.24], [0.15, 0.02], [0.13, 0.16], [0, 0.2]]), hair, 0, -0.98, 0.64, -0.3); goatee.scale.z = 0.6;
  for (const s of [-1, 1]) tube(f, [V(0, -0.33, 0.94), V(s * 0.17, -0.38, 0.88), V(s * 0.36, -0.3, 0.76), V(s * 0.44, -0.14, 0.74)], 0.045, hair, 24);
  const mane = add(head, new THREE.SphereGeometry(0.13, 32, 24, 0, TAU, 0, Math.PI * 0.72), hair, 0, -0.005, -0.028); mane.scale.set(0.92, 1.1, 0.94);
  const hat = group(head, 0, 0.088, -0.01); hat.rotation.set(-0.2, 0, -0.13); hat.scale.setScalar(1.14);
  mane.scale.multiplyScalar(1.1);
  const brimGeometry = new THREE.LatheGeometry([[0.1, 0.0], [0.17, 0.0], [0.25, 0.012], [0.256, 0.018], [0.25, 0.024], [0.17, 0.014], [0.1, 0.016]].map(p => new THREE.Vector2(...p)), 72);
  { const p = brimGeometry.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), r = Math.hypot(x, p.getZ(i)); p.setY(i, p.getY(i) + Math.max(0, r - 0.12) * (x / r) ** 2 * 0.75); } brimGeometry.computeVertexNormals(); }
  add(hat, brimGeometry, cloth(0x6a3fa8));
  add(hat, lathe([[0.122, 0.0], [0.12, 0.05], [0.108, 0.11], [0.07, 0.135], [0, 0.125]]), cloth(0x6a3fa8));
  add(hat, cyl(0.1235, 0.125, 0.028), brass, 0, 0.022, 0);
  tube(hat, [V(-0.115, 0.03, 0.02), V(-0.17, 0.16, -0.03), V(-0.2, 0.25, -0.14), V(-0.17, 0.27, -0.27)], 0.004, light);
  for (let i = 0; i < 22; i++) {
    const k = i / 21, p = new THREE.CatmullRomCurve3([V(-0.115, 0.03, 0.02), V(-0.17, 0.16, -0.03), V(-0.2, 0.25, -0.14), V(-0.17, 0.27, -0.27)]).getPoint(0.12 + k * 0.88);
    for (const s of [-1, 1]) { const f = add(hat, ball(0.045, 10, 8), std(i % 2 ? 0xffe08a : 0xffb03a, 0.8), p.x + s * 0.017, p.y - 0.006, p.z, 0.6, s * 0.5, s * 0.6); f.scale.set(0.95 * Math.sin(0.35 + k * 2.4), 0.16, 0.42); }
  }

  // Tarot fan floats over the left hand; dice on the floor.
  const cards = Array.from({ length: 5 }, (_, i) => {
    const c = group(root);
    const front = new THREE.MeshStandardMaterial({ map: tarotTexture(i), roughness: 0.6, emissive: 0x5a2a0a, emissiveIntensity: 0.35 }), back = std(0x7a2f14, 0.6), edge = std(0xf3e3bf, 0.8);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.203, 0.004), [edge, edge, edge, edge, front, back]);
    m.castShadow = true; c.add(m); return c;
  });
  for (const [x, z, g, c] of [[0.42, 0.42, new THREE.BoxGeometry(0.075, 0.075, 0.075), 0xf3e3bf], [-0.4, 0.38, new THREE.OctahedronGeometry(0.058), 0xff7a1f], [0.22, 0.52, new THREE.IcosahedronGeometry(0.055), 0xb8481a], [-0.18, 0.5, new THREE.TetrahedronGeometry(0.06), 0xe0a94a]])
    add(root, g, std(c, 0.35, 0.1, { flatShading: true }), x, 0.045, z, 0, x * 5, 0);

  return t => {
    body.position.y = Math.sin(t * 1.5) * 0.007;
    head.rotation.y = 0.22 + Math.sin(t * 0.6) * 0.1; f.userData.blink(t);
    waves.forEach((w, i) => { const k = (t * 0.35 + i / 5) % 1; w.position.y = 0.26 + k * 0.6; w.scale.setScalar(0.9 + k * 1.7); w.material.opacity = 0.75 * (1 - k) * Math.min(1, k * 6); });
    cards.forEach((c, i) => { const a = (i - 2) * 0.34; c.position.set(-0.5 + Math.sin(a) * 0.36, 1.3 + Math.cos(a) * 0.3 + Math.sin(t * 1.4 + i) * 0.018, 0.4 - Math.abs(i - 2) * 0.012); c.rotation.set(-0.12, 0.12 + Math.sin(t * 0.9 + i) * 0.12, -a); });
    d20.rotation.set(t * 0.5, t * 0.7, 0);
  };
}

// ---------- 4. The Architect ----------
function buildArchitect(root) {
  const robe = cloth(0xf4f1e4), under = cloth(0x1c8a96), deep = cloth(0x114f66), skin = skinned(0x8a5a44), gilt = std(0xf0bd55, 0.24, 0.9);
  const silver = std(0xcfe3e6, 0.22, 0.95), light = glow(0x3fe0ff, 2);

  const body = group(root);
  const outer = drape([[0.16, 1.13], [0.205, 0.95], [0.29, 0.6], [0.39, 0.22], [0.45, 0.035]], { folds: 11, depth: 0.04, open: 1.0, seed: 0.4 }); add(body, outer, robe).scale.z = 0.86; hem(body, outer, 0.013, gilt, 0.86);
  const inner = drape([[0.15, 1.1], [0.185, 0.95], [0.245, 0.6], [0.325, 0.22], [0.375, 0.015]], { folds: 12, depth: 0.028, seed: 2 }); add(body, inner, under).scale.z = 0.85; hem(body, inner, 0.01, silver, 0.85);
  const chest = add(body, lathe([[0.15, 1.08], [0.15, 1.18], [0.175, 1.34], [0.215, 1.49], [0.205, 1.585], [0.12, 1.665], [0.07, 1.7]]), robe); chest.scale.z = 0.74;
  const mantle = add(body, drape([[0.09, 1.69], [0.2, 1.63], [0.285, 1.5], [0.31, 1.36]], { folds: 9, depth: 0.022, seed: 1.2 }), deep); mantle.scale.z = 0.8; hem(body, mantle.geometry, 0.012, gilt, 0.8);
  add(body, ring(0.165, 0.026), gilt, 0, 1.11, 0, Math.PI / 2).scale.set(1, 0.76, 1);
  // Stole with one glyph for each archetype.
  const stole = canvasTexture(64, 512, (g, w, h) => {
    g.fillStyle = '#e4e8dc'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b7f94'; g.fillRect(0, 0, 5, h); g.fillRect(w - 5, 0, 5, h);
    g.strokeStyle = '#1b7f94'; g.lineWidth = 4;
    for (let i = 0; i < 6; i++) { const y = 44 + i * 82; g.beginPath(); if (i % 4 === 0) g.arc(32, y, 14, 0, TAU); else if (i % 4 === 1) { g.moveTo(32, y - 16); g.lineTo(47, y + 13); g.lineTo(17, y + 13); g.closePath(); } else if (i % 4 === 2) g.rect(19, y - 13, 26, 26); else { g.moveTo(32, y - 18); g.lineTo(46, y); g.lineTo(32, y + 18); g.lineTo(18, y); g.closePath(); } g.stroke(); g.beginPath(); g.arc(32, y, 3, 0, TAU); g.stroke(); }
  });
  for (const s of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([V(s * 0.085, 1.665, 0.09), V(s * 0.1, 1.55, 0.2), V(s * 0.1, 1.38, 0.248), V(s * 0.09, 1.12, 0.19), V(s * 0.1, 0.85, 0.235), V(s * 0.115, 0.5, 0.315)]);
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= 40; i++) { const p = path.getPoint(i / 40); for (const e of [-1, 1]) { pos.push(p.x + e * 0.037, p.y, p.z - (e * s > 0 ? 0.012 : 0)); uv.push((e + 1) / 2, 1 - i / 40); } if (i < 40) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    add(body, g, new THREE.MeshStandardMaterial({ map: stole, roughness: 0.85, side: THREE.DoubleSide }));
  }
  // Wide sleeves; hands open around a query light.
  for (const s of [-1, 1]) {
    const sh = V(s * 0.21, 1.53, 0), el = V(s * 0.31, 1.27, 0.1), wr = V(s * 0.13, 1.25, 0.35);
    limb(body, sh, el, [0.075, 0.08, 0.075], robe);
    const sleeve = add(body, new THREE.LatheGeometry(new THREE.SplineCurve([[0.07, 0], [0.075, 0.1], [0.1, 0.2], [0.135, 0.27]].map(p => new THREE.Vector2(...p))).getPoints(20), 40), robe, el.x, el.y, el.z);
    sleeve.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    const trim = add(sleeve, ring(0.135, 0.012), gilt, 0, 0.27, 0, Math.PI / 2); trim.castShadow = false;
    limb(body, el.clone().lerp(wr, 0.4), wr, [0.04, 0.042, 0.032], skin);
    const h = hand(body, skin, s, { curl: 0.25, spread: 0.12, scale: 1.4 }); h.position.copy(wr); h.rotation.set(-2.3, 0, s * -0.35);
  }
  const query = group(body, 0, 1.38, 0.42);
  const prism = add(query, new THREE.OctahedronGeometry(0.05), new THREE.MeshPhysicalMaterial({ color: 0xbff6ff, emissive: 0x26c9ec, emissiveIntensity: 0.9, roughness: 0.05, clearcoat: 1, flatShading: true }));
  prism.scale.y = 1.45;
  const queryHalo = halo(0x3fe0ff, 0.55); query.add(queryHalo);
  const lamp = new THREE.PointLight(0x3fe0ff, 0.25, 1.4); query.add(lamp);

  // Hood and face.
  limb(body, V(0, 1.6, 0), V(0, 1.77, 0.02), [0.06, 0.05, 0.05], skin);
  const head = group(body, 0, 1.86, 0.025); head.rotation.x = 0.1;
  const f = face(head, 0.146, { skin, eyes: false, lip: std(0x8f4038, 0.45), brow: std(0x2a1a18, 0.7), smile: 0.04 });
  // Eyes closed in prayer, painted with gold.
  for (const s of [-1, 1]) {
    const lid = add(f, ball(0.165), skin, s * 0.31, 0.02, 0.61); lid.scale.set(1.25, 0.9, 1);
    tube(f, [V(s * 0.13, 0.0, 0.76), V(s * 0.22, -0.06, 0.785), V(s * 0.33, -0.08, 0.785), V(s * 0.45, -0.04, 0.73), V(s * 0.54, 0.03, 0.64)], 0.022, deep, 24);
    tube(f, [V(s * 0.34, -0.2, 0.82), V(s * 0.35, -0.42, 0.74)], 0.02, gilt, 12);
  }
  const third = add(head, new THREE.OctahedronGeometry(0.016), light, 0, 0.08, 0.132); third.scale.y = 1.5;
  const thirdHalo = halo(0x3fe0ff, 0.2, 0.8); thirdHalo.position.set(0, 0.08, 0.155); head.add(thirdHalo);
  const hood = add(head, new THREE.SphereGeometry(0.178, 56, 40, Math.PI / 2 + 0.62, TAU - 1.24, 0, Math.PI * 0.86), deep, 0, 0.0, -0.022); hood.scale.set(0.98, 1.2, 1.02);
  const rim = []; for (let i = 0; i <= 24; i++) { const th = 0.0 + (i / 24) * Math.PI * 0.86; rim.push(V(Math.sin(0.62) * Math.sin(th) * 0.178 * 0.98, Math.cos(th) * 0.178 * 1.2, Math.cos(0.62) * Math.sin(th) * 0.178 * 1.02 - 0.022)); }
  tube(head, rim, 0.011, gilt, 60); tube(head, rim.map(p => V(-p.x, p.y, p.z)), 0.011, gilt, 60);

  // Orrery halo and the four archetypes.
  const orrery = group(body, 0, 1.93, -0.2);
  const rings = [0.34, 0.41, 0.48].map((r, i) => {
    const g = group(orrery);
    add(g, ring(r, 0.01, 96), i === 1 ? light : gilt);
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; add(g, box(0.005, k % 3 ? 0.02 : 0.045, 0.005, 0.002), silver, Math.cos(a) * r, Math.sin(a) * r, 0, 0, 0, a + Math.PI / 2); }
    add(g, ball(0.017), i === 1 ? silver : light, r, 0, 0);
    return g;
  });
  const archetypes = [[new THREE.DodecahedronGeometry(0.07), 0x3fe0ff], [new THREE.ConeGeometry(0.066, 0.13, 4), 0xff8a35], [new THREE.OctahedronGeometry(0.078), 0x5fe08a], [new THREE.TetrahedronGeometry(0.085), 0xff5a5a]].map(([g, c]) => {
    const a = group(root); a.userData.solid = add(a, g, std(c, 0.2, 0.2, { flatShading: true, emissive: c, emissiveIntensity: 0.35 })); a.add(halo(c, 0.32, 0.35)); return a;
  });
  add(root, ring(0.62, 0.006, 96), light, 0, 0.012, 0, Math.PI / 2); add(root, ring(0.56, 0.003, 96), silver, 0, 0.01, 0, Math.PI / 2);

  return t => {
    body.position.y = Math.sin(t * 0.9) * 0.006;
    rings.forEach((r, i) => { r.rotation.set(Math.sin(t * 0.25 + i) * 0.22 * i, Math.cos(t * 0.2 + i * 2) * 0.2 * i, t * (i % 2 ? -0.16 : 0.1)); });
    archetypes.forEach((a, i) => { const k = t * 0.22 + (i / 4) * TAU; a.position.set(Math.cos(k) * 0.68, 1.12 + Math.sin(t * 0.8 + i * 1.7) * 0.08, Math.sin(k) * 0.68); a.userData.solid.rotation.set(t * 0.4 + i, t * 0.5, 0); });
    prism.rotation.y = t * 0.9; query.position.y = 1.39 + Math.sin(t * 1.3) * 0.014;
    queryHalo.material.opacity = 0.5 + Math.sin(t * 2) * 0.12; thirdHalo.material.opacity = 0.6 + Math.sin(t * 2) * 0.3;
  };
}

// ---------- 5. The Luddite ----------
function buildLuddite(root) {
  const weave = canvasTexture(32, 32, (g) => {
    g.fillStyle = '#3d4654'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#5b6676';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 4 < 2) g.fillRect(x * 8, y * 8, 8, 7);
  }, 7);
  const carbon = new THREE.MeshPhysicalMaterial({ map: weave, roughness: 0.45, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.25 });
  const plate = std(0xb3a893, 0.4, 0.5), rust = std(0xd9531e, 0.5, 0.2), dark = std(0x2b2d36, 0.55, 0.4), chrome = std(0xc9c7c2, 0.18, 1);
  const ember = glow(0xff4a10, 2.6), amber = glow(0xffb020, 2.2), rubber = std(0x17171a, 0.9);

  const hazard = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide, map: canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#f2b41c'; g.fillRect(0, 0, w, h); g.fillStyle = '#2b2d36'; for (let x = -64; x < w + 64; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.fill(); }
    g.fillStyle = '#f2b41c'; g.fillRect(0, 0, w, 26); g.fillStyle = 'rgba(120,70,20,.35)'; for (let i = 0; i < 40; i++) g.fillRect((i * 97) % w, (i * 41) % h, 3 + i % 6, 2);
  }) });
  for (const s of [-1, 1]) {
    const x = s * 0.185, z = s > 0 ? 0.06 : -0.02;
    add(root, box(0.2, 0.06, 0.36, 0.02), rubber, x, 0.03, z + 0.04);
    add(root, box(0.19, 0.12, 0.2, 0.045), plate, x, 0.11, z);
    add(root, box(0.185, 0.085, 0.15, 0.04), rust, x, 0.088, z + 0.14, 0.12);
    add(root, box(0.17, 0.34, 0.18, 0.05), carbon, x, 0.33, z);
    add(root, box(0.13, 0.3, 0.05, 0.022), plate, x, 0.335, z + 0.095, -0.05);
    add(root, box(0.02, 0.18, 0.012, 0.005), amber, x, 0.34, z + 0.124, -0.05);
    add(root, cyl(0.07, 0.07, 0.19), dark, x, 0.55, z + 0.01, 0, 0, Math.PI / 2);
    add(root, box(0.15, 0.13, 0.07, 0.03), rust, x, 0.56, z + 0.09, -0.1);
    add(root, box(0.19, 0.34, 0.21, 0.06), carbon, x * 0.93, 0.78, z * 0.5);
    add(root, box(0.14, 0.24, 0.05, 0.022), plate, x * 0.98, 0.79, z * 0.5 + 0.105, 0.05);
    for (const e of [-1, 1]) { limb(root, V(x + e * 0.05, 0.2, z - 0.11), V(x + e * 0.05, 0.5, z - 0.11), [0.014, 0.014, 0.014], chrome); limb(root, V(x + e * 0.05, 0.36, z - 0.11), V(x + e * 0.05, 0.52, z - 0.11), [0.022, 0.022, 0.022], dark); }
  }
  const body = group(root);
  add(body, box(0.4, 0.15, 0.28, 0.05), dark, 0, 0.99, 0);
  add(body, box(0.14, 0.17, 0.05, 0.02), rust, 0, 0.96, 0.14);
  for (let i = 0; i < 4; i++) add(body, box(0.33 + i * 0.022, 0.052, 0.245 + i * 0.008, 0.024), i % 2 ? plate : dark, 0, 1.075 + i * 0.052, 0);
  for (const s of [-1, 1]) limb(body, V(s * 0.145, 1.04, 0.115), V(s * 0.2, 1.27, 0.14), [0.017, 0.017, 0.017], chrome);
  add(body, box(0.56, 0.34, 0.34, 0.085), carbon, 0, 1.43, 0);
  for (const s of [-1, 1]) {
    add(body, box(0.215, 0.24, 0.07, 0.03), plate, s * 0.15, 1.46, 0.165, -0.08, s * 0.2);
    for (let i = 0; i < 3; i++) add(body, box(0.09, 0.011, 0.012, 0.004), dark, s * 0.19, 1.395 + i * 0.026, 0.2, -0.08, s * 0.2);
    for (const [bx, by] of [[0.07, 1.55], [0.235, 1.55], [0.235, 1.37]]) add(body, cyl(0.009, 0.009, 0.014, 8), chrome, s * bx, by, 0.2 - Math.abs(bx - 0.1) * 0.14, Math.PI / 2);
  }
  // Reactor sternum.
  add(body, cyl(0.092, 0.1, 0.06, 40), dark, 0, 1.44, 0.2, Math.PI / 2);
  add(body, ring(0.083, 0.014), chrome, 0, 1.44, 0.232);
  const core = add(body, cyl(0.05, 0.05, 0.02, 32), ember, 0, 1.44, 0.232, Math.PI / 2);
  const cage = group(body, 0, 1.44, 0.246); for (let i = 0; i < 6; i++) add(cage, box(0.012, 0.045, 0.008, 0.003), dark, Math.cos((i / 6) * TAU) * 0.057, Math.sin((i / 6) * TAU) * 0.057, 0, 0, 0, (i / 6) * TAU + Math.PI / 2);
  const coreHalo = halo(0xff5a1a, 0.62, 0.6); coreHalo.position.set(0, 1.44, 0.3); body.add(coreHalo);
  const lamp = new THREE.PointLight(0xff5a1a, 0.2, 1.4); lamp.position.set(0, 1.4, 0.45); body.add(lamp);

  // Arms: left hangs heavy, right rests on the hammer.
  const armor = (a, b, w, d, mat, over) => { const g = group(body); g.position.copy(a).lerp(b, 0.5); g.quaternion.setFromUnitVectors(V(0, -1, 0), b.clone().sub(a).normalize()); const l = a.distanceTo(b); add(g, box(w, l * 0.92, d, 0.045), mat); add(g, box(w * 0.72, l * 0.66, 0.04, 0.018), over, 0, 0, d / 2 + 0.005); return g; };
  for (const s of [-1, 1]) {
    const sh = V(s * 0.37, 1.5, 0), el = s > 0 ? V(0.5, 1.22, 0.07) : V(-0.47, 1.2, -0.02), wr = s > 0 ? V(0.46, 1.03, 0.29) : V(-0.5, 0.92, 0.09);
    add(body, ball(0.09), dark, sh.x - s * 0.03, sh.y, 0);
    armor(sh, el, 0.15, 0.165, carbon, plate);
    add(body, cyl(0.062, 0.062, 0.17), chrome, el.x, el.y, el.z, 0, 0, Math.PI / 2);
    const fore = armor(el, wr, 0.155, 0.16, carbon, rust); add(fore, box(0.014, 0.15, 0.09, 0.005), ember, s * 0.078, 0, 0);
    // Layered pauldron.
    const p = group(body, s * 0.385, 1.565, 0); p.rotation.z = s * -0.2;
    const shellG = new THREE.SphereGeometry(0.165, 40, 20, 0, TAU, 0, Math.PI * 0.5);
    const top = add(p, shellG, plate, 0, -0.035, 0); top.scale.set(0.95, 0.85, 1.12); top.material = hazard;
    add(p, ring(0.163, 0.012), rust, 0, -0.035, 0, Math.PI / 2).scale.set(0.95, 1.12, 1);
    for (let i = 0; i < 5; i++) { const a = (i / 4) * Math.PI; add(p, cyl(0.011, 0.011, 0.014, 8), chrome, s * Math.sin(a) * 0.152, -0.005, Math.cos(a) * 0.18, 0, 0, Math.PI / 2); }
    // Gauntlet.
    const f = group(body, wr.x, wr.y - (s < 0 ? 0.05 : 0), wr.z + (s > 0 ? 0.03 : 0.01));
    add(f, box(0.14, 0.13, 0.13, 0.035), plate); for (let i = 0; i < 4; i++) add(f, box(0.03, 0.065, 0.055, 0.012), dark, (i - 1.5) * 0.033, -0.04, 0.062, 0.25);
  }
  // Sledge, head on the floor.
  const hammer = group(root, 0.46, 0, 0.36); hammer.rotation.x = -0.04;
  add(hammer, cyl(0.021, 0.025, 1.08), std(0x7b4f2c, 0.75), 0, 0.62, 0);
  for (let i = 0; i < 5; i++) add(hammer, ring(0.024, 0.006, 24), rubber, 0, 0.98 + i * 0.022, 0, Math.PI / 2);
  add(hammer, box(0.33, 0.17, 0.17, 0.025), plate, 0, 0.09, 0);
  for (const s of [-1, 1]) add(hammer, box(0.04, 0.185, 0.185, 0.02), rust, s * 0.15, 0.093, 0);
  add(hammer, box(0.14, 0.012, 0.012, 0.004), ember, 0, 0.11, 0.087);

  // Helm: welded brow, visor slit, twin-can respirator.
  add(body, cyl(0.085, 0.11, 0.1), rubber, 0, 1.635, 0);
  const head = group(body, 0, 1.8, 0.03); head.scale.setScalar(1.16);
  const dome = add(head, ball(0.15), carbon, 0, 0.02, -0.01); dome.scale.set(0.9, 1, 1);
  add(head, box(0.25, 0.2, 0.2, 0.06), plate, 0, -0.01, 0.02);
  add(head, box(0.262, 0.05, 0.09, 0.02), rust, 0, 0.068, 0.092, 0.18);
  add(head, box(0.21, 0.044, 0.03, 0.008), dark, 0, 0.024, 0.12);
  add(head, box(0.18, 0.018, 0.02, 0.006), amber, 0, 0.024, 0.132);
  const visorHalo = halo(0xffb020, 0.36, 0.45); visorHalo.scale.set(0.42, 0.16, 1); visorHalo.position.set(0, 0.024, 0.17); head.add(visorHalo);
  add(head, box(0.12, 0.095, 0.08, 0.03), dark, 0, -0.06, 0.12);
  add(head, cyl(0.026, 0.03, 0.03), chrome, 0, -0.06, 0.165, Math.PI / 2);
  for (const s of [-1, 1]) {
    const can = group(head, s * 0.093, -0.085, 0.125); can.rotation.set(Math.PI / 2 - 0.3, 0, s * -0.55);
    add(can, cyl(0.042, 0.042, 0.065), rust); for (let i = 0; i < 3; i++) add(can, ring(0.042, 0.004, 28), dark, 0, -0.02 + i * 0.02, 0, Math.PI / 2); add(can, cyl(0.03, 0.03, 0.07), rubber);
    tube(body, [V(s * 0.12, 1.69, 0.1), V(s * 0.2, 1.63, 0.18), V(s * 0.23, 1.62, 0.05), V(s * 0.17, 1.6, -0.16)], 0.016, rubber);
  }
  // Jammer pack: stacks and a loop antenna.
  add(body, box(0.4, 0.36, 0.16, 0.04), dark, 0, 1.45, -0.23);
  for (const s of [-1, 1]) { add(body, cyl(0.038, 0.046, 0.3), rust, s * 0.13, 1.72, -0.25); add(body, ring(0.038, 0.009, 28), chrome, s * 0.13, 1.87, -0.25, Math.PI / 2); add(body, cyl(0.03, 0.03, 0.008), ember, s * 0.13, 1.868, -0.25); }
  const jammer = group(body, 0, 1.72, -0.27);
  add(jammer, cyl(0.009, 0.013, 0.5), chrome, 0, 0.2, 0);
  const dish = group(jammer, 0, 0.45, 0); for (let i = 0; i < 3; i++) add(dish, ring(0.05 + i * 0.035, 0.0055, 40), i === 1 ? amber : chrome, 0, 0, 0);
  const smoke = Array.from({ length: 10 }, (_, i) => { const m = halo(0xff7a3a, 0.1, 0.4); body.add(m); return { m, s: i % 2 ? 1 : -1, o: i / 10 }; });

  return t => {
    body.position.y = Math.sin(t * 1.1) * 0.007;
    head.rotation.y = Math.sin(t * 0.45) * 0.16;
    cage.rotation.z = t * 0.8; dish.rotation.y = t * 1.2;
    const k = 0.5 + 0.5 * Math.sin(t * 2.2); core.material.emissiveIntensity = 1.1 + k * 0.7; coreHalo.material.opacity = 0.42 + k * 0.25; lamp.intensity = 0.12 + k * 0.16;
    smoke.forEach(({ m, s, o }) => { const q = (t * 0.22 + o) % 1; m.position.set(s * 0.13 + Math.sin(q * 5 + o * 9) * 0.03, 1.88 + q * 0.45, -0.25 - q * 0.08); m.scale.setScalar(0.06 + q * 0.16); m.material.opacity = 0.4 * (1 - q); });
  };
}

// ---------- 6. The Editor ----------
function buildEditor(root) {
  const porcelain = ceramic(0xf4f6fb), white = cloth(0xeef1f7), navy = cloth(0x24356b), ink = std(0x121728, 0.3, 0.2), red = cloth(0xe0342f);
  const silver = std(0xd5dcea, 0.2, 0.9), light = glow(0x3f86ff, 2.2), marker = std(0xe0342f, 0.35, 0, { emissive: 0xe0342f, emissiveIntensity: 0.15 });
  porcelain.side = THREE.DoubleSide;

  const body = group(root);
  // Navy cassock beneath a white coat, both split on the exact centre line.
  const under = drape([[0.15, 1.12], [0.2, 0.95], [0.27, 0.55], [0.345, 0.02]], { folds: 10, depth: 0.026, seed: Math.PI / 2 }); add(body, under, navy).scale.z = 0.82; hem(body, under, 0.012, silver, 0.82);
  const coatG = drape([[0.165, 1.15], [0.225, 0.98], [0.315, 0.55], [0.415, 0.07]], { folds: 8, depth: 0.03, open: 1.15, seed: Math.PI / 2 }); add(body, coatG, white).scale.z = 0.84; hem(body, coatG, 0.011, light, 0.84);
  const chest = add(body, lathe([[0.15, 1.08], [0.145, 1.17], [0.17, 1.34], [0.21, 1.49], [0.2, 1.58], [0.1, 1.655], [0.07, 1.7]]), navy); chest.scale.z = 0.72;
  const jacket = add(body, wrap([[0.166, 1.1], [0.163, 1.18], [0.188, 1.34], [0.23, 1.49], [0.214, 1.59], [0.12, 1.665]], 0.8), white); jacket.scale.z = 0.76;
  for (const s of [-1, 1]) {
    tube(body, [V(s * 0.064, 1.12, 0.12), V(s * 0.075, 1.32, 0.138), V(s * 0.09, 1.49, 0.164), V(s * 0.055, 1.645, 0.09)], 0.009, silver);
    // Edges of the coat skirt.
    tube(body, [V(s * 0.09, 1.14, 0.115), V(s * 0.118, 0.98, 0.16), V(s * 0.168, 0.55, 0.224), V(s * 0.222, 0.08, 0.294)], 0.009, silver);
    for (let i = 0; i < 4; i++) add(body, cyl(0.013, 0.013, 0.012, 20), silver, s * 0.03, 1.22 + i * 0.075, 0.128 + i * 0.008, Math.PI / 2);
  }
  add(body, ring(0.172, 0.022), ink, 0, 1.13, 0, Math.PI / 2).scale.set(1, 0.78, 1);
  add(body, box(0.09, 0.09, 0.026, 0.006), silver, 0, 1.13, 0.142); add(body, box(0.05, 0.05, 0.02, 0.004), light, 0, 1.13, 0.15);
  // Stole of redacted text.
  const text = canvasTexture(128, 640, (g, w, h) => {
    g.fillStyle = '#fbfcff'; g.fillRect(0, 0, w, h); g.fillStyle = '#e0342f'; g.fillRect(0, 0, 8, h); g.fillRect(w - 8, 0, 8, h); g.fillRect(0, h - 34, w, 34);
    for (let y = 30, i = 0; y < h - 60; y += 23, i++) { const struck = i % 4 === 2, len = 84 - (i * 37 % 34); g.fillStyle = struck ? '#121728' : '#9aa6c2'; g.fillRect(22, y, struck ? 84 : len, struck ? 15 : 7); if (i % 7 === 5) { g.fillStyle = '#e0342f'; g.fillRect(16, y + 1, 96, 4); } }
  });
  const stoleG = new THREE.PlaneGeometry(0.15, 0.92, 6, 24);
  { const p = stoleG.attributes.position; for (let i = 0; i < p.count; i++) { const d = (0.46 - p.getY(i)) / 0.92; p.setZ(i, 0.15 + d * 0.16 - p.getX(i) ** 2 * 2.4); } stoleG.computeVertexNormals(); }
  add(body, stoleG, new THREE.MeshStandardMaterial({ map: text, roughness: 0.85, side: THREE.DoubleSide }), 0, 0.62, 0);

  // Stepped shoulder capes and a tall split collar.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const p = add(body, new THREE.SphereGeometry(0.15 - i * 0.012, 40, 18, 0, TAU, 0, Math.PI * 0.42), i === 1 ? ink : porcelain, s * (0.265 + i * 0.03), 1.475 - i * 0.05, 0);
      p.scale.set(1.1, 0.75, 1.05); p.rotation.z = s * (-0.3 - i * 0.22); p.castShadow = i === 0;
    }
    add(body, box(0.05, 0.012, 0.11, 0.004), light, s * 0.265, 1.598, 0, 0, 0, s * -0.25);
  }
  ink.side = THREE.DoubleSide;
  const collarG = new THREE.CylinderGeometry(0.2, 0.1, 0.3, 64, 8, true, 0.62, TAU - 1.24);
  { const p = collarG.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), up = (p.getY(i) + 0.15) / 0.3, back = 0.5 - 0.5 * z / Math.hypot(x, z); p.setY(i, p.getY(i) + up * back * 0.12); } collarG.computeVertexNormals(); }
  add(body, collarG, porcelain, 0, 1.79, -0.015); const lining = add(body, collarG, navy, 0, 1.79, -0.013); lining.scale.set(0.965, 0.99, 0.965);

  // Both hands rest on a correction staff, a red pencil taller than a person's chest.
  for (const s of [-1, 1]) {
    const sh = V(s * 0.235, 1.51, 0), el = V(s * 0.335, 1.23, 0.1), wr = V(s * 0.085, 1.27, 0.36);
    limb(body, sh, el, [0.075, 0.075, 0.062], white);
    const sleeve = add(body, new THREE.LatheGeometry(eased([[0.06, 0], [0.066, 0.12], [0.085, 0.22], [0.1, 0.28]], 20), 40), white, el.x, el.y, el.z); sleeve.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    const cuff = add(sleeve, ring(0.1, 0.011), silver, 0, 0.28, 0, Math.PI / 2); cuff.castShadow = false;
    add(sleeve, ring(0.09, 0.006), light, 0, 0.235, 0, Math.PI / 2);
    limb(body, el.clone().lerp(wr, 0.45), wr, [0.036, 0.036, 0.03], ink);
    const h = hand(body, porcelain, s, { curl: 1.25, spread: 0.02, scale: 1.35 }); h.position.set(s * 0.062, 1.27 + (s > 0 ? 0.05 : -0.05), 0.4); h.rotation.set(-1.35, s * -1.2, 0, 'YXZ');
  }
  const staff = group(body, 0, 0, 0.42);
  add(staff, cyl(0.03, 0.03, 1.0, 6), marker, 0, 0.75, 0); add(staff, new THREE.ConeGeometry(0.03, 0.09, 6), std(0xf1d3a4, 0.8), 0, 0.205, 0, Math.PI); add(staff, new THREE.ConeGeometry(0.012, 0.036, 6), ink, 0, 0.178, 0, Math.PI);
  add(staff, cyl(0.036, 0.036, 0.07), silver, 0, 1.27, 0); add(staff, lathe([[0.034, 1.3], [0.037, 1.35], [0.03, 1.385], [0, 1.395]]), porcelain);

  // Featureless face behind a censor bar, under a halo of cut segments.
  add(body, cyl(0.055, 0.06, 0.14), ink, 0, 1.72, 0);
  const head = group(body, 0, 1.885, 0.02);
  add(head, headGeometry({ nose: 0.25, sockets: 0.25, jaw: 1.15 }), porcelain).scale.set(0.146, 0.156, 0.146);
  // Mitre cut like a pen nib, slit and all.
  add(head, ring(0.122, 0.016), silver, 0, 0.09, 0, Math.PI / 2).scale.set(1, 1.14, 1);
  const nibG = new THREE.PlaneGeometry(1, 0.31, 32, 40);
  { const p = nibG.attributes.position; for (let i = 0; i < p.count; i++) { const v = p.getY(i) / 0.31 + 0.5, w = 0.125 * (v < 0.3 ? 1 + 0.2 * Math.sin(v / 0.3 * Math.PI / 2) : 1.2 * Math.pow(Math.max(0, 1 - ((v - 0.3) / 0.7) ** 1.7), 0.8)) + 0.002, x = p.getX(i) * 2 * w; p.setXYZ(i, x, p.getY(i), 0.128 - x * x * 4.2 - v * 0.1); } nibG.computeVertexNormals(); }
  const mitre = group(head, 0, 0.09, 0); mitre.scale.y = 0.8;
  const leaf = add(mitre, nibG, porcelain, 0, 0.165, 0); const rear = add(mitre, nibG, silver.clone(), 0, 0.165, -0.02, 0, Math.PI); rear.material.side = THREE.DoubleSide;
  add(leaf, box(0.009, 0.17, 0.006, 0.002), ink, 0, 0.055, 0.062, -0.31); add(leaf, ring(0.022, 0.007), light, 0, -0.045, 0.099, -0.31);
  const bar = group(head, 0, 0.02, 0.148); add(bar, box(0.31, 0.066, 0.034, 0.005), ink); add(bar, box(0.27, 0.008, 0.01, 0.002), light, 0, 0, 0.016);
  add(head, box(0.004, 0.09, 0.004, 0.001), marker, 0, -0.085, 0.134, 0.3);
  const crown = group(body, 0, 1.96, -0.17);
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * TAU, g = add(crown, new THREE.TorusGeometry(0.33, 0.014, 10, 16, TAU / 8 - 0.16), i % 2 ? silver : light); g.rotation.z = a + 0.08; }

  // Surveillance drones with scan cones.
  const drones = Array.from({ length: 3 }, () => {
    const d = group(root); add(d, ball(0.075), porcelain).scale.y = 0.86;
    add(d, ring(0.09, 0.01), silver, 0, 0, 0, Math.PI / 2); add(d, cyl(0.045, 0.05, 0.028), ink, 0, 0, 0.062, Math.PI / 2); add(d, ball(0.026), marker, 0, 0, 0.07);
    for (const s of [-1, 1]) { add(d, box(0.07, 0.01, 0.05, 0.004), navy, s * 0.12, 0, 0); add(d, box(0.012, 0.045, 0.05, 0.004), silver, s * 0.155, 0, 0); }
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.13, 0.5, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0x2f74ff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    cone.position.z = 0.32; cone.rotation.x = -Math.PI / 2; d.add(cone);
    return d;
  });
  add(root, ring(0.64, 0.006, 96), light, 0, 0.01, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) add(root, box(0.12, 0.006, 0.02, 0.002), marker, Math.cos(i * TAU / 4) * 0.64, 0.012, Math.sin(i * TAU / 4) * 0.64, 0, -i * TAU / 4);

  const focus = V(0, 1.7, 0);
  return t => {
    body.position.y = Math.sin(t * 0.8) * 0.004;
    crown.rotation.z = t * 0.1; head.rotation.y = Math.sin(t * 0.35) * 0.18;
    drones.forEach((d, i) => { const a = t * 0.3 + (i / 3) * TAU; d.position.set(Math.cos(a) * 0.68, 1.6 - Math.sin(a) * 0.5 + Math.sin(t * 0.9 + i * 2.1) * 0.03, Math.sin(a) * 0.62); d.lookAt(d.parent.localToWorld(focus.clone())); });
  };
}

// ---------- roster ----------
// field: backdrop [centre, edge]. ink: 'light' or 'dark' text on that field.
export const FACTIONS = [
  { id: 'incubator', name: 'The Incubator', role: 'Bioforge Race', copy: 'Augmented human birthing tech from ceramic eggs. Circuit veins pulse beneath skin.', field: ['#8fc48a', '#2c5a44'], ink: 'light', accent: '#39f58a', build: buildIncubator },
  { id: 'spinner', name: 'The Spinner', role: 'Nanofilament Weaver', copy: 'Wrist spinnerets fire invisible nanotubes. Looks like magic, but it’s engineering.', field: ['#a48cf0', '#3f2f8c'], ink: 'light', accent: '#c9b0ff', build: buildSpinner },
  { id: 'larper', name: 'The Larper', role: 'AI Voice Bard', copy: 'Works in illusion and fantasy. Rolls dice, reads tarot, consults numerology and divination for their next move. Wields an AI voice synthesizer that can speak in any voice, make any sound.', field: ['#ffc46b', '#a34a1c'], ink: 'light', accent: '#ffb36b', build: buildLarper },
  { id: 'architect', name: 'The Architect', role: 'Jungian Tech-Cleric', copy: 'Prayers are queries to the collective unconscious. Jungian archetypes as ability trees.', field: ['#6fd0d4', '#15596b'], ink: 'light', accent: '#7fe9ff', build: buildArchitect },
  { id: 'luddite', name: 'The Luddite', role: 'Anti-AI Saboteur', copy: 'Carbon-fibre exo-plate over rejectionist doctrine. Respirator mask, jammer rigs, reactor-core sternum. Pulls the plug on things that think too fast. Protected species.', field: ['#d9b48e', '#5c4030'], ink: 'light', accent: '#ff8a4a', build: buildLuddite },
  { id: 'editor', name: 'The Editor', role: 'Censorate Order', copy: 'Pristine, symmetric, featureless. Surveillance drones orbit. Everything curated.', field: ['#c3d4f2', '#8ea6d8'], ink: 'dark', accent: '#1d55d6', build: buildEditor }
];
