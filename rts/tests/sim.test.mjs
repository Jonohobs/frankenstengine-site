// Run with: node --test rts/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, rayBox, rayCylinder, formation } from '../sim.js';
import { createNav } from '../nav.js';
import { STEP, UNITS, OBSTACLES, POINTS, BUILDINGS, HEAPS, MAX_SUPPLY, AID } from '../data.js';

async function battle(opts = {}) {
  const nav = await createNav();
  return new Sim({ nav, ai: [], ...opts });
}
const run = (sim, seconds, each) => {
  for (let i = 0; i < seconds / STEP && !sim.winner; i++) { sim.step(STEP); each?.(sim); }
};
const flat = (x, z) => { const l = Math.hypot(x, z); return { x: x / l, y: 0, z: z / l }; };

test('rays stop at boxes and cylinders', () => {
  const box = { x: 10, z: 0, w: 2, d: 2, h: 3 };
  assert.equal(rayBox({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, box, 50), 9);
  assert.equal(rayBox({ x: 0, y: 4, z: 0 }, { x: 1, y: 0, z: 0 }, box, 50), null);
  assert.equal(rayBox({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, box, 5), null);
  assert.equal(rayCylinder({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 10, z: 0 }, 1, 2, 50), 9);
  assert.equal(rayCylinder({ x: 0, y: 3, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 10, z: 0 }, 1, 2, 50), null);
  assert.equal(rayCylinder({ x: 0, y: 1, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 10, z: 0 }, 1, 2, 50), null);
});

test('formations give everyone their own spot', () => {
  const spots = formation(22, 1.7);
  assert.equal(new Set(spots.map((s) => `${s.x.toFixed(2)},${s.z.toFixed(2)}`)).size, 22);
});

test('the map is fair and every point can be reached from both bases', async () => {
  for (const list of [OBSTACLES, POINTS, BUILDINGS, HEAPS]) {
    for (const o of list) assert.ok(list.some((m) => Math.abs(m.x + o.x) < 1e-6 && Math.abs(m.z + o.z) < 1e-6));
  }
  for (const p of POINTS) {
    for (const team of ['A', 'B']) {
      const sim = await battle();
      for (const u of sim.army(team === 'A' ? 'B' : 'A')) sim.damage(u, 1e4);
      const [u] = sim.army(team);
      sim.orderMove([u.id], p.x, p.z);
      run(sim, 30);
      assert.ok(Math.hypot(u.x - p.x, u.z - p.z) < 5, `${team} to ${p.name}: stopped at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
    }
  }
});

test('a squad moves, arrives and spreads out', async () => {
  const sim = await battle();
  const ids = sim.recruits('A').map((u) => u.id);
  sim.orderMove(ids, -25, 0);
  run(sim, 15);
  const squad = ids.map((id) => sim.units.get(id));
  for (const u of squad) {
    assert.ok(Math.hypot(u.x + 25, u.z) < 4);
    assert.equal(u.order.type, 'idle');
    for (const v of squad) if (u !== v) assert.ok(Math.hypot(u.x - v.x, u.z - v.z) > 0.8, 'units overlap');
  }
});

test('holding a point captures it and pays scrap', async () => {
  const sim = await battle();
  const before = sim.teams.A.income || 2.2;
  sim.orderMove(sim.army('A').map((u) => u.id), -25, 0);
  run(sim, 25);
  assert.equal(sim.points[1].owner, 'A');
  assert.ok(sim.teams.A.income > before);
});

/** Put up a finished building at the first clear spot near the base. */
function ready(sim, type, team = 'A') {
  const { hq } = sim.teams[team];
  for (let r = 6; r < 30; r++) for (let a = 0; a < 6.3; a += 0.3) {
    const x = Math.round(hq.x + Math.cos(a) * r), z = Math.round(hq.z + Math.sin(a) * r);
    if (!sim.fits(team, type, x, z)) return sim.spawn(type, team, x, z);
  }
  throw new Error('no room');
}

test('training needs the right building, costs scrap, takes time and respects the cap', async () => {
  const sim = await battle();
  sim.teams.A.scrap = 60;
  assert.equal(sim.train('A', 'saboteur'), 'building');
  ready(sim, 'workshop');
  assert.equal(sim.train('A', 'saboteur'), null);
  assert.equal(sim.teams.A.scrap, 10);
  assert.equal(sim.train('A', 'saboteur'), 'scrap');
  assert.equal(sim.train('A', 'warden'), 'unavailable');
  run(sim, UNITS.saboteur.trainTime + 0.2);
  assert.equal(sim.recruits('A').length, 5);
  sim.teams.A.scrap = 1e5;
  for (let i = 0; i < 40; i++) sim.train('A', 'saboteur');
  assert.equal(sim.train('A', 'saboteur'), 'cap');
  assert.equal(sim.supply('A'), sim.cap('A'));
  const before = sim.cap('A');
  ready(sim, 'depot');
  assert.equal(sim.cap('A'), before + UNITS.depot.feeds);
  const scrap = sim.teams.A.scrap;
  sim.cancel('A', 'saboteur');
  assert.equal(sim.teams.A.scrap, scrap + UNITS.saboteur.cost);
  for (let i = 0; i < 4; i++) ready(sim, 'depot');
  assert.equal(sim.cap('A'), MAX_SUPPLY);
});

test('workers carry scrap home, and move on when a heap runs out', async () => {
  const sim = await battle();
  const before = sim.heaps.reduce((n, h) => n + h.left, 0);
  const scrap = sim.teams.A.scrap;
  run(sim, 40);
  assert.ok(sim.teams.A.scrap - scrap > 80, `earned ${sim.teams.A.scrap - scrap}`);
  assert.ok(sim.heaps.reduce((n, h) => n + h.left, 0) < before);
  const u = sim.workers('A')[0], first = sim.heaps[u.order.id];
  first.left = 1;
  run(sim, 30);
  assert.equal(first.left, 0);
  assert.ok(sim.workers('A').every((w) => w.order.type === 'harvest' && w.order.id !== first.id));
});

test('a worker puts up a building, then goes back to the scrap', async () => {
  const sim = await battle();
  sim.teams.A.scrap = 100;
  assert.equal(sim.place('A', 'turret', -40, 36), 'needs');
  assert.equal(sim.place('A', 'workshop', sim.teams.A.hq.x + 4, sim.teams.A.hq.z), 'blocked');
  assert.equal(sim.place('A', 'workshop', OBSTACLES[0].x, OBSTACLES[0].z), 'blocked');
  assert.equal(sim.place('A', 'workshop', 200, 0), 'blocked');
  const b = sim.place('A', 'workshop', -40, 36);
  assert.equal(b.type, 'workshop', String(b));
  assert.ok(sim.teams.A.scrap < 1);
  sim.teams.A.scrap = 500;
  assert.equal(sim.train('A', 'saboteur'), 'building', 'not while it is going up');
  run(sim, UNITS.workshop.buildTime + 8);
  assert.equal(b.built, 1);
  assert.equal(b.hp, b.def.hp);
  assert.equal(sim.train('A', 'saboteur'), null);
  assert.ok(sim.workers('A').every((u) => u.order.type === 'harvest'));
});

test('buildings block the way, and the ground clears when they go', async () => {
  const sim = await battle();
  const b = ready(sim, 'foundry');
  const off = (p) => Math.max(Math.abs(p.x - b.x), Math.abs(p.z - b.z));
  assert.ok(off(sim.nav.closest(b.x, b.z)) > b.def.radius * 0.85);
  const scrap = sim.teams.A.scrap;
  assert.ok(sim.scrap(b.id));
  assert.equal(sim.teams.A.scrap, scrap + b.def.cost * 0.75);
  assert.ok(off(sim.nav.closest(b.x, b.z)) < 0.5);
  assert.equal(sim.scrap(sim.teams.A.hq.id), false);
});

test('however tightly a base is packed, everyone can still get out', async () => {
  const sim = await battle();
  let n = 0;
  for (let x = -60; x < -20; x++) for (let z = 20; z < 60; z++) for (const type of ['foundry', 'depot', 'turret']) {
    if (!sim.fits('A', type, x, z)) { sim.spawn(type, 'A', x, z); n++; }
  }
  assert.ok(n > 20, `${n} buildings`);
  for (const u of sim.army('B')) sim.damage(u, 1e4);
  const u = sim.spawn('breaker', 'A', -47, 39);
  sim.orderMove([u.id], 0, 0);
  run(sim, 60);
  assert.ok(Math.hypot(u.x, u.z) < 6, `stopped at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
});

test('workers mend damaged buildings for a little scrap', async () => {
  const sim = await battle();
  const b = ready(sim, 'workshop');
  b.hp = 900;
  sim.orderBuild([sim.workers('A')[0].id], b.id);
  run(sim, 25);
  assert.equal(b.hp, b.def.hp);
});

test('the hurt walk to the aid post, mend, and go back to what they were doing', async () => {
  const sim = await battle();
  for (const u of sim.army('A').filter((v) => v.type === 'spinner')) sim.damage(u, 1e4);
  const u = sim.spawn('saboteur', 'A', -25, 0);
  sim.setRule('A', 0.3, { x: -36, z: 20 });
  const home = { ...u.guard };
  u.hp = 15;
  run(sim, 0.2);
  assert.equal(u.order.type, 'retreat');
  run(sim, 5);
  assert.ok(Math.hypot(u.x - sim.teams.A.aid.x, u.z - sim.teams.A.aid.z) < AID.radius);
  run(sim, 14);
  assert.equal(u.order.type, 'idle');
  assert.ok(Math.hypot(u.x - home.x, u.z - home.z) < 4, 'back on the line');
  u.hp = 15;
  sim.orderMove([u.id], -25, 6);
  run(sim, 1);
  assert.notEqual(u.order.type, 'retreat', 'a direct order wins');
  sim.setRule('A', 0);
  const v = sim.spawn('saboteur', 'A', -25, 0);
  v.hp = 5;
  run(sim, 1);
  assert.equal(v.order.type, 'idle', 'no rule, no retreat');
});

test('a Spinner nearby hauls the hurt out on a thread, unless they are too heavy', async () => {
  const sim = await battle();
  for (const u of sim.army('A').filter((v) => v.type === 'spinner')) sim.damage(u, 1e4);
  sim.setRule('A', 0.3);
  sim.spawn('spinner', 'A', -24, 2);
  const u = sim.spawn('saboteur', 'A', -25, -2), big = sim.spawn('breaker', 'A', -25, 5);
  u.hp = 10; big.hp = 40;
  const from = Math.hypot(u.x - sim.teams.A.aid.x, u.z - sim.teams.A.aid.z);
  let flew = false, heavy = false;
  run(sim, 2, () => { flew ||= !!u.leap; heavy ||= !!big.leap; });
  assert.ok(flew && !heavy);
  assert.ok(from - Math.hypot(u.x - sim.teams.A.aid.x, u.z - sim.teams.A.aid.z) > 18);
  assert.equal(big.order.type, 'retreat');
});

test('rocks block shots', async () => {
  const sim = await battle();
  const wall = OBSTACLES[0];
  const a = sim.spawn('saboteur', 'A', wall.x, wall.z + 5);
  const b = sim.spawn('sentry', 'B', wall.x, wall.z - 5);
  assert.equal(sim.clear(a, b), false);
  assert.equal(sim.clear(a, sim.spawn('sentry', 'B', wall.x + 2, wall.z + 8)), true);
});

test('a soldier taken over by hand walks, shoots straight and gives control back', async () => {
  const sim = await battle();
  const u = sim.spawn('saboteur', 'A', -25, 0);
  const foe = sim.spawn('sentry', 'B', -25, -14);
  foe.cooldown = 1e9;
  assert.ok(sim.possess(u.id));
  const x = u.x;
  run(sim, 1, () => sim.drive(u.id, 1, 0, 0));
  assert.ok(u.x - x > 4, `walked ${u.x - x}`);
  sim.drive(u.id, 0, 0, 0);
  run(sim, 0.5);
  const eye = { x: u.x, y: u.def.eye, z: u.z };
  assert.equal(sim.shoot(u.id, eye, flat(1, 0)), null, 'a shot into empty air hits nothing');
  run(sim, 0.2);
  const hp = foe.hp;
  assert.equal(sim.shoot(u.id, eye, flat(foe.x - u.x, foe.z - u.z)), foe);
  assert.equal(foe.hp, hp - UNITS.saboteur.hands.damage);
  assert.equal(sim.shoot(u.id, eye, flat(1, 0)), null, 'cooldown');
  sim.pilots.get(u.id).ammo = 0;
  sim.reload(u.id);
  run(sim, UNITS.saboteur.hands.reload + 0.1);
  assert.equal(sim.pilots.get(u.id).ammo, UNITS.saboteur.hands.mag);
  sim.release(u.id);
  assert.equal(sim.pilots.size, 0);
  sim.orderMove([u.id], -25, 5);
  run(sim, 6);
  assert.ok(Math.hypot(u.x + 25, u.z - 5) < 6, 'takes orders again');
});

test('losing the soldier you are in ends the possession', async () => {
  const sim = await battle();
  const [u] = sim.recruits('A');
  sim.possess(u.id);
  sim.damage(u, 1e4);
  assert.equal(sim.pilots.size, 0);
  sim.drive(u.id, 1, 0, 0);
  run(sim, 1);
});

test('the Luddite cleaves in front, charges in and freezes machines', async () => {
  const sim = await battle();
  const u = sim.spawn('luddite', 'A', -25, 0);
  const front = sim.spawn('sentry', 'B', -25, -3), behind = sim.spawn('sentry', 'B', -25, 3);
  sim.possess(u.id);
  assert.equal(sim.shoot(u.id, { x: u.x, y: 2, z: u.z }, flat(0, -1)), front);
  assert.equal(front.hp, front.def.hp - 48);
  assert.equal(behind.hp, behind.def.hp);
  assert.ok(sim.use(u.id, 'power', u));
  assert.equal(sim.use(u.id, 'power', u), false, 'on cooldown');
  const hp = u.hp;
  run(sim, 2);
  assert.equal(u.hp, hp, 'frozen machines do not shoot');
  const z = u.z;
  assert.ok(sim.use(u.id, 'move', { x: u.x, z: u.z - 10 }));
  run(sim, 1);
  assert.ok(z - u.z > 8);
});

test('the Spinner crosses rocks on a thread and pins enemies', async () => {
  const sim = await battle();
  const wall = OBSTACLES[0];
  const u = sim.spawn('spinner', 'A', wall.x, wall.z + 4);
  sim.possess(u.id);
  assert.ok(sim.use(u.id, 'move', { x: wall.x, z: wall.z - 6 }));
  let top = 0;
  run(sim, 1, () => { top = Math.max(top, u.y); });
  assert.ok(u.z < wall.z - 4 && top > 1 && u.y === 0, `landed at ${u.z}`);
  const foe = sim.spawn('stalker', 'B', u.x, u.z - 12);
  foe.hp = 1e4;
  const at = { x: foe.x, z: foe.z };
  sim.use(u.id, 'power', foe);
  run(sim, 2);
  assert.ok(Math.hypot(foe.x - at.x, foe.z - at.z) < 0.6, 'webbed');
  run(sim, 3);
  assert.ok(Math.hypot(foe.x - at.x, foe.z - at.z) > 2, 'free again');
});

test('the Architect heals, and phasing stops at rocks', async () => {
  const sim = await battle();
  const wall = OBSTACLES[0];
  const u = sim.spawn('architect', 'A', wall.x, wall.z + 5), friend = sim.spawn('breaker', 'A', wall.x + 4, wall.z + 6);
  friend.hp = 50;
  sim.possess(u.id);
  sim.use(u.id, 'power', u);
  run(sim, 3);
  assert.ok(friend.hp > 95);
  sim.use(u.id, 'move', { x: wall.x, z: wall.z - 5 });
  run(sim, 1);
  assert.ok(u.z > wall.z + 1.5);
});

test('a fallen hero comes back; two people can pilot at once', async () => {
  const sim = await battle();
  const heroes = sim.army('A').filter((u) => u.def.hero);
  assert.equal(heroes.length, 4);
  assert.ok(sim.possess(heroes[0].id) && sim.possess(heroes[1].id));
  assert.equal(sim.possess(heroes[0].id), false, 'already taken');
  sim.damage(heroes[0], 1e4);
  assert.equal(sim.pilots.size, 1);
  run(sim, 13);
  assert.ok(sim.army('A').some((u) => u.type === heroes[0].type));
});

test('jumping comes back down', async () => {
  const sim = await battle();
  const u = sim.army('A').find((v) => v.def.hero);
  sim.possess(u.id);
  sim.jump(u.id);
  let top = 0;
  run(sim, 1.5, () => { top = Math.max(top, u.y); });
  assert.ok(top > 1.2 && top < 2.2 && u.y === 0, `${top}`);
});

test('shields take the hits until they are gone, and need power', async () => {
  const sim = await battle();
  sim.teams.A.scrap = 1e4;
  const shop = ready(sim, 'workshop'), plant = ready(sim, 'reactor');
  const p = sim.spawn('projector', 'A', shop.x, shop.z + 9);
  run(sim, 30);
  assert.ok(p.up);
  const foe = sim.army('B')[0], hp = shop.hp;
  sim.damage(shop, 100, foe);
  assert.equal(shop.hp, hp);
  sim.damage(plant, 1e4);
  run(sim, 0.2);
  assert.equal(p.up, false);
  sim.damage(shop, 100, foe);
  assert.equal(shop.hp, hp - 100);
});

test('a listening post learns the shields in stages, then can trip them', async () => {
  const sim = await battle();
  ready(sim, 'uplink');
  ready(sim, 'projector', 'B');
  assert.equal(sim.trip('A'), 'intel');
  run(sim, 150);
  assert.ok(sim.knows('A', 'rule'));
  sim.teams.A.scrap = 500;
  assert.equal(sim.trip('A'), null);
  assert.equal(sim.teams.A.intel.stage, 0);
});

test('habits: idle soldiers hunt when told to, and holding overrides it', async () => {
  const sim = await battle();
  const u = sim.spawn('saboteur', 'A', -25, 0), held = sim.spawn('saboteur', 'A', -25, 3);
  sim.setHabit('A', 'saboteur', { idle: 'hunt' });
  sim.orderStop([held.id]);
  run(sim, 2);
  assert.ok(u.order.auto);
  assert.equal(held.order.type, 'idle');
});

test('an ultimate needs charge, winds up, and a stun spoils it', async () => {
  const sim = await battle();
  const hero = sim.spawn('luddite', 'A', -20, 0), foe = sim.spawn('sentry', 'B', -17, 0);
  sim.possess(hero.id);
  assert.equal(sim.use(hero.id, 'ult', hero), false);
  hero.charge = 1;
  const hp = foe.hp;
  assert.ok(sim.use(hero.id, 'ult', hero));
  assert.equal(foe.hp, hp);
  run(sim, 1.2);
  assert.ok(foe.hp < hp);
  assert.ok(hero.charge < 0.1);
  hero.charge = 1;
  sim.use(hero.id, 'ult', hero);
  sim.stun(hero, 1, foe);
  assert.equal(hero.casting, null);
});

test('a raised guard cuts damage from in front only', async () => {
  const sim = await battle();
  const hero = sim.spawn('luddite', 'A', -20, 0), front = sim.spawn('sentry', 'B', -20, 6), back = sim.spawn('sentry', 'B', -20, -6);
  sim.possess(hero.id);
  hero.yaw = 0;
  sim.block(hero.id, true);
  let hp = hero.hp;
  sim.damage(hero, 40, front);
  assert.equal(hero.hp, hp - 10);
  hp = hero.hp;
  sim.damage(hero, 40, back);
  assert.equal(hero.hp, hp - 40);
});

test('marching soldiers leave with the next wave and push towards the enemy', async () => {
  const sim = await battle();
  const u = sim.spawn('saboteur', 'A', -30, 20);
  sim.setHabit('A', 'saboteur', { idle: 'march' });
  run(sim, 5);
  assert.equal(u.order.type, 'idle');
  run(sim, 22);
  assert.equal(u.order.type, 'amove');
});

test('pressing thread again mid-swing hangs, and once more drops', async () => {
  const sim = await battle();
  const u = sim.spawn('spinner', 'A', -30, 20);
  sim.possess(u.id);
  assert.ok(sim.use(u.id, 'move', { x: -10, z: 20 }));
  run(sim, 0.3);
  assert.ok(sim.use(u.id, 'move', { x: -10, z: 20 }));
  const { x, y } = u;
  run(sim, 1);
  assert.ok(u.y === y && u.y >= 1.5 && u.x === x);
  assert.ok(sim.use(u.id, 'move', { x: 0, z: 20 }));
  run(sim, 1.5);
  assert.equal(u.y, 0);
});

test('a barricade is cover from the other side, and a hero can take it over', async () => {
  const sim = await battle();
  const wall = sim.spawn('wall', 'A', -20, 0), mine = sim.spawn('saboteur', 'A', -20, 6), theirs = sim.spawn('sentry', 'B', -20, -6);
  assert.equal(sim.clear(theirs, mine), false);
  assert.equal(sim.clear(mine, theirs), true);
  const hero = sim.spawn('editor', 'B', -17, 0);
  sim.possess(hero.id);
  run(sim, 3.5);
  assert.equal(wall.team, 'B');
});

test('phantoms do no harm and fade, and outposts give their perk', async () => {
  const sim = await battle();
  const bard = sim.spawn('larper', 'A', -20, 0), foe = sim.spawn('sentry', 'B', -20, 20);
  sim.possess(bard.id);
  const army = sim.army('A').length;
  bard.charge = 1;
  sim.use(bard.id, 'ult', bard);
  run(sim, 1.2);
  const ghost = [...sim.units.values()].find((u) => u.fake);
  assert.ok(ghost);
  assert.equal(sim.army('A').length, army);
  const hp = foe.hp;
  sim.damage(foe, 20, ghost);
  assert.equal(foe.hp, hp);
  run(sim, 13);
  assert.ok(![...sim.units.values()].some((u) => u.fake));
  sim.points.find((p) => p.perk === 'power').owner = 'A';
  const other = sim.spawn('warden', 'B', -20, 25);
  sim.damage(other, 100, bard);
  assert.ok(Math.abs(other.def.hp - other.hp - 110) < 1e-6);
});

test('a barrel needs damage, then alarms, then blows up both sides; the Larper hushes it', async () => {
  const sim = await battle();
  const keg = sim.barrels[0], a = sim.spawn('saboteur', 'A', keg.x + 2, keg.z), b = sim.spawn('sentry', 'B', keg.x - 2, keg.z);
  sim.strike(keg, 30, a);
  assert.equal(keg.fuse, 0);
  sim.strike(keg, 40, a);
  assert.ok(keg.fuse && !keg.quiet);
  run(sim, 3.2);
  assert.ok(keg.gone && !sim.units.has(a.id) && !sim.units.has(b.id));
  const next = sim.barrels[1];
  sim.spawn('larper', 'A', next.x + 8, next.z);
  sim.strike(next, 100, null);
  assert.ok(next.quiet);
});
