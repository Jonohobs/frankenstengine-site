// The 3D stage: what is on the slab and what can be done to it. It takes positions from
// -1 to 1 and never asks whether they came from a hand, a mouse or a headset.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as Clay from './clay.js';
import { STARTERS, clayLook } from './models.js';

const SCULPT = new Set(['pull', 'puff', 'push', 'smooth']);
const MOST_PIECES = 40;

export function createStage(canvas, say) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#15131c');
  scene.fog = new THREE.Fog('#15131c', 11, 24);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  const key = new THREE.DirectionalLight('#ffe2c4', 2.6);
  key.position.set(3, 6, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); key.shadow.radius = 6; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
  const rim = new THREE.DirectionalLight('#35c6e6', 2.2); rim.position.set(-5, 3, -5);
  const warm = new THREE.DirectionalLight('#f97316', 1.1); warm.position.set(5, 1, -4);
  scene.add(key, rim, warm);

  const steel = new THREE.MeshStandardMaterial({ color: '#59606f', roughness: 0.42, metalness: 0.75 });
  const slab = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.16, 96), steel);
  slab.position.y = -1.86; slab.receiveShadow = true;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.07, 16, 96), steel); lip.rotation.x = Math.PI / 2; lip.position.y = -1.78;
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 3, 48), steel); leg.position.y = -3.4;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshStandardMaterial({ color: '#1d1a26', roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -4.8;
  scene.add(slab, lip, leg, floor);

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
  const HOME = { theta: 0.42, phi: 1.36, radius: 7.6 };
  const view = { ...HOME };
  const focus = new THREE.Vector3(0, -0.25, 0);
  const bench = new THREE.Group(); scene.add(bench);
  const ray = new THREE.Raycaster();
  const loader = new GLTFLoader();
  let selected = null; let session = null; let brushSize = 0.5;
  let tweens = []; const undoList = [];

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffd9b8', transparent: true, opacity: 0.8, depthTest: false }));
  ring.visible = false; ring.renderOrder = 9; scene.add(ring);

  const partOf = (o) => { while (o && o.parent !== bench) o = o.parent; return o; };
  const meshesIn = (part) => { const list = []; part.traverse((o) => { if (o.isMesh) list.push(o); }); return list; };
  const aim = (x, y) => { ray.setFromCamera({ x, y }, camera); return ray.ray; };

  function pick(x, y) {
    aim(x, y);
    const hit = ray.intersectObjects(bench.children, true)[0];
    return hit ? { part: partOf(hit.object), mesh: hit.object, point: hit.point } : null;
  }
  // Hands are less exact than a mouse, so a near miss still counts.
  function nearest(x, y, reach = 0.35) {
    let best = null; const v = new THREE.Vector3();
    for (const part of bench.children) {
      part.getWorldPosition(v).project(camera);
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < reach && (!best || d < best.d)) best = { part, d };
    }
    return best?.part || null;
  }

  function select(part) {
    selected = part;
    if (!part) return;
    for (const m of meshesIn(part)) if (m.material.emissive) {
      m.userData.glow ??= m.material.emissive.clone();
      tweens.push({ t: 0, time: 0.45, step: (k) => m.material.emissive.copy(m.userData.glow).lerp(new THREE.Color('#ff8a3c'), 0.35 * (1 - k)) });
    }
  }

  // --- undo -----------------------------------------------------------------
  const settle = () => { for (const t of tweens) t.step(1); tweens = []; };
  function remember(meshes = []) {
    return {
      selected,
      parts: bench.children.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() })),
      pose: bench.children.flatMap((o) => { const list = []; o.children.forEach((c) => c.traverse((n) => list.push([n, n.position.clone(), n.quaternion.clone()]))); return list; }),
      shapes: meshes.map((mesh) => ({ mesh, pos: mesh.geometry.attributes.position.array.slice() })),
    };
  }
  function restore(was) {
    settle();
    bench.clear();
    for (const { o, p, q, s } of was.parts) { bench.add(o); o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
    for (const [n, p, q] of was.pose) { n.position.copy(p); n.quaternion.copy(q); }
    for (const { mesh, pos } of was.shapes) { mesh.geometry.attributes.position.array.set(pos); reskin(mesh); }
    for (const [m, material] of was.looks || []) m.material = material;
    selected = was.selected;
  }
  const commit = (was) => { undoList.push(was); if (undoList.length > 40) undoList.shift(); };
  function undo() {
    const was = undoList.pop();
    if (was) { restore(was); say('Undone'); } else say('Nothing to undo');
  }

  // --- clay -----------------------------------------------------------------
  function asClay(mesh) {
    if (mesh.userData.weld) return mesh.userData.weld;
    const old = mesh.geometry; const n = old.attributes.position.count;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = old.attributes.position.getX(i); pos[i * 3 + 1] = old.attributes.position.getY(i); pos[i * 3 + 2] = old.attributes.position.getZ(i); }
    const g = old.clone();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    mesh.geometry = g;
    // Non-enumerable, so the exporter and .clone() leave it alone.
    Object.defineProperty(mesh.userData, 'weld', { value: Clay.weld(pos, g.index?.array), configurable: true });
    Clay.normals(pos, mesh.userData.weld, g.attributes.normal.array);
    return mesh.userData.weld;
  }
  function reskin(mesh) {
    const g = mesh.geometry;
    Clay.normals(g.attributes.position.array, mesh.userData.weld, g.attributes.normal.array);
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
    g.computeBoundingSphere(); g.boundingBox = null;
  }

  // --- held actions: begin, update, end --------------------------------------
  function begin(action, p) {
    end();
    if (action === 'camera') { session = { action, x: p.x, y: p.y, spread: p.spread, size: p.size, view: { ...view } }; return true; }
    const hit = pick(p.x, p.y);
    if (action === 'draw') {
      const plane = facing(hit ? hit.point : focus);
      session = { action, plane, points: [], was: remember() };
      update(p, 0);
      return true;
    }
    if (SCULPT.has(action)) {
      if (!hit) { say(p.hand ? 'Got your pinch. Slide it onto the model' : 'Point at the model first'); return false; }
      if (hit.mesh.isSkinnedMesh || hit.mesh.morphTargetInfluences?.length) { say('This one moves. Break it apart first, then sculpt the bits'); return false; }
      settle(); select(hit.part);
      asClay(hit.mesh);
      // Pulling takes along everything under the brush, so an eye stays in its socket.
      const near = action === 'pull' ? meshesIn(hit.part).filter((m) => m.isMesh && !m.isSkinnedMesh && !m.morphTargetInfluences?.length) : [hit.mesh];
      const grips = near.map((mesh) => {
        asClay(mesh);
        const { centre, radius } = local(mesh, hit.point);
        return { mesh, hits: Clay.brush(mesh.geometry.attributes.position.array, centre, radius) };
      }).filter((g) => g.hits.length);
      session = { action, mesh: hit.mesh, grips, was: remember(grips.map((g) => g.mesh)), plane: facing(hit.point), start: hit.point.clone() };
      return true;
    }
    if (action === 'puppet' && hit) {
      settle(); select(hit.part);
      const was = remember(); // before the animation stops, so undo returns to this very pose
      hit.part.userData.mixer?.timeScale !== undefined && (hit.part.userData.mixer.timeScale = 0);
      const string = attach(hit);
      session = { action, ...string, was, plane: facing(hit.point) };
      return true;
    }
    const part = hit?.part || nearest(p.x, p.y, p.hand ? 3 : 0.35) || (action === 'rotate' || action === 'scale' ? selected : null);
    if (!part) return false;
    settle(); select(part);
    session = {
      action, part, was: remember(), plane: facing(hit?.point || part.position), x: p.x, y: p.y, size: p.size || 0,
      pos: part.position.clone(), quat: part.quaternion.clone(), scale: part.scale.clone(),
    };
    session.start = aim(p.x, p.y).intersectPlane(session.plane, new THREE.Vector3());
    return true;
  }

  // Puppet: tie a string to whatever was grabbed. A limb with bones bends at its joints; a loose
  // bit, such as the monster's ear, just goes where it is taken.
  function attach({ part, mesh, point }) {
    let joint = mesh.parent;
    if (mesh.isSkinnedMesh) {
      const at = mesh.worldToLocal(point.clone()); const v = new THREE.Vector3(); let best = 0; let near = Infinity;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        const d = mesh.getVertexPosition(i, v).distanceToSquared(at);
        if (d < near) { near = d; best = i; }
      }
      const { skinIndex, skinWeight } = mesh.geometry.attributes; let k = 0;
      for (let c = 1; c < 4; c++) if (skinWeight.getComponent(best, c) > skinWeight.getComponent(best, k)) k = c;
      joint = mesh.skeleton.bones[skinIndex.getComponent(best, k)];
    }
    const joints = [];
    for (let j = joint; j?.isBone && joints.length < 3; j = j.parent) joints.push(j);
    if (joints.length > 1 && !joints.at(-1).parent?.isBone) joints.pop(); // leave the root planted
    if (joints.length) return { part, joints, hook: joints[0].worldToLocal(point.clone()) };
    const loose = mesh.parent === bench || meshesIn(part).length === 1 ? part : mesh;
    return { part, joints, loose, hook: loose.parent.worldToLocal(point.clone()), from: loose.position.clone() };
  }
  function tug(s, target) {
    if (s.loose) { s.loose.position.copy(s.from).add(s.loose.parent.worldToLocal(target.clone()).sub(s.hook)); return; }
    const [a, b, pivot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; const turn = new THREE.Quaternion(); const up = new THREE.Quaternion();
    for (let round = 0; round < 3; round++) for (const j of s.joints) {
      j.updateWorldMatrix(true, true); j.getWorldPosition(pivot);
      a.copy(s.hook); s.joints[0].localToWorld(a).sub(pivot); b.copy(target).sub(pivot);
      if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) continue;
      turn.setFromUnitVectors(a.normalize(), b.normalize()).slerp(new THREE.Quaternion(), 0.4);
      j.parent.getWorldQuaternion(up); // turn in world space, written back in the parent's space
      j.quaternion.premultiply(turn.premultiply(up.clone().invert()).multiply(up));
    }
  }

  const facing = (point) => new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), point);
  function local(mesh, point) {
    const centre = mesh.worldToLocal(point.clone());
    const s = mesh.getWorldScale(new THREE.Vector3());
    return { centre: centre.toArray(), radius: brushSize / ((Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3) };
  }

  function update(p, dt) {
    const s = session; if (!s) return;
    if (s.action === 'camera') {
      view.theta = s.view.theta - (p.x - s.x) * 2.2;
      view.phi = THREE.MathUtils.clamp(s.view.phi + (p.y - s.y) * 1.6, 0.25, 1.75);
      // One hand zooms by coming nearer or going back; small wobbles are ignored.
      if (s.size && p.size && !p.spread) {
        const k = Math.log(p.size / s.size); const steady = Math.sign(k) * Math.max(0, Math.abs(k) - 0.06);
        view.radius = THREE.MathUtils.clamp(s.view.radius * Math.exp(-steady * 1.6), 2.5, 16);
      }
      if (s.spread && p.spread) view.radius = THREE.MathUtils.clamp(s.view.radius * (s.spread / Math.max(p.spread, 0.05)), 2.5, 16);
      return;
    }
    const at = aim(p.x, p.y).intersectPlane(s.plane, new THREE.Vector3());
    if (s.action === 'draw') {
      // Clay lands on whatever is under the hand, and carries on level where there is nothing.
      const hit = pick(p.x, p.y);
      if (hit) s.plane = facing(hit.point);
      const spot = hit ? hit.point.addScaledVector(ray.ray.direction, -brushSize * 0.1) : at;
      if (!spot) return;
      const last = s.points.at(-1);
      if (!last || last.distanceTo(spot) > 0.07) { s.points.push(spot); stroke(s); }
      return;
    }
    if (s.mesh) { sculpt(s, p, at, dt); return; }
    s.changed = true;
    if (s.action === 'puppet' && s.hook) { if (at) tug(s, at); return; }
    if ((s.action === 'move' || s.action === 'puppet') && at && s.start) s.part.position.copy(s.pos).add(at.sub(s.start));
    if (s.action === 'depth') {
      const nearer = (s.size && p.size ? Math.log(p.size / s.size) * 3.2 : 0) + (s.size ? 0 : (s.y - p.y) * 3);
      s.part.position.copy(s.pos).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -THREE.MathUtils.clamp(nearer, -5, 4));
    }
    if (s.action === 'rotate') {
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (p.x - s.x) * 3.4)
        .multiply(new THREE.Quaternion().setFromAxisAngle(right, -(p.y - s.y) * 3.4));
      s.part.quaternion.copy(turn.multiply(s.quat));
    }
    if (s.action === 'scale') s.part.scale.copy(s.scale).multiplyScalar(THREE.MathUtils.clamp(Math.exp((p.y - s.y) * 1.8), 0.15, 6));
  }

  function sculpt(s, p, at, dt) {
    const pos = s.mesh.geometry.attributes.position.array;
    if (s.action === 'pull') {
      if (!at) return;
      for (const { mesh, hits } of s.grips) {
        const a = mesh.worldToLocal(s.start.clone()); const b = mesh.worldToLocal(at.clone());
        Clay.pull(mesh.geometry.attributes.position.array, hits, b.x - a.x, b.y - a.y, b.z - a.z);
        reskin(mesh);
      }
      s.changed = true; return;
    } else {
      aim(p.x, p.y);
      const hit = ray.intersectObject(s.mesh, false)[0];
      if (!hit) return;
      const { centre, radius } = local(s.mesh, hit.point);
      const hits = Clay.brush(pos, centre, radius);
      if (s.action === 'smooth') for (let i = 0; i < 3; i++) Clay.smooth(pos, hits, s.mesh.userData.weld, 0.55);
      else Clay.puff(pos, hits, s.mesh.geometry.attributes.normal.array, (s.action === 'puff' ? 1 : -1) * radius * 1.1 * Math.min(dt, 0.05));
    }
    s.changed = true;
    reskin(s.mesh);
  }

  function stroke(s) {
    const r = brushSize * 0.22;
    const cap = (at) => new THREE.SphereGeometry(r, 16, 12).translate(at.x, at.y, at.z);
    const bits = [cap(s.points[0])];
    if (s.points.length > 1) {
      const curve = new THREE.CatmullRomCurve3(s.points);
      bits.push(new THREE.TubeGeometry(curve, Math.min(s.points.length * 3, 400), r, 14), cap(s.points.at(-1)));
    }
    const g = mergeGeometries(bits);
    if (!s.line) { s.line = new THREE.Mesh(g, clayLook('#e2703a')); s.line.name = 'Drawn clay'; s.line.castShadow = true; scene.add(s.line); }
    else { s.line.geometry.dispose(); s.line.geometry = g; }
  }

  function end() {
    const s = session; session = null;
    if (!s) return;
    if (s.line) { scene.remove(s.line); centre(s.line); bench.add(s.line); commit(s.was); select(s.line); } else if (s.changed) commit(s.was);
  }
  function cancel() {
    const s = session; session = null;
    if (!s) return;
    if (s.action === 'camera') { Object.assign(view, s.view); return; }
    if (s.line) scene.remove(s.line);
    if (s.changed) restore(s.was);
  }
  function centre(mesh) {
    mesh.geometry.computeBoundingBox();
    const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    mesh.geometry.translate(-c.x, -c.y, -c.z); mesh.position.add(c);
  }

  // --- one-off actions -------------------------------------------------------
  function add(object, name) {
    end();
    const was = remember();
    const box = new THREE.Box3().setFromObject(object, true);
    const size = box.getSize(new THREE.Vector3()); const mid = box.getCenter(new THREE.Vector3());
    const part = new THREE.Group(); part.name = name || object.name || 'Model';
    object.position.sub(mid); part.add(object);
    part.scale.setScalar(2.9 / (Math.max(size.x, size.y, size.z) || 1));
    part.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh;
      o.material = Array.isArray(o.material) ? o.material[0].clone() : o.material.clone(); // so a colour change stays on this part
    });
    if (object.userData.clips?.length) { part.userData.mixer = new THREE.AnimationMixer(object); part.userData.clip = -1; }
    if (bench.children.length) part.position.x = [0, 2.1, -2.1][bench.children.length % 3];
    bench.add(part); commit(was); select(part);
    return part;
  }

  function open(buffer, name, folder = '') {
    return new Promise((ok, no) => loader.parse(buffer, folder, (gltf) => {
      let meshes = 0; gltf.scene.traverse((o) => { if (o.isMesh) meshes += 1; });
      if (!meshes) { no(new Error('There is no 3D shape in that file')); return; }
      gltf.scene.userData.clips = gltf.animations;
      const part = add(gltf.scene, name);
      ok(part);
    }, no));
  }

  function breakApart(part = selected) {
    if (!part || !bench.children.includes(part)) { say('Pick something to break first'); return; }
    end(); settle();
    const was = remember();
    scene.updateMatrixWorld(true);
    const v = new THREE.Vector3(); const jobs = [];
    for (const mesh of meshesIn(part)) {
      const g = mesh.geometry; const n = g.attributes.position.count;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3); }
      const w = Clay.weld(pos, g.index?.array);
      jobs.push({ mesh, pos, w, groups: Clay.pieces(w) });
    }
    let shell = false;
    if (jobs.length === 1 && jobs[0].groups.length === 1) { jobs[0].groups = Clay.shards(jobs[0].pos, jobs[0].w); shell = true; }
    // Biggest first across the whole model. Any crumbs past the limit stay together, mesh by mesh.
    const all = jobs.flatMap((job) => job.groups.map((tris) => ({ job, tris }))).sort((a, b) => b.tris.length - a.tris.length);
    const keep = all.slice(0, MOST_PIECES); const crumbs = new Map();
    for (const { job, tris } of all.slice(MOST_PIECES)) crumbs.set(job, (crumbs.get(job) || []).concat(tris));
    for (const [job, tris] of crumbs) keep.push({ job, tris });
    if (keep.length < 2) { say('That is already one simple piece'); return; }

    const middle = new THREE.Box3().setFromObject(part, true).getCenter(new THREE.Vector3());
    bench.remove(part);
    for (const { job, tris } of keep) {
      const piece = cut(job, tris, shell);
      bench.add(piece);
      const from = piece.position.clone(); const out = from.clone().sub(middle);
      if (out.lengthSq() < 1e-4) out.set(0, 0, 0.01);
      const to = from.clone().addScaledVector(out, 0.42).addScaledVector(out.clone().normalize(), 0.12);
      tweens.push({ t: 0, time: 0.7, step: (k) => piece.position.lerpVectors(from, to, 1 - (1 - k) ** 3) });
    }
    selected = null; commit(was);
    say(`Broken into ${keep.length} pieces. Grab any of them`);
  }

  function cut({ mesh, pos, w }, tris, shell) {
    const old = mesh.geometry.attributes; const map = new Map(); const index = [];
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const i = w.tris[t + k];
      if (!map.has(i)) map.set(i, map.size);
      index.push(map.get(i));
    }
    const g = new THREE.BufferGeometry(); const p = new Float32Array(map.size * 3);
    for (const [i, j] of map) { p[j * 3] = pos[i * 3]; p[j * 3 + 1] = pos[i * 3 + 1]; p[j * 3 + 2] = pos[i * 3 + 2]; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    for (const name of ['uv', 'uv1', 'color']) if (old[name]) {
      const size = old[name].itemSize; const data = new Float32Array(map.size * size);
      for (const [i, j] of map) for (let c = 0; c < size; c++) data[j * size + c] = old[name].getComponent(i, c);
      g.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    g.setIndex(index); g.computeVertexNormals();
    const material = mesh.material.clone();
    if (mesh.userData.glow) material.emissive.copy(mesh.userData.glow);
    if (shell) material.side = THREE.DoubleSide;
    const piece = new THREE.Mesh(g, material);
    piece.name = mesh.name || 'Piece'; piece.castShadow = piece.receiveShadow = true;
    centre(piece);
    return piece;
  }

  function animate(part = selected || bench.children[0]) {
    if (!part) return;
    const { mixer } = part.userData; const clips = part.children[0]?.userData.clips;
    if (!mixer) { part.userData.spin = !part.userData.spin; say(part.userData.spin ? 'Spinning. Do it again to stop' : 'Stopped'); return; }
    part.userData.clip = (part.userData.clip + 1) % clips.length;
    const next = clips[part.userData.clip];
    mixer.timeScale = 1; mixer.stopAllAction(); mixer.clipAction(next).play();
    say(`Playing “${next.name || `move ${part.userData.clip + 1}`}”`);
  }

  function edit(change) {
    if (!selected || !bench.children.includes(selected)) { say('Pick something first'); return; }
    end(); const was = remember(); change(selected); commit(was);
  }

  const once = {
    undo() { if (session) cancel(); else undo(); },
    break: () => breakApart(),
    animate: () => animate(),
    stop() { for (const p of bench.children) { p.userData.spin = false; p.userData.mixer?.stopAllAction(); } say('Stopped'); },
    bigger: () => edit((p) => p.scale.multiplyScalar(1.25)),
    smaller: () => edit((p) => p.scale.multiplyScalar(0.8)),
    delete: () => edit((p) => { bench.remove(p); selected = null; say('Deleted. Undo brings it back'); }),
    copy: () => edit((p) => {
      if (p.userData.mixer) { say('Models that move can’t be copied yet. Add another instead'); return; }
      const c = p.clone(true);
      c.traverse((o) => { if (o.isMesh) { o.geometry = o.geometry.clone(); o.material = o.material.clone(); o.userData = { ...(o.userData.glow && { glow: o.userData.glow }) }; } });
      c.position.x += 0.6; bench.add(c); select(c);
    }),
    zoomin() { view.radius = Math.max(2.5, view.radius * 0.75); say('Closer'); },
    zoomout() { view.radius = Math.min(16, view.radius * 1.33); say('Further back'); },
    reset() { Object.assign(view, HOME); say('View reset'); },
  };

  function colour(hex) {
    if (!selected) { say('Pick something first'); return; }
    const old = meshesIn(selected).map((m) => [m, m.material]);
    for (const [m] of old) { m.material = m.material.clone(); m.material.map = null; m.material.vertexColors = false; m.material.color.set(hex); }
    commit({ ...remember(), looks: old });
  }

  async function starter(id) {
    const s = STARTERS[id];
    if (s.make) return add(s.make());
    const r = await fetch(s.url);
    if (!r.ok) throw new Error(`Could not load ${s.name}`);
    return open(await r.arrayBuffer(), s.name);
  }

  async function exportGLB() {
    end(); settle();
    const clips = bench.children.flatMap((p) => p.children[0]?.userData.clips || []);
    // Clips and undo colours are for this page only: keep them out of the file's notes.
    const kept = []; bench.traverse((o) => { kept.push([o, o.userData]); o.userData = {}; });
    try { return await new GLTFExporter().parseAsync(bench, { binary: true, animations: clips, onlyVisible: true }); } finally { for (const [o, d] of kept) o.userData = d; }
  }

  // --- drawing the stage ------------------------------------------------------
  function hover(p, action) {
    const hit = (SCULPT.has(action) || action === 'draw') && !(session?.action === 'pull') ? pick(p.x, p.y) : null;
    ring.visible = Boolean(hit);
    if (hit) { ring.position.copy(hit.point); ring.quaternion.copy(camera.quaternion); ring.scale.setScalar(action === 'draw' ? brushSize * 0.22 : brushSize); }
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = w < h ? 52 : 36; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas); resize();
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1);
    tweens = tweens.filter((t) => { t.t = Math.min(t.t + dt / t.time, 1); t.step(t.t); return t.t < 1; });
    for (const p of bench.children) { p.userData.mixer?.update(dt); if (p.userData.spin) p.rotateY(dt * 1.4); }
    camera.position.setFromSphericalCoords(view.radius, view.phi, view.theta).add(focus); camera.lookAt(focus);
    renderer.render(scene, camera);
  });

  return {
    begin, update, end, cancel, once, colour, open, starter, exportGLB, hover, select,
    pickAt: (x, y) => { const h = pick(x, y); if (h) select(h.part); return Boolean(h); },
    zoom: (k) => { view.radius = THREE.MathUtils.clamp(view.radius * k, 2.5, 16); },
    setBrush: (r) => { brushSize = r; },
    forget: () => { undoList.length = 0; },
    clear: () => { end(); const was = remember(); bench.clear(); selected = null; commit(was); },
    get busy() { return Boolean(session); }, get holding() { return session?.action || null; },
    get parts() { return bench.children; }, get selected() { return selected; }, view, camera,
  };
}
