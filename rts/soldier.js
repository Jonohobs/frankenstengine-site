// The ground half: you are one unit, in first or third person, until you step out or they fall.
import * as T from './vendor/three.js';
import { toon } from './view.js';
import { rayBox } from './sim.js';

export class Soldier {
  constructor(game) {
    this.game = game;
    this.keys = new Set();
    this.yaw = 0; this.pitch = 0;
    this.trigger = false; this.scoped = false; this.zoom = 0;
    this.kick = 0; this.bob = 0;
    this.id = null; // the unit this player is driving
    this.third = false; // camera behind the shoulder instead of behind the eyes
    this.back = 0;
    this.sticks = {};
    this.el = document.getElementById('fps');
    this.hitmark = document.getElementById('hitmark');

    addEventListener('keydown', (e) => this.key(e));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('mousemove', (e) => {
      if (!this.live || (this.locked && !document.pointerLockElement)) return;
      const k = 0.0023 * (1 - this.zoom * 0.65);
      this.turn(-e.movementX * k, -e.movementY * k);
      this.cursor = { x: e.clientX / innerWidth, y: e.clientY / innerHeight };
    });
    addEventListener('mousedown', (e) => {
      if (!this.live || this.game.touch) return;
      if (!document.pointerLockElement) this.grab();
      if (e.button === 1) { e.preventDefault(); this.swap(); }
      if (e.button === 0) this.trigger = true;
      if (e.button === 2) this.secondary(true);
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.trigger = false;
      if (e.button === 2) this.secondary(false);
    });
    addEventListener('blur', () => this.letGo());
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) { this.locked = true; return; }
      if (this.locked && this.live) this.game.leave();
      this.locked = false;
    });
    document.getElementById('leave').addEventListener('click', () => this.game.leave());

    for (const slot of ['alt', 'move', 'power', 'ult']) {
      document.getElementById(`skill-${slot}`).addEventListener('click', (e) => {
        e.currentTarget.blur();
        if (this.unit?.def.abilities?.[slot]?.kind === 'guard') this.secondary(!this.unit.guarding); else this.ability(slot);
      });
    }

    // Touch: left half of the screen walks, right half aims.
    const c = game.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (!this.live || e.pointerType !== 'touch') return;
      const side = e.clientX < innerWidth / 2 ? 'walk' : 'aim';
      this.sticks[side] = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    });
    addEventListener('pointermove', (e) => {
      if (!this.live) return;
      const { walk, aim } = this.sticks;
      if (walk?.id === e.pointerId) { walk.dx = (e.clientX - walk.x) / 60; walk.dy = (e.clientY - walk.y) / 60; }
      if (aim?.id === e.pointerId) {
        this.turn(-(e.clientX - aim.x) * 0.006, -(e.clientY - aim.y) * 0.005);
        aim.x = e.clientX; aim.y = e.clientY;
      }
    });
    for (const type of ['pointerup', 'pointercancel']) {
      addEventListener(type, (e) => { for (const s in this.sticks) if (this.sticks[s].id === e.pointerId) delete this.sticks[s]; });
    }
  }

  get unit() { return this.game.sim?.piloted(this.id); }
  get live() { return this.game.playing && !!this.unit; }

  letGo() { this.keys.clear(); this.trigger = false; this.secondary(false); this.sticks = {}; }

  /** Right mouse: a hero's second move, or the scope. */
  secondary(down) {
    const alt = this.unit?.def.abilities?.alt;
    this.scoped = down && !alt;
    if (alt?.kind === 'guard') this.game.sim.block(this.id, down);
    else if (alt && down) this.ability('alt');
  }

  turn(yaw, pitch) {
    this.yaw += yaw;
    this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch + pitch));
  }

  enter(id, yaw) {
    this.id = id;
    const u = this.unit;
    this.letGo();
    this.cursor = null;
    this.yaw = yaw ?? u.yaw; if (yaw === undefined) this.pitch = -0.04; this.zoom = 0; this.kick = 0;
    this.followers = false;
    if (this.kind !== u.type) this.third = !!u.def.hands.third;
    this.kind = u.type;
    this.back = this.third ? 1 : 0;
    this.el.hidden = false;
    document.body.classList.add('inside');
    this.arm(u);
    this.grab();
  }

  grab() {
    if (!this.game.touch) {
      // Without pointer lock (some embeds refuse it) plain mouse movement and the arrow keys still turn.
      try { Promise.resolve(this.game.canvas.requestPointerLock?.()).catch(() => {}); } catch { /* same */ }
    }
  }

  exit() {
    this.id = null;
    this.letGo();
    this.el.hidden = true;
    this.el.classList.remove('scoped');
    document.body.classList.remove('inside');
    if (this.gun) this.gun.visible = false;
    this.locked = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** The weapon at the bottom of the screen. */
  arm(u) {
    const { view } = this.game;
    this.guns ??= {};
    for (const g of Object.values(this.guns)) g.visible = false;
    if (!this.guns[u.type]) {
      const g = new T.Group();
      const heavy = u.type === 'breaker';
      if (u.def.worker) { // workers carry a hammer, not a weapon
        const wood = new T.Mesh(new T.BoxGeometry(0.045, 0.045, 0.55), toon(0x8a5a34));
        const head = new T.Mesh(new T.BoxGeometry(0.2, 0.11, 0.11), toon(0x94a3b8));
        wood.position.z = -0.2; head.position.z = -0.48;
        const hammer = new T.Group();
        hammer.add(wood, head);
        hammer.position.set(0.3, -0.27, -0.42);
        hammer.rotation.set(0.7, 0.2, 0);
        g.add(hammer);
      } else if (u.def.hands.reach) { // a machine-breaker's blade
        const steel = new T.Mesh(new T.BoxGeometry(0.035, 0.09, 0.85), toon(0xcbd5e1));
        const edge = new T.Mesh(new T.BoxGeometry(0.02, 0.02, 0.85), toon(0xf97316, { emissive: 0xf97316 }));
        const grip = new T.Mesh(new T.BoxGeometry(0.05, 0.05, 0.22), toon(0x2b2740));
        steel.position.z = -0.45; edge.position.set(0, 0.05, -0.45); grip.position.z = 0.08;
        const blade = new T.Group();
        blade.add(steel, edge, grip);
        blade.position.set(0.3, -0.26, -0.5);
        blade.rotation.set(0.5, 0.25, 0);
        g.add(blade);
      } else for (const x of heavy ? [-0.42, 0.42] : [0.2]) {
        const b = view.make({ spinner: 'blaster_n' }[u.type] ?? 'blaster_d', { height: heavy ? 0.24 : 0.17 });
        b.position.set(x, heavy ? -0.38 : -0.27, heavy ? -0.75 : -0.46);
        g.add(b);
      }
      g.traverse((o) => { o.castShadow = o.receiveShadow = false; });
      view.camera.add(g);
      this.guns[u.type] = g;
    }
    this.gun = this.guns[u.type];
    this.gun.visible = true;
  }

  dir(spread = 0) {
    const yaw = this.yaw + (Math.random() - 0.5) * spread, pitch = this.pitch + (Math.random() - 0.5) * spread;
    const c = Math.cos(pitch);
    return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: Math.cos(yaw) * c };
  }

  key(e) {
    if (!this.live || e.ctrlKey || e.metaKey) return;
    if (e.code !== 'F5' && e.code !== 'F12') e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    const { game } = this, { sim } = game, u = this.unit;
    if (e.code === 'KeyF' || e.code === 'Escape') game.leave();
    else if (e.code === 'KeyR') sim.reload(u.id);
    else if (e.code === 'KeyV') this.third = !this.third;
    else if (e.code === 'Space') sim.jump(u.id);
    else if (e.code.startsWith('Shift')) this.ability('move');
    else if (e.code === 'KeyE') this.ability('power');
    else if (e.code === 'KeyQ') this.ability('ult');
    else if (e.code === 'KeyG') this.rally();
    else if (e.code === 'KeyH') game.hud.toggleKit();
    else if (e.code === 'KeyO') game.hud.togglePractice();
    else if (e.code === 'KeyC') this.point();
    else if (e.code === 'KeyT') this.swap();
    else if (e.code === 'KeyZ') sim.useItem(u.id);
    else if (e.code === 'KeyB') game.sendLoot(u.id);
  }

  ability(slot) {
    const u = this.unit, a = u?.def.abilities?.[slot], { sim, sound } = this.game;
    if (!a) return;
    const h = u.heading;
    // Dashes go the way you're walking; everything else goes where you're aiming.
    const ally = a.kind === 'mend' && this.gaze(); // healing goes to whoever you're looking at
    const at = ally || (a.kind === 'phase' && h ? { x: u.x + h.x * 20, z: u.z + h.z * 20 } : this.aimed(a.reach ?? 1));
    if (!sim.use(u.id, slot, at)) sound.play('ui', { volume: 0.4, rate: 0.6 });
  }

  /** The ground under the crosshair, no further than reach. */
  aimed(reach) {
    const u = this.unit, d = this.dir();
    const { at } = this.game.sim.trace(u.team, this.eye(), d, reach);
    return { x: at.x, z: at.z };
  }

  /** The comrade you're looking at, if you could step into them. */
  gaze() {
    const u = this.unit, d = this.dir(), { sim } = this.game;
    let best = null, closest = Infinity;
    for (const v of sim.units.values()) {
      if (v === u || v.team !== u.team || !v.def.hands || sim.pilots.has(v.id)) continue;
      const x = v.x - u.x, z = v.z - u.z, far = Math.hypot(x, z);
      if (far < 0.5 || far > 110 || x * d.x + z * d.z <= 0) continue;
      const side = Math.abs(Math.atan2(x * d.z - z * d.x, x * d.x + z * d.z));
      const rise = Math.abs(Math.atan2(v.floor + v.y + v.def.height * 0.55 - u.floor - u.y - u.def.eye, far) - this.pitch);
      // Forgiving: about a body either side, and never less than a couple of degrees.
      const off = Math.max(side / Math.max(0.045, Math.atan((v.def.radius * 1.5) / far)), rise / Math.max(0.07, Math.atan((v.def.height * 0.8) / far)));
      if (off < 1 && off < closest && sim.clear(u, v)) { closest = off; best = v; }
    }
    return best;
  }

  /** Step straight into whoever you're looking at. */
  swap() {
    const v = this.gaze();
    if (v) this.game.join(v, true); else this.game.say('Look at one of your own to become them');
  }

  nearby() {
    const u = this.unit;
    return this.game.sim.army('A').filter((v) => v.id !== u.id && Math.hypot(v.x - u.x, v.z - u.z) < 30).map((v) => v.id);
  }

  /** Bring the squad along, or leave it here. */
  rally() {
    const { game } = this, near = this.nearby();
    this.followers = !this.followers && near.length > 0;
    if (this.followers) game.sim.orderFollow(near, this.id, game.mission ? 4.5 : 2.2); else game.sim.orderStop(near);
    game.say(!near.length ? 'No one close enough to follow' : this.followers ? `${near.length} following you` : 'Squad holding here');
  }

  /** Send the squad to whatever is under the crosshair. */
  point() {
    const { sim, view, sound } = this.game, ids = this.nearby();
    if (!ids.length) { this.game.say('No one close enough to send'); return; }
    const { x, z } = this.aimed(45);
    sim.orderMove(ids, x, z, 'amove');
    this.followers = false;
    view.ping(x, z, true);
    sound.play('confirm', { volume: 0.6 });
    this.game.say(`${ids.length} advancing`);
  }

  eye() { const u = this.unit; return { x: u.x, y: u.floor + u.y + u.def.eye, z: u.z }; }

  /** Before each sim step: walk and shoot. */
  step() {
    const u = this.unit;
    if (!u) return;
    const k = this.keys, w = this.sticks.walk;
    let f = k.has('KeyW') - k.has('KeyS'), r = k.has('KeyD') - k.has('KeyA');
    if (w) { f = -w.dy; r = w.dx; }
    const l = Math.max(1, Math.hypot(f, r));
    f /= l; r /= l;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const sprint = (k.has('ShiftLeft') || k.has('ShiftRight')) && f > 0 && !this.scoped;
    const slow = this.scoped ? 0.5 : 1;
    this.game.sim.drive(u.id, (s * f - c * r) * slow, (c * f + s * r) * slow, this.yaw, sprint);

    let firing = this.trigger;
    if (this.game.touch) firing = this.onTarget(u);
    if (!firing) return;
    const { sim } = this.game, { hands } = u.def;
    const before = u.firedAt;
    let dir = this.dir((hands.spread ?? 0) * (this.scoped ? 0.3 : 2));
    if (this.back > 0.5) dir = this.converge(dir);
    const hit = sim.shoot(u.id, this.eye(), dir);
    if (u.firedAt === before) return;
    this.kick = 1;
    if (!hands.reach) this.pitch = Math.min(1.3, this.pitch + (hands.splash ? 0.012 : 0.0025));
    if (hit) this.mark();
  }

  /** In third person the camera sits off to one side, so aim the shot at what the crosshair covers. */
  converge(dir) {
    const u = this.unit, c = this.game.view.camera.position, eye = this.eye();
    const ahead = Math.max(0, (eye.x - c.x) * dir.x + (eye.y - c.y) * dir.y + (eye.z - c.z) * dir.z);
    const from = { x: c.x + dir.x * ahead, y: c.y + dir.y * ahead, z: c.z + dir.z * ahead };
    const { at } = this.game.sim.trace(u.team, from, dir);
    const x = at.x - eye.x, y = at.y - eye.y, z = at.z - eye.z, l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l };
  }

  onTarget(u) {
    const d = this.dir();
    for (const e of this.game.sim.units.values()) {
      if (e.team === u.team) continue;
      const x = e.x - u.x, z = e.z - u.z, far = Math.hypot(x, z);
      if (far > (u.def.hands.reach ? u.def.hands.reach + e.def.radius : 45)) continue;
      const off = Math.abs(Math.atan2(x * d.z - z * d.x, x * d.x + z * d.z));
      if (off < Math.atan((e.def.radius * 1.2) / far) && this.game.sim.clear(u, e)) return true;
    }
    return false;
  }

  mark() { this.hitmark.animate([{ opacity: 1 }, { opacity: 0 }], 180); }

  /** The camera behind the soldier's eyes. */
  pose(dt) {
    const u = this.unit;
    const v = this.game.view.units.get(u.id);
    const k = this.keys;
    this.turn((k.has('ArrowLeft') - k.has('ArrowRight')) * dt * 1.9, (k.has('ArrowUp') - k.has('ArrowDown')) * dt * 1.2);
    if (!this.game.touch && !document.pointerLockElement && this.cursor) {
      // The cursor can run out of screen here, so resting it near an edge keeps turning.
      const push = (v) => Math.sign(v - 0.5) * Math.max(0, Math.abs(v - 0.5) - 0.4) * 10;
      this.turn(-push(this.cursor.x) * dt * 2, 0);
    }
    this.zoom += ((this.scoped ? 1 : 0) - this.zoom) * Math.min(1, dt * 14);
    this.kick *= Math.exp(-dt * 16);
    const speed = Math.hypot(u.vx, u.vz);
    this.bob += speed * dt * 1.6;
    const sway = Math.min(1, speed / 5) * (1 - this.zoom);
    const { fov, scopeFov = fov, reach } = u.def.hands;
    this.back += ((this.third && !this.scoped ? 1 : 0) - this.back) * Math.min(1, dt * 10);
    const scoped = this.zoom > 0.6 && scopeFov < fov;
    this.el.classList.toggle('scoped', scoped);
    this.gun.visible = !scoped && this.back < 0.3;
    this.gun.position.set(Math.sin(this.bob) * 0.012 * sway, Math.abs(Math.cos(this.bob)) * 0.012 * sway, reach ? -this.kick * 0.25 : this.kick * 0.07);
    this.gun.rotation.set(this.kick * 0.06 - (this.game.sim.pilots.get(u.id).reload > 0 ? 0.7 : 0), reach ? this.kick * 1.1 : 0, 0);

    const pose = {
      x: v?.x ?? u.x, y: (v?.y ?? u.y + u.floor) + u.def.eye + Math.abs(Math.cos(this.bob)) * 0.05 * sway, z: v?.z ?? u.z,
      yaw: this.yaw, pitch: this.pitch, fov: fov + (scopeFov - fov) * this.zoom,
    };
    if (this.back > 0.01) {
      // Behind the right shoulder, pulled in when a rock is in the way.
      const d = this.dir(), size = u.def.height / 2, side = 0.75 * size, far = 3.6 * size;
      const x = -d.x * far - Math.cos(this.yaw) * side, y = -d.y * far + 0.35 * size, z = -d.z * far + Math.sin(this.yaw) * side;
      const l = Math.hypot(x, y, z), dir = { x: x / l, y: y / l, z: z / l };
      let room = l;
      for (const o of [...this.game.sim.obstacles, ...this.game.sim.cliffs]) { const t = rayBox(pose, dir, o, room + 0.4); if (t !== null) room = Math.max(0.3, Math.min(room, t - 0.4)); }
      room *= this.back;
      pose.x += dir.x * room; pose.y = Math.max(u.floor + 0.3, pose.y + dir.y * room); pose.z += dir.z * room;
    }
    return pose;
  }

  /** Where shots appear to leave the gun. */
  muzzle() {
    const { camera } = this.game.view;
    if (this.back > 0.5) return null;
    return camera.localToWorld(new T.Vector3(this.zoom > 0.6 ? 0 : 0.2, this.zoom > 0.6 ? -0.3 : -0.2, -1));
  }
}
