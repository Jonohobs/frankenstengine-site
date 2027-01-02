// The overhead half: camera, selecting and giving orders.
import { HALF, HEAP_RADIUS, TEAMS, UNITS, BELT } from './data.js';

const PITCH = 0.98; // radians below the horizon

export class Command {
  constructor(game) {
    this.game = game;
    this.x = 0; this.z = 0; this.zoom = 34;
    this.keys = new Set();
    this.groups = {};
    this.plan = null; // the kind of building being placed
    this.mouse = null;
    this.drag = null;
    this.touches = new Map();
    this.marquee = document.getElementById('marquee');
    const c = game.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', (e) => { this.touches.delete(e.pointerId); this.drag = null; this.marquee.hidden = true; });
    document.addEventListener('mouseleave', () => { this.mouse = null; });
    addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
    c.addEventListener('wheel', (e) => { if (this.live) this.zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse = null; });
  }

  get live() { return this.game.playing && this.game.role === 'commander' && !this.game.soldier.unit; }
  get selected() { return this.game.view.selected; }

  zoomBy(k) { this.zoom = Math.max(13, Math.min(58, this.zoom * k)); }

  look(x, z) { this.x = Math.max(-HALF, Math.min(HALF, x)); this.z = Math.max(-HALF, Math.min(HALF, z)); }

  /** Where the overhead camera wants to be. */
  pose() {
    return {
      x: this.x, y: Math.sin(PITCH) * this.zoom, z: this.z + Math.cos(PITCH) * this.zoom,
      yaw: Math.PI, pitch: -PITCH, fov: 50,
    };
  }

  update(dt) {
    if (!this.live) return;
    const k = this.keys;
    let dx = (k.has('KeyD') || k.has('ArrowRight')) - (k.has('KeyA') || k.has('ArrowLeft'));
    let dz = (k.has('KeyS') || k.has('ArrowDown')) - (k.has('KeyW') || k.has('ArrowUp'));
    if (!this.drag && this.mouse && !this.game.touch) {
      const { x, y } = this.mouse, edge = 6;
      dx += (x > innerWidth - edge) - (x < edge);
      dz += (y > innerHeight - edge) - (y < edge);
    }
    const speed = this.zoom * 1.05 * dt;
    if (dx || dz) this.look(this.x + Math.sign(dx) * speed, this.z + Math.sign(dz) * speed);
  }

  // ---- selecting ----

  select(ids, add = false) {
    if (!add) this.selected.clear();
    for (const id of ids) this.selected.add(id);
    if (ids.length) this.game.sound.play('ui', { volume: 0.5 });
    this.game.tips.did('select');
  }

  own(u) { return u.team === 'A' && !u.def.building; }

  /** The one building that's selected, if that's what the selection is. */
  get building() {
    const u = this.selected.size === 1 ? this.game.sim.units.get([...this.selected][0]) : null;
    return u?.def.building ? u : null;
  }

  idlers() { return this.game.sim.workers('A').filter((u) => u.order.type === 'idle'); }

  /** Step through workers with nothing to do. */
  nextIdle() {
    const list = this.idlers();
    if (!list.length) { this.game.say('Every worker is busy'); return; }
    const at = list.findIndex((u) => this.selected.has(u.id));
    const u = list[(at + 1) % list.length];
    this.select([u.id]);
    this.look(u.x, u.z);
  }

  // ---- building ----

  /** Start placing a building, or stop if it's the one already in hand. */
  planFor(type) {
    const { sim } = this.game, def = UNITS[type];
    if (!this.live) return;
    if (this.plan === type) { this.unplan(); return; }
    if (def.needs && !sim.has('A', def.needs)) return this.game.refuse('needs', type);
    if (sim.teams.A.scrap < def.cost) return this.game.refuse('scrap', type);
    this.plan = type;
    this.game.say(this.game.touch ? `Tap clear ground for the ${def.name.toLowerCase()}` : `Click clear ground for the ${def.name.toLowerCase()}. Right-click to cancel`);
  }

  /** Two clicks lay a belt: where it starts, then where it goes. */
  planBelt() {
    if (!this.live) return;
    if (this.plan === 'belt') return this.unplan();
    this.plan = 'belt';
    this.from = null;
    this.game.say(`${this.game.touch ? 'Tap' : 'Click'} where the belt starts, then where it goes. ${BELT.price} scrap a metre`);
  }

  beltPoint(p) {
    const { game } = this;
    if (!this.from) { this.from = p; game.view.ping(p.x, p.z, false); return; }
    const b = game.sim.lay('A', this.from, p);
    if (typeof b === 'string') { game.refuse(b, 'belt'); if (b === 'scrap') this.unplan(); return; }
    game.sound.play('confirm', { volume: 0.6 });
    this.unplan();
  }

  unplan() { this.plan = null; this.from = null; }

  /** Choose where the hurt go. */
  planAid() {
    if (!this.live) return;
    if (this.plan === 'aid') return this.unplan();
    this.plan = 'aid';
    this.game.say(`${this.game.touch ? 'Tap' : 'Click'} where hurt soldiers should go to mend`);
  }

  /** Where the building in hand would go: { type, x, z, ok }. */
  get ghost() {
    if (!this.plan || this.plan === 'aid' || !this.live || !this.mouse || this.game.touch) return null;
    const p = this.game.view.toGround(this.mouse.x, this.mouse.y);
    if (!p) return null;
    if (this.plan === 'belt') {
      const len = this.from ? Math.hypot(p.x - this.from.x, p.z - this.from.z) : BELT.min;
      return { type: 'belt', from: this.from, x: p.x, z: p.z, ok: len >= BELT.min && len <= BELT.max };
    }
    const x = Math.round(p.x), z = Math.round(p.z);
    return { type: this.plan, x, z, ok: !this.game.sim.fits('A', this.plan, x, z) };
  }

  build(sx, sy, more) {
    const { game } = this, type = this.plan, p = game.view.toGround(sx, sy);
    if (!p) return;
    if (type === 'belt') return this.beltPoint(p);
    if (type === 'aid') {
      game.sim.setRule('A', undefined, p);
      game.view.ping(p.x, p.z, false);
      game.sound.play('confirm', { volume: 0.5 });
      this.unplan();
      return;
    }
    const b = game.sim.place('A', type, p.x, p.z, [...this.selected]);
    if (typeof b === 'string') {
      game.refuse(b, type);
      if (b !== 'blocked') this.unplan();
      return;
    }
    game.sound.play('confirm', { volume: 0.6 });
    game.tips.did('build');
    if (!more) { this.unplan(); game.hud.tab('train'); }
  }
  all() { this.select(this.game.sim.army('A').map((u) => u.id)); }

  /** Send the selection: at an enemy if one is under the cursor, otherwise to the ground there. */
  send(sx, sy, run) {
    const { view, sim } = this.game;
    const ids = [...this.selected];
    if (!ids.length) return;
    if (this.building) return this.rally(sx, sy);
    const foe = view.unitAt(sx, sy, (u) => u.team === 'B');
    if (foe) {
      sim.orderAttack(ids, foe.id);
      view.ping(foe.x, foe.z, true);
    } else {
      const p = view.toGround(sx, sy);
      if (!p) return;
      const crew = ids.filter((id) => sim.units.get(id)?.def.worker);
      if (crew.length && this.assign(crew, p, sx, sy)) {
        const rest = ids.filter((id) => !crew.includes(id));
        if (rest.length) sim.orderMove(rest, p.x, p.z, 'amove');
        this.game.sound.play('confirm', { volume: 0.5 });
        return;
      }
      this.sendTo(p.x, p.z, run);
      return;
    }
    this.game.sound.play('confirm', { volume: 0.5 });
  }

  /** Workers sent at a heap dig it; sent at a building of yours, they finish or mend it. */
  assign(crew, p, sx, sy) {
    const { view, sim } = this.game;
    const heap = sim.heaps.find((h) => h.left > 0 && Math.hypot(h.x - p.x, h.z - p.z) < HEAP_RADIUS + 1.2);
    if (heap) { sim.orderHarvest(crew, heap.id); view.ping(heap.x, heap.z, false); return true; }
    const b = view.unitAt(sx, sy, (u) => u.team === 'A' && u.def.building);
    if (!b) return false;
    if (b.built < 1 || b.hp < b.def.hp) sim.orderBuild(crew, b.id);
    else if (b.def.dropoff) for (const id of crew) sim.toWork(sim.units.get(id));
    else return false;
    view.ping(b.x, b.z, false);
    return true;
  }

  rally(sx, sy) {
    const b = this.building, p = this.game.view.toGround(sx, sy);
    if (!p || !b.def.trains) return;
    this.game.sim.setRally(b.id, p.x, p.z);
    this.game.view.ping(p.x, p.z, false);
    this.game.say('New units will gather there');
  }

  sendTo(x, z, run) {
    const ids = [...this.selected];
    if (!ids.length) return;
    this.game.sim.orderMove(ids, x, z, run ? 'move' : 'amove');
    this.game.view.ping(x, z, false);
    this.game.sound.play('confirm', { volume: 0.5 });
    this.game.tips.did('send');
  }

  // ---- pointer ----

  down(e) {
    if (!this.live) return;
    if (e.pointerType === 'touch') return this.touchDown(e);
    if (this.plan) {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (e.button === 0) this.build(e.clientX, e.clientY, e.shiftKey);
      else if (e.button === 2) this.unplan();
      return;
    }
    if (e.button === 1) { e.preventDefault(); this.game.dropIn({ x: e.clientX, y: e.clientY }); return; }
    if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, add: e.shiftKey, box: false };
    if (e.button === 2) {
      const now = performance.now();
      const twice = this.lastSend && now - this.lastSend.t < 350 && Math.hypot(e.clientX - this.lastSend.x, e.clientY - this.lastSend.y) < 12;
      this.lastSend = { t: now, x: e.clientX, y: e.clientY };
      this.send(e.clientX, e.clientY, twice);
    }
  }

  move(e) {
    if (e.pointerType === 'touch') return this.touchMove(e);
    this.mouse = { x: e.clientX, y: e.clientY };
    const d = this.drag;
    if (!d || !this.live) return;
    if (!d.box && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.box = true;
    const r = this.rect(d, e);
    this.marquee.hidden = false;
    Object.assign(this.marquee.style, { left: `${r.x0}px`, top: `${r.y0}px`, width: `${r.x1 - r.x0}px`, height: `${r.y1 - r.y0}px` });
  }

  rect(d, e) {
    return { x0: Math.min(d.x, e.clientX), y0: Math.min(d.y, e.clientY), x1: Math.max(d.x, e.clientX), y1: Math.max(d.y, e.clientY) };
  }

  up(e) {
    if (e.pointerType === 'touch') return this.touchUp(e);
    const d = this.drag;
    if (!d || e.button !== 0) return;
    this.drag = null;
    this.marquee.hidden = true;
    if (!this.live) return;
    const { view, sim } = this.game;
    if (d.box) {
      const r = this.rect(d, e);
      const inside = [...sim.units.values()].filter((u) => this.own(u)).filter((u) => {
        const p = view.toScreen(u.x, u.def.height / 2, u.z);
        return p && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
      });
      // A box that catches soldiers leaves the workers to their work.
      const fighters = inside.filter((u) => !u.def.worker);
      this.select((fighters.length ? fighters : inside).map((u) => u.id), d.add);
      return;
    }
    this.pick(e.clientX, e.clientY, d.add);
  }

  pick(x, y, add) {
    const u = this.game.view.unitAt(x, y, (v) => this.own(v)) ?? this.game.view.unitAt(x, y, (v) => v.team === 'A' && !add);
    const now = performance.now();
    if (u && !u.def.building && this.lastPick?.id === u.id && now - this.lastPick.t < 350) {
      // Double-click: everyone of that kind in view.
      this.select([...this.game.sim.units.values()].filter((v) => {
        const p = this.game.view.toScreen(v.x, 1, v.z);
        return this.own(v) && v.type === u.type && p && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight;
      }).map((v) => v.id), add);
      return u;
    }
    this.lastPick = u && { id: u.id, t: now };
    this.select(u ? [u.id] : [], add);
    return u;
  }

  // ---- touch: drag to look, pinch to zoom, tap to select or send ----

  touchDown(e) {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: this.touches.size > 0 });
    if (this.touches.size > 1) for (const t of this.touches.values()) t.moved = true;
  }

  touchMove(e) {
    const t = this.touches.get(e.pointerId);
    if (!t || !this.live) return;
    if (Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 10) t.moved = true;
    const others = [...this.touches.entries()].filter(([id]) => id !== e.pointerId).map(([, o]) => o);
    if (others.length) {
      const o = others[0];
      const before = Math.hypot(t.x - o.x, t.y - o.y), after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      if (after > 10) this.zoomBy(before / after);
    }
    if (t.moved) {
      const a = this.game.view.toGround(t.x, t.y), b = this.game.view.toGround(e.clientX, e.clientY);
      const share = others.length ? 0.5 : 1;
      if (a && b) this.look(this.x + (a.x - b.x) * share, this.z + (a.z - b.z) * share);
    }
    t.x = e.clientX; t.y = e.clientY;
  }

  touchUp(e) {
    const t = this.touches.get(e.pointerId);
    this.touches.delete(e.pointerId);
    if (!t || t.moved || !this.live) return;
    if (this.plan) return this.build(t.x, t.y, false);
    if (this.selected.size) { // workers in hand: a tap on a heap or a site is a job
      const crew = [...this.selected].filter((id) => this.game.sim.units.get(id)?.def.worker);
      const p = crew.length && this.game.view.toGround(t.x, t.y);
      if (p && this.assign(crew, p, t.x, t.y)) { this.game.sound.play('confirm', { volume: 0.5 }); return; }
    }
    const mine = this.game.view.unitAt(t.x, t.y, (u) => this.own(u));
    const site = !mine && this.game.view.unitAt(t.x, t.y, (u) => u.team === 'A');
    if (mine || site || !this.selected.size) this.pick(t.x, t.y, false);
    else this.send(t.x, t.y, false);
  }

  // ---- keyboard ----

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.live) return;
    this.keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    const { game } = this, { sim } = game;
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (digit && game.hud.showing === 'build') {
      const type = TEAMS.A.builds[digit - 1];
      if (type) this.planFor(type); else if (Number(digit) === TEAMS.A.builds.length + 1) this.planBelt();
    } else if (digit && e.shiftKey) {
      this.groups[digit] = [...this.selected];
      game.say(`Squad ${digit} saved`);
    } else if (digit) {
      const ids = (this.groups[digit] ?? []).filter((id) => sim.units.has(id));
      if (ids.length) this.select(ids);
    } else if (e.code === 'KeyE') this.all();
    else if (e.code === 'KeyX') game.stop();
    else if (e.code === 'KeyB') game.hud.tab(game.hud.showing === 'build' ? 'train' : 'build');
    else if (e.code === 'KeyH') this.planAid();
    else if (e.code === 'KeyG') this.nextIdle();
    else if (e.code === 'KeyQ') game.train('scavenger');
    else if (e.code === 'KeyF') {
      e.stopImmediatePropagation(); // or the same press would step straight back out
      this.keys.clear();
      game.dropIn(this.mouse);
    }
    else if (e.code === 'KeyR') game.train('saboteur');
    else if (e.code === 'KeyT') game.train('breaker');
    else if (e.code === 'Escape') { if (this.plan) this.unplan(); else this.select([]); }
    else if (e.code === 'Space') {
      const u = sim.units.get([...this.selected][0]) ?? sim.teams.A.hq;
      this.look(u.x, u.z);
    }
  }
}
