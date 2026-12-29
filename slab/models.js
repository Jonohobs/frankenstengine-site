// The models that come with the page. The clay ones are made here from one squashed-sphere shape.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// power 2 is a ball; higher is boxier. Even triangles all over, so every bit can be sculpted.
function lump(w, h, d, power = 2, detail = 16) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = (Math.abs(x) ** power + Math.abs(y) ** power + Math.abs(z) ** power) ** (1 / power);
    p.setXYZ(i, (x / n) * w / 2, (y / n) * h / 2, (z / n) * d / 2);
  }
  g.computeVertexNormals();
  return g;
}

export const clayLook = (colour) => new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.62, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.55 });
const metal = () => new THREE.MeshStandardMaterial({ color: '#b9bec9', roughness: 0.28, metalness: 0.95 });

export function clay() {
  const m = new THREE.Mesh(lump(2, 2, 2, 2, 42), clayLook('#e2703a'));
  m.name = 'Clay';
  return m;
}

export function monster() {
  const all = new THREE.Group(); all.name = 'Monster';
  const add = (name, geo, look, x, y, z, turn = 0) => {
    const m = new THREE.Mesh(geo, look); m.name = name; m.position.set(x, y, z); m.rotation.z = turn; all.add(m); return m;
  };
  const skin = '#7fae6a'; const dark = '#231f2b';
  add('Head', lump(1.5, 1.7, 1.3, 4.5, 30), clayLook(skin), 0, 0.35, 0);
  add('Hair', lump(1.6, 0.5, 1.42, 5, 18), clayLook(dark), 0, 1.16, -0.02);
  for (const x of [-0.5, -0.17, 0.17, 0.5]) add('Fringe', lump(0.3, 0.42, 0.2, 3), clayLook(dark), x, 0.93, 0.63);
  add('Brow', lump(1.3, 0.26, 0.36, 4), clayLook('#6d9a5a'), 0, 0.62, 0.6);
  for (const s of [-1, 1]) {
    add('Eye', lump(0.4, 0.36, 0.3), clayLook('#f4eeda'), s * 0.34, 0.4, 0.62);
    add('Pupil', lump(0.14, 0.16, 0.1), clayLook('#17141c'), s * 0.32, 0.39, 0.77);
    add('Ear', lump(0.24, 0.42, 0.3, 2.6), clayLook(skin), s * 0.8, 0.3, 0);
    add('Bolt', lump(0.52, 0.2, 0.2, 5), metal(), s * 0.62, -0.62, 0.05);
    add('Bolt head', lump(0.14, 0.38, 0.38, 6), metal(), s * 0.9, -0.62, 0.05);
    add('Shoulder', lump(0.95, 0.72, 0.95, 2.6, 18), clayLook('#3a3f55'), s * 0.72, -1.12, 0);
  }
  add('Nose', lump(0.26, 0.36, 0.34, 2.6), clayLook('#8bbb75'), 0, 0.12, 0.72);
  add('Mouth', lump(0.72, 0.09, 0.12, 4), clayLook('#3c2430'), 0.02, -0.18, 0.64, 0.05);
  add('Tooth', lump(0.11, 0.15, 0.1, 5), clayLook('#f4eeda'), 0.2, -0.12, 0.68);
  add('Neck', lump(0.86, 0.6, 0.8, 4), clayLook('#6d9a5a'), 0, -0.62, 0);
  add('Jacket', lump(1.7, 0.95, 1.05, 3.4, 22), clayLook('#3a3f55'), 0, -1.22, 0);
  add('Scar', lump(0.46, 0.05, 0.08, 4), clayLook('#4d3138'), 0.42, 0.79, 0.655, -0.5);
  for (const i of [-1, 0, 1]) add('Stitch', lump(0.04, 0.16, 0.07, 4), clayLook('#4d3138'), 0.42 + i * 0.12, 0.79 - i * 0.065, 0.67, -0.5);
  return all;
}

export const STARTERS = {
  clay: { label: 'Clay ball', make: clay },
  monster: { label: 'Monster', make: monster },
  robot: { label: 'Robot (moves)', url: new URL('./models/robot.glb', import.meta.url).href, name: 'Robot' },
  fox: { label: 'Fox (moves)', url: new URL('./models/fox.glb', import.meta.url).href, name: 'Fox' },
};
