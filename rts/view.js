// Draws the battle. Reads the sim, never changes it.
import * as T from './vendor/three.js';
import { UNITS, HALF, AID, CAPTURE_RADIUS, CAPTURE_TIME, ITEMS, BELT, HIGH, rampOf, heightAt } from './data.js';

export const ALLY = 0x22c55e;
export const FOE = 0xef4444;
const teamColor = (team) => (team === 'A' ? ALLY : team === 'B' ? FOE : 0x8d8aa8);

export const LOOK = {
  saboteur: { model: 'soldier', height: 2, run: 'Run_Gun', idle: 'Idle_Shoot', shoot: 'Idle_Shoot', stride: 5.4, muzzle: [0.35, 1.05, 1.2] },
  breaker: { model: 'mech', height: 3.1, run: 'Walk', idle: 'Idle', shoot: 'Shoot_Big', stride: 3, muzzle: [0.9, 2.4, 1.1] },
  luddite: { model: 'ninja_brute', height: 2.5, run: 'Run', idle: 'Idle', shoot: 'Punch', stride: 5, muzzle: [0.4, 1.3, 1] },
  spinner: { model: 'hooded_adventurer', height: 1.95, run: 'Run_Shoot', idle: 'Idle_Gun_Pointing', shoot: 'Idle_Gun_Shoot', stride: 6, muzzle: [0.2, 1.4, 1], gun: 'blaster_n' },
  architect: { model: 'monarch', height: 2.05, run: 'Run_Shoot', idle: 'Idle_Gun_Pointing', shoot: 'Idle_Gun_Shoot', stride: 6, muzzle: [0.2, 1.45, 1], gun: 'blaster_d' },
  editor: { model: 'robot_flyer_gun', height: 2.7, run: 'Run', idle: 'Idle', shoot: 'Shoot', death: 'Dead', stride: 4, muzzle: [0, 2, 1.2] },
  sentry: { model: 'robot_gunner', height: 1.9, run: 'Run', idle: 'Idle', shoot: 'Shoot', stride: 5, muzzle: [0, 1.55, 1] },
  stalker: { model: 'robot_walker', height: 1.6, run: 'Run', idle: 'Idle', shoot: 'Attack', stride: 6, muzzle: [0, 0.9, 0.9] },
  warden: { model: 'robot_large', height: 2.6, run: 'Walk', idle: 'Idle', shoot: 'Shoot', stride: 2.6, muzzle: [0, 1.6, 1.2] },
  scavenger: { model: 'worker', height: 1.8, run: 'Man_Run', idle: 'Man_Idle', shoot: 'Man_Punch', death: 'Man_Death', stride: 4.6, back: [1.15, -0.32] },
  courier: { model: 'worker', height: 1.6, run: 'Man_Run', idle: 'Man_Idle', shoot: 'Man_Idle', death: 'Man_Death', stride: 6, tint: 0x67e8f9 },
  hauler: { model: 'robot_flyer', height: 1.3, lift: 0.5, run: 'Run', idle: 'Idle', shoot: 'Attack', death: 'Dead', stride: 5, back: [0.55, 0] },
  workshop: { model: 'building_c', fit: [4.2, 3, 4.4] },
  depot: { model: 'generator', height: 2 },
  foundry: { model: 'building_e', fit: [5.2, 2.9, 4.4] },
  uplink: { model: 'satellite_dish', height: 3.4 },
  reactor: { model: 'generator_large', height: 1.9 },
  projector: { model: 'generator', height: 1.5 },
  larper: { model: 'hooded_adventurer', height: 2.05, run: 'Run_Shoot', idle: 'Idle_Gun_Pointing', shoot: 'Idle_Gun_Shoot', stride: 6, muzzle: [0.2, 1.45, 1], gun: 'blaster_n', tint: 0xffa35c },
  wall: { model: 'barrels', fit: [2.8, 1.5, 2.2] },
  turret: { model: 'turret_double', height: 2.1, muzzle: [0, 1.6, 1.3] },
  hq: { model: 'hangar', height: 4 },
};
const PROPS = ['truck_flat', 'generator_large', 'generator', 'satellite_dish', 'barrels', 'rock_large', 'rock_tall', 'crystal_rock', 'blaster_d', 'blaster_h', 'blaster_n'];

const ramp = new T.DataTexture(new Uint8Array([105, 185, 255]), 3, 1, T.RedFormat);
ramp.minFilter = ramp.magFilter = T.NearestFilter;
ramp.needsUpdate = true;
export const toon = (color, extra) => new T.MeshToonMaterial({ color, gradientMap: ramp, ...extra });
const glow = (color, opacity = 1, extra) => new T.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1, ...extra });

export class View {
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene();
    this.scene.background = new T.Color(0x171030);
    this.scene.fog = new T.Fog(0x2a1c4d, 60, 190);
    this.camera = new T.PerspectiveCamera(50, 1, 0.05, 400);
    this.scene.add(this.camera);
    this.units = new Map();
    this.fading = [];
    this.fx = [];
    this.models = {};
    this.selected = new Set();
    this.eyes = null; // the unit the player is driving
    this.ghosts = {};
    this.domes = new Map();
    this.hidden = null; // the unit whose eyes we're behind
    this.v = new T.Vector3();
  }

  async load(progress) {
    const loader = new T.GLTFLoader();
    loader.setMeshoptDecoder(T.MeshoptDecoder);
    const names = [...new Set([...Object.values(LOOK).map((l) => l.model), ...PROPS])];
    let done = 0;
    await Promise.all(names.map(async (name) => {
      const gltf = await loader.loadAsync(`assets/models/${name}.glb`);
      this.models[name] = this.prepare(gltf);
      progress(++done / names.length);
    }));
    this.buildWorld();
  }

  /** Toon-shade a model, and measure it so it can be scaled and stood on its own centre. */
  prepare({ scene, animations }) {
    const box = new T.Box3().setFromObject(scene, true);
    const size = box.getSize(new T.Vector3());
    const mid = box.getCenter(new T.Vector3());
    const done = new Map();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (!done.has(m)) {
        done.set(m, toon(m.color, { map: m.map, emissive: m.emissive, emissiveMap: m.emissiveMap, vertexColors: m.vertexColors, side: m.side }));
      }
      o.material = done.get(m);
      o.castShadow = o.receiveShadow = true;
      if (o.isSkinnedMesh) o.frustumCulled = false;
    });
    // Animated models already stand on their own feet; kit pieces have their origin at a corner.
    if (!animations.length) scene.position.sub(new T.Vector3(mid.x, box.min.y, mid.z));
    const root = new T.Group();
    root.add(scene);
    return { root, size, animations };
  }

  make(name, { height, fit, tint } = {}) {
    const m = this.models[name];
    const o = T.cloneSkinned(m.root);
    if (fit) o.scale.set(fit[0] / m.size.x, fit[1] / m.size.y, fit[2] / m.size.z);
    else if (height) o.scale.setScalar(height / m.size.y);
    if (tint) o.traverse((c) => { if (c.isMesh) { c.material = c.material.clone(); c.material.color.multiply(new T.Color(tint)); } });
    return o;
  }

  buildWorld() {
    const s = this.scene;
    s.add(new T.HemisphereLight(0xc9b8ff, 0x3b2a63, 1.7));
    this.sun = new T.DirectionalLight(0xfff1dd, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.14;
    s.add(this.sun, this.sun.target);

    const ground = new T.Mesh(new T.PlaneGeometry(HALF * 2, HALF * 2), toon(0xffffff, { map: groundTexture(this.renderer) }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    const beyond = new T.Mesh(new T.CircleGeometry(230, 48), toon(0x2c2050));
    beyond.rotation.x = -Math.PI / 2;
    beyond.position.y = -0.08;
    s.add(ground, beyond);

    const sky = new T.Mesh(new T.SphereGeometry(300, 24, 12), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'varying float h; void main(){ vec3 c = mix(vec3(.93,.42,.23), vec3(.36,.17,.5), smoothstep(-.02,.16,h)); c = mix(c, vec3(.06,.04,.16), smoothstep(.1,.6,h)); gl_FragColor = vec4(c,1.); }',
    }));
    s.add(sky);
    const stars = new Float32Array(900);
    for (let i = 0; i < stars.length; i += 3) {
      const a = Math.random() * 6.283, e = 0.25 + Math.random() * 1.2;
      stars.set([Math.cos(a) * Math.cos(e) * 280, Math.sin(e) * 280, Math.sin(a) * Math.cos(e) * 280], i);
    }
    s.add(new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(stars, 3)),
      new T.PointsMaterial({ color: 0xe9ddff, size: 1.6, sizeAttenuation: false, fog: false })));

    // A ring of rock closes the arena.
    for (let i = 0; i < 80; i++) {
      const side = i % 4, t = ((Math.floor(i / 4) + 0.5) / 20 - 0.5) * 2 * (HALF + 5);
      const h = 4 + ((i * 7) % 5) * 1.4;
      const r = this.make(i % 5 ? 'rock_tall' : 'rock_large', { fit: [8.5, h, 6] });
      const out = HALF + 2.6;
      r.position.set(side === 0 ? t : side === 1 ? out : side === 2 ? t : -out, -0.2, side === 0 ? -out : side === 1 ? t : side === 2 ? out : t);
      r.rotation.y = (side % 2 ? Math.PI / 2 : 0) + (i % 2 ? Math.PI : 0);
      s.add(r);
    }
  }

  /** High ground: a slab of rock with a flat top, and a ramp up one side. */
  raise(plateaus) {
    if (this.high) this.scene.remove(this.high);
    this.high = new T.Group();
    this.scene.add(this.high);
    const side = toon(0x5b4590), top = toon(0x7d64b8), lip = toon(0xf97316), h = HIGH.height;
    const solid = (geometry, material) => { const m = new T.Mesh(geometry, material); m.castShadow = m.receiveShadow = true; this.high.add(m); return m; };
    for (const p of plateaus) {
      solid(new T.BoxGeometry(p.w, h, p.d), [side, side, top, side, side, side]).position.set(p.x, h / 2, p.z);
      const r = rampOf(p), g = new T.BoxGeometry(r.w, 1, r.d).toNonIndexed(), at = g.attributes.position;
      for (let i = 0; i < at.count; i++) { // stand the bottom on the ground and slope the top
        const y = at.getY(i) > 0 ? Math.max(0.02, heightAt([p], r.x + at.getX(i) * 0.999, r.z + at.getZ(i) * 0.999)) : 0;
        at.setY(i, y);
      }
      g.computeVertexNormals();
      solid(g, top).position.set(r.x, 0, r.z);
      for (const [x, z, w, d] of [[0, -p.d / 2, p.w, 0.25], [0, p.d / 2, p.w, 0.25], [-p.w / 2, 0, 0.25, p.d], [p.w / 2, 0, 0.25, p.d]]) {
        solid(new T.BoxGeometry(w, 0.12, d), lip).position.set(p.x + x, h + 0.06, p.z + z);
      }
    }
  }

  /** Belts with their arrows, what rides them, and loot lying about. */
  goods(now) {
    const { sim } = this;
    this.beltViews ??= new Map();
    this.lootViews ??= new Map();
    this.cargoViews ??= [];
    for (const b of sim.belts) {
      let v = this.beltViews.get(b.id);
      if (v && v.team !== b.team) { this.scene.remove(v.g); v = null; }
      if (!v) {
        const g = new T.Group(), color = teamColor(b.team), n = Math.max(2, Math.round(b.len / 1.6));
        g.position.set(b.x1, 0, b.z1);
        g.rotation.y = Math.atan2(b.x2 - b.x1, b.z2 - b.z1);
        const bed = new T.Mesh(CUBE, toon(0x2b2740));
        bed.scale.set(BELT.width * 2, 0.16, b.len); bed.position.set(0, 0.08, b.len / 2); bed.receiveShadow = true;
        g.add(bed);
        for (const x of [-BELT.width, BELT.width]) {
          const rail = new T.Mesh(CUBE, glow(color));
          rail.scale.set(0.12, 0.28, b.len); rail.position.set(x, 0.14, b.len / 2);
          g.add(rail);
        }
        const arrows = Array.from({ length: n }, () => {
          const a = new T.Mesh(ARROW, glow(0xe9ddff, 0.8, { side: T.DoubleSide }));
          a.rotation.x = Math.PI / 2; a.position.y = 0.18;
          g.add(a);
          return a;
        });
        this.scene.add(g);
        v = { g, arrows, team: b.team };
        this.beltViews.set(b.id, v);
      }
      v.arrows.forEach((a, i) => { a.position.z = ((sim.time * BELT.speed + (i * b.len) / v.arrows.length) % b.len); });
    }
    for (const [id, v] of this.beltViews) if (!sim.belts.some((b) => b.id === id)) { this.scene.remove(v.g); this.beltViews.delete(id); }

    sim.cargo.forEach((c, i) => {
      const m = this.cargoViews[i] ??= this.scene.add(new T.Mesh(CUBE, toon(0xd08a35))).children.at(-1);
      const b = c.belt, k = c.s / b.len;
      m.visible = true;
      m.scale.setScalar(0.6);
      m.position.set(b.x1 + (b.x2 - b.x1) * k, 0.55, b.z1 + (b.z2 - b.z1) * k);
    });
    for (let i = sim.cargo.length; i < this.cargoViews.length; i++) this.cargoViews[i].visible = false;

    for (const l of sim.loot) {
      let v = this.lootViews.get(l.id);
      if (!v) {
        const color = ITEMS[l.type].color, g = new T.Group();
        const gem = new T.Mesh(GEM, glow(color)), beam = new T.Mesh(PIPE, glow(color, 0.3));
        beam.scale.set(0.16, 4, 0.16); beam.position.y = 2;
        g.add(gem, beam);
        this.scene.add(g);
        v = { g, gem };
        this.lootViews.set(l.id, v);
      }
      v.g.position.set(l.x, heightAt(sim.plateaus, l.x, l.z), l.z);
      v.gem.position.y = 0.9 + Math.sin(now * 3 + l.id) * 0.15;
      v.gem.rotation.y = now * 2;
    }
    for (const [id, v] of this.lootViews) if (!sim.loot.some((l) => l.id === id)) { this.scene.remove(v.g); this.lootViews.delete(id); }
  }

  /** The belt being laid: from its start to the pointer. */
  planBelt(ghost) {
    const on = ghost?.type === 'belt';
    if (!this.beltGhost) {
      this.beltGhost = new T.Mesh(CUBE, glow(ALLY, 0.45));
      this.scene.add(this.beltGhost);
    }
    const m = this.beltGhost;
    m.visible = on;
    if (!on) return;
    const a = ghost.from ?? ghost, len = Math.max(BELT.width * 2, Math.hypot(ghost.x - a.x, ghost.z - a.z));
    m.material.color.setHex(ghost.ok ? ALLY : FOE);
    m.position.set((a.x + ghost.x) / 2, 0.2, (a.z + ghost.z) / 2);
    m.rotation.y = Math.atan2(ghost.x - a.x, ghost.z - a.z);
    m.scale.set(BELT.width * 2, 0.1, len);
  }

  /** Cover. Each piece fills the same box the sim uses for blocking shots. */
  lay(obstacles) {
    if (this.laid === obstacles) return;
    this.laid = obstacles;
    if (this.cover) this.scene.remove(this.cover);
    this.cover = new T.Group();
    this.scene.add(this.cover);
    obstacles.forEach((o, i) => {
      const g = new T.Group();
      g.position.set(o.x, 0, o.z);
      if (o.kind === 'rock') {
        const long = Math.max(o.w, o.d) / Math.min(o.w, o.d) > 1.6;
        const along = o.w >= o.d;
        const parts = long ? [-0.25, 0.25] : [0];
        parts.forEach((p, k) => {
          const w = long && along ? o.w * 0.56 : o.w * 1.08, d = long && !along ? o.d * 0.56 : o.d * 1.08;
          const r = this.make(k || i % 3 ? 'rock_tall' : 'crystal_rock', { fit: [w, o.h * (k ? 0.95 : 1.12), d] });
          r.position.set(along ? p * o.w : 0, -0.1, along ? 0 : p * o.d);
          if (o.flip) r.rotation.y = Math.PI;
          g.add(r);
        });
      } else {
        const color = o.flip ? 0x4a6bd8 : 0xf97316;
        const body = new T.Mesh(new T.BoxGeometry(o.w, o.h, o.d), toon(color));
        const band = new T.Mesh(new T.BoxGeometry(o.w + 0.08, o.h * 0.16, o.d + 0.08), toon(0x2b2740));
        body.position.y = band.position.y = o.h / 2;
        const lid = band.clone();
        lid.position.y = o.h;
        for (const m of [body, band, lid]) m.castShadow = m.receiveShadow = true;
        const b = this.make('barrels', { height: 0.8 });
        b.position.set(o.w * 0.15, o.h + 0.15, 0);
        g.add(body, band, lid, b);
      }
      this.cover.add(g);
    });
  }

  /** A heap of wreckage, the same every time for a given seed. */
  heap(seed) {
    const g = new T.Group();
    let s = seed * 97 + 11;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const colors = [0x8a5a3c, 0xb8743a, 0x6f7488, 0x9aa0b4, 0x50546a, 0xd08a35].map((c) => new T.Color(c));
    this.rust.heap ??= toon(0xffffff);
    const o = new T.Object3D();
    for (const [shape, n] of [[CUBE, 20], [PIPE, 7]]) {
      const pile = new T.InstancedMesh(shape, this.rust.heap, n);
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2, out = Math.sqrt(rnd()) * 1.55, size = 0.35 + rnd() * 0.55;
        o.scale.set(size * (0.6 + rnd()), size * (0.4 + rnd() * 0.5), size * (0.6 + rnd()));
        o.position.set(Math.cos(a) * out, 0.15 + (1.6 - out) * rnd() * 0.95, Math.sin(a) * out);
        o.rotation.set(rnd() * 0.9, rnd() * 6, rnd() * 0.9);
        o.updateMatrix();
        pile.setMatrixAt(i, o.matrix);
        pile.setColorAt(i, colors[i % colors.length]);
      }
      pile.castShadow = pile.receiveShadow = true;
      g.add(pile);
    }
    const wreck = this.make('truck_flat', { height: 1.25, tint: 0xa9825f });
    wreck.position.set(0.1, 0.55, 0);
    wreck.rotation.set(0.35, seed * 1.7, 0.3);
    g.add(wreck);
    return g;
  }

  /** The building in hand, drawn where it would go. */
  plan(ghost) {
    this.planBelt(ghost);
    for (const [type, g] of Object.entries(this.ghosts)) g.visible = ghost?.type === type;
    if (!ghost || ghost.type === 'belt') return;
    const g = this.ghosts[ghost.type] ??= this.makeGhost(ghost.type);
    g.visible = true;
    g.position.set(ghost.x, 0, ghost.z);
    g.userData.mat.color.setHex(ghost.ok ? ALLY : FOE);
  }

  makeGhost(type) {
    const look = LOOK[type], g = new T.Group(), mat = glow(ALLY, 0.45);
    const o = this.make(look.model, look);
    o.traverse((c) => { if (c.isMesh) { c.material = mat; c.castShadow = c.receiveShadow = false; } });
    const side = UNITS[type].radius * 1.7;
    const pad = new T.Mesh(new T.PlaneGeometry(side, side), mat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.06;
    g.add(o, pad);
    g.userData.mat = mat;
    this.scene.add(g);
    return g;
  }

  /** Point the view at a (new) battle. */
  bind(sim) {
    for (const v of [...this.units.values(), ...this.fading]) this.scene.remove(v.root, ...(v.shield ? [v.shield] : []));
    for (const f of this.fx) this.scene.remove(f.o);
    this.units.clear(); this.fading = []; this.fx = [];
    for (const s of this.domes.values()) this.scene.remove(s.dome, s.wire);
    this.domes.clear();
    this.selected.clear();
    this.hidden = null;
    this.points?.forEach((p) => this.scene.remove(p.g));
    this.sim = sim;
    this.lay(sim.obstacles);
    this.raise(sim.plateaus);
    for (const v of [...(this.beltViews?.values() ?? []), ...(this.lootViews?.values() ?? [])]) this.scene.remove(v.g);
    this.beltViews?.clear(); this.lootViews?.clear();
    this.rust ??= [];
    if (!this.aid) { // the aid post: a cross in a circle
      this.aid = new T.Group();
      const mat = glow(0x67e8f9, 0.5);
      const ring = new T.Mesh(new T.RingGeometry(AID.radius - 0.12, AID.radius, 56), mat);
      const a = new T.Mesh(new T.PlaneGeometry(2.4, 0.7), mat), b = new T.Mesh(new T.PlaneGeometry(0.7, 2.4), mat);
      for (const m of [ring, a, b]) { m.rotation.x = -Math.PI / 2; m.position.y = 0.05; this.aid.add(m); }
      this.scene.add(this.aid);
    }
    this.heaps?.forEach((h) => this.scene.remove(h.g));
    this.heaps = sim.heaps.map((h) => {
      const g = this.heap(h.id + 1);
      g.position.set(h.x, 0, h.z);
      this.scene.add(g);
      return { h, g };
    });
    this.points = sim.points.map((p) => {
      const g = new T.Group();
      g.position.set(p.x, 0, p.z);
      const mat = glow(0x8d8aa8, 0.85);
      const ring = new T.Mesh(new T.RingGeometry(CAPTURE_RADIUS - 0.18, CAPTURE_RADIUS, 48), mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      const fillMat = glow(ALLY, 0.28);
      const fill = new T.Mesh(new T.CircleGeometry(CAPTURE_RADIUS - 0.3, 48), fillMat);
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = 0.03;
      const dish = this.make('satellite_dish', { height: 2.2 });
      const beam = new T.Mesh(new T.CylinderGeometry(0.12, 0.12, 9, 8), glow(0x8d8aa8, 0.4));
      beam.position.y = 6;
      g.add(ring, fill, dish, beam);
      this.scene.add(g);
      return { p, g, mat, fill, fillMat, dish, beam };
    });
  }

  addUnit(u) {
    const secret = this.secret(u), look = LOOK[secret ? 'depot' : u.type];
    const root = new T.Group();
    const model = this.make(look.model, { ...look, tint: u.def.building && u.type !== 'turret' && u.team === 'B' ? 0x7f9cff : look.tint ?? (u.def.building && look.fit ? 0xffc890 : null) });
    root.add(model);
    const color = teamColor(u.team);
    const r = u.def.radius * 1.25;
    const ring = new T.Mesh(new T.RingGeometry(r, r + 0.13, 32), glow(color, 0.55));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    const bar = new T.Group();
    const w = u.type === 'hq' ? 5 : Math.max(1.1, u.def.radius * 1.6);
    const back = new T.Mesh(new T.PlaneGeometry(w, 0.16), glow(0x05050a, 0.75));
    const fill = new T.Mesh(new T.PlaneGeometry(w, 0.16).translate(w / 2, 0, 0), glow(color, 0.99));
    fill.position.set(-w / 2, 0, 0.01);
    bar.add(back, fill);
    bar.position.y = u.def.height + 0.55;
    root.add(ring, bar);
    if (look.back) { // what a worker is carrying
      const sack = new T.Group();
      for (const [x, y, z, s, c] of [[0, 0, 0, 0.42, 0xb8743a], [0.16, 0.28, 0.02, 0.28, 0x9aa0b4], [-0.14, 0.24, 0.05, 0.22, 0xd08a35]]) {
        const m = new T.Mesh(CUBE, this.rust[`s${c}`] ??= toon(c));
        m.scale.setScalar(s); m.position.set(x, y, z); m.rotation.y = x * 4; m.castShadow = true;
        sack.add(m);
      }
      root.add(sack);
    }
    const v = { u, root, model, ring, bar, fill, look, action: null, x: u.x, z: u.z, yaw: u.def.building && u.type !== 'turret' ? 0 : u.yaw };
    if (look.back) v.sack = root.children.at(-1);
    if (u.def.building) { v.secret = secret; v.team = u.team; for (const o of this.trim(secret ? { ...u, type: 'depot' } : u, color)) root.add(o); if (u.built < 1) { v.frame = this.scaffold(u); root.add(v.frame); } }
    if (look.gun) {
      v.gun = this.make(look.gun, { height: 0.3 });
      v.hand = model.getObjectByName('WristR') ?? model.getObjectByName('Wrist.R');
      root.add(v.gun);
    }
    if (u.def.hero) {
      const crown = new T.Mesh(PING, glow(color, 0.9));
      crown.scale.setScalar(u.def.radius * 1.25 + 0.42);
      crown.rotation.x = -Math.PI / 2;
      crown.position.y = 0.05;
      root.add(crown);
      v.crown = crown;
    }
    if (u.type === 'hq') {
      const extras = [['generator_large', 1.6, 4.4, 1.5], ['barrels', 0.9, 4.2, -2.4]];
      for (const [name, height, x, z] of extras) { const e = this.make(name, { height }); e.position.set(x * 0.95, 0, z); root.add(e); }
      v.dish = this.make('satellite_dish', { height: 1.7 });
      v.dish.position.y = look.height - 0.1;
      const lamp = new T.Mesh(new T.SphereGeometry(0.3, 10, 8), glow(color));
      lamp.position.y = look.height + 1.9;
      root.add(v.dish, lamp);
    }
    const { animations } = this.models[look.model];
    if (animations.length) {
      v.mixer = new T.AnimationMixer(model);
      v.clips = Object.fromEntries(animations.map((a) => [a.name, v.mixer.clipAction(a)]));
      this.play(v, look.idle);
      v.mixer.update(Math.random());
    }
    root.position.set(u.x, 0, u.z);
    this.scene.add(root);
    this.units.set(u.id, v);
    return v;
  }

  /** Their shield buildings look like any depot until a listening post finds them out. */
  secret(u) {
    return u.team === 'B' && ((u.type === 'projector' && !this.sim.knows('A', 'sources')) || (u.type === 'reactor' && !this.sim.knows('A', 'power')));
  }

  /** Shield domes, and the power lines feeding them. */
  shields(now) {
    const { sim } = this, live = new Set();
    for (const p of sim.units.values()) {
      if (p.type !== 'projector') continue;
      live.add(p.id);
      const s = this.domes.get(p.id) ?? this.makeDome(p);
      const full = (p.charge ?? 0) / p.def.shield, hit = Math.max(0, 1 - (sim.time - (p.struckAt ?? -9)) / 0.5);
      s.dome.visible = !!p.up;
      s.dome.material.uniforms.power.value = 0.25 + 0.45 * full + hit * 0.9;
      s.dome.material.uniforms.time.value = now;
      const plant = (p.team === 'A' || sim.knows('A', 'power')) && sim.units.get(p.source);
      s.wire.visible = !!plant;
      if (plant && s.to !== plant.id) {
        s.to = plant.id;
        const a = new T.Vector3(plant.x, 1.6, plant.z), b = new T.Vector3(p.x, 1.6, p.z), mid = a.clone().lerp(b, 0.5).setY(0.5);
        s.wire.geometry.dispose();
        s.wire.geometry = new T.TubeGeometry(new T.QuadraticBezierCurve3(a, mid, b), 16, 0.07, 5);
      }
    }
    for (const [id, s] of this.domes) if (!live.has(id)) { this.scene.remove(s.dome, s.wire); this.domes.delete(id); }
  }

  makeDome(p) {
    const color = new T.Color(p.team === 'A' ? 0x4ade80 : 0xff6b6b);
    const dome = new T.Mesh(DOME, new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, fog: false,
      uniforms: { color: { value: color }, power: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec3 n, e, w; void main(){ w = position; vec4 m = modelViewMatrix * vec4(position,1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }',
      fragmentShader: `uniform vec3 color; uniform float power, time; varying vec3 n, e, w;
        void main(){ float rim = pow(1. - abs(dot(normalize(n), normalize(e))), 2.5);
          float band = smoothstep(.93, 1., sin(w.y * 26. - time * 1.5)) * .18;
          gl_FragColor = vec4(color, clamp((rim * .75 + .05 + band) * power, 0., .8)); }`,
    }));
    const n = this.domes.size % 3; // overlapping layers sit a little apart
    dome.scale.set(p.def.cover - n * 0.5, 7.5 - n * 0.5, p.def.cover - n * 0.5);
    dome.position.set(p.x, 0, p.z);
    const wire = new T.Mesh(new T.BufferGeometry(), glow(color, 0.85));
    this.scene.add(dome, wire);
    const s = { dome, wire, to: null };
    this.domes.set(p.id, s);
    return s;
  }

  /** What tells one building from another at a glance. */
  trim(u, color) {
    const put = (name, height, x, z, y = 0, turn = 0) => { const o = this.make(name, { height }); o.position.set(x, y, z); o.rotation.y = turn; return o; };
    const lamp = (x, y, z) => { const m = new T.Mesh(BALL, glow(color)); m.scale.setScalar(0.2); m.position.set(x, y, z); return m; };
    if (u.type === 'workshop') return [put('barrels', 0.7, -1.2, 1.1, 2.6), lamp(1.4, 3.1, 1.4)];
    if (u.type === 'wall') { // a plate in the owner's colour: rocks can't be broken, these can
      const plate = new T.Mesh(CUBE, toon(color));
      plate.scale.set(2.8, 0.45, 0.3); plate.position.y = 1.75; plate.castShadow = true;
      return [plate];
    }
    if (u.type === 'uplink') return [lamp(0, 3.5, 0), put('generator', 0.8, 1, 0.9)];
    if (u.type === 'reactor') {
      const core = new T.Mesh(BALL, glow(0x7df9ff)); core.scale.setScalar(0.65); core.position.set(0, 2.1, 0);
      return [core, lamp(1.2, 1.9, 1)];
    }
    if (u.type === 'projector') {
      const mast = new T.Mesh(PIPE, toon(0x50546a)); mast.scale.set(0.35, 1.6, 0.35); mast.position.y = 2; mast.castShadow = true;
      const ball = new T.Mesh(BALL, glow(color)); ball.scale.setScalar(0.5); ball.position.y = 3;
      return [mast, ball];
    }
    if (u.type === 'depot') return [put('barrels', 1, 1.1, 1.1), lamp(0, 2.3, 0)];
    if (u.type === 'foundry') {
      const stack = new T.Mesh(PIPE, toon(0x50546a));
      stack.scale.set(0.9, 2.6, 0.9); stack.position.set(-1.7, 2.6, -0.9); stack.castShadow = true;
      const fire = new T.Mesh(PIPE, glow(0xff8a2b)); fire.scale.set(0.7, 0.12, 0.7); fire.position.set(-1.7, 3.95, -0.9);
      return [stack, fire, put('generator_large', 1.2, -1.6, 1.2, 1.45), lamp(2.2, 3, 1.6)];
    }
    return [];
  }

  scaffold(u) {
    const side = u.def.radius * 1.8, h = u.def.height + 0.3;
    const o = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(side, h, side, 1, 1, 1)), new T.LineBasicMaterial({ color: 0xffc078 }));
    o.position.y = h / 2;
    return o;
  }

  play(v, name, { once = false, speed = 1 } = {}) {
    const next = v.clips?.[name];
    if (!next) return;
    next.timeScale = speed;
    if (v.action === next && !once) return;
    next.reset();
    if (once) { next.setLoop(T.LoopOnce, 1); next.clampWhenFinished = true; }
    if (v.action && v.action !== next) { next.play(); v.action.crossFadeTo(next, 0.12); } else next.play();
    v.action = next;
  }

  muzzle(id, unit) {
    const v = this.units.get(id);
    const [x, y, z] = LOOK[unit].muzzle ?? [0, 1, 0];
    const u = v?.u;
    if (!u) return null;
    const s = Math.sin(u.yaw), c = Math.cos(u.yaw);
    return new T.Vector3(v.x + s * z - c * x, y + (v.y ?? 0), v.z + c * z + s * x);
  }

  // ---- effects ----

  add(o, life, update) { this.scene.add(o); this.fx.push({ o, life, t: 0, update }); }

  tracer(from, to, team, big) {
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    const m = new T.Mesh(BEAM, glow(team === 'A' ? 0xb7ffcb : 0xff9a8a, 0.95));
    m.lookAt(this.v.subVectors(to, from));
    const dash = Math.min(len, big ? 3 : 4);
    m.scale.set(big ? 0.16 : 0.055, big ? 0.16 : 0.055, dash);
    const dir = to.clone().sub(from).divideScalar(len);
    this.add(m, Math.max(0.04, (len - dash) / 130), (f, k) => m.position.copy(from).addScaledVector(dir, dash / 2 + k * (len - dash)));
    this.flash(from, big ? 0.5 : 0.24, team === 'A' ? 0xd8ffd0 : 0xffc0a8);
  }

  flash(at, size, color) {
    const m = new T.Mesh(BALL, glow(color, 0.9));
    m.position.copy(at);
    this.add(m, 0.07, (f, k) => m.scale.setScalar(size * (1 - k * 0.6)));
  }

  sparks(at, color, n = 5, power = 4) {
    if (this.eyes && this.camera.position.distanceTo(at) < 2.5) return; // not in the player's face
    for (let i = 0; i < n; i++) {
      const m = new T.Mesh(CUBE, glow(color, 0.95));
      m.position.copy(at);
      const v = new T.Vector3((Math.random() - 0.5) * power, Math.random() * power, (Math.random() - 0.5) * power);
      const size = 0.06 + Math.random() * 0.1;
      this.add(m, 0.35 + Math.random() * 0.3, (f, k, dt) => {
        v.y -= 14 * dt;
        m.position.addScaledVector(v, dt);
        if (m.position.y < 0.05) { m.position.y = 0.05; v.multiplyScalar(0.3); }
        m.scale.setScalar(size * (1 - k));
      });
    }
  }

  blast(at, radius) {
    const m = new T.Mesh(BALL, glow(0xffa94d, 0.8));
    m.position.set(at.x, Math.max(heightAt(this.sim.plateaus, at.x, at.z) + 0.4, at.y), at.z);
    this.add(m, 0.28, (f, k) => { m.scale.setScalar(radius * (0.3 + 0.6 * k)); m.material.opacity = 0.8 * (1 - k); });
    this.sparks(m.position, 0xffc078, 8, 8);
  }

  ping(x, z, hostile) {
    const m = new T.Mesh(PING, glow(hostile ? FOE : ALLY, 0.9));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, heightAt(this.sim.plateaus, x, z) + 0.08, z);
    this.add(m, 0.45, (f, k) => { m.scale.setScalar(1.8 - 1.3 * k); m.material.opacity = 0.9 * (1 - k); });
  }

  /** A flat disc on the ground that swells, holds and fades. */
  disc(x, z, radius, color, time, opacity = 0.35) {
    const floor = heightAt(this.sim.plateaus, x, z);
    const m = new T.Mesh(DISC, glow(color, opacity, { side: T.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, floor + 0.07, z);
    this.add(m, time, (f, k) => {
      m.scale.setScalar(radius * Math.min(1, (f.t / 0.18)));
      m.material.opacity = opacity * Math.min(1, (1 - k) * 5);
    });
  }

  /** Explosive barrels: red, and flashing once their fuse is lit, unless someone has hushed them. */
  kegs(now) {
    this.barrelViews ??= this.sim.barrels.map(() => {
      const g = new T.Group();
      const drum = new T.Mesh(PIPE, toon(0xb91c1c));
      drum.scale.set(0.75, 1.4, 0.75); drum.position.y = 0.7; drum.castShadow = true;
      const band = new T.Mesh(PIPE, toon(0xfacc15));
      band.scale.set(0.79, 0.2, 0.79); band.position.y = 0.85;
      g.add(drum, band);
      this.scene.add(g);
      return { g, band };
    });
    this.sim.barrels.forEach((b, i) => {
      const { g, band } = this.barrelViews[i];
      g.visible = !b.gone;
      g.position.set(b.x, 0, b.z);
      band.visible = !b.fuse || b.quiet || Math.sin(now * 18) > 0;
    });
  }

  /** An ultimate is winding up: a ring where it will land, that closes in as it does. */
  warn(e) {
    const color = e.team === 'A' ? 0xfbbf24 : 0xff3b3b;
    const m = new T.Mesh(RING, glow(color, 0.8, { side: T.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(e.at.x, heightAt(this.sim.plateaus, e.at.x, e.at.z) + 0.12, e.at.z);
    this.add(m, e.time, (f, k) => { m.scale.setScalar(e.radius * (1.25 - 0.25 * k)); });
  }

  /** A small light over anyone whose ultimate is ready (only when near you), and a guard held up. */
  telltales() {
    const { sim } = this;
    const mine = [...sim.units.values()].filter((u) => u.team === 'A' && !u.def.building);
    const you = [...sim.pilots.keys()].map((id) => sim.units.get(id)).find(Boolean);
    for (const u of sim.units.values()) {
      if (!u.def.abilities?.alt && !u.def.abilities?.ult) continue;
      const v = this.units.get(u.id);
      if (!v) continue;
      if (u.hang > sim.time && !v.rope) { // the thread they hang from
        v.rope = new T.Mesh(CUBE, glow(0xc7d2fe, 0.8));
        v.rope.scale.set(0.05, 14, 0.05); v.rope.position.y = u.def.height + 7;
        v.root.add(v.rope);
      }
      if (v.rope) v.rope.visible = u.hang > sim.time;
      const near = u.team === 'A' || (you ? Math.hypot(u.x - you.x, u.z - you.z) < 25 : mine.some((m) => Math.hypot(u.x - m.x, u.z - m.z) < 18));
      const ready = u.charge >= 1 && near && u !== you;
      if (ready && !v.spark) {
        v.spark = new T.Mesh(BALL, glow(u.team === 'A' ? 0xfbbf24 : 0xff3b3b));
        v.spark.scale.setScalar(0.18); v.spark.position.y = u.def.height + 0.9;
        v.root.add(v.spark);
      }
      if (v.spark) v.spark.visible = ready;
      if (u.guarding && !v.shield) {
        v.shield = new T.Mesh(PLATE, glow(0x67e8f9, 0.28, { side: T.DoubleSide, depthWrite: false }));
        this.scene.add(v.shield);
      }
      if (v.shield) {
        v.shield.visible = !!u.guarding;
        v.shield.position.set(u.x + Math.sin(u.yaw) * 1.4, u.floor + 1.3, u.z + Math.cos(u.yaw) * 1.4);
        v.shield.rotation.y = u.yaw;
      }
    }
  }

  ability(e) {
    const { kind, at, from, radius, time } = e;
    const v = this.units.get(e.id);
    if (kind === 'mend') {
      this.disc(at.x, at.z, 1.6, 0x67e8f9, 0.7, 0.5);
    } else if (kind === 'song') {
      this.disc(at.x, at.z, radius, 0xffa35c, 1.2, 0.25);
    } else if (kind === 'lure') {
      this.disc(at.x, at.z, 2, 0xffa35c, time, 0.5);
    } else if (kind === 'decoys') {
      this.disc(at.x, at.z, 4, 0xffa35c, 0.8, 0.4);
    } else if (kind === 'rally') {
      this.disc(at.x, at.z, radius, 0xfbbf24, 1.2, 0.22);
    } else if (kind === 'blast') {
      // the explosion draws itself
    } else if (kind === 'yank') {
      if (v) this.thread(new T.Vector3(v.x, 1.4, v.z), new T.Vector3(at.x, 1.2, at.z), 0.45);
    } else if (kind === 'jam') {
      this.disc(at.x, at.z, radius, 0xffe066, 0.6, 0.5);
      const ring = new T.Mesh(BALL, glow(0xffe066, 0.35, { wireframe: true }));
      ring.position.set(at.x, 0.5, at.z);
      this.add(ring, 0.45, (f, k) => { ring.scale.setScalar(radius * k); ring.material.opacity = 0.5 * (1 - k); });
    } else if (kind === 'web') {
      this.disc(at.x, at.z, radius, 0xa5b4fc, time, 0.22);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        this.thread(new T.Vector3(at.x, 1.6, at.z), new T.Vector3(at.x + Math.cos(a) * radius, 0.05, at.z + Math.sin(a) * radius), time);
      }
    } else if (kind === 'thread' && v) {
      const end = new T.Vector3(at.x, 3, at.z);
      this.thread(new T.Vector3(from.x, 1.4, from.z), end, 0.9, () => new T.Vector3(v.x, (v.y ?? 0) + 1.5, v.z));
    } else if (kind === 'heal') {
      this.disc(at.x, at.z, radius, 0x22d3ee, time, 0.3);
      const wall = new T.Mesh(TUBE, glow(0x67e8f9, 0.2, { side: T.DoubleSide }));
      wall.scale.set(radius, 1.4, radius);
      wall.position.set(at.x, 0.7, at.z);
      this.add(wall, time, (f, k) => { wall.material.opacity = 0.2 * Math.min(1, (1 - k) * 5) * (0.8 + 0.2 * Math.sin(f.t * 5)); });
    } else if (kind === 'redact') {
      const m = new T.Mesh(CUBE, glow(0x05050a, 0.9));
      m.scale.set(radius * 1.8, 0.5, 0.5);
      m.position.set(at.x, 3.4, at.z);
      this.add(m, time, (f, k) => { m.material.opacity = 0.9 * Math.min(1, (1 - k) * 5); m.rotation.y += 0.004; });
      this.disc(at.x, at.z, radius, FOE, time, 0.3);
    } else {
      for (let i = 0; i < 7; i++) {
        const k = i / 6;
        this.disc(from.x + (at.x - from.x) * k, from.z + (at.z - from.z) * k, 0.8, e.team === 'A' ? 0xfbbf24 : FOE, 0.25 + k * 0.3, 0.4);
      }
    }
  }

  thread(from, to, time, follow) {
    const m = new T.Mesh(BEAM, glow(0xdfe3ff, 0.95));
    this.add(m, time, (f, k) => {
      const a = follow?.() ?? from, l = Math.max(0.01, a.distanceTo(to));
      m.position.lerpVectors(a, to, 0.5);
      m.lookAt(to);
      m.scale.set(0.035, 0.035, l);
      m.material.opacity = 0.95 * Math.min(1, (1 - k) * 4);
    });
  }

  swing(e) {
    const v = this.units.get(e.id);
    if (!v) return;
    v.shotAt = this.sim.time;
    const m = new T.Mesh(SLASH, glow(0xffd8a0, 0.7, { side: T.DoubleSide }));
    m.scale.setScalar(e.reach);
    m.rotation.set(-Math.PI / 2, 0, e.yaw - Math.PI / 2 - 0.85);
    m.position.set(v.x, 1.1, v.z);
    this.add(m, 0.16, (f, k) => { m.material.opacity = 0.6 * (1 - k); m.position.x = v.x; m.position.z = v.z; });
  }

  /** React to what the sim says happened. */
  event(e, eye) {
    if (e.type === 'shot') {
      const v = this.units.get(e.id);
      if (!v) return;
      const from = e.hands && eye ? eye.clone() : this.muzzle(e.id, e.unit);
      const to = new T.Vector3(e.to.x, e.to.y, e.to.z);
      v.shotAt = this.sim.time;
      if (v.u.def.melee) { this.sparks(to, 0xffc0a8, 3); return; }
      this.tracer(from, to, e.team, !!v.u.def.splash);
      if (!v.u.def.splash) this.sparks(to, e.hit ? 0xffd9a0 : 0x8a7fb5, 3, 3);
    } else if (e.type === 'blast') this.blast(e.at, e.radius);
    else if (e.type === 'hurt') { const v = this.units.get(e.id); if (v) v.hurt = 0.12; }
    else if (e.type === 'died') this.kill(e);
    else if (e.type === 'shielded') {
      const v = this.units.get(e.id), by = this.units.get(e.by);
      if (v && by && Math.random() < 0.4) { // the hit dies at the edge of the building
        const d = Math.hypot(by.x - v.x, by.z - v.z) || 1, out = v.u.def.radius + 0.6;
        this.flash(new T.Vector3(v.x + ((by.x - v.x) / d) * out, 1.8, v.z + ((by.z - v.z) / d) * out), 0.7, e.team === 'A' ? 0x86efac : 0xfca5a5);
      }
    } else if (e.type === 'haul') {
      const v = this.units.get(e.id), s = this.units.get(e.by);
      if (v && s) this.thread(new T.Vector3(), new T.Vector3(e.at.x, 2.6, e.at.z), 1.1, () => new T.Vector3(v.x, (v.y ?? 0) + 1.1, v.z));
      if (v && s) this.thread(new T.Vector3(s.x, 1.5, s.z), new T.Vector3(v.x, 1.1, v.z), 0.35);
    } else if (e.type === 'scrapped') {
      const v = this.units.get(e.id);
      if (!v) return;
      this.units.delete(e.id); this.selected.delete(e.id); this.scene.remove(v.root); if (v.shield) this.scene.remove(v.shield);
      this.sparks(new T.Vector3(e.x, 1, e.z), 0xffc078, 16, 9);
    }
    else if (e.type === 'ability') this.ability(e);
    else if (e.type === 'warn') this.warn(e);
    else if (e.type === 'alarm') this.warn({ ...e, team: 'B' });
    else if (e.type === 'swing') this.swing(e);
    else if (e.type === 'silence') this.disc(e.x, e.z, e.radius, 0xffe066, 0.9, 0.4);
  }

  kill(e) {
    const v = this.units.get(e.id);
    if (!v) return;
    this.units.delete(e.id);
    this.selected.delete(e.id);
    v.root.visible = true;
    v.root.remove(v.ring, v.bar);
    for (const extra of [v.gun, v.crown, v.cage, v.sack, v.frame]) if (extra) v.root.remove(extra);
    const at = new T.Vector3(e.x, v.u.def.height / 2, e.z);
    if (v.u.def.building || v.u.def.radius > 1) for (let i = 0; i < (e.unit === 'hq' ? 7 : 2); i++) {
      this.blast({ x: at.x + (Math.random() - 0.5) * v.u.def.radius * 2, y: at.y, z: at.z + (Math.random() - 0.5) * v.u.def.radius * 2 }, v.u.def.radius * 1.6);
    } else this.sparks(at, e.team === 'A' ? 0xff7b5a : 0x9fb8ff, 9, 6);
    const fall = v.look.death ?? 'Death';
    if (v.clips?.[fall]) this.play(v, fall, { once: true, speed: 1.4 });
    v.t = 0;
    this.fading.push(v);
  }

  // ---- every frame ----

  frame(dt, alpha, now) {
    const sim = this.sim;
    for (const u of sim.units.values()) {
      let v = this.units.get(u.id) ?? this.addUnit(u);
      if (v.secret !== undefined && (v.secret !== this.secret(u) || v.team !== u.team)) { this.scene.remove(v.root); v = this.addUnit(u); }
      v.x = u.px === undefined ? u.x : u.px + (u.x - u.px) * alpha;
      v.z = u.pz === undefined ? u.z : u.pz + (u.z - u.pz) * alpha;
      v.y = (u.py === undefined ? u.y : u.py + (u.y - u.py) * alpha) + u.floor;
      v.root.position.set(v.x, v.y, v.z);
      if (u.def.building && u.type !== 'turret') {
        if (v.dish) v.dish.rotation.y += dt * 0.6;
      } else {
        v.yaw += Math.atan2(Math.sin(u.yaw - v.yaw), Math.cos(u.yaw - v.yaw)) * Math.min(1, dt * 14);
        v.model.rotation.y = v.yaw;
      }
      if (v.frame) { // rises out of the ground as it's built
        v.tall ??= v.model.scale.y;
        v.model.scale.y = v.tall * (0.08 + 0.92 * u.built);
        for (const o of v.root.children) if (o !== v.model && o !== v.frame && o !== v.ring && o !== v.bar) o.visible = u.built === 1;
        if (sim.time - u.hurtAt > 1 && Math.random() < dt * 5 && u.handsAt >= sim.tick - 2) this.sparks(new T.Vector3(v.x + (Math.random() - 0.5) * u.def.radius * 2, 0.5 + u.built * u.def.height, v.z + (Math.random() - 0.5) * u.def.radius * 2), 0xffd08a, 2, 3);
        if (u.built === 1) { v.model.scale.y = v.tall; v.root.remove(v.frame); v.frame = null; }
      }
      if (v.sack) {
        const [up, back] = v.look.back;
        v.sack.visible = u.carry > 0;
        v.sack.position.set(Math.sin(v.yaw) * back, up, Math.cos(v.yaw) * back);
        v.sack.rotation.y = v.yaw;
      }
      v.root.visible = this.hidden !== u.id;
      const speed = Math.hypot(u.vx, u.vz);
      if (v.mixer) {
        const firing = sim.time - (v.shotAt ?? -9) < 0.45 || sim.time - (u.workedAt ?? -9) < 0.2;
        if (speed > 0.7) this.play(v, v.look.run, { speed: speed / v.look.stride });
        else this.play(v, firing ? v.look.shoot : v.look.idle);
        v.mixer.update(sim.time < u.stunUntil ? 0 : dt);
      }
      if (v.hand) {
        v.hand.getWorldPosition(v.gun.position);
        v.root.worldToLocal(v.gun.position);
        v.gun.rotation.y = v.yaw + Math.PI;
        v.gun.position.x += Math.sin(v.yaw) * 0.12;
        v.gun.position.z += Math.cos(v.yaw) * 0.12;
      }
      const held = sim.time < u.stunUntil ? 0xffe066 : sim.time < u.rootUntil ? 0xa5b4fc : 0;
      if (held && !v.cage) {
        v.cage = new T.Mesh(CAGE, glow(held, 0.9, { wireframe: true }));
        v.cage.scale.setScalar(u.def.radius * 1.5);
        v.cage.position.y = u.def.height * 0.45;
        v.root.add(v.cage);
      } else if (!held && v.cage) { v.root.remove(v.cage); v.cage = null; }
      if (v.cage) { v.cage.material.color.setHex(held); v.cage.rotation.y += dt * 3; }
      const picked = this.selected.has(u.id);
      v.ring.material.opacity = picked ? 1 : 0.4;
      v.ring.scale.setScalar(picked ? 1.12 : 1);
      const hp = u.hp / u.def.hp;
      // On the ground, bars keep a readable size and get out of the way up close.
      const near = this.eyes ? this.camera.position.distanceTo(v.root.position) : 99;
      const self = this.eyes === u.id;
      v.ring.visible = !self;
      if (v.crown) v.crown.visible = !self;
      v.bar.visible = !self && near > 3.5 && (picked || hp < 0.999 || u.built < 1);
      v.bar.scale.setScalar(Math.min(1, near / 16));
      if (v.bar.visible) {
        v.fill.scale.x = Math.max(0.001, Math.min(1, hp));
        v.bar.quaternion.copy(this.camera.quaternion);
      }
      v.model.position.z = 0;
      if (v.hurt > 0) { v.hurt -= dt; v.model.position.x = Math.sin(now * 90) * 0.04; } else v.model.position.x = 0;
      v.model.position.y = v.look.lift ?? 0;
      if (!u.def.building) this.tumble(v, u);
    }
    this.fading = this.fading.filter((v) => {
      v.t += dt;
      v.mixer?.update(dt);
      if (v.t > 2) v.root.position.y -= dt * (v.u.type === 'hq' ? 1.6 : 0.9);
      if (v.u.type === 'hq' && v.t < 2 && Math.random() < dt * 5) this.blast({ x: v.x + (Math.random() - 0.5) * 7, y: 2, z: v.z + (Math.random() - 0.5) * 7 }, 3);
      if (v.t < 5) return true;
      this.scene.remove(v.root);
      return false;
    });
    this.fx = this.fx.filter((f) => {
      f.t += dt;
      if (f.t >= f.life) { this.scene.remove(f.o); f.o.material.dispose(); return false; }
      f.update(f, f.t / f.life, dt);
      return true;
    });
    const post = sim.teams.A;
    this.shields(now);
    this.kegs(now);
    this.goods(now);
    this.telltales();
    this.aid.visible = !!post.aid && sim.kinds('A').some((type) => post.habits[type]?.hurt);
    if (post.aid) this.aid.position.set(post.aid.x, 0, post.aid.z);
    for (const { h, g } of this.heaps) {
      g.visible = h.left > 0;
      const k = 0.45 + 0.55 * (h.left / h.full);
      g.scale.set(0.6 + 0.4 * k, k, 0.6 + 0.4 * k);
    }
    for (const { p, mat, fill, fillMat, dish, beam } of this.points) {
      mat.color.setHex(teamColor(p.owner));
      beam.material.color.setHex(teamColor(p.owner));
      fillMat.color.setHex(teamColor(p.claim));
      fill.scale.setScalar(Math.max(0.001, p.owner === p.claim ? 0 : p.progress / CAPTURE_TIME));
      dish.rotation.y += dt * (p.owner ? 1 : 0.2);
    }
  }

  /** A backflip or a forward roll: a full turn about the middle of the body. */
  tumble(v, u) {
    const kind = this.sim.tricking(u);
    v.model.rotation.order = 'YXZ';
    v.model.rotation.x = 0;
    if (v.gun) v.gun.visible = !kind;
    if (!kind) return;
    const a = ((this.sim.time - u.trick.at) / u.trick.time) * Math.PI * 2 * (kind === 'flip' ? -1 : 1);
    const mid = u.def.height * (kind === 'flip' ? 0.5 : 0.35);
    v.model.rotation.x = a;
    v.model.position.x -= Math.sin(a) * Math.sin(v.yaw) * mid;
    v.model.position.z = -Math.sin(a) * Math.cos(v.yaw) * mid;
    v.model.position.y += mid * (1 - Math.cos(a)) * (kind === 'flip' ? 1 : 0.5);
  }

  /** Keep the crisp part of the shadows where the player is looking. */
  light(x, z, span) {
    const step = 2;
    x = Math.round(x / step) * step; z = Math.round(z / step) * step;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x + 34, 48, z + 22);
    const c = this.sun.shadow.camera;
    if (c.right !== span) {
      c.left = c.bottom = -span; c.right = c.top = span; c.near = 1; c.far = 130;
      c.updateProjectionMatrix();
    }
  }

  resize(w, h) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() { this.renderer.render(this.scene, this.camera); }

  /** Where a world point lands on screen, in CSS pixels; null when behind the camera. */
  toScreen(x, y, z) {
    const p = this.v.set(x, y, z).project(this.camera);
    return p.z > 1 ? null : { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight };
  }

  /** The ground under a screen position. */
  toGround(sx, sy) {
    const p = new T.Vector3((sx / innerWidth) * 2 - 1, 1 - (sy / innerHeight) * 2, 0.5).unproject(this.camera);
    const o = this.camera.position, dir = p.sub(o);
    if (dir.y > -1e-4) return null;
    const at = (y) => { const t = (y - o.y) / dir.y; return { x: o.x + dir.x * t, z: o.z + dir.z * t }; };
    // Walk down from the height of the high ground until the ray meets the ground under it.
    for (let y = HIGH.height; y > 0; y -= 0.25) {
      const p = at(y);
      if (heightAt(this.sim.plateaus, p.x, p.z) >= y - 0.05) return p;
    }
    return at(0);
  }

  /** Roughly how many pixels a length covers, seen from above. */
  pixels(length) { return (length * innerHeight) / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * Math.max(1, this.camera.position.y / Math.sin(0.98))); }

  /** The unit nearest a screen position, within reach. */
  unitAt(sx, sy, filter = () => true) {
    let best = null, near = Infinity;
    for (const v of this.units.values()) {
      if (!filter(v.u)) continue;
      const mid = this.toScreen(v.x, v.u.floor + v.u.def.height * 0.5, v.z);
      const top = this.toScreen(v.x, v.u.floor + v.u.def.height + v.u.def.radius * 0.5, v.z);
      if (!mid || !top) continue;
      const reach = Math.max(16, Math.hypot(top.x - mid.x, top.y - mid.y) * 1.25, v.u.def.building ? this.pixels(v.u.def.radius) : 0);
      const d = Math.hypot(mid.x - sx, mid.y - sy);
      if (d < reach && d / reach < near) { near = d / reach; best = v.u; }
    }
    return best;
  }
}

const BEAM = new T.BoxGeometry(1, 1, 1);
const BALL = new T.SphereGeometry(1, 12, 8);
const CUBE = new T.BoxGeometry(1, 1, 1);
const PIPE = new T.CylinderGeometry(0.5, 0.5, 1, 10);
const DOME = new T.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
const RING = new T.RingGeometry(0.93, 1, 48);
const PLATE = new T.PlaneGeometry(2.6, 2.2);
const DISC = new T.CircleGeometry(1, 40);
const TUBE = new T.CylinderGeometry(1, 1, 1, 40, 1, true);
const CAGE = new T.IcosahedronGeometry(1, 1);
const SLASH = new T.RingGeometry(0.35, 1, 24, 1, 0, 1.7);
const PING = new T.RingGeometry(0.8, 1, 32);
const ARROW = new T.CircleGeometry(0.6, 3, Math.PI / 2);
const GEM = new T.OctahedronGeometry(0.4);

function groundTexture(renderer) {
  const n = 2048, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#4b3a78';
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) {
    const x = Math.random() * n, y = Math.random() * n, r = 30 + Math.random() * 150;
    const b = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = i % 2 ? '96,72,146' : '58,44,98';
    b.addColorStop(0, `rgba(${tone},.5)`);
    b.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = b;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = i % 2 ? '#6d57a333' : '#2f235266';
    g.fillRect(Math.random() * n, Math.random() * n, 2 + Math.random() * 5, 2 + Math.random() * 3);
  }
  g.strokeStyle = '#a78bfa2b';
  g.lineWidth = 2;
  for (let i = 0; i <= 25; i++) {
    const p = (i / 25) * n;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, n); g.moveTo(0, p); g.lineTo(n, p); g.stroke();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
