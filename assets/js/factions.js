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
  add(b, box(0.115, 0.032, 0.29, 0.015), sole, 0, 0.016, 0.055);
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

// ---------- 1. The Incubator ----------
function buildIncubator(root) {
  const skin = std(0x86a37c, 0.6), skinDark = std(0x6b8866, 0.65);
  const suit = std(0x33473a, 0.7), strap = std(0x5a4630, 0.8), metal = std(0x9a8a62, 0.35, 0.8);
  const shell = ceramic(0xe2d3b4), gold = glow(0xffb43a, 1.3), life = glow(0x39f58a, 2.2);

  boot(root, -0.13, 0, -0.18, suit, strap); boot(root, 0.13, 0.05, 0.2, suit, strap);
  for (const s of [-1, 1]) {
    const z = s > 0 ? 0.05 : 0;
    limb(root, V(s * 0.11, 1.0, 0), V(s * 0.125, 0.56, z + 0.03), [0.104, 0.098, 0.062], suit);
    limb(root, V(s * 0.125, 0.56, z + 0.03), V(s * 0.13, 0.26, z), [0.062, 0.064, 0.05], suit);
    const knee = add(root, ball(0.066), metal, s * 0.125, 0.56, z + 0.055);
    knee.scale.set(0.9, 1.05, 0.7);
  }
  const body = group(root);
  const torso = add(body, lathe([[0, 0.92], [0.155, 0.94], [0.182, 1.01], [0.116, 1.18], [0.138, 1.31], [0.172, 1.46], [0.163, 1.575], [0.08, 1.65], [0.046, 1.7], [0, 1.71]]), skin);
  torso.scale.z = 0.68;
  // Fitted bodice in the suit cloth, cut low enough to show the core.
  const bodice = add(body, lathe([[0.148, 1.08], [0.122, 1.18], [0.143, 1.31], [0.172, 1.4], [0.168, 1.43]]), suit); bodice.scale.z = 0.7;
  for (const s of [-1, 1]) add(body, ball(0.074), suit, s * 0.062, 1.385, 0.058).scale.set(1.08, 1, 0.92);
  const hips = add(body, lathe([[0, 0.9], [0.155, 0.92], [0.192, 0.99], [0.158, 1.08], [0.14, 1.11]]), suit);
  hips.scale.z = 0.74;
  const apron = add(body, drape([[0.146, 1.1], [0.208, 1.0], [0.245, 0.84], [0.262, 0.64]], { folds: 7, depth: 0.016, open: 0.5, seed: 0.6 }), cloth(0x4a5f45)); apron.scale.z = 0.78;
  add(body, ring(0.15, 0.018), strap, 0, 1.09, 0, Math.PI / 2).scale.set(1, 0.72, 1);
  add(body, box(0.07, 0.05, 0.03), metal, 0, 1.09, 0.118);

  // Circuit veins: gold traces that converge on the sternum core.
  for (const s of [-1, 1]) {
    tube(body, [V(0, 1.49, 0.12), V(s * 0.06, 1.53, 0.112), V(s * 0.115, 1.565, 0.08), V(s * 0.17, 1.58, 0.015)], 0.0045, gold);
    tube(body, [V(s * 0.136, 1.4, 0.106), V(s * 0.07, 1.455, 0.125), V(0, 1.41, 0.13)], 0.007, metal);
    tube(body, [V(s * 0.02, 1.51, 0.118), V(s * 0.036, 1.6, 0.092), V(s * 0.036, 1.68, 0.044), V(s * 0.04, 1.77, 0.045)], 0.0035, gold);
  }
  add(body, ring(0.033, 0.009), metal, 0, 1.475, 0.122);
  const core = add(body, ball(0.027), life, 0, 1.475, 0.122);
  const coreHalo = halo(0x39f58a, 0.22); coreHalo.position.set(0, 1.475, 0.17); body.add(coreHalo);

  // Arms cradle the open egg at the belly.
  for (const s of [-1, 1]) {
    const sh = V(s * 0.168, 1.54, 0), el = V(s * 0.25, 1.265, 0.03), wr = V(s * 0.115, 1.17, 0.27);
    add(body, ball(0.056), skin, sh.x, sh.y, sh.z);
    limb(body, V(s * 0.04, 1.65, -0.01), V(s * 0.16, 1.555, 0), [0.036, 0.044, 0.05], skin);
    limb(body, sh, el, [0.053, 0.047, 0.036], skin);
    limb(body, el, wr, [0.037, 0.039, 0.026], skinDark);
    tube(body, [V(s * 0.214, 1.5, 0.045), V(s * 0.246, 1.4, 0.05), V(s * 0.268, 1.3, 0.052)], 0.004, gold);
    add(body, cyl(0.034, 0.038, 0.07), suit, s * 0.148, 1.187, 0.222).quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    const h = hand(body, skin, s, { curl: 0.55, spread: 0.12, scale: 1.05 });
    h.position.copy(wr); h.rotation.set(-1.5, s * -0.5, s * -0.9);
  }
  const egg = group(body, 0, 1.23, 0.33);
  add(egg, new THREE.SphereGeometry(0.105, 40, 20, 0, TAU, Math.PI * 0.52, Math.PI * 0.48), new THREE.MeshPhysicalMaterial({ color: 0xefe5d0, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), 0, 0, 0).scale.y = 1.15;
  const petals = [];
  for (let i = 0; i < 5; i++) {
    const hinge = group(egg, 0, 0, 0);
    hinge.rotation.y = (i / 5) * TAU;
    const leaf = group(hinge, 0, 0, 0.1);
    add(leaf, new THREE.SphereGeometry(0.105, 14, 16, Math.PI / 2 - 0.56, 1.12, 0.12, Math.PI * 0.4), shell.clone(), 0, 0, -0.1).material.side = THREE.DoubleSide;
    leaf.children[0].scale.y = 1.35;
    petals.push(leaf);
  }
  const seed = add(egg, new THREE.IcosahedronGeometry(0.048, 3), life, 0, 0.05, 0);
  const seedHalo = halo(0x39f58a, 0.42, 0.5); seedHalo.position.set(0, 0.05, 0.02); egg.add(seedHalo);
  const lamp = new THREE.PointLight(0x39f58a, 0.22, 1.4); lamp.position.set(0, 0.12, 0.08); egg.add(lamp);
  const motes = Array.from({ length: 9 }, () => { const m = halo(0x9dffc4, 0.05, 0.9); egg.add(m); return m; });

  // Harness and back rack of sealed eggs.
  for (const s of [-1, 1]) tube(body, [V(s * 0.095, 1.1, 0.08), V(s * 0.118, 1.27, 0.082), V(s * 0.128, 1.4, 0.128), V(s * 0.12, 1.53, 0.09), V(s * 0.115, 1.605, 0.03), V(s * 0.11, 1.61, -0.03), V(s * 0.11, 1.5, -0.15)], 0.013, strap);
  add(body, box(0.34, 0.5, 0.1, 0.035), suit, 0, 1.38, -0.19);
  for (const [x, y] of [[-0.09, 1.5], [0.09, 1.5], [-0.09, 1.27], [0.09, 1.27]]) {
    add(body, eggGeometry(0.068), shell, x, y, -0.265);
    add(body, ring(0.066, 0.009), metal, x, y - 0.025, -0.265, Math.PI / 2);
  }
  for (const s of [-1, 1]) add(body, cyl(0.014, 0.014, 0.56), metal, s * 0.185, 1.4, -0.21);

  const head = group(body, 0, 1.86, 0.035);
  head.rotation.x = 0.26;
  limb(body, V(0, 1.62, 0), V(0, 1.77, 0.02), [0.054, 0.043, 0.043], skin);
  add(head, headGeometry({ jaw: 1.2, nose: 0.85 }), skin).scale.setScalar(0.138);
  // Swept-back hair, a plait over one shoulder, and a fuller mouth.
  const hair = std(0x1f4a3a, 0.5), lip = std(0x9c5a4c, 0.4);
  const crown = add(head, new THREE.SphereGeometry(0.142, 48, 32, 0, TAU, 0, Math.PI * 0.64), hair, 0, 0.012, -0.03); crown.scale.set(0.9, 1.13, 0.98); crown.rotation.x = -0.3;
  add(head, ball(0.066), hair, 0, 0.1, -0.15); add(head, ring(0.05, 0.011), metal, 0, 0.088, -0.118, 0.55);
  for (let i = 0; i < 14; i++) { const p = new THREE.CatmullRomCurve3([V(0.07, -0.06, -0.09), V(0.12, -0.17, -0.04), V(0.125, -0.27, 0.055), V(0.12, -0.42, 0.13), V(0.115, -0.53, 0.15)]).getPoint(i / 13); add(head, ball(0.026 - i * 0.0008, 16, 12), hair, p.x + (i % 2 ? 0.007 : -0.007), p.y, p.z); }
  add(head, ring(0.015, 0.006), metal, 0.115, -0.54, 0.15, Math.PI / 2);
  for (const s of [-1, 1]) {
    tube(head, [V(s * 0.018, 0.049, 0.117), V(s * 0.032, 0.056, 0.114), V(s * 0.052, 0.058, 0.104), V(s * 0.072, 0.048, 0.087)], 0.003, hair, 24);
    tube(head, [V(s * 0.021, 0.013, 0.112), V(s * 0.03, 0.025, 0.113), V(s * 0.043, 0.029, 0.112), V(s * 0.057, 0.024, 0.106), V(s * 0.068, 0.018, 0.097), V(s * 0.079, 0.026, 0.086)], 0.0036, hair, 30);
  }
  tube(head, [V(-0.026, -0.063, 0.102), V(-0.009, -0.06, 0.114), V(0, -0.063, 0.115), V(0.009, -0.06, 0.114), V(0.026, -0.063, 0.102)], 0.0042, lip, 20);
  add(head, ball(0.014), lip, 0, -0.07, 0.105).scale.set(1.35, 0.5, 0.75);
  for (const s of [-1, 1]) {
    add(head, ball(0.019), life, s * 0.041, 0.008, 0.1);
    const ear = add(head, ball(0.03), skinDark, s * 0.104, -0.005, 0); ear.scale.set(0.35, 1, 0.65);
    tube(head, [V(s * 0.094, -0.004, 0.062), V(s * 0.093, -0.028, 0.06), V(s * 0.08, -0.05, 0.07), V(s * 0.07, -0.09, 0.06)], 0.0034, gold);
  }
  // Clutch on the ground, one cracked and lit from within.
  for (const [x, z, r, tilt] of [[-0.42, 0.32, 0.105, 0.2], [0.44, 0.22, 0.12, -0.12], [0.3, 0.45, 0.08, 1.2]]) {
    add(root, eggGeometry(r), shell, x, r * (tilt > 1 ? 0.95 : 1.25), z, 0, 0, tilt);
  }
  tube(root, [V(0.4, 0.27, 0.31), V(0.43, 0.22, 0.342), V(0.4, 0.18, 0.336), V(0.45, 0.13, 0.342), V(0.43, 0.09, 0.33)], 0.0045, life);

  return t => {
    body.position.y = Math.sin(t * 1.3) * 0.006;
    const open = 0.75 + Math.sin(t * 0.7) * 0.16;
    petals.forEach(p => { p.rotation.x = open; });
    seed.position.y = 0.07 + Math.sin(t * 1.6) * 0.012;
    seed.rotation.y = t;
    seedHalo.material.opacity = 0.42 + Math.sin(t * 2.4) * 0.15;
    coreHalo.material.opacity = 0.45 + Math.sin(t * 2.4 + 1) * 0.2;
    core.scale.setScalar(1 + Math.sin(t * 2.4 + 1) * 0.08);
    motes.forEach((m, i) => {
      const a = i * 0.7 + t * (0.5 + i * 0.05), k = (t * 0.16 + i / 9) % 1;
      m.position.set(Math.cos(a) * (0.05 + k * 0.1), 0.06 + k * 0.34, Math.sin(a) * (0.05 + k * 0.1));
      m.material.opacity = 0.9 * (1 - k);
    });
  };
}

// ---------- 2. The Spinner ----------
// Posed in flight: body pitched forward, the glide surface woven from filament.
function buildSpinner(root) {
  const suit = std(0x3a3460, 0.45, 0.25), panel = std(0x554c8c, 0.35, 0.4), dark = std(0x1d1a33, 0.5, 0.4);
  const metal = std(0xb7b2d8, 0.25, 0.9), light = glow(0xb08bff, 2.2);
  const thread = new THREE.LineBasicMaterial({ color: 0xcdb8ff, transparent: true, opacity: 0.55 });
  const faint = new THREE.LineBasicMaterial({ color: 0xcdb8ff, transparent: true, opacity: 0.28 });

  const flyer = group(root, 0, 1.2, 0);
  const b = group(flyer, 0, -1.2, 0);
  const torso = add(b, lathe([[0, 0.94], [0.12, 0.96], [0.145, 1.03], [0.108, 1.18], [0.135, 1.34], [0.178, 1.49], [0.165, 1.58], [0.085, 1.65], [0.048, 1.69], [0, 1.7]]), suit);
  torso.scale.z = 0.66;
  const plate = add(b, lathe([[0.1, 1.27], [0.146, 1.35], [0.186, 1.48], [0.174, 1.57], [0.1, 1.635]]), panel);
  plate.scale.z = 0.7;
  add(b, box(0.016, 0.22, 0.01, 0.004), light, 0, 1.42, 0.128, -0.12);
  // Spool belt.
  add(b, ring(0.142, 0.018), dark, 0, 1.03, 0, Math.PI / 2).scale.set(1, 0.72, 1);
  const spools = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, s = group(b, Math.sin(a) * 0.155, 1.03, Math.cos(a) * 0.112);
    s.rotation.y = a;
    add(s, cyl(0.026, 0.026, 0.034), light, 0, 0, 0, Math.PI / 2);
    for (const e of [-1, 1]) add(s, cyl(0.032, 0.032, 0.007), metal, 0, 0, e * 0.02, Math.PI / 2);
    spools.push(s);
  }

  // Legs: one trailing long, one tucked.
  const legs = [
    { s: -1, hip: V(-0.085, 0.98, 0), knee: V(-0.13, 0.57, 0.02), ankle: V(-0.17, 0.2, -0.14) },
    { s: 1, hip: V(0.085, 0.98, 0), knee: V(0.16, 0.63, 0.22), ankle: V(0.15, 0.31, 0.0) }
  ];
  const ankles = [];
  for (const { s, hip, knee, ankle } of legs) {
    limb(b, hip, knee, [0.082, 0.08, 0.052], suit);
    limb(b, knee, ankle, [0.052, 0.056, 0.036], panel);
    const k = add(b, ball(0.052), dark, knee.x, knee.y, knee.z + 0.02); k.scale.z = 0.8;
    const foot = group(b, ankle.x, ankle.y, ankle.z);
    foot.rotation.set(0.95, s * 0.1, 0);
    const shoe = add(foot, ball(0.055), dark, 0, -0.03, 0.055); shoe.scale.set(0.75, 0.62, 1.7);
    add(foot, cyl(0.024, 0.024, 0.07), light, 0, -0.045, 0.07, 0, 0, Math.PI / 2);
    for (const e of [-1, 1]) add(foot, cyl(0.032, 0.032, 0.009), metal, e * 0.038, -0.045, 0.07, 0, 0, Math.PI / 2);
    ankles.push(ankle);
  }

  // Arms out as wing spars.
  const wrists = [];
  for (const s of [-1, 1]) {
    const sh = V(s * 0.185, 1.555, 0), el = V(s * 0.47, 1.6, 0.03), wr = V(s * 0.76, 1.74, 0.09);
    const cap = add(b, ball(0.07), panel, sh.x, sh.y + 0.005, 0); cap.scale.set(1, 0.95, 0.95);
    limb(b, sh, el, [0.052, 0.048, 0.036], suit);
    limb(b, el, wr, [0.038, 0.042, 0.027], panel);
    const cuff = group(b, wr.x, wr.y, wr.z);
    cuff.quaternion.setFromUnitVectors(V(0, 1, 0), wr.clone().sub(el).normalize());
    add(cuff, lathe([[0.036, -0.11], [0.05, -0.09], [0.054, -0.03], [0.042, 0]]), dark);
    for (let i = 0; i < 3; i++) add(cuff, ring(0.052 - i * 0.002, 0.005), light, 0, -0.085 + i * 0.026, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; add(cuff, cyl(0.005, 0.009, 0.05, 10), metal, Math.cos(a) * 0.045, 0.012, Math.sin(a) * 0.045); }
    const h = hand(cuff, dark, s, { curl: 0.12, spread: 0.2, scale: 1.05 });
    h.rotation.set(Math.PI, s * 0.6, 0);
    wrists.push(wr);
  }

  // Woven glide surface: spanwise ribs from arm to leg, then cross threads.
  const membrane = new THREE.MeshPhysicalMaterial({ color: 0x9c7bff, transparent: true, opacity: 0.17, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false, emissive: 0x5a34d6, emissiveIntensity: 0.35 });
  [-1, 1].forEach((s, side) => {
    const N = 14, M = 12;
    const lead = new THREE.CatmullRomCurve3([V(s * 0.17, 1.5, -0.02), V(s * 0.47, 1.57, 0.0), V(s * 0.78, 1.72, 0.07)]);
    const trail = new THREE.CatmullRomCurve3([V(s * 0.13, 1.0, -0.05), V(s * 0.2, 0.6, -0.1), ankles[side].clone().add(V(s * 0.03, 0, -0.03))]);
    const at = (u, v) => {
      const p = lead.getPoint(u).lerp(trail.getPoint(u), v), w = Math.sin(v * Math.PI);
      p.x -= s * w * u * 0.17; p.y += w * u * 0.05; p.z -= w * (0.1 + 0.16 * u);
      return p;
    };
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      strand(b, Array.from({ length: 7 }, (_, k) => at(i / N, k / 6)), i === N ? thread : faint);
      for (let j = 0; j <= M; j++) {
        const p = at(i / N, j / M); pos.push(p.x, p.y, p.z);
        if (i < N && j < M) { const q = i * (M + 1) + j; idx.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1); }
      }
    }
    for (let j = 1; j < M; j++) strand(b, Array.from({ length: 7 }, (_, k) => at(k / 6, j / M)), faint);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    b.add(new THREE.Mesh(g, membrane));
    for (const u of [0.35, 0.7, 1]) { const m = halo(0xc9b0ff, 0.09, 0.9); m.position.copy(at(u, 0.5)); b.add(m); }
  });

  // Head: smooth helmet, wraparound visor.
  limb(b, V(0, 1.62, 0), V(0, 1.76, 0.01), [0.055, 0.045, 0.045], dark);
  const head = group(b, 0, 1.865, 0.02);
  add(head, headGeometry({ nose: 0, sockets: 0, jaw: 1.25 }), panel).scale.setScalar(0.132);
  const visor = add(head, new THREE.SphereGeometry(0.125, 40, 12, Math.PI / 2 - 1.05, 2.1, 1.24, 0.42), light, 0, 0, 0.0); visor.scale.set(0.89, 1, 0.99);
  tube(head, [V(0, 0.02, 0.122), V(0, 0.12, 0.09), V(0, 0.155, 0), V(0, 0.1, -0.12)], 0.007, metal);
  for (const s of [-1, 1]) { add(head, cyl(0.026, 0.03, 0.022), dark, s * 0.108, 0, 0, 0, 0, Math.PI / 2); add(head, cyl(0.012, 0.012, 0.028), light, s * 0.11, 0, 0, 0, 0, Math.PI / 2); }

  // Lift lines run from the wrists up out of frame; ground lines anchor below.
  const lines = [];
  const anchors = [V(-1.7, 3.3, -0.5), V(-0.75, 3.5, 0.3), V(1.7, 3.3, -0.5), V(0.75, 3.5, 0.3), V(-0.62, 0.0, 0.42), V(0.66, 0.0, 0.36), V(-0.3, 0.0, -0.55), V(0.42, 0.0, -0.5)];
  anchors.forEach((a, i) => {
    const from = i < 2 ? wrists[0] : i < 4 ? wrists[1] : i % 2 ? ankles[1] : ankles[0];
    const g = new THREE.BufferGeometry().setFromPoints([from, a]);
    root.add(new THREE.Line(g, thread)); lines.push({ g, from, a });
    if (a.y === 0) { add(root, cyl(0.014, 0.024, 0.02, 12), metal, a.x, 0.01, a.z); const m = halo(0xc9b0ff, 0.12); m.position.set(a.x, 0.03, a.z); root.add(m); }
  });
  const bots = Array.from({ length: 8 }, (_, i) => { const m = halo(0xe3d6ff, 0.075, 1); root.add(m); return { m, line: lines[i], o: i * 0.37 }; });

  const tmp = V(0, 0, 0);
  return t => {
    const bank = Math.sin(t * 0.55);
    flyer.rotation.set(0.2 + Math.sin(t * 0.8) * 0.035, 0, bank * 0.13);
    flyer.position.set(bank * -0.05, 1.27 + Math.sin(t * 1.1) * 0.035, 0);
    flyer.updateMatrix();
    head.rotation.set(-0.16, bank * 0.12, -bank * 0.08);
    lines.forEach(l => {
      tmp.copy(l.from); tmp.y -= 1.2; tmp.applyMatrix4(flyer.matrix);
      l.g.attributes.position.setXYZ(0, tmp.x, tmp.y, tmp.z); l.g.attributes.position.needsUpdate = true;
      l.start = l.start || V(0, 0, 0); l.start.copy(tmp);
    });
    bots.forEach(({ m, line, o }) => m.position.lerpVectors(line.start, line.a, (t * 0.12 + o) % 1));
    spools.forEach((s, i) => { s.rotation.z = t * (i % 2 ? 2 : -2); });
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
  const coat = cloth(0xa8461c), lining = cloth(0x4a1d12), trouser = std(0x3b2a25, 0.85), leather = std(0x4d2d1a, 0.55);
  const skin = std(0xc99a74, 0.55), brass = std(0xe0a94a, 0.25, 0.9), shirt = std(0xcdbb98, 0.85), light = glow(0xff7a1f, 2.2), hair = std(0x2c1a14, 0.7);

  boot(root, -0.14, 0.02, -0.3, leather, hair, 1.05); boot(root, 0.13, 0.08, 0.25, leather, hair, 1.05);
  for (const s of [-1, 1]) {
    const z = s > 0 ? 0.08 : 0.02;
    limb(root, V(s * 0.1, 1.0, 0), V(s * 0.125, 0.58, z + 0.02), [0.095, 0.092, 0.064], trouser);
    limb(root, V(s * 0.125, 0.58, z + 0.02), V(s * 0.135, 0.3, z), [0.064, 0.066, 0.052], trouser);
  }
  const body = group(root);
  const torso = add(body, lathe([[0, 0.94], [0.15, 0.96], [0.165, 1.04], [0.145, 1.16], [0.165, 1.33], [0.2, 1.48], [0.185, 1.58], [0.1, 1.65], [0.06, 1.69], [0, 1.7]]), shirt);
  torso.scale.z = 0.68;
  const vest = add(body, new THREE.LatheGeometry(new THREE.SplineCurve([[0.158, 1.0], [0.15, 1.15], [0.172, 1.33], [0.206, 1.48], [0.19, 1.585]].map(p => new THREE.Vector2(...p))).getPoints(30), 60, 0.34, TAU - 0.68), leather);
  vest.scale.z = 0.7;
  vest.material = cloth(0x5b2415);
  // Coat: open front, tails that flare to mid-calf.
  const tails = add(body, drape([[0.176, 1.16], [0.212, 1.0], [0.265, 0.75], [0.345, 0.44]], { folds: 8, depth: 0.045, open: 1.24, seed: 1 }), coat); tails.scale.z = 0.8;
  const inner = add(body, drape([[0.17, 1.15], [0.205, 1.0], [0.257, 0.75], [0.336, 0.45]], { folds: 8, depth: 0.045, open: 1.27, seed: 1 }), lining); inner.scale.z = 0.8;
  const upper = add(body, new THREE.LatheGeometry(new THREE.SplineCurve([[0.17, 1.11], [0.172, 1.2], [0.192, 1.35], [0.226, 1.49], [0.21, 1.59], [0.12, 1.665]].map(p => new THREE.Vector2(...p))).getPoints(36), 72, 0.62, TAU - 1.24), coat); upper.scale.z = 0.78;
  for (const s of [-1, 1]) tube(body, [V(s * 0.108, 1.12, 0.105), V(s * 0.12, 1.35, 0.132), V(s * 0.122, 1.55, 0.134), V(s * 0.085, 1.66, 0.075)], 0.012, brass);
  const collar = add(body, new THREE.CylinderGeometry(0.135, 0.09, 0.13, 48, 1, true, 0.7, TAU - 1.4), coat, 0, 1.7, -0.01); collar.scale.z = 0.9;
  // Belt, buckle, pouches, d20.
  add(body, ring(0.2, 0.018), leather, 0, 1.06, 0, Math.PI / 2).scale.set(1, 0.78, 1);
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
  const hR = hand(body, skin, 1, { curl: 1.0, scale: 1.1 }); hR.position.copy(wR); hR.rotation.set(2.7, 0.3, 0.35);
  const eL = V(-0.37, 1.3, 0.05), wL = V(-0.46, 1.25, 0.31);
  arm(V(-0.215, 1.545, 0), eL, wL, -1);
  const hL = hand(body, skin, -1, { curl: 0.2, spread: 0.18, scale: 1.1 }); hL.position.copy(wL); hL.rotation.set(-1.75, 0, 0);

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
  add(head, headGeometry(), skin).scale.setScalar(0.136);
  add(head, new THREE.SphereGeometry(0.126, 32, 24, Math.PI / 2 - 0.02, 1.35, 0.95, 1.0), new THREE.MeshPhysicalMaterial({ color: 0xff8a35, emissive: 0xff5a00, emissiveIntensity: 0.45, roughness: 0.25, clearcoat: 1, side: THREE.DoubleSide }), 0, 0.005, 0.008).rotation.y = Math.PI / 2 + 0.22;
  for (const s of [-1, 1]) add(head, ball(0.014), s > 0 ? light : hair, s * 0.04, 0.008, s > 0 ? 0.121 : 0.104);
  const beard = add(head, new THREE.ConeGeometry(0.028, 0.09, 20), hair, 0, -0.165, 0.092, Math.PI + 0.25); beard.scale.z = 0.7;
  for (const s of [-1, 1]) tube(head, [V(s * 0.004, -0.045, 0.122), V(s * 0.03, -0.05, 0.12), V(s * 0.055, -0.035, 0.108)], 0.006, hair);
  const mane = add(head, new THREE.SphereGeometry(0.13, 32, 24, 0, TAU, 0, Math.PI * 0.72), hair, 0, -0.005, -0.028); mane.scale.set(0.92, 1.1, 0.94);
  const hat = group(head, 0, 0.075, -0.01); hat.rotation.set(-0.16, 0, -0.13);
  const brimGeometry = new THREE.LatheGeometry([[0.1, 0.0], [0.17, 0.0], [0.25, 0.012], [0.256, 0.018], [0.25, 0.024], [0.17, 0.014], [0.1, 0.016]].map(p => new THREE.Vector2(...p)), 72);
  { const p = brimGeometry.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), r = Math.hypot(x, p.getZ(i)); p.setY(i, p.getY(i) + Math.max(0, r - 0.12) * (x / r) ** 2 * 0.75); } brimGeometry.computeVertexNormals(); }
  add(hat, brimGeometry, cloth(0x7a2f14));
  add(hat, lathe([[0.122, 0.0], [0.12, 0.05], [0.108, 0.11], [0.07, 0.135], [0, 0.125]]), cloth(0x7a2f14));
  add(hat, cyl(0.1235, 0.125, 0.028), brass, 0, 0.022, 0);
  tube(hat, [V(-0.115, 0.03, 0.02), V(-0.17, 0.16, -0.03), V(-0.2, 0.25, -0.14), V(-0.17, 0.27, -0.27)], 0.004, light);
  for (let i = 0; i < 22; i++) {
    const k = i / 21, p = new THREE.CatmullRomCurve3([V(-0.115, 0.03, 0.02), V(-0.17, 0.16, -0.03), V(-0.2, 0.25, -0.14), V(-0.17, 0.27, -0.27)]).getPoint(0.12 + k * 0.88);
    for (const s of [-1, 1]) { const f = add(hat, ball(0.03, 10, 8), std(0xff9a4a, 0.8), p.x + s * 0.017, p.y - 0.006, p.z, 0.6, s * 0.5, s * 0.6); f.scale.set(0.95 * Math.sin(0.35 + k * 2.4), 0.16, 0.42); }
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
    head.rotation.y = 0.22 + Math.sin(t * 0.6) * 0.1;
    waves.forEach((w, i) => { const k = (t * 0.35 + i / 5) % 1; w.position.y = 0.26 + k * 0.6; w.scale.setScalar(0.9 + k * 1.7); w.material.opacity = 0.75 * (1 - k) * Math.min(1, k * 6); });
    cards.forEach((c, i) => { const a = (i - 2) * 0.34; c.position.set(-0.5 + Math.sin(a) * 0.36, 1.3 + Math.cos(a) * 0.3 + Math.sin(t * 1.4 + i) * 0.018, 0.4 - Math.abs(i - 2) * 0.012); c.rotation.set(-0.12, 0.12 + Math.sin(t * 0.9 + i) * 0.12, -a); });
    d20.rotation.set(t * 0.5, t * 0.7, 0);
  };
}

// ---------- 4. The Architect ----------
function buildArchitect(root) {
  const robe = cloth(0x1f6574), under = cloth(0xd8dfd6), deep = cloth(0x123c47), skin = std(0x93a8a8, 0.55);
  const silver = std(0xcfe3e6, 0.22, 0.95), light = glow(0x3fe0ff, 2);

  const body = group(root);
  add(body, drape([[0.15, 1.12], [0.19, 0.95], [0.27, 0.6], [0.37, 0.22], [0.43, 0.015]], { folds: 12, depth: 0.05, seed: 0.4 }), robe).scale.z = 0.86;
  add(body, drape([[0.15, 1.1], [0.185, 0.95], [0.26, 0.6], [0.355, 0.22], [0.41, 0.01]], { folds: 10, depth: 0.03, seed: 2 }), under).scale.z = 0.85;
  const chest = add(body, lathe([[0.15, 1.08], [0.15, 1.18], [0.175, 1.34], [0.215, 1.49], [0.205, 1.585], [0.12, 1.665], [0.07, 1.7]]), robe); chest.scale.z = 0.74;
  const mantle = add(body, drape([[0.09, 1.69], [0.2, 1.63], [0.285, 1.5], [0.31, 1.36]], { folds: 9, depth: 0.022, seed: 1.2 }), deep); mantle.scale.z = 0.78;
  add(body, ring(0.155, 0.022), silver, 0, 1.11, 0, Math.PI / 2).scale.set(1, 0.76, 1);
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
    limb(body, el.clone().lerp(wr, 0.4), wr, [0.035, 0.036, 0.027], skin);
    const h = hand(body, skin, s, { curl: 0.25, spread: 0.12, scale: 1.1 }); h.position.copy(wr); h.rotation.set(-2.3, 0, s * -0.35);
  }
  const query = group(body, 0, 1.38, 0.42);
  const prism = add(query, new THREE.OctahedronGeometry(0.05), new THREE.MeshPhysicalMaterial({ color: 0xbff6ff, emissive: 0x26c9ec, emissiveIntensity: 0.9, roughness: 0.05, clearcoat: 1, flatShading: true }));
  prism.scale.y = 1.45;
  const queryHalo = halo(0x3fe0ff, 0.55); query.add(queryHalo);
  const lamp = new THREE.PointLight(0x3fe0ff, 0.25, 1.4); query.add(lamp);

  // Hood and face.
  limb(body, V(0, 1.6, 0), V(0, 1.77, 0.02), [0.06, 0.05, 0.05], skin);
  const head = group(body, 0, 1.86, 0.025); head.rotation.x = 0.1;
  add(head, headGeometry(), skin).scale.setScalar(0.134);
  for (const s of [-1, 1]) tube(head, [V(s * 0.02, 0.0, 0.114), V(s * 0.041, -0.009, 0.112), V(s * 0.062, 0.002, 0.1)], 0.0032, deep);
  const third = add(head, new THREE.OctahedronGeometry(0.016), light, 0, 0.075, 0.121); third.scale.y = 1.5;
  const thirdHalo = halo(0x3fe0ff, 0.2, 0.8); thirdHalo.position.set(0, 0.075, 0.14); head.add(thirdHalo);
  const hood = add(head, new THREE.SphereGeometry(0.178, 56, 40, Math.PI / 2 + 0.62, TAU - 1.24, 0, Math.PI * 0.86), robe, 0, 0.0, -0.022); hood.scale.set(0.92, 1.16, 1.02);
  const rim = []; for (let i = 0; i <= 24; i++) { const th = 0.0 + (i / 24) * Math.PI * 0.86; rim.push(V(Math.sin(0.62) * Math.sin(th) * 0.178 * 0.92, Math.cos(th) * 0.178 * 1.16, Math.cos(0.62) * Math.sin(th) * 0.178 * 1.02 - 0.022)); }
  tube(head, rim, 0.0065, silver, 60); tube(head, rim.map(p => V(-p.x, p.y, p.z)), 0.0065, silver, 60);

  // Orrery halo and the four archetypes.
  const orrery = group(body, 0, 1.93, -0.2);
  const rings = [0.34, 0.41, 0.48].map((r, i) => {
    const g = group(orrery);
    add(g, ring(r, 0.007, 96), i === 1 ? light : silver);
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
    g.fillStyle = '#3a3b3f'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#54565c';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 4 < 2) g.fillRect(x * 8, y * 8, 8, 7);
  }, 7);
  const carbon = new THREE.MeshPhysicalMaterial({ map: weave, roughness: 0.45, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.25 });
  const plate = std(0x6d6a66, 0.42, 0.65), rust = std(0x9c4a22, 0.62, 0.45), dark = std(0x232326, 0.55, 0.5), chrome = std(0xc9c7c2, 0.18, 1);
  const ember = glow(0xff4a10, 2.6), amber = glow(0xffb020, 2.2), rubber = std(0x17171a, 0.9);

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
  const lamp = new THREE.PointLight(0xff5a1a, 0.4, 1.4); lamp.position.set(0, 1.4, 0.45); body.add(lamp);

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
    const top = add(p, shellG, plate, 0, -0.035, 0); top.scale.set(0.95, 0.85, 1.12); top.material = std(0x6d6a66, 0.42, 0.65, { side: THREE.DoubleSide });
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
  const head = group(body, 0, 1.79, 0.02);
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
    const k = 0.5 + 0.5 * Math.sin(t * 2.2); core.material.emissiveIntensity = 1.1 + k * 0.7; coreHalo.material.opacity = 0.42 + k * 0.25; lamp.intensity = 0.25 + k * 0.3;
    smoke.forEach(({ m, s, o }) => { const q = (t * 0.22 + o) % 1; m.position.set(s * 0.13 + Math.sin(q * 5 + o * 9) * 0.03, 1.88 + q * 0.45, -0.25 - q * 0.08); m.scale.setScalar(0.06 + q * 0.16); m.material.opacity = 0.4 * (1 - q); });
  };
}

// ---------- 6. The Editor ----------
function buildEditor(root) {
  const porcelain = ceramic(0xdadfe8), coat = cloth(0xc3cad8), trim = std(0xc3cad6, 0.4, 0.3), ink = std(0x0e1118, 0.35, 0.1);
  const light = glow(0x2f74ff, 2.4), steel = std(0xdfe4ec, 0.18, 0.9);

  for (const s of [-1, 1]) {
    limb(root, V(s * 0.085, 1.0, 0), V(s * 0.09, 0.56, 0.01), [0.08, 0.078, 0.052], coat);
    limb(root, V(s * 0.09, 0.56, 0.01), V(s * 0.09, 0.08, 0), [0.052, 0.054, 0.034], coat);
    const shoe = add(root, ball(0.055), porcelain, s * 0.09, 0.045, 0.045); shoe.scale.set(0.8, 0.8, 1.9);
  }
  const body = group(root);
  // Long tunic with a perfectly centred opening.
  const skirt = add(body, drape([[0.135, 1.12], [0.182, 0.98], [0.21, 0.72], [0.262, 0.26]], { folds: 6, depth: 0.014, open: 0.16, seed: Math.PI / 2 }), coat); skirt.scale.z = 0.78;
  const torso = add(body, lathe([[0.13, 1.08], [0.13, 1.17], [0.155, 1.34], [0.195, 1.49], [0.187, 1.58], [0.1, 1.655], [0.062, 1.69]]), coat); torso.scale.z = 0.7;
  const yoke = add(body, lathe([[0.2, 1.47], [0.206, 1.53], [0.19, 1.6], [0.11, 1.672], [0.075, 1.7]]), porcelain); yoke.scale.z = 0.73;
  add(body, new THREE.CylinderGeometry(0.082, 0.074, 0.115, 48, 1, true, 0.2, TAU - 0.4), new THREE.MeshPhysicalMaterial({ color: 0xdadfe8, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), 0, 1.735, 0.005);
  tube(body, [V(0, 1.6, 0.13), V(0, 1.47, 0.147), V(0, 1.3, 0.112), V(0, 1.12, 0.098)], 0.0045, light);
  add(body, ring(0.135, 0.013), trim, 0, 1.12, 0, Math.PI / 2).scale.set(1, 0.74, 1);
  add(body, box(0.044, 0.044, 0.014, 0.005), light, 0, 1.12, 0.103);
  // Redaction stripes on the breast.
  for (let i = 0; i < 3; i++) add(body, box([0.075, 0.05, 0.064][i], 0.011, 0.006, 0.002), ink, 0.09, 1.45 - i * 0.021, 0.132 - i * 0.004, -0.1, 0.45);

  for (const s of [-1, 1]) {
    const sh = V(s * 0.19, 1.55, 0), el = V(s * 0.245, 1.27, -0.02), wr = V(s * 0.24, 1.0, 0.06);
    const cap = add(body, ball(0.068), porcelain, sh.x, sh.y, 0); cap.scale.set(1, 0.95, 0.95);
    limb(body, sh, el, [0.055, 0.053, 0.044], coat); limb(body, el, wr, [0.045, 0.047, 0.04], coat);
    add(body, cyl(0.046, 0.044, 0.03), porcelain, wr.x, wr.y + 0.015, wr.z - 0.004, -0.28);
    add(body, ring(0.056, 0.005), light, s * 0.225, 1.43, -0.006, Math.PI / 2, 0, 0);
    const h = hand(body, porcelain, s, { curl: 0.18, spread: 0.02, scale: 1.05 }); h.position.copy(wr); h.rotation.set(-0.15, s * Math.PI / 2, 0);
  }
  // Faceless head, censored anyway.
  add(body, cyl(0.045, 0.05, 0.12), porcelain, 0, 1.73, 0);
  const head = group(body, 0, 1.895, 0.01);
  add(head, headGeometry({ nose: 0, sockets: 0, jaw: 1.1 }), porcelain).scale.set(0.132, 0.146, 0.132);
  const bar = add(head, box(0.27, 0.05, 0.022, 0.003), ink, 0, 0.022, 0.148);
  add(head, ring(0.142, 0.0025, 72), light, 0, 0.022, 0, Math.PI / 2).scale.set(0.84, 0.94, 1);

  // Surveillance drones with scan cones.
  const drones = Array.from({ length: 3 }, () => {
    const d = group(root); const shell = add(d, ball(0.062), porcelain); shell.scale.y = 0.86;
    add(d, ring(0.076, 0.007), steel, 0, 0, 0, Math.PI / 2); add(d, cyl(0.028, 0.032, 0.022), ink, 0, 0, 0.055, Math.PI / 2); add(d, ball(0.017), light, 0, 0, 0.062);
    for (const s of [-1, 1]) add(d, box(0.05, 0.007, 0.03, 0.003), steel, s * 0.1, 0, 0);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.2, 0.7, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0x3f7dff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }));
    cone.position.z = 0.42; cone.rotation.x = -Math.PI / 2; d.add(cone);
    return d;
  });
  add(root, ring(0.6, 0.004, 96), light, 0, 0.01, 0, Math.PI / 2);
  for (let i = 0; i < 4; i++) add(root, box(0.1, 0.004, 0.012, 0.001), ink, Math.cos(i * TAU / 4) * 0.6, 0.012, Math.sin(i * TAU / 4) * 0.6, 0, -i * TAU / 4);

  const focus = V(0, 1.6, 0);
  return t => {
    body.position.y = Math.sin(t * 0.8) * 0.004;
    bar.position.z = 0.148 + Math.sin(t * 0.8) * 0.004;
    drones.forEach((d, i) => { const a = t * 0.3 + (i / 3) * TAU; d.position.set(Math.cos(a) * 0.62, 2.16 + Math.sin(t * 0.9 + i * 2.1) * 0.05, Math.sin(a) * 0.62); d.lookAt(d.parent.localToWorld(focus.clone())); });
  };
}

// ---------- roster ----------
// field: backdrop [centre, edge]. ink: 'light' or 'dark' text on that field.
export const FACTIONS = [
  { id: 'incubator', name: 'The Incubator', role: 'Bioforge Race', copy: 'Augmented human birthing tech from ceramic eggs. Circuit veins pulse beneath skin.', field: ['#7d9a6c', '#2f4a35'], ink: 'light', accent: '#39f58a', build: buildIncubator },
  { id: 'spinner', name: 'The Spinner', role: 'Nanofilament Weaver', copy: 'Wrist spinnerets fire invisible nanotubes. Looks like magic, but it’s engineering.', field: ['#7a6bb8', '#2e2654'], ink: 'light', accent: '#c9b0ff', build: buildSpinner },
  { id: 'larper', name: 'The Larper', role: 'AI Voice Bard', copy: 'Works in illusion and fantasy. Rolls dice, reads tarot, consults numerology and divination for their next move. Wields an AI voice synthesizer that can speak in any voice, make any sound.', field: ['#d98a4a', '#6e2a12'], ink: 'light', accent: '#ffb36b', build: buildLarper },
  { id: 'architect', name: 'The Architect', role: 'Jungian Tech-Cleric', copy: 'Prayers are queries to the collective unconscious. Jungian archetypes as ability trees.', field: ['#4d9aa3', '#103d49'], ink: 'light', accent: '#7fe9ff', build: buildArchitect },
  { id: 'luddite', name: 'The Luddite', role: 'Anti-AI Saboteur', copy: 'Carbon-fibre exo-plate over rejectionist doctrine. Respirator mask, jammer rigs, reactor-core sternum. Pulls the plug on things that think too fast. Protected species.', field: ['#a08c7a', '#3a2f2a'], ink: 'light', accent: '#ff8a4a', build: buildLuddite },
  { id: 'editor', name: 'The Editor', role: 'Censorate Order', copy: 'Pristine, symmetric, featureless. Surveillance drones orbit. Everything curated.', field: ['#dfe6f0', '#93a4c0'], ink: 'dark', accent: '#1d55d6', build: buildEditor }
];
