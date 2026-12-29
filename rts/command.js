// The overhead half: camera, selecting and giving orders.
import { HALF } from './data.js';

const PITCH = 0.98; // radians below the horizon

export class Command {
  constructor(game) {
    this.game = game;
    this.x = -28; this.z = 26; this.zoom = 30;
    this.keys = new Set();
    this.groups = {};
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
    if (!this.drag && this.mouse) {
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
  all() { this.select(this.game.sim.army('A').map((u) => u.id)); }

  /** Send the selection: at an enemy if one is under the cursor, otherwise to the ground there. */
  send(sx, sy, run) {
    const { view, sim } = this.game;
    const ids = [...this.selected];
    if (!ids.length) return;
    const foe = view.unitAt(sx, sy, (u) => u.team === 'B');
    if (foe) {
      sim.orderAttack(ids, foe.id);
      view.ping(foe.x, foe.z, true);
    } else {
      const p = view.toGround(sx, sy);
      if (!p) return;
      this.sendTo(p.x, p.z, run);
      return;
    }
    this.game.sound.play('confirm', { volume: 0.5 });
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
      const ids = sim.army('A').filter((u) => {
        const p = view.toScreen(u.x, u.def.height / 2, u.z);
        return p && p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
      }).map((u) => u.id);
      this.select(ids, d.add);
      return;
    }
    this.pick(e.clientX, e.clientY, d.add);
  }

  pick(x, y, add) {
    const u = this.game.view.unitAt(x, y, (v) => this.own(v));
    const now = performance.now();
    if (u && this.lastPick?.id === u.id && now - this.lastPick.t < 350) {
      // Double-click: everyone of that kind in view.
      this.select(this.game.sim.army('A').filter((v) => {
        const p = this.game.view.toScreen(v.x, 1, v.z);
        return v.type === u.type && p && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight;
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
    const mine = this.game.view.unitAt(t.x, t.y, (u) => this.own(u));
    if (mine || !this.selected.size) this.pick(t.x, t.y, false);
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
    if (digit && e.shiftKey) {
      this.groups[digit] = [...this.selected];
      game.say(`Squad ${digit} saved`);
    } else if (digit) {
      const ids = (this.groups[digit] ?? []).filter((id) => sim.units.has(id));
      if (ids.length) this.select(ids);
    } else if (e.code === 'KeyE') this.all();
    else if (e.code === 'KeyX') sim.orderStop([...this.selected]);
    else if (e.code === 'KeyF') {
      e.stopImmediatePropagation(); // or the same press would step straight back out
      this.keys.clear();
      game.dropIn();
    }
    else if (e.code === 'KeyR') game.train('saboteur');
    else if (e.code === 'KeyT') game.train('breaker');
    else if (e.code === 'Escape') this.select([]);
    else if (e.code === 'Space') {
      const u = sim.units.get([...this.selected][0]) ?? sim.teams.A.hq;
      this.look(u.x, u.z);
    }
  }
}
