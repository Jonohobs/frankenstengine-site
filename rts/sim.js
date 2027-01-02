// The battle itself: no graphics, no DOM. main.js steps it, view.js draws it, tests run it headless.
//
// Two roles act on it, and either can be a person or the computer:
//   a commander gives a team orders (place, train, orderMove, orderAttack, ...);
//   a pilot drives one unit directly (possess, drive, shoot, use, ...).
// Any number of pilots can be in at once, and every call names its team or unit,
// so a networked game only has to carry these calls.
import {
  UNITS, TEAMS, SKIRMISH, MAX_SUPPLY, POINT_INCOME, CAPTURE_TIME, CAPTURE_RADIUS, HALF, STEP,
  HEROES, heroReturn, HEAP_RADIUS, START, HABIT, HANG, HASTE, HACK_WALL, BARREL, LOOT, ITEMS, BELT, FLIP, HIGH, heightAt, rampOf, WAVE, LULL, AID, HAUL, SHIELD, DOCTRINES, HACK, WEAR, ULT, REFUND, GAP,
} from './data.js';

export const other = (team) => (team === 'A' ? 'B' : 'A');
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Half the side of the square a building or heap stands on. */
export const half = (b) => b.def ? b.def.radius * 0.85 : HEAP_RADIUS * 0.85;
/** How far a point is from the edge of that square. */
const edge = (p, b, h = half(b)) => Math.hypot(Math.max(0, Math.abs(p.x - b.x) - h), Math.max(0, Math.abs(p.z - b.z) - h));
/** The nearest point to p on a line from (x1, z1) to (x2, z2): how far along, and how far off. */
function along(p, b) {
  const dx = b.x2 - b.x1, dz = b.z2 - b.z1;
  const k = Math.max(0, Math.min(1, ((p.x - b.x1) * dx + (p.z - b.z1) * dz) / (b.len * b.len)));
  return { s: k * b.len, off: Math.hypot(b.x1 + dx * k - p.x, b.z1 + dz * k - p.z) };
}
const REACH = 2.1; // how close a worker has to get to work on something

function rng(seed) { // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far along a ray (0..max) it enters a box standing on the ground, or null. */
export function rayBox(o, d, box, max) {
  let near = 0, far = max;
  const lo = [box.x - box.w / 2, 0, box.z - box.d / 2];
  const hi = [box.x + box.w / 2, box.h, box.z + box.d / 2];
  const from = [o.x, o.y, o.z], dir = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (from[i] < lo[i] || from[i] > hi[i]) return null;
      continue;
    }
    let a = (lo[i] - from[i]) / dir[i], b = (hi[i] - from[i]) / dir[i];
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    if (near > far) return null;
  }
  return near;
}

/** Same for an upright cylinder, treated as a disc in plan with a height check. */
export function rayCylinder(o, d, c, radius, height, max) {
  const ox = o.x - c.x, oz = o.z - c.z;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return null;
  const b = ox * d.x + oz * d.z;
  const disc = b * b - a * (ox * ox + oz * oz - radius * radius);
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const enter = Math.max(0, (-b - root) / a), leave = (-b + root) / a;
  if (leave < 0 || enter > max) return null;
  const y0 = o.y + d.y * enter, y1 = o.y + d.y * leave;
  if ((y0 > height && y1 > height) || (y0 < 0 && y1 < 0)) return null;
  return enter;
}

/** n spots packed in rings around a point. */
export function formation(n, spacing) {
  const spots = [{ x: 0, z: 0 }];
  for (let ring = 1; spots.length < n; ring++) {
    for (let k = 0; k < ring * 6 && spots.length < n; k++) {
      const a = (k / (ring * 6)) * Math.PI * 2;
      spots.push({ x: Math.cos(a) * ring * spacing, z: Math.sin(a) * ring * spacing });
    }
  }
  return spots;
}

export class Sim {
  constructor({ nav, seed = 1, ai = ['B'], pay = {}, level = SKIRMISH }) {
    this.nav = nav;
    this.level = level;
    this.obstacles = level.obstacles;
    this.pay = { A: 1, B: 1, ...pay }; // income multipliers, for handicaps
    this.random = rng(seed);
    this.time = 0;
    this.tick = 0;
    this.nextId = 1;
    this.units = new Map();
    this.events = [];
    this.winner = null;
    this.pilots = new Map(); // unit id -> { ammo, reload }
    this.fallen = []; // heroes waiting to come back
    this.fields = []; // healing circles
    this.plateaus = level.plateaus ?? [];
    // High ground as solid blocks, for anything that travels in a straight line.
    this.cliffs = this.plateaus.map((p) => ({ x: p.x, z: p.z, w: p.w, d: p.d, h: HIGH.height }));
    this.loot = []; // { id, type, x, z, until }
    this.belts = []; // { id, team, x1, z1, x2, z2, len, hp, hack }
    this.cargo = []; // scrap riding a belt: { belt, s, scrap }
    this.practice = false; // for whoever is hand-driving: no cooldowns, ultimate always ready
    this.barrels = (level.barrels ?? []).map(([x, z], id) => ({ id, x, z, home: { x, z }, hp: BARREL.hp, fuse: 0, quiet: false, gone: 0 }));
    this.points = level.points.map((p, id) => ({ ...p, id, owner: null, claim: null, progress: 0 }));
    this.teams = {};
    for (const [key, t] of Object.entries(TEAMS)) {
      this.teams[key] = { scrap: t.startScrap, income: 0, earned: [], rally: null, hq: null, lost: 0, killed: 0, habits: {}, aid: null,
        doctrine: 'stack', intel: { stage: 0, progress: 0, rate: 0 } };
    }
    this.heaps = (level.heaps ?? []).map((h, id) => ({ id, x: h.x, z: h.z, left: h.scrap, full: h.scrap, wall: nav.block(h.x, h.z, HEAP_RADIUS * 0.85) }));
    for (const b of level.buildings) {
      const u = this.spawn(b.type, b.team, b.x, b.z);
      if (b.type === 'hq') this.teams[b.team].hq = u;
    }
    if (level.mission) this.mission = level.mission(this); // brings its own units and its own ending
    else this.muster();
    for (const team of ai) this.newDoctrine(team);
    this.ais = ai.map((team) => new Commander(this, team));
  }

  /** Starting armies for the standard battle. */
  muster() {
    for (const team of ['A', 'B']) {
      this.teams[team].aid = this.beside(this.teams[team].hq, { x: 0, z: 0 }, 5);
      const s = team === 'A' ? 1 : -1;
      this.teams[team].rally = { x: START.rally.x * s, z: START.rally.z * s };
      const spots = formation(TEAMS[team].guards, 1.8);
      for (const p of spots) this.spawn(TEAMS[team].trains[1], team, START.rally.x * s + p.x, START.rally.z * s + p.z);
      const near = this.nearest(this.heaps, this.teams[team].hq);
      for (let i = 0; i < TEAMS[team].workers; i++) {
        const u = this.spawn(TEAMS[team].worker, team, (START.workers.x + i) * s, (START.workers.z - i) * s);
        u.order = { type: 'harvest', id: near.id };
      }
    }
    HEROES.A.forEach((type, i) => this.spawn(type, 'A', START.heroes.x + i * 2.2, START.heroes.z + i * 2.2));
    HEROES.B.forEach((type) => this.spawn(type, 'B', -START.heroes.x, -START.heroes.z));
  }

  end(winner) {
    if (this.winner) return;
    this.winner = winner;
    this.emit('over', { winner });
  }

  emit(type, data) { this.events.push({ type, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }

  /** What a type is: a mission can bring its own. */
  kind(type) { return this.level.kinds?.[type] ?? UNITS[type]; }

  spawn(type, team, x, z) {
    const def = this.kind(type);
    const u = {
      id: this.nextId++, type, def, team, x, z, hp: def.hp, yaw: team === 'A' ? 2.3 : -0.8, vx: 0, vz: 0,
      order: { type: 'idle' }, guard: { x, z }, target: null, cooldown: this.random() * 0.4,
      y: 0, vy: 0, leap: null, stunUntil: 0, rootUntil: 0, ready: { move: 0, power: 0, alt: 0 }, charge: 0, casting: null, boostUntil: 0, guarding: false, hang: 0, hasteUntil: 0, lured: null, fake: 0, hack: 0, floor: 0, item: null, trick: null,
      carry: 0, load: 0, heap: null, dest: null, stuck: 0, jam: 0, asideUntil: 0, hurtAt: -99, hurtBy: null, firedAt: -99, agent: null,
    };
    if (def.building) {
      Object.assign(u, { built: 1, queue: [], rally: null, wall: this.nav.block(x, z, half(u)) });
      this.makeRoom(u);
    } else {
      const p = this.nav.closest(x, z) ?? { x, z };
      u.x = p.x; u.z = p.z;
      u.floor = this.ground(p.x, p.z);
      u.guard = { ...p };
      u.agent = this.nav.add(p.x, p.z, def);
    }
    this.units.set(u.id, u);
    return u;
  }

  /** Anyone standing where a building goes up is moved to its edge. */
  makeRoom(b) {
    for (const u of this.units.values()) {
      if (!u.agent || u.leap || edge(u, b) > 0.9) continue;
      const p = this.nav.closest(u.x, u.z);
      if (!p) continue;
      this.teleport(u, p);
      u.dest = null;
    }
  }

  ground(x, z) { return heightAt(this.plateaus, x, z); }
  teleport(u, p) {
    u.x = p.x; u.z = p.z; u.floor = this.ground(p.x, p.z);
    u.agent.teleport({ x: p.x, y: u.floor, z: p.z });
  }

  /** Everyone who fights: no buildings, no workers, no couriers. */
  army(team) { return [...this.units.values()].filter((u) => u.team === team && !u.def.building && !u.def.worker && !u.fake && !u.def.courier); }

  /** How many points with this perk a team holds. */
  holds(team, perk) { return this.points.filter((p) => p.owner === team && p.perk === perk).length; }
  recruits(team) { return this.army(team).filter((u) => !u.def.hero); }
  workers(team) { return [...this.units.values()].filter((u) => u.team === team && u.def.worker); }
  buildings(team, type) { return [...this.units.values()].filter((u) => u.team === team && u.def.building && (!type || u.type === type)); }
  has(team, type) { return this.buildings(team, type).some((b) => b.built === 1); }

  /** Supply in use, counting units still being trained. Heroes are free. */
  supply(team) {
    let n = 0;
    for (const u of this.units.values()) {
      if (u.team !== team) continue;
      if (u.def.building) for (const j of u.queue) n += UNITS[j.type].supply ?? 1;
      else if (!u.def.hero && !u.fake && !u.def.courier) n += u.def.supply ?? 1;
    }
    return n;
  }
  cap(team) { return Math.min(MAX_SUPPLY, this.buildings(team).reduce((n, b) => n + (b.built === 1 ? b.def.feeds ?? 0 : 0), 0)); }

  nearest(list, p) { return list.reduce((best, o) => (!best || dist(o, p) < dist(best, p) ? o : best), null); }

  // ---- orders ----

  /** Queue a unit at the least busy building that trains it. Returns why not, or null when it worked. */
  train(team, type, at) {
    const t = this.teams[team], def = UNITS[type];
    if (!TEAMS[team].trains.includes(type) || this.winner) return 'unavailable';
    const ready = this.buildings(team).filter((b) => b.built === 1 && b.def.trains?.includes(type) && (!at || b.id === at));
    if (!ready.length) return 'building';
    if (t.scrap < def.cost) return 'scrap';
    if (this.supply(team) + (def.supply ?? 1) > this.cap(team)) return this.cap(team) >= MAX_SUPPLY ? 'full' : 'cap';
    t.scrap -= def.cost;
    ready.reduce((a, b) => (b.queue.length < a.queue.length ? b : a)).queue.push({ type, left: def.trainTime });
    return null;
  }

  /** Take the last one of a kind back out of the queues, or out of one building's. */
  cancel(team, type, at) {
    const b = this.buildings(team).filter((v) => (!at || v.id === at) && v.queue.some((j) => j.type === type)).sort((p, q) => q.queue.length - p.queue.length)[0];
    if (!b) return;
    b.queue.splice(b.queue.findLastIndex((j) => j.type === type), 1);
    this.teams[team].scrap += UNITS[type].cost;
  }

  /** Could this go here? Returns why not, or null. */
  fits(team, type, x, z) {
    const def = UNITS[type], h = half({ def });
    if (Math.max(Math.abs(x), Math.abs(z)) + h + GAP > HALF) return 'blocked';
    const gap = (o, w, d) => Math.hypot(Math.max(0, Math.abs(x - o.x) - w - h), Math.max(0, Math.abs(z - o.z) - d - h));
    for (const o of this.obstacles) if (gap(o, o.w / 2, o.d / 2) < GAP) return 'blocked';
    for (const o of this.heaps) if (o.left > 0 && gap(o, half(o), half(o)) < GAP) return 'blocked';
    for (const p of this.points) if (gap(p, 0, 0) < CAPTURE_RADIUS) return 'blocked';
    for (const p of this.plateaus) {
      for (const o of [p, rampOf(p)]) if (gap(o, o.w / 2, o.d / 2) < GAP) return 'blocked';
    }
    for (const b of this.belts) if (along({ x, z }, b).off < h + 1) return 'blocked';
    for (const b of this.units.values()) {
      if (b.def.building ? gap(b, half(b), half(b)) < GAP : b.team !== team && gap(b, 0, 0) < 1.5) return 'blocked';
    }
    return null;
  }

  /** Mark out a building and send workers to put it up. Returns the site, or why not. */
  place(team, type, x, z, ids = []) {
    const def = UNITS[type], t = this.teams[team];
    if (!TEAMS[team].builds.includes(type) || this.winner) return 'unavailable';
    if (def.needs && !this.has(team, def.needs)) return 'needs';
    if (t.scrap < def.cost) return 'scrap';
    let crew = this.movable(ids).filter((u) => u.def.worker && u.team === team);
    if (!crew.length) {
      const free = this.workers(team).filter((u) => u.order.type !== 'build');
      const one = this.nearest(free.length ? free : this.workers(team), { x, z });
      if (!one) return 'workers';
      crew = [one];
    }
    x = Math.round(x); z = Math.round(z);
    const no = this.fits(team, type, x, z);
    if (no) return no;
    t.scrap -= def.cost;
    const b = this.spawn(type, team, x, z);
    b.built = 0;
    b.hp = def.hp * 0.1;
    this.orderBuild(crew.map((u) => u.id), b.id);
    this.emit('placed', { id: b.id, team, unit: type });
    return b;
  }

  /** Take down one of your own buildings for part of its price. */
  scrap(id) {
    const b = this.units.get(id);
    if (!b?.def.building || !b.def.cost || this.winner) return false;
    for (const j of b.queue) this.teams[b.team].scrap += UNITS[j.type].cost;
    this.teams[b.team].scrap += b.def.cost * REFUND * (b.built < 1 ? 1 : b.hp / b.def.hp);
    this.remove(b);
    this.emit('scrapped', { id, team: b.team, unit: b.type, x: b.x, z: b.z });
    return true;
  }

  remove(u) {
    this.units.delete(u.id);
    this.pilots.delete(u.id);
    if (u.agent) this.nav.remove(u.agent);
    if (u.wall) this.nav.clear(u.wall);
  }

  /** Workers: put up a site, or mend something damaged. */
  orderBuild(ids, id) {
    for (const u of this.movable(ids)) if (u.def.worker) { u.order = { type: 'build', id }; u.target = null; u.dest = null; }
  }

  orderHarvest(ids, id) {
    for (const u of this.movable(ids)) if (u.def.worker) { u.order = { type: 'harvest', id }; u.heap = id; u.load = 0; u.target = null; u.dest = null; }
  }

  setRally(id, x, z) {
    const b = this.units.get(id);
    if (b?.def.trains) b.rally = { x: clamp(x), z: clamp(z) };
  }

  /** kind: 'move' or 'amove' (fight anything met on the way). */
  orderMove(ids, x, z, kind = 'move') {
    const squad = this.movable(ids);
    if (!squad.length) return;
    const spacing = squad.some((u) => u.def.radius > 1) ? 3 : 1.7;
    const spots = formation(squad.length, spacing).map((s) => ({ x: x + s.x, z: z + s.z }));
    for (const spot of spots) {
      let best = 0;
      for (let i = 1; i < squad.length; i++) if (dist(squad[i], spot) < dist(squad[best], spot)) best = i;
      const [u] = squad.splice(best, 1);
      const p = this.nav.closest(clamp(spot.x), clamp(spot.z)) ?? this.nav.closest(clamp(x), clamp(z));
      if (!p) continue;
      u.order = { type: u.def.worker ? 'move' : kind, ...p };
      u.guard = p;
      u.target = null;
      u.stuck = 0;
      this.defy(u);
    }
  }

  orderAttack(ids, targetId) {
    for (const u of this.movable(ids)) { u.order = { type: 'attack', id: targetId }; u.target = targetId; this.defy(u); }
  }

  orderFollow(ids, leaderId, spacing = 2.2) {
    this.movable(ids).filter((u) => u.id !== leaderId).forEach((u, i) => {
      const s = formation(ids.length + 1, spacing)[i + 1] ?? { x: 0, z: 0 };
      u.order = { type: 'follow', id: leaderId, dx: s.x, dz: s.z };
      this.defy(u);
    });
  }

  orderStop(ids) {
    for (const u of this.movable(ids)) { u.order = { type: 'idle', hold: true }; u.guard = { x: u.x, z: u.z }; u.target = null; this.halt(u); this.defy(u); }
  }

  // ---- pulling the hurt out ----

  /** Set a team's standing rule: leave the fight below this share of health (0 for never), and where to go. */
  setRule(team, below, aid) {
    const t = this.teams[team];
    if (below !== undefined) for (const type of this.kinds(team)) this.setHabit(team, type, { hurt: below });
    const p = aid && this.nav.closest(clamp(aid.x), clamp(aid.z));
    if (p) t.aid = p;
    for (const u of this.units.values()) if (u.team === team && u.order.type === 'retreat') { u.dest = null; if (!this.habit(u).hurt) this.rejoin(u); }
  }

  /** Every kind of unit a side can field. */
  kinds(team) { return [...HEROES[team], ...TEAMS[team].trains]; }

  /** What a unit does by default: { idle, first, hurt, powers }. */
  habit(u) { return this.teams[u.team].habits[u.type] ?? HABIT; }

  /** Change some of a kind's default behaviour. Anyone acting on the old one thinks again. */
  setHabit(team, type, change) {
    const t = this.teams[team];
    t.habits[type] = { ...HABIT, ...(UNITS[type].worker ? { idle: 'dig' } : {}), ...t.habits[type], ...change };
    for (const u of this.units.values()) {
      if (u.team === team && u.type === type && u.order.auto) { u.order = { type: 'idle' }; u.guard = { x: u.x, z: u.z }; u.freeAt = 0; this.halt(u); }
    }
  }

  /** With nothing else to do, act on habit. Orders given here are marked auto, so they can be rethought. */
  act(u) {
    const { idle } = this.habit(u), team = u.team, home = this.teams[team];
    const go = (p, spread = 3) => {
      const a = u.id * 2.4, d = (u.id % 4) * spread * 0.33;
      const to = this.nav.closest(clamp(p.x + Math.cos(a) * d), clamp(p.z + Math.sin(a) * d));
      if (!to || dist(u, to) < 2.5) return;
      u.order = { type: 'amove', ...to, auto: true };
      u.guard = to;
      u.stuck = 0;
    };
    if (u.def.worker) {
      if (idle === 'guard') return;
      const job = idle === 'mend' && this.nearest(this.buildings(team).filter((b) => b.built < 1 || b.hp < b.def.hp), u);
      if (job) { u.order = { type: 'build', id: job.id, auto: true }; u.dest = null; } else this.toWork(u);
    } else if (idle === 'march') {
      // Set off with the next wave, then keep pushing: point by point to their base.
      if (!u.marching && (this.time < WAVE || this.time % WAVE > 1)) return;
      u.marching = true;
      const foe = this.teams[other(team)].hq;
      const ahead = this.points.filter((p) => p.owner !== team && dist(p, foe) < dist(u, foe) + 6);
      go(ahead.length ? this.nearest(ahead, u) : foe);
    } else if (idle === 'hunt') {
      const foes = [...this.units.values()].filter((e) => e.team !== team);
      const foe = this.nearest(foes.filter((e) => !e.def.building), u) ?? this.nearest(foes, u);
      if (foe) go(foe, 1);
    } else if (idle === 'take') {
      // Spread over the open points; with none open, stand guard on the nearest.
      const load = (p) => dist(p, u) + 14 * this.army(team).filter((v) => v !== u && v.order.auto && dist(v.order, p) < CAPTURE_RADIUS + 1).length;
      const open = this.points.filter((p) => p.owner !== team);
      const p = (open.length ? open : this.points).reduce((a, b) => (load(b) < load(a) ? b : a));
      go(p);
    } else if (idle === 'defend') {
      const struck = this.nearest([...this.units.values()].filter((v) => v.team === team && (v.def.building || v.def.worker) && this.time - v.hurtAt < 4), u);
      if (struck) go(this.units.get(struck.hurtBy) ?? struck); else if (dist(u, home.rally) > 8) go(home.rally);
    } else if (idle === 'escort') {
      const led = [...this.units.values()].filter((v) => v.team === team && v !== u && (this.pilots.has(v.id) || v.def.hero));
      const driven = led.filter((v) => this.pilots.has(v.id));
      const lead = this.nearest(driven.length ? driven : led.filter((v) => this.habit(v).idle !== 'escort'), u);
      if (!lead) return;
      const a = u.id * 2.4, d = 2.5 + (u.id % 3);
      u.order = { type: 'follow', id: lead.id, dx: Math.cos(a) * d, dz: Math.sin(a) * d, auto: true };
    }
  }

  /** A direct order to someone already hurt beats the rule, until they've mended. */
  defy(u) { u.defiant = u.hp < u.def.hp * this.habit(u).hurt; }

  /** Follow the rule. Returns true while a unit is out of the fight because of it. */
  tend(u) {
    const { aid } = this.teams[u.team], rule = this.habit(u).hurt, o = u.order;
    if (o.type !== 'retreat') {
      if (u.hp >= u.def.hp * AID.back) u.defiant = false;
      if (!rule || u.defiant || u.hp >= u.def.hp * rule) return false;
      u.order = { type: 'retreat', then: o, guard: u.guard };
      u.target = null;
      u.dest = null;
      this.emit('retreat', { id: u.id, team: u.team });
    } else if (u.hp >= u.def.hp * AID.back) { this.rejoin(u); return false; }
    if (this.haul(u)) return true;
    const a = u.id * 2.4, spot = { x: aid.x + Math.cos(a) * (u.id % 4), z: aid.z + Math.sin(a) * (u.id % 4) };
    if (dist(u, spot) > 1.5) this.go(u, spot); else this.halt(u);
    return true;
  }

  /** Mended: back to whatever they were doing. */
  rejoin(u) {
    const { then, guard } = u.order;
    u.order = then;
    u.guard = guard;
    u.dest = null;
  }

  /** A friendly Spinner nearby throws a thread and hauls them clear. */
  haul(u) {
    if (u.def.radius > HAUL.heaviest || u.type === 'spinner' || this.time < u.rootUntil || (this.tick + u.id) % 6) return false;
    const { aid } = this.teams[u.team], d = dist(u, aid);
    if (d < AID.radius + 4) return false;
    const by = [...this.units.values()].find((s) => s.type === 'spinner' && s.team === u.team && this.habit(s).powers && dist(s, u) < HAUL.reach
      && this.time >= (s.threadAt ?? 0) && this.time >= s.stunUntil);
    if (!by) return false;
    const circle = this.fields.find((f) => f.team === u.team && dist(f, u) < HAUL.pull); // a healing circle beats the walk home
    if (circle && dist(circle, u) < circle.radius) return false;
    const k = Math.min(1, HAUL.pull / d);
    const to = circle ? this.nav.closest(circle.x, circle.z) : this.nav.closest(u.x + (aid.x - u.x) * k, u.z + (aid.z - u.z) * k);
    if (!to) return false;
    by.threadAt = this.time + HAUL.cooldown;
    u.leap = { from: { x: u.x, y: u.y, z: u.z }, to, t: 0, time: Math.max(0.3, dist(u, to) / HAUL.speed), arc: 2.4, ability: {} };
    this.halt(u);
    this.emit('haul', { id: u.id, by: by.id, team: u.team, at: to });
    return true;
  }

  movable(ids) {
    return ids.map((id) => this.units.get(id)).filter((u) => u && !u.def.building && !u.def.courier && !this.pilots.has(u.id));
  }

  // ---- piloting a unit by hand ----

  possess(id) {
    const u = this.units.get(id);
    if (!u?.def.hands || this.winner || this.pilots.has(id)) return false;
    this.pilots.set(id, { ammo: u.def.hands.mag, reload: 0 });
    u.order = { type: 'idle' };
    u.target = null;
    u.cooldown = 0;
    this.halt(u);
    u.agent.updateFlags = 0;
    return true;
  }

  release(id) {
    const u = this.units.get(id);
    if (!this.pilots.delete(id) || !u) return;
    u.guarding = false;
    u.hang = 0;
    u.agent.updateFlags = 7;
    u.agent.maxSpeed = u.def.speed;
    u.guard = { x: u.x, z: u.z };
    u.dest = null;
    this.halt(u);
  }

  /** The unit a pilot is driving, if they still are. */
  piloted(id) { return this.pilots.has(id) ? this.units.get(id) : undefined; }

  /** Walk: a direction (length 0..1), which way to face, and whether to sprint. */
  drive(id, dx, dz, yaw, sprint = false) {
    const u = this.piloted(id);
    if (!u) return;
    u.yaw = yaw;
    const held = this.time < u.stunUntil || this.time < u.rootUntil;
    const speed = held || u.hang > this.time ? 0 : u.def.speed * (u.hasteUntil > this.time ? HASTE : 1) * (u.guarding ? 0.55 : sprint && !u.def.hero ? 1.55 : 1.15);
    u.dest = null;
    u.heading = Math.hypot(dx, dz) > 0.1 ? { x: dx, z: dz } : null;
    u.agent.maxSpeed = u.def.speed * 1.6 + BELT.speed;
    if (this.tricking(u) === 'flip' && !held) { // a backflip carries you back the way you were facing
      dx = -Math.sin(yaw); dz = -Math.cos(yaw);
    }
    const pace = this.tricking(u) === 'flip' && !held ? u.def.speed * FLIP.back : speed;
    const ride = this.push(u);
    u.agent.requestMoveVelocity({ x: dx * pace + ride.x, y: 0, z: dz * pace + ride.z });
  }

  /** Which stunt someone is in the middle of, if any. */
  tricking(u) { return u.trick && this.time < u.trick.at + u.trick.time ? u.trick.kind : null; }

  /** Hold a guard up, or drop it. */
  block(id, on) {
    const u = this.piloted(id);
    if (u) u.guarding = on && u.def.abilities?.alt?.kind === 'guard';
  }

  jump(id) {
    const u = this.piloted(id);
    if (u && u.hang) u.hang = 0; // let go
    else if (u && u.y === 0 && !u.leap) {
      const flip = u.type === 'larper' && this.time >= u.stunUntil && this.time >= u.rootUntil;
      if (flip) u.trick = { kind: 'flip', at: this.time, time: FLIP.time };
      u.vy = flip ? FLIP.jump : 8.4;
    }
  }

  reload(id) {
    const u = this.piloted(id), p = this.pilots.get(id);
    if (!u || !u.def.hands.mag || p.reload > 0 || p.ammo === u.def.hands.mag) return;
    p.reload = u.def.hands.reload;
    this.emit('reload', { id });
  }

  /** What a ray from a team's side runs into first: { at, unit }. */
  trace(team, origin, dir, reach = 120) {
    let best = reach, unit = null;
    for (const list of [this.obstacles, this.cliffs]) for (const o of list) { const t = rayBox(origin, dir, o, best); if (t !== null) best = t; }
    if (dir.y < 0) best = Math.min(best, -origin.y / dir.y);
    for (const e of this.units.values()) {
      if (e.team === team) continue;
      const from = { x: origin.x, y: origin.y - e.y - e.floor, z: origin.z };
      const t = rayCylinder(from, dir, e, e.def.radius * (e.def.building ? 0.85 : 1.1), e.def.height, best);
      if (t !== null && t < best) { best = t; unit = e; }
    }
    let barrel = null;
    for (const b of this.barrels) {
      if (b.gone) continue;
      const t = rayCylinder(origin, dir, b, BARREL.radiusHit, BARREL.height, best);
      if (t !== null && t < best) { best = t; barrel = b; unit = null; }
    }
    return { unit, barrel, at: { x: origin.x + dir.x * best, y: origin.y + dir.y * best, z: origin.z + dir.z * best } };
  }

  /** Pull the trigger. A shot goes exactly where the ray points; returns whoever it hit. */
  shoot(id, origin, dir) {
    const u = this.piloted(id), p = this.pilots.get(id);
    if (!u || u.cooldown > 0 || p.reload > 0 || this.time < u.stunUntil || u.guarding) return null;
    const hands = u.def.hands;
    if (hands.reach) return this.swing(u, dir);
    if (p.ammo <= 0) { this.reload(id); return null; }
    p.ammo--;
    u.cooldown = hands.cooldown;
    u.firedAt = this.time;
    const { unit: hit, barrel, at: to } = this.trace(u.team, origin, dir);
    this.emit('shot', { id, unit: u.type, team: u.team, to, hit: !!hit, hands: true });
    if (hands.splash) this.explode(to, hands.splash, hands.damage, u, hit);
    else if (barrel) this.strike(barrel, hands.damage, u);
    else if (hit) this.damage(hit, hands.damage, u);
    if (p.ammo === 0) this.reload(id);
    return hit;
  }

  /** A melee sweep: everyone in front and close enough. */
  swing(u, dir) {
    const { reach, arc, damage, cooldown } = u.def.hands;
    u.cooldown = cooldown;
    u.firedAt = this.time;
    const face = Math.atan2(dir.x, dir.z);
    for (const b of this.barrels) {
      const off = Math.atan2(b.x - u.x, b.z - u.z) - face;
      if (!b.gone && dist(u, b) < reach + 0.8 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < arc) this.strike(b, damage, u);
    }
    let first = null;
    for (const e of [...this.units.values()]) {
      if (e.team === u.team || dist(u, e) - e.def.radius > reach) continue;
      const off = Math.atan2(e.x - u.x, e.z - u.z) - face;
      if (dist(u, e) > e.def.radius && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > arc) continue;
      if (!this.clear(u, e)) continue;
      first ??= e;
      this.damage(e, damage, u);
    }
    this.emit('swing', { id: u.id, team: u.team, hit: !!first, reach, yaw: face });
    return first;
  }

  // ---- hero abilities ----

  /** Use an ability ('move', 'power', 'alt' or 'ult') towards a point on the ground. Returns whether it went off. */
  use(id, slot, point) {
    const u = this.units.get(id), a = u?.def.abilities?.[slot];
    // Pressing again mid-swing cuts the swing short, and once more drops you.
    if (slot === 'move' && a?.kind === 'thread' && (u.leap?.ability === a || u.hang > this.time)) return this.snap(u);
    const free = this.practice && this.pilots.has(id);
    if (!a || a.kind === 'guard' || (!free && this.time < (u.ready[slot] ?? 0)) || this.time < u.stunUntil || u.leap || u.casting || this.winner) return false;
    if (slot === 'ult' && u.charge < 1) return false;
    if (slot === 'move' && this.time < u.rootUntil) return false;
    const d = Math.max(0.01, dist(u, point));
    const k = Math.min(1, (a.reach ?? d) / d);
    const at = { x: u.x + (point.x - u.x) * k, z: u.z + (point.z - u.z) * k };

    if (slot === 'ult') { // winds up first, so that the other side can see it coming
      const around = a.kind === 'jam' || a.kind === 'rally' || a.kind === 'decoys';
      u.casting = { at: around ? null : at, until: this.time + ULT.windup };
      this.emit('warn', { id, team: u.team, at: around ? { x: u.x, z: u.z } : at, radius: a.radius, time: ULT.windup });
      return true;
    }
    if (slot === 'move') {
      let to = at;
      if (a.kind !== 'thread') { // along the ground: stop at the first rock
        const from = { x: u.x, y: u.floor + 1.2, z: u.z }, dir = { x: (at.x - u.x) / (d * k), y: 0, z: (at.z - u.z) / (d * k) };
        let far = d * k;
        for (const list of [this.obstacles, this.cliffs]) for (const o of list) { const t = rayBox(from, dir, o, far); if (t !== null) far = Math.max(0, t - 1); }
        to = { x: u.x + dir.x * far, z: u.z + dir.z * far };
      }
      to = this.nav.closest(clamp(to.x), clamp(to.z));
      if (!to || dist(u, to) < 1) return false;
      const time = dist(u, to) / a.speed;
      u.leap = { from: { x: u.x, y: u.y, z: u.z }, to, t: 0, time, arc: a.arc * Math.min(1, dist(u, to) / 14), ability: a };
      if (u.type === 'larper') u.trick = { kind: 'roll', at: this.time, time };
      this.halt(u);
    } else if (!this.effect(u, a, at)) return false;
    u.ready[slot] = free ? 0 : this.time + a.cooldown;
    this.emit('ability', { id, team: u.team, kind: a.kind, slot, from: { x: u.x, z: u.z }, at: u.leap?.to ?? at, radius: a.radius, time: a.time });
    return true;
  }

  /** Stop a thread swing where it is and hang there, or let go. */
  snap(u) {
    if (!u.leap) { u.hang = 0; return true; }
    const to = this.nav.closest(clamp(u.x), clamp(u.z));
    if (!to) return false;
    u.leap = null;
    u.y = Math.max(1.5, u.y); u.vy = 0;
    this.teleport(u, to);
    u.dest = null;
    u.hang = this.time + HANG;
    return true;
  }

  /** What an ability does when it lands. May move `at` to whoever it picked. */
  effect(u, a, at) {
    const foes = (r) => this.near(at, r, other(u.team));
    const closest = (list) => list.sort((x, y) => dist(x, at) - dist(y, at))[0];
    if (a.kind === 'jam') {
      for (const e of this.near(u, a.radius, other(u.team))) {
        if (e.type === 'hq') continue;
        this.stun(e, e.def.building ? a.time / 2 : a.time, u);
        if (a.damage) this.damage(e, a.damage, u);
      }
    } else if (a.kind === 'redact') {
      for (const e of foes(a.radius)) if (!e.def.building) { this.stun(e, a.time, u); this.damage(e, a.damage, u); }
    } else if (a.kind === 'web') {
      for (const e of foes(a.radius)) {
        if (!e.def.building) { e.rootUntil = Math.max(e.rootUntil, this.time + a.time); this.halt(e); }
        this.damage(e, a.damage, u);
      }
    } else if (a.kind === 'blast') {
      this.explode({ x: at.x, y: 0.6, z: at.z }, a.radius, a.damage, u);
    } else if (a.kind === 'heal') {
      at.x = u.x; at.z = u.z;
      this.fields.push({ x: u.x, z: u.z, team: u.team, radius: a.radius, heal: a.heal, until: this.time + a.time });
    } else if (a.kind === 'song') {
      at.x = u.x; at.z = u.z;
      for (const e of this.near(u, a.radius, u.team)) if (!e.def.building) e.hasteUntil = this.time + a.time;
    } else if (a.kind === 'lure') {
      for (const e of foes(a.radius)) if (!e.def.building && !e.def.hero && !this.pilots.has(e.id)) e.lured = { x: at.x, z: at.z, until: this.time + a.time };
    } else if (a.kind === 'decoys') {
      at.x = u.x; at.z = u.z;
      const foe = this.teams[other(u.team)].hq, kind = u.team === 'A' ? 'saboteur' : 'sentry';
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const to = this.nav.closest(clamp(u.x + Math.cos(angle) * 3), clamp(u.z + Math.sin(angle) * 3));
        if (!to) continue;
        const ghost = this.spawn(kind, u.team, to.x, to.z);
        ghost.fake = this.time + a.time;
        ghost.order = { type: 'amove', x: foe.x, z: foe.z };
      }
    } else if (a.kind === 'rally') {
      at.x = u.x; at.z = u.z;
      for (const e of this.near(u, a.radius, u.team)) if (!e.def.building) e.boostUntil = this.time + a.time;
    } else if (a.kind === 'mend') {
      const hurt = (list) => list.filter((e) => !e.def.building && e.hp < e.def.hp);
      const e = closest(hurt(this.near(at, 4, u.team)).filter((e) => e !== u)) ?? hurt([u])[0];
      if (!e) return false;
      const healed = Math.min(a.heal, e.def.hp - e.hp);
      e.hp += healed;
      this.gain(u, healed / ULT.heal);
      at.x = e.x; at.z = e.z;
    } else if (a.kind === 'yank') {
      const keg = closest(this.barrels.filter((b) => !b.gone && dist(b, at) < 3));
      const mark = keg && this.nearest([...this.units.values()].filter((e) => e.team !== u.team && dist(e, keg) < BARREL.throw), keg);
      if (mark) { // thrown at whoever is nearest it, fuse lit
        keg.x = mark.x; keg.z = mark.z;
        at.x = mark.x; at.z = mark.z;
        if (!keg.fuse) this.light(keg, u);
        return true;
      }
      const e = closest(foes(3).filter((e) => !e.def.building && !e.leap));
      if (!e) return false;
      const d = Math.max(0.01, dist(u, e)), gap = u.def.radius + e.def.radius + 1;
      const to = this.nav.closest(clamp(u.x + ((e.x - u.x) / d) * gap), clamp(u.z + ((e.z - u.z) / d) * gap));
      if (!to) return false;
      at.x = e.x; at.z = e.z;
      e.leap = { from: { x: e.x, y: e.y, z: e.z }, to, t: 0, time: Math.max(0.25, d / 28), arc: 1.5, ability: {} };
      this.halt(e);
    }
    return true;
  }

  gain(u, amount) {
    if (u.def.abilities?.ult && !u.casting) u.charge = Math.min(1, u.charge + amount * (this.holds(u.team, 'charge') ? 2 : 1));
  }

  /** A hero standing by an enemy barricade turns it to their side. */
  tamper(dt) {
    for (const w of this.units.values()) {
      if (w.type !== 'wall' || w.built < 1) continue;
      const by = [...this.units.values()].find((h) => h.team !== w.team && h.def.hero && !h.fake && this.time >= h.stunUntil && dist(h, w) < w.def.radius + 2.5);
      w.hack = by ? w.hack + dt : Math.max(0, w.hack - dt);
      if (w.hack < HACK_WALL) continue;
      w.team = other(w.team);
      w.hack = 0;
      this.emit('hacked', { id: w.id, team: w.team });
    }
  }

  /** Charge ultimates, and let off any that have finished winding up. */
  ultimates(dt) {
    for (const u of this.units.values()) {
      if (!u.def.abilities?.ult) continue;
      this.gain(u, dt / ULT.trickle);
      if (this.practice && this.pilots.has(u.id) && !u.casting) u.charge = 1;
      if (!u.casting || this.time < u.casting.until) continue;
      const a = u.def.abilities.ult, at = u.casting.at ?? { x: u.x, z: u.z };
      this.effect(u, a, at);
      u.casting = null;
      u.charge = 0;
      this.emit('ability', { id: u.id, team: u.team, kind: a.kind, slot: 'ult', from: { x: u.x, z: u.z }, at, radius: a.radius, time: a.time });
    }
  }

  near(p, radius, team) {
    return [...this.units.values()].filter((e) => e.team === team && dist(e, p) - e.def.radius < radius);
  }

  stun(u, time, by) {
    u.stunUntil = Math.max(u.stunUntil, this.time + time);
    u.hang = 0;
    if (u.casting) { // a stun spoils an ultimate that is winding up
      u.casting = null;
      u.charge = ULT.fizzle;
      this.emit('fizzle', { id: u.id, team: u.team });
    }
    u.hurtBy = by.id;
    this.halt(u);
  }

  /** When the computer plays someone, when does it use its abilities? */
  instinct(u, foe) {
    if (!this.habit(u).powers) return;
    const { move, power, alt, ult } = u.def.abilities;
    if (ult && u.charge >= 1 && !u.casting) {
      if (ult.kind === 'decoys') {
        if (foe && dist(u, foe) < 20) this.use(u.id, 'ult', u);
      } else if (ult.kind === 'rally') {
        if (foe && this.near(u, ult.radius, u.team).filter((e) => !e.def.building).length > 3) this.use(u.id, 'ult', u);
      } else if (ult.kind === 'jam') {
        if (this.near(u, ult.radius * 0.7, other(u.team)).filter((e) => !e.def.building).length > 2) this.use(u.id, 'ult', u);
      } else if (foe && dist(u, foe) < ult.reach && this.near(foe, ult.radius, foe.team).length > 2) this.use(u.id, 'ult', foe);
    }
    if (alt && this.time >= u.ready.alt) {
      if (alt.kind === 'mend') {
        const e = this.near(u, alt.reach, u.team).find((e) => e !== u && !e.def.building && e.def.hp - e.hp >= alt.heal);
        if (e) this.use(u.id, 'alt', e);
      } else if (alt.kind === 'redact' && foe && !foe.def.building && dist(u, foe) < alt.reach) this.use(u.id, 'alt', foe);
    }
    if (power && this.time >= u.ready.power) {
      if (power.kind === 'jam') {
        const close = this.near(u, power.radius * 0.8, other(u.team)).filter((e) => e.type !== 'hq');
        if (close.length > 2 || close.some((e) => e.def.radius > 1 || e.def.building)) this.use(u.id, 'power', u);
      } else if (power.kind === 'web' || power.kind === 'redact') {
        if (foe && !foe.def.building && dist(u, foe) < power.reach && this.near(foe, power.radius, foe.team).length > 1) this.use(u.id, 'power', foe);
      } else if (power.kind === 'song') {
        if (foe && this.near(u, power.radius, u.team).filter((e) => !e.def.building).length > 3) this.use(u.id, 'power', u);
      } else if (power.kind === 'blast') {
        if (foe && dist(u, foe) < power.reach && (foe.def.building || this.near(foe, power.radius, foe.team).length > 1)) this.use(u.id, 'power', foe);
      } else if (power.kind === 'heal') {
        const hurt = this.near(u, power.radius, u.team).filter((e) => !e.def.building).reduce((n, e) => n + e.def.hp - e.hp, 0);
        if (hurt > 110) this.use(u.id, 'power', u);
      }
    }
    if (!move || this.time < u.ready.move || !foe) return;
    if (move.kind === 'charge') {
      if (dist(u, foe) > 5 && dist(u, foe) < move.reach && this.clear(u, foe)) this.use(u.id, 'move', foe);
    } else if (u.hp < u.def.hp * 0.35 && this.time - u.hurtAt < 1) {
      const d = dist(u, foe) || 1; // straight away from the danger
      this.use(u.id, 'move', { x: u.x + ((u.x - foe.x) / d) * 20, z: u.z + ((u.z - foe.z) / d) * 20 });
    }
  }

  // ---- the clock ----

  step(dt) {
    if (this.winner) return;
    this.time += dt;
    this.tick++;
    if (this.mission) this.mission.update(dt); else this.economy(dt);
    this.capture(dt);
    this.mend(dt);
    this.power(dt);
    this.listen(dt);
    this.ultimates(dt);
    this.tamper(dt);
    this.scavenge();
    this.conveyors(dt);
    this.powder();
    for (const u of [...this.units.values()]) if (u.fake && this.time >= u.fake) this.remove(u);
    for (const u of this.units.values()) this.think(u, dt);
    this.nav.update(dt);
    for (const u of this.units.values()) if (u.agent) this.follow(u);
    if (this.tick % 15 === 0) for (const ai of this.ais) ai.update();
  }

  economy(dt) {
    for (const [key, t] of Object.entries(this.teams)) {
      const steady = (TEAMS[key].income + this.points.filter((p) => p.owner === key).length * POINT_INCOME) * this.pay[key];
      t.scrap += steady * dt;
      // What workers brought home over the last stretch, as a rate.
      while (t.earned.length && t.earned[0].at < this.time - 12) t.earned.shift();
      t.income = steady + t.earned.reduce((n, e) => n + e.scrap, 0) / Math.min(12, Math.max(4, this.time));
    }
    for (const b of [...this.units.values()]) {
      const job = b.queue?.[0];
      if (!job || b.built < 1 || (job.left -= dt) > 0) continue;
      b.queue.shift();
      const def = UNITS[job.type], rally = b.rally ?? this.teams[b.team].rally;
      const door = this.beside(b, def.worker ? this.nearest(this.heaps.filter((h) => h.left > 0), b) ?? rally : rally);
      const u = this.spawn(job.type, b.team, door.x, door.z);
      if (def.worker && !b.rally) this.toWork(u);
      else this.orderMove([u.id], rally.x + (this.random() - 0.5) * 5, rally.z + (this.random() - 0.5) * 5, 'amove');
      this.emit('trained', { id: u.id, team: b.team, unit: job.type });
    }
  }

  /** The spot next to a building or heap on the side facing p. */
  beside(b, p, gap = 1.1) {
    const h = half(b) + gap;
    let dx = Math.max(-h, Math.min(h, p.x - b.x)), dz = Math.max(-h, Math.min(h, p.z - b.z));
    if (Math.abs(dx) < h && Math.abs(dz) < h) { if (Math.abs(dx) > Math.abs(dz)) dx = Math.sign(dx) * h; else dz = (Math.sign(dz) || 1) * h; }
    return { x: b.x + dx, z: b.z + dz };
  }

  // ---- workers ----

  /** Find a worker something to do: the nearest heap with scrap left. */
  toWork(u) {
    const here = this.units.get(this.teams[u.team].hq.id) ?? u;
    const left = this.heaps.filter((h) => h.left > 0);
    const near = left.filter((h) => dist(h, u) < 16); // keep to the patch they're on
    const heap = this.nearest(near.length ? near : left, near.length ? u : here);
    if (!heap) { u.order = { type: 'idle' }; u.guard = { x: u.x, z: u.z }; this.halt(u); return; }
    u.heap = heap.id;
    u.load = 0;
    u.order = { type: 'harvest', id: heap.id };
  }

  /** One worker's turn. Returns false when they have nothing of their own to do. */
  labour(u, dt) {
    const o = u.order;
    if (o.type === 'build') {
      const b = this.units.get(o.id);
      if (!b || (b.built === 1 && b.hp >= b.def.hp)) {
        // Carry on with another site nearby, then back to the scrap.
        const next = this.nearest(this.buildings(u.team).filter((s) => s.built < 1 && dist(s, u) < 20), u);
        if (next) { u.order = { type: 'build', id: next.id }; u.dest = null; } else this.toWork(u);
        return true;
      }
      if (!this.approach(u, b)) return true;
      u.yaw = Math.atan2(b.x - u.x, b.z - u.z);
      u.workedAt = this.time;
      if (b.built < 1) {
        // Each extra pair of hands on the same tick counts for a bit less.
        b.hands = b.handsAt === this.tick ? b.hands + 1 : 1;
        b.handsAt = this.tick;
        const step = (dt / b.def.buildTime) * (b.hands === 1 ? 1 : 0.55);
        b.hp = Math.min(b.def.hp, b.hp + step * b.def.hp * 0.9);
        b.built += step;
        if (b.built >= 1) { b.built = 1; this.emit('built', { id: b.id, team: b.team, unit: b.type }); }
      } else {
        const t = this.teams[u.team], price = (u.def.mend * dt * (b.def.cost ?? 400) * 0.35) / b.def.hp;
        if (t.scrap >= price) { t.scrap -= price; b.hp = Math.min(b.def.hp, b.hp + u.def.mend * dt); }
      }
      return true;
    }
    if (o.type !== 'harvest') return false;
    if (u.carry >= u.def.carry) {
      const home = this.nearest(this.buildings(u.team).filter((b) => b.def.dropoff && b.built === 1), u);
      const belt = this.ride(u, home);
      if (belt) {
        const start = { x: belt.x1, z: belt.z1 };
        if (dist(u, start) > 1.6) this.go(u, start); else this.load(u, belt);
        return true;
      }
      if (!home || !this.approach(u, home)) return true;
      this.deliver(u);
      return true;
    }
    const heap = this.heaps[o.id];
    if (!heap || heap.left <= 0) { this.toWork(u); return true; }
    if (!this.approach(u, heap)) return true;
    u.yaw = Math.atan2(heap.x - u.x, heap.z - u.z);
    u.workedAt = this.time;
    u.load += dt;
    if (u.load < u.def.loadTime) return true;
    u.load = 0;
    const take = Math.min(u.def.carry - u.carry, heap.left);
    u.carry += take;
    heap.left -= take;
    if (heap.left <= 0) { this.nav.clear(heap.wall); this.emit('empty', { heap: heap.id }); }
    u.dest = null;
    return true;
  }

  deliver(u) {
    const paid = u.carry * this.pay[u.team];
    this.teams[u.team].scrap += paid;
    this.teams[u.team].earned.push({ at: this.time, scrap: paid });
    u.carry = 0;
    u.dest = null;
    this.emit('delivered', { id: u.id, team: u.team });
  }

  /** What a hand-driven worker is doing, in words. */
  handJob(u) {
    const near = (list) => list.find((b) => edge(u, b) < REACH);
    const site = near(this.buildings(u.team).filter((b) => b.built < 1 || b.hp < b.def.hp));
    if (site) return site.built < 1 ? `Building the ${site.def.name.toLowerCase()}, ${Math.floor(site.built * 100)}%` : `Mending the ${site.def.name.toLowerCase()}`;
    if (u.carry >= u.def.carry) return 'Full. Walk to your headquarters or a depot to drop it off';
    if (near(this.heaps.filter((h) => h.left > 0))) return `Digging scrap, ${Math.floor((u.load / u.def.loadTime) * 100)}%`;
    return 'Walk up to a scrap heap to dig, or an unfinished building to build it';
  }

  /** A worker driven by a person: standing next to a job does it. */
  byHand(u, dt) {
    const near = (list) => list.find((b) => edge(u, b) < REACH);
    const job = near(this.buildings(u.team).filter((b) => b.built < 1 || b.hp < b.def.hp));
    const home = u.carry > 0 && near(this.buildings(u.team).filter((b) => b.def.dropoff && b.built === 1));
    const heap = near(this.heaps.filter((h) => h.left > 0));
    if (!job && home) { this.deliver(u); return; }
    const belt = !job && u.carry > 0 && this.belts.find((b) => b.team === u.team && Math.hypot(b.x1 - u.x, b.z1 - u.z) < 1.8);
    if (belt) { this.load(u, belt); return; }
    if (!job && !(heap && u.carry < u.def.carry)) return;
    const { order, dest, yaw } = u;
    u.order = job ? { type: 'build', id: job.id } : { type: 'harvest', id: heap.id };
    this.labour(u, dt);
    Object.assign(u, { order, dest, yaw }); // the person decides where to look and go
  }

  /** Walk up to something. True once close enough to work on it. */
  approach(u, b) {
    if (edge(u, b) < REACH) { if (!this.pilots.has(u.id)) this.halt(u); return true; }
    if (!u.dest) { // spread out along the near side
      const side = ((u.id % 5) - 2) * 0.55;
      const spot = this.beside(b, { x: u.x + side, z: u.z - side });
      this.go(u, spot);
    }
    if (Math.hypot(u.vx, u.vz) < 0.3) { if ((u.stuck += STEP) > 1.5) { u.stuck = 0; u.dest = null; } } else u.stuck = 0;
    return false;
  }

  /** Healing circles, and heroes coming back. */
  mend(dt) {
    this.fields = this.fields.filter((f) => this.time < f.until);
    for (const f of this.fields) {
      for (const u of this.near(f, f.radius, f.team)) if (u.type !== 'hq' && u.built !== 0 && !(u.built < 1)) u.hp = Math.min(u.def.hp, u.hp + f.heal * dt);
    }
    this.fallen = this.fallen.filter((h) => {
      if (this.time < h.at) return true;
      const s = h.team === 'A' ? 1 : -1, hq = this.teams[h.team].hq;
      const at = this.mission ? this.mission.wayBack(h) : { x: hq.x + 5.5 * s, z: hq.z - 5.5 * s };
      if (!at) return false;
      const u = this.spawn(h.type, h.team, at.x, at.z);
      this.emit('returned', { id: u.id, team: h.team, unit: h.type });
      return false;
    });
  }

  // ---- loot ----

  /** Whatever was carried falls, and heroes and heavies leave something of their own. */
  spill(u) {
    if (u.item) this.drop(u.item, u);
    if (u.def.courier) return;
    if (!u.def.hero && u.def.radius <= 1 && this.random() >= LOOT.chance) return;
    const types = Object.keys(ITEMS);
    this.drop(types[Math.floor(this.random() * types.length)], u);
  }

  drop(type, at) {
    const p = this.nav.closest(at.x, at.z) ?? at;
    this.loot.push({ id: this.nextId++, type, x: p.x, z: p.z, until: this.time + LOOT.stays });
  }

  /** Heroes, and anyone driven by hand, pick up what they walk over. The computer's heroes use it when it helps. */
  scavenge() {
    this.loot = this.loot.filter((l) => this.time < l.until);
    for (const u of this.units.values()) {
      if (u.fake || !(u.def.hero || this.pilots.has(u.id))) continue;
      if (u.item) {
        if (!this.pilots.has(u.id) && this.helps(u, u.item)) this.useItem(u.id);
        continue;
      }
      if (u.y > 1) continue;
      const i = this.loot.findIndex((l) => dist(l, u) < LOOT.reach && Math.abs(this.ground(l.x, l.z) - u.floor) < 1);
      if (i < 0) continue;
      u.item = this.loot.splice(i, 1)[0].type;
      this.emit('picked', { id: u.id, team: u.team, item: u.item });
    }
  }

  helps(u, item) {
    if (item === 'medkit') return u.def.hp - u.hp >= ITEMS.medkit.heal * 0.8;
    if (item === 'cell') return !!u.def.abilities?.ult && u.charge < 1 && !u.casting;
    return this.time - u.hurtAt < 1;
  }

  /** Use what you're carrying. */
  useItem(id) {
    const u = this.units.get(id), item = u && ITEMS[u.item];
    if (!item || this.winner) return false;
    if (u.item === 'medkit') u.hp = Math.min(u.def.hp, u.hp + item.heal);
    else if (u.item === 'cell') {
      if (!u.def.abilities?.ult) return false;
      u.charge = 1;
    } else u.boostUntil = Math.max(u.boostUntil, this.time + item.time);
    this.emit('used', { id, team: u.team, item: u.item });
    u.item = null;
    return true;
  }

  /** Who on your side could take a delivery: driven by hand first, then the worst hurt. */
  recipient(team, not) {
    const free = [...this.units.values()].filter((v) => v.team === team && v.id !== not && v.def.hero && !v.fake && !v.item);
    const rank = (v) => (this.pilots.has(v.id) ? -1 : v.hp / v.def.hp);
    return free.sort((a, b) => rank(a) - rank(b))[0] ?? null;
  }

  /** Call a courier to take what this unit carries to a comrade. Returns why not, or null. */
  send(id) {
    const u = this.units.get(id), t = u && this.teams[u.team];
    if (!u?.item || this.winner) return 'nothing';
    const to = this.recipient(u.team, id);
    if (!to) return 'nobody';
    const base = this.nearest(this.buildings(u.team).filter((b) => b.def.dropoff && b.built === 1), u);
    if (!base) return 'nodepot';
    if ([...this.units.values()].some((c) => c.def.courier && c.order.from === id)) return 'coming';
    if (t.scrap < LOOT.courier) return 'scrap';
    t.scrap -= LOOT.courier;
    const door = this.beside(base, u);
    const c = this.spawn('courier', u.team, door.x, door.z);
    c.order = { type: 'fetch', from: id, to: to.id };
    this.emit('courier', { id: c.id, team: u.team, to: to.type });
    return null;
  }

  deliverLoot(c) {
    if (this.time < c.stunUntil) { this.halt(c); return; }
    c.agent.maxSpeed = c.def.speed * this.pace(c);
    const o = c.order, from = this.units.get(o.from);
    if (o.type === 'fetch') {
      if (!from?.item) { this.remove(c); return; } // used or lost before it got there
      if (dist(c, from) > from.def.radius + 1.4) { this.go(c, from); return; }
      c.item = from.item;
      from.item = null;
      o.type = 'carry';
      return;
    }
    let to = this.units.get(o.to);
    if (!to || to.item) {
      to = this.recipient(c.team, o.from);
      if (!to) { this.drop(c.item, c); this.remove(c); return; }
      o.to = to.id;
    }
    if (dist(c, to) > to.def.radius + 1.4) { this.go(c, to); return; }
    to.item = c.item;
    this.emit('parcel', { id: to.id, team: to.team, item: to.item });
    this.remove(c);
  }

  // ---- belts ----

  /** Lay a belt from a to b, which carries that way. Returns the belt, or why not. */
  lay(team, a, b) {
    const t = this.teams[team], len = dist(a, b);
    if (this.winner) return 'unavailable';
    if (len < BELT.min || len > BELT.max) return 'length';
    const price = Math.ceil(len * BELT.price);
    if (t.scrap < price) return 'scrap';
    const solid = [...this.units.values()].filter((u) => u.def.building);
    for (let i = 0; i <= len * 2; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / (len * 2), z: a.z + ((b.z - a.z) * i) / (len * 2) };
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > HALF - 1 || this.ground(p.x, p.z) > 0) return 'flat';
      if (this.obstacles.some((o) => Math.abs(p.x - o.x) < o.w / 2 + 0.5 && Math.abs(p.z - o.z) < o.d / 2 + 0.5)) return 'flat';
      if (solid.some((s) => edge(p, s) < 0.5) || this.heaps.some((h) => h.left > 0 && edge(p, h) < 0.5)) return 'flat';
    }
    t.scrap -= price;
    const belt = { id: this.nextId++, team, x1: a.x, z1: a.z, x2: b.x, z2: b.z, len, hp: BELT.hp, hack: 0 };
    this.belts.push(belt);
    this.emit('laid', { id: belt.id, team });
    return belt;
  }

  /** The belt under someone's feet, if they are standing on one. */
  under(u) {
    return u.floor > 0.5 || u.y > 0.5 ? undefined : this.belts.find((b) => along(u, b).off < BELT.width);
  }

  /** What the belt underfoot adds to your own walking. */
  push(u) {
    const b = this.under(u);
    // The end of a belt sets you down.
    if (!b || along(u, b).s > b.len - 0.3) return { x: 0, z: 0 };
    return { x: ((b.x2 - b.x1) / b.len) * BELT.speed, z: ((b.z2 - b.z1) / b.len) * BELT.speed };
  }

  /** For someone the computer is walking: quicker with a belt, slower against it. */
  pace(u) {
    const ride = this.belts.length ? this.push(u) : null, v = Math.hypot(u.vx, u.vz);
    if (!ride || v < 0.5) return 1;
    return Math.max(0.5, 1 + (ride.x * u.vx + ride.z * u.vz) / v / u.def.speed);
  }

  /** A belt that would take this worker's load home with less walking. */
  ride(u, home) {
    const dropoffs = this.buildings(u.team).filter((b) => b.def.dropoff && b.built === 1);
    const walk = home ? edge(u, home) : Infinity;
    return this.belts.find((b) => b.team === u.team && Math.hypot(b.x1 - u.x, b.z1 - u.z) < Math.min(BELT.reach, walk)
      && dropoffs.some((d) => edge({ x: b.x2, z: b.z2 }, d) < BELT.drop));
  }

  load(u, belt) {
    this.cargo.push({ belt, s: 0, scrap: u.carry });
    u.carry = 0;
    u.dest = null;
  }

  wreck(at, radius, damage, by) {
    this.belts = this.belts.filter((b) => {
      if (b.team === by || along(at, b).off > radius) return true;
      b.hp -= damage;
      if (b.hp > 0) return true;
      this.emit('broke', { id: b.id, team: b.team });
      return false;
    });
  }

  conveyors(dt) {
    for (const b of this.belts) {
      const by = [...this.units.values()].find((h) => h.team !== b.team && h.def.hero && !h.fake && this.time >= h.stunUntil && this.under(h) === b);
      b.hack = by ? b.hack + dt : Math.max(0, b.hack - dt);
      if (b.hack < HACK_WALL) continue;
      // Turned round: it now runs the other way, for them.
      [b.x1, b.z1, b.x2, b.z2] = [b.x2, b.z2, b.x1, b.z1];
      for (const c of this.cargo) if (c.belt === b) c.s = b.len - c.s;
      b.team = other(b.team);
      b.hack = 0;
      this.emit('turned', { id: b.id, team: b.team });
    }
    this.cargo = this.cargo.filter((c) => {
      const b = c.belt;
      if (!this.belts.includes(b)) return false;
      c.s += BELT.speed * dt;
      if (c.s < b.len) return true;
      const home = this.buildings(b.team).some((d) => d.def.dropoff && d.built === 1 && edge({ x: b.x2, z: b.z2 }, d) < BELT.drop);
      if (home) {
        const paid = c.scrap * this.pay[b.team];
        this.teams[b.team].scrap += paid;
        this.teams[b.team].earned.push({ at: this.time, scrap: paid });
      }
      return false;
    });
    for (const l of this.loot) {
      const b = this.belts.find((v) => along(l, v).off < BELT.width);
      if (!b || along(l, b).s > b.len - 0.5) continue;
      l.x += ((b.x2 - b.x1) / b.len) * BELT.speed * dt;
      l.z += ((b.z2 - b.z1) / b.len) * BELT.speed * dt;
    }
  }

  // ---- shields ----

  newDoctrine(team) {
    const keys = Object.keys(DOCTRINES).filter((k) => k !== this.teams[team].doctrine);
    this.teams[team].doctrine = keys[Math.floor(this.random() * keys.length)];
  }

  /** Is this building finished and not jammed? */
  running(b) { return !!b && b.built === 1 && this.time >= b.stunUntil; }

  /** Share out power, and charge the shields. */
  power(dt) {
    for (const team of ['A', 'B']) {
      const plants = this.buildings(team, 'reactor').filter((b) => this.running(b)).map((b) => ({ b, free: b.def.powers }));
      const { doctrine } = this.teams[team];
      for (const p of this.buildings(team, 'projector')) {
        const fuel = SHIELD.upkeep * dt * this.pay[team], paid = this.teams[team].scrap >= fuel;
        const from = this.running(p) && paid ? plants.find((s) => s.free > 0 && s.b.id === p.source) ?? plants.find((s) => s.free > 0) : null;
        if (from) { from.free--; this.teams[team].scrap -= fuel; }
        p.source = from?.b.id ?? null;
        p.charge ??= 0;
        if (!from || this.time < (p.trippedUntil ?? 0)) { p.charge = 0; p.up = false; continue; }
        const hit = this.time - (p.struckAt ?? -99) < SHIELD.calm;
        if (!hit || doctrine === 'surge') p.charge = Math.min(p.def.shield, p.charge + SHIELD.recharge * dt);
        if (p.charge <= 0) p.up = false;
        else if (p.charge >= p.def.shield * SHIELD.restart) p.up = true;
      }
    }
  }

  /** The layers over a building, outermost first. */
  layers(u) {
    return this.buildings(u.team, 'projector').filter((p) => p.up && dist(p, u) < p.def.cover).reverse();
  }

  /** Let the shields take what they can of a hit. Returns what gets through. */
  absorb(u, amount) {
    const layers = this.layers(u);
    if (!layers.length) return amount;
    const share = this.teams[u.team].doctrine === 'share';
    let rest = amount;
    while (rest > 1e-6 && layers.length) {
      const part = share ? rest / layers.length : rest;
      for (const p of share ? [...layers] : [layers[0]]) {
        const took = Math.min(part, p.charge);
        p.charge -= took;
        p.struckAt = this.time;
        rest -= took;
        if (p.charge <= 1e-6) { p.charge = 0; p.up = false; layers.splice(layers.indexOf(p), 1); this.emit('layer', { id: p.id, team: p.team }); }
      }
    }
    return rest > 1e-6 ? rest : 0;
  }

  // ---- hacking ----

  /** Listening posts work through the enemy's signals a stage at a time. */
  listen(dt) {
    for (const team of ['A', 'B']) {
      const { intel } = this.teams[team];
      intel.rate = 0;
      if (!this.buildings(team, 'uplink').some((b) => this.running(b))) continue;
      if (this.tick % 10 === 1 || intel.tapped === undefined) {
        const theirs = this.buildings(other(team));
        intel.tapped = this.army(team).some((u) => theirs.some((b) => dist(u, b) < HACK.tapReach));
      }
      if (intel.stage >= HACK.stages.length) continue;
      intel.rate = HACK.base + this.points.filter((p) => p.owner === team).length * HACK.perPoint + (intel.tapped ? HACK.tap : 0);
      intel.progress += intel.rate * dt;
      if (intel.progress < HACK.need) continue;
      intel.progress = 0;
      intel.stage++;
      this.emit('intel', { team, stage: intel.stage });
    }
  }

  /** Does a team know this yet? */
  knows(team, what) { return this.teams[team].intel.stage > HACK.stages.indexOf(what); }

  /** With everything known, knock their shields out for a moment. They change their codes and their rule afterwards. */
  trip(team) {
    const t = this.teams[team], foe = other(team);
    if (t.intel.stage < HACK.stages.length || this.winner) return 'intel';
    if (!this.buildings(foe, 'projector').some((p) => p.built === 1)) return 'none';
    if (t.scrap < HACK.tripCost) return 'scrap';
    t.scrap -= HACK.tripCost;
    for (const p of this.buildings(foe, 'projector')) p.trippedUntil = this.time + HACK.tripTime;
    t.intel = { stage: 0, progress: 0, rate: 0 };
    this.newDoctrine(foe);
    this.emit('tripped', { team });
    return null;
  }

  capture(dt) {
    for (const p of this.points) {
      if (p.perk === 'heal' && p.owner) {
        for (const u of this.units.values()) if (u.team === p.owner && !u.def.building && dist(u, p) < CAPTURE_RADIUS * 1.5) u.hp = Math.min(u.def.hp, u.hp + 10 * dt);
      }
      let a = 0, b = 0;
      for (const u of this.units.values()) {
        if (u.def.building || u.def.worker || u.def.courier || u.fake || dist(u, p) > CAPTURE_RADIUS) continue;
        if (u.team === 'A') a++; else b++;
      }
      p.contested = a > 0 && b > 0;
      if (p.contested) continue;
      const team = a ? 'A' : b ? 'B' : null;
      if (!team || team === p.owner) { p.progress = Math.max(0, p.progress - dt); continue; }
      if (p.claim !== team) { p.claim = team; p.progress = 0; }
      p.progress += dt * Math.min(2, 0.8 + 0.2 * (a + b));
      if (p.progress >= CAPTURE_TIME) {
        p.owner = team;
        p.progress = 0;
        this.emit('captured', { point: p.id, team, name: p.name });
      }
    }
  }

  think(u, dt) {
    u.cooldown = Math.max(0, u.cooldown - dt);
    if (this.time - u.hurtAt > 4 && u.hp < u.def.hp && !u.def.building && this.teams[u.team].hq && dist(u, this.teams[u.team].hq) < 13) {
      u.hp = Math.min(u.def.hp, u.hp + 5 * dt);
    }
    const t0 = this.teams[u.team];
    if (this.habit(u).hurt && u.hp < u.def.hp && !u.def.building && this.time - u.hurtAt > AID.calm && dist(u, t0.aid) < AID.radius) {
      u.hp = Math.min(u.def.hp, u.hp + AID.heal * (u.def.hp > 200 ? 2 : 1) * dt);
    }
    const p = this.pilots.get(u.id);
    if (p) {
      if (u.def.worker) this.byHand(u, dt);
      if (p.reload > 0 && (p.reload -= dt) <= 0) { p.reload = 0; p.ammo = u.def.hands.mag; }
      return;
    }
    if (u.def.courier) return this.deliverLoot(u);
    if (!u.def.range || u.leap || u.built < 1) return;
    if (this.time < u.stunUntil) { this.halt(u); return; }
    if (u.agent && !this.pilots.has(u.id)) u.agent.maxSpeed = u.def.speed * (u.hasteUntil > this.time ? HASTE : 1) * this.pace(u);
    if (u.lured && this.time < u.lured.until) { this.go(u, u.lured); return; }
    const look = (this.tick + u.id) % 6 === 0;

    if (!u.def.building && this.tend(u)) {
      const foe = look ? this.pick(u, u.def.range, null) : this.units.get(u.target);
      u.target = foe?.id ?? null;
      if (foe && !u.def.worker && !u.leap && this.inRange(u, foe) && this.clear(u, foe)) this.fire(u, foe);
      return;
    }
    if ((this.tick + u.id) % 20 === 0 && this.time >= (u.freeAt ?? 0)) {
      // Habits: start on one when idle, and rethink it now and then while it runs.
      if (u.order.type === 'idle' && !u.order.hold) this.act(u);
      else if (u.order.auto && !u.def.worker && !this.units.has(u.target) && (this.tick + u.id) % 120 === 0) this.act(u);
    }
    if (u.def.worker && this.labour(u, dt)) return;

    const o = u.order;
    if (o.type === 'attack') {
      const t = this.units.get(o.id);
      if (t) {
        if (u.def.abilities && (this.tick + u.id) % 15 === 0) this.instinct(u, t);
        return this.engage(u, t);
      }
      u.freeAt = this.time + LULL;
      u.order = { type: 'idle' };
      u.guard = { x: u.x, z: u.z };
      u.target = null;
    }

    let t = this.units.get(u.target);
    if (u.def.worker) t = undefined; // they only fight when told to
    else if (look || !t) {
      const sight = u.def.building ? u.def.range : Math.max(u.def.range + 3, 15);
      if (look) t = this.pick(u, sight, t);
      u.target = t?.id ?? null;
    }
    if (u.def.abilities && (this.tick + u.id) % 15 === 0) this.instinct(u, t);

    if (o.type === 'idle' || o.type === 'amove') {
      if (t && (o.type === 'amove' || u.def.building || dist(t, u.guard) < Math.max(u.def.range + 9, 16))) return this.engage(u, t);
      if (u.def.building) return;
      // Shot at from out of sight: go and deal with it.
      const by = this.units.get(u.hurtBy);
      if (o.type === 'idle' && by && !u.def.worker && this.time - u.hurtAt < 2 && dist(by, u.guard) < 32) return this.engage(u, by);
      if (o.type === 'idle') {
        if (this.time < u.asideUntil) return;
        if (dist(u, u.guard) > 2.5) this.go(u, u.guard); else this.halt(u);
        return;
      }
    }

    // Moving under orders: keep going, take shots of opportunity.
    if (o.type === 'follow') {
      const lead = this.units.get(o.id);
      if (!lead) { u.order = { type: 'idle' }; u.guard = { x: u.x, z: u.z }; return; }
      if (this.time < u.asideUntil) return; // letting someone through
      const spot = { x: lead.x + o.dx, z: lead.z + o.dz };
      if (dist(u, spot) > 3) this.go(u, spot); else this.halt(u);
    } else {
      this.go(u, o);
      if (Math.hypot(u.vx, u.vz) < 0.4) u.stuck += dt; else u.stuck = 0;
      if (dist(u, o) < 0.9 || (u.stuck > 0.8 && dist(u, o) < 5) || u.stuck > 4) {
        u.freeAt = o.auto ? 0 : this.time + LULL;
        u.order = { type: 'idle' };
        u.guard = { x: u.x, z: u.z };
        u.stuck = 0;
        this.halt(u);
      }
    }
    if (t && this.inRange(u, t) && this.clear(u, t)) this.fire(u, t);
  }

  /** The best enemy to shoot at: near, visible, and preferably the one already being shot. */
  pick(u, sight, current) {
    const { first } = this.habit(u);
    let best = null, score = Infinity;
    for (const e of this.units.values()) {
      if (e.team === u.team) continue;
      const d = dist(u, e) - e.def.radius;
      if (d > sight + (u.floor > e.floor + 1 ? HIGH.reach : 0)) continue;
      const open = this.clear(u, e);
      if (u.def.building && !open) continue;
      const s = d + (e.type === 'hq' ? 8 : e.def.building && !e.def.range ? 6 : 0) + (open ? 0 : 12) - (e === current ? 3 : 0) + this.taste(first, e);
      if (s < score) { score = s; best = e; }
    }
    return best;
  }

  /** How much a preference for some targets pulls: lower is more tempting. */
  taste(first, e) {
    if (first === 'weak') return e.def.building ? 10 : Math.min(300, e.hp) / 12;
    if (first === 'heavy') return e.def.building ? 0 : -Math.min(900, e.def.hp) / 35;
    if (first === 'hero') return e.def.hero ? -25 : 0;
    if (first === 'base') return e.def.building ? (e.type === 'hq' ? -18 : -25) : 0;
    return 0;
  }

  inRange(u, t) {
    if (u.def.melee && Math.abs(u.floor - t.floor) > 1.5) return false;
    return dist(u, t) - t.def.radius - (u.def.melee ? u.def.radius : 0) <= u.def.range + (u.floor > t.floor + 1 ? HIGH.reach : 0);
  }

  /** Is there open ground between two units? */
  clear(a, b) {
    const d = dist(a, b);
    if (d < 0.01) return true;
    for (const w of this.units.values()) { // an enemy barricade is cover
      if (w.type !== 'wall' || w.team === a.team || w === b || w === a || w.built < 0.5) continue;
      const k = Math.max(0, Math.min(1, ((w.x - a.x) * (b.x - a.x) + (w.z - a.z) * (b.z - a.z)) / (d * d)));
      if (Math.hypot(a.x + (b.x - a.x) * k - w.x, a.z + (b.z - a.z) * k - w.z) < w.def.radius) return false;
    }
    const from = { x: a.x, y: a.floor + 1.8, z: a.z }, rise = b.floor + 1.2 - from.y;
    const l = Math.hypot(d, rise);
    const dir = { x: (b.x - a.x) / l, y: rise / l, z: (b.z - a.z) / l };
    return [this.obstacles, this.cliffs].every((list) => list.every((o) => rayBox(from, dir, o, l - 0.1) === null));
  }

  engage(u, t) {
    u.target = t.id;
    if (this.inRange(u, t) && this.clear(u, t)) {
      this.halt(u);
      this.fire(u, t);
    } else if (!u.def.building) this.go(u, t);
  }

  fire(u, t) {
    u.yaw = Math.atan2(t.x - u.x, t.z - u.z);
    if (u.cooldown > 0) return;
    u.cooldown = u.def.cooldown * (0.9 + this.random() * 0.2);
    u.firedAt = this.time;
    const far = Math.min(1, dist(u, t) / u.def.range);
    const moving = Math.hypot(u.vx, u.vz) > 1 ? 0.6 : 1;
    // Someone dodging by hand is harder to hit than someone marching.
    const dodge = t.leap || this.tricking(t) ? 0.25 : this.pilots.has(t.id) && Math.hypot(t.vx, t.vz) > 3 ? 0.6 : 1;
    const hit = u.def.melee || this.random() < u.def.accuracy * moving * dodge * (t.floor > u.floor + 1 ? HIGH.uphill : 1) * Math.max(0.5, 1 - 0.35 * far) + (t.def.building ? 0.3 : 0);
    const miss = hit ? 0.2 : 1.6;
    const to = {
      x: t.x + (this.random() - 0.5) * miss,
      y: t.floor + t.y + t.def.height * (0.4 + this.random() * 0.3),
      z: t.z + (this.random() - 0.5) * miss,
    };
    this.emit('shot', { id: u.id, unit: u.type, team: u.team, to, hit });
    if (u.def.splash) this.explode(to, u.def.splash, u.def.damage, u, hit ? t : null);
    else if (hit) this.damage(t, u.def.damage, u);
  }

  explode(at, radius, damage, by, direct) {
    this.emit('blast', { at, radius });
    for (const b of this.barrels) if (!b.gone && dist(b, at) < radius + 0.8) this.strike(b, damage, by);
    this.wreck(at, radius, damage, by.team);
    for (const e of [...this.units.values()]) {
      if (e.team === by.team) continue;
      if (e === direct) { this.damage(e, damage, by); continue; }
      const d = dist(e, at) - e.def.radius;
      if (d < radius) this.damage(e, damage * 0.6 * (1 - Math.max(0, d) / radius), by);
    }
  }

  /** Damage a barrel. Enough of it lights the fuse; a Larper close by keeps the alarm silent. */
  strike(b, amount, by) {
    if (b.gone || b.fuse || by?.fake) return;
    b.hp -= amount;
    if (b.hp <= 0) this.light(b, by);
  }

  light(b, by) {
    b.fuse = this.time + BARREL.fuse;
    b.quiet = [...this.units.values()].some((u) => u.type === 'larper' && !u.fake && (u === by || dist(u, b) < BARREL.hush));
    if (!b.quiet) this.emit('alarm', { id: b.id, at: { x: b.x, z: b.z }, radius: BARREL.radius, time: BARREL.fuse });
  }

  powder() {
    for (const b of this.barrels) {
      if (b.gone) {
        if (this.time >= b.gone) Object.assign(b, { ...b.home, hp: BARREL.hp, fuse: 0, gone: 0 });
        continue;
      }
      if (!b.fuse) continue;
      if (!b.quiet && this.tick % 12 === 0) this.emit('beep', { at: { x: b.x, z: b.z } });
      if (this.time < b.fuse) continue;
      b.gone = this.time + BARREL.back;
      this.emit('blast', { at: { x: b.x, y: 0.6, z: b.z }, radius: BARREL.radius });
      // It doesn't care whose side you are on.
      for (const u of [...this.units.values()]) if (dist(u, b) - u.def.radius < BARREL.radius) this.damage(u, BARREL.damage * (u.def.building ? 0.6 : 1), null);
      for (const o of this.barrels) if (!o.gone && dist(o, b) < BARREL.radius) this.strike(o, BARREL.hp, null);
      this.wreck(b, BARREL.radius, BARREL.damage, null);
    }
  }

  damage(u, amount, by) {
    if (!this.units.has(u.id)) return;
    if (by?.fake) return; // phantoms hurt no one
    if (by && this.time < by.boostUntil) amount *= 1.5;
    if (by && by.team !== u.team) amount *= 1 + 0.1 * this.holds(by.team, 'power');
    if (this.time < u.boostUntil) amount *= 0.5;
    if (u.guarding && by) { // only what comes from in front
      const off = Math.atan2(by.x - u.x, by.z - u.z) - u.yaw;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 1.2) amount *= 0.25;
    }
    if (u.def.building && by) {
      amount *= 1 + Math.max(0, this.time - WEAR.from) / WEAR.per;
      const through = this.absorb(u, amount);
      if (!through) {
        u.hurtAt = this.time;
        u.hurtBy = by.id;
        this.emit('shielded', { id: u.id, team: u.team, by: by.id });
        return;
      }
      amount = through;
    }
    if (by && by.team !== u.team) this.gain(by, Math.min(amount, u.hp) / ULT.damage);
    u.hp -= amount;
    u.hurtAt = this.time;
    u.hurtBy = by?.id ?? null;
    this.emit('hurt', { id: u.id, team: u.team, amount, by: by?.id });
    if (u.hp > 0) return;
    this.remove(u);
    if (u.fake) return;
    this.spill(u);
    if (u.def.hero) this.fallen.push({ type: u.type, team: u.team, id: u.id, at: this.time + (this.level.heroReturn ?? heroReturn(this.time)), x: u.x, z: u.z });
    this.teams[u.team].lost++;
    this.teams[other(u.team)].killed++;
    this.emit('died', { id: u.id, team: u.team, unit: u.type, by: by?.id, x: u.x, z: u.z });
    if (u.type === 'hq') this.end(other(u.team));
  }

  // ---- feet ----

  go(u, to) {
    if (this.time < u.rootUntil) { this.halt(u); return; }
    if (u.dest && dist(u.dest, to) < 0.7) return;
    const p = this.nav.closest(clamp(to.x), clamp(to.z));
    if (!p) return;
    u.dest = { x: to.x, z: to.z };
    u.agent.requestMoveTarget({ x: p.x, y: 0, z: p.z });
  }

  /** Charging, swinging on a thread or phasing: off the crowd's rails until landing. */
  fly(u) {
    const l = u.leap;
    l.t = Math.min(1, l.t + STEP / l.time);
    u.vx = u.vz = 0;
    u.x = l.from.x + (l.to.x - l.from.x) * l.t;
    u.z = l.from.z + (l.to.z - l.from.z) * l.t;
    const from = this.ground(l.from.x, l.from.z), to = this.ground(l.to.x, l.to.z);
    u.floor = from + (to - from) * l.t;
    u.y = l.from.y * (1 - l.t) + l.arc * 4 * l.t * (1 - l.t);
    if (l.t < 1) return;
    u.leap = null;
    u.y = u.vy = 0;
    this.teleport(u, l.to);
    u.dest = null;
    if (!this.pilots.has(u.id) && u.order.type !== 'retreat') u.guard = u.order.type === 'idle' ? { x: u.x, z: u.z } : u.guard;
    if (l.ability.damage) this.explode({ x: u.x, y: 0.6, z: u.z }, l.ability.radius, l.ability.damage / 0.6, u);
  }

  /** Idle comrades standing in the way step to one side. */
  squeezePast(u) {
    const want = u.agent.desiredVelocity();
    const l = Math.hypot(want.x, want.z);
    if (l < 0.1) return;
    const fx = want.x / l, fz = want.z / l;
    for (const v of this.units.values()) {
      if (v.team !== u.team || v === u || !v.agent || this.pilots.has(v.id)) continue;
      // Followers shuffling for their own spot give way to the one they follow.
      if (v.dest && (v.order.type !== 'follow' || v.order.id !== u.id || this.time < v.asideUntil)) continue;
      const dx = v.x - u.x, dz = v.z - u.z;
      if (Math.hypot(dx, dz) > u.def.radius + v.def.radius + 1.2 || dx * fx + dz * fz < 0) continue;
      const side = dz * fx - dx * fz >= 0 ? 1 : -1;
      const reach = u.def.radius + v.def.radius + 1;
      this.go(v, { x: v.x - fz * side * reach, z: v.z + fx * side * reach });
      v.asideUntil = this.time + 0.9;
    }
  }

  halt(u) {
    if (!u.agent || u.dest === false) return;
    u.dest = false;
    u.agent.requestMoveVelocity({ x: 0, y: 0, z: 0 });
  }

  follow(u) {
    if (u.leap) return this.fly(u);
    if (u.hang > this.time) { u.vx = u.vz = 0; return; }
    u.hang = 0;
    if (u.vy || u.y) {
      u.vy -= 22 * STEP;
      u.y = Math.max(0, u.y + u.vy * STEP);
      if (u.y === 0) u.vy = 0;
    }
    const p = u.agent.position(), v = u.agent.velocity();
    u.x = p.x; u.z = p.z; u.vx = v.x; u.vz = v.z;
    u.floor = this.ground(p.x, p.z);
    if (u.dest && Math.hypot(v.x, v.z) < 1) {
      if (++u.jam % 12 === 0) this.squeezePast(u);
    } else u.jam = 0;
    if (!this.pilots.has(u.id) && Math.hypot(v.x, v.z) > 0.6 && this.time - u.firedAt > 0.5) {
      const want = Math.atan2(v.x, v.z);
      u.yaw += Math.atan2(Math.sin(want - u.yaw), Math.cos(want - u.yaw)) * 0.25;
    }
  }
}

const clamp = (v) => Math.max(-HALF + 1, Math.min(HALF - 1, v));

/** Plays one side: runs an economy, takes points in squads, gathers a wave, attacks, comes home when hit. */
class Commander {
  constructor(sim, team) {
    this.sim = sim;
    this.team = team;
    this.wave = 6;
    this.nextWave = 150;
    this.plan = 0;
  }

  /** The next building this base wants, if any. */
  wish() {
    const { sim, team } = this;
    const n = (type) => sim.buildings(team, type).length;
    const room = sim.cap(team) - sim.supply(team);
    if (!n('workshop')) return 'workshop';
    if (room < 4 && sim.cap(team) < MAX_SUPPLY && !sim.buildings(team, 'depot').some((b) => b.built < 1)) return 'depot';
    if (sim.time > 90 && !n('foundry')) return 'foundry';
    if (sim.time > 130 && !n('uplink') && sim.buildings(other(team), 'projector').length) return 'uplink';
    if (sim.time > 150 && n('reactor') < 1) return 'reactor';
    if (sim.time > 160 && n('reactor') && n('projector') < 1) return 'projector';
    if (sim.time > 200 && n('workshop') < 2) return 'workshop';
    if (sim.time > 200 && n('wall') < 3) return 'wall';
    if (sim.time > 260 && n('turret') < 3) return 'turret';
    if (sim.time > 300 && n('projector') < 2) return 'projector';
    if (sim.time > 420 && n('reactor') < 2) return 'reactor';
    if (sim.time > 440 && n('projector') < 3) return 'projector';
    return null;
  }

  /** Somewhere clear near home, on the side facing the middle. */
  spot(type) {
    const { sim, team } = this, { hq } = sim.teams[team];
    const from = type === 'turret' || type === 'wall' ? { x: hq.x * 0.72, z: hq.z * 0.72 } : hq;
    for (let i = 0; i < 40; i++) {
      const a = sim.random() * Math.PI * 2, r = (type === 'turret' ? 2 : type === 'projector' ? 7 : 8) + i * 0.3 + sim.random() * 4;
      const x = Math.round(from.x + Math.cos(a) * r), z = Math.round(from.z + Math.sin(a) * r);
      if (!sim.fits(team, type, x, z)) return { x, z };
    }
    return null;
  }

  /** Workers, buildings and training. Returns whether it is saving up for a building. */
  run() {
    const { sim, team } = this, me = sim.teams[team], workers = sim.workers(team);
    for (const u of workers) if (u.order.type === 'idle') sim.toWork(u);
    const site = sim.buildings(team).find((b) => b.built < 1);
    if (site && !workers.some((u) => u.order.type === 'build' && u.order.id === site.id)) {
      const u = sim.nearest(workers, site);
      if (u) sim.orderBuild([u.id], site.id);
    }
    const hurt = sim.buildings(team).find((b) => b.built === 1 && b.hp < b.def.hp * 0.7 && sim.time - b.hurtAt > 6);
    if (hurt && workers.length > 2 && !workers.some((u) => u.order.type === 'build')) sim.orderBuild([sim.nearest(workers, hurt).id], hurt.id);

    const queued = me.hq.queue.length;
    const jobs = sim.heaps.some((h) => h.left > 0);
    if (jobs && !queued && workers.length < (sim.time < 60 ? 6 : 9)) sim.train(team, TEAMS[team].worker);

    // Just before an attack, put enough aside to trip their shields.
    if (sim.knows(team, 'rule') && sim.time > this.nextWave - 20 && me.scrap < HACK.tripCost && sim.buildings(other(team), 'projector').length) return true;
    const type = workers.length ? this.wish() : null;
    if (type && !site) {
      if (me.scrap < UNITS[type].cost) return true;
      const at = this.spot(type);
      if (at) sim.place(team, type, at.x, at.z);
    }
    return false;
  }

  recruit() {
    const { sim, team } = this;
    const [, basic, second, third] = TEAMS[team].trains;
    const heavy = third ?? second;
    const shops = sim.buildings(team).filter((b) => b.built === 1);
    for (const b of shops) {
      if (b.queue.length || b.type === 'hq' || !b.def.trains) continue;
      const type = b.def.trains.includes(heavy) ? heavy : third && sim.random() < 0.35 ? second : basic;
      sim.train(team, type, b.id);
    }
  }

  update() {
    const { sim, team } = this;
    const me = sim.teams[team], army = sim.army(team).filter((u) => u.order.type !== 'retreat'), recruits = sim.recruits(team);

    if (!this.run()) this.recruit();

    const struck = sim.buildings(team).find((b) => sim.time - b.hurtAt < 3);
    if (struck) {
      const thief = sim.units.get(struck.hurtBy);
      const home = army.filter((u) => dist(u, struck) < 45);
      if (thief && home.length) sim.orderMove(home.map((u) => u.id), thief.x, thief.z, 'amove');
      return;
    }

    if (sim.time < this.plan) return;
    this.plan = sim.time + 4;

    if (sim.time > this.nextWave && recruits.length >= this.wave) {
      // Shields up and we know where their power comes from? Go for that first.
      const plants = sim.knows(team, 'power') ? sim.buildings(other(team), 'reactor') : [];
      const goal = sim.nearest(plants, me.hq) ?? sim.teams[other(team)].hq;
      if (sim.trip(team) === null) this.nextWave = sim.time;
      sim.orderMove(army.map((u) => u.id), goal.x, goal.z, 'amove');
      this.wave = Math.min(12, this.wave + 2);
      this.nextWave = sim.time + 60;
      sim.emit('wave', { team, size: army.length });
      return;
    }

    const idle = army.filter((u) => u.order.type === 'idle' && !sim.pilots.has(u.id));
    const open = sim.points.filter((p) => p.owner !== team).sort((p, q) => dist(p, me.hq) - dist(q, me.hq));
    if (!idle.length || !open.length) return;
    for (let i = 0; i < idle.length; i += 4) {
      const goal = open[(i / 4) % Math.min(open.length, 2)];
      sim.orderMove(idle.slice(i, i + 4).map((u) => u.id), goal.x, goal.z, 'amove');
    }
  }
}
