// Run with: node --test rts/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, rayBox, rayCylinder, formation } from '../sim.js';
import { createNav } from '../nav.js';
import { STEP, UNITS, OBSTACLES, POINTS, BUILDINGS, UNIT_CAP } from '../data.js';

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
  for (const list of [OBSTACLES, POINTS, BUILDINGS]) {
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

test('training costs scrap, takes time and respects the cap', async () => {
  const sim = await battle();
  sim.teams.A.scrap = 60;
  assert.equal(sim.train('A', 'saboteur'), null);
  assert.equal(sim.teams.A.scrap, 10);
  assert.equal(sim.train('A', 'saboteur'), 'scrap');
  assert.equal(sim.train('A', 'warden'), 'unavailable');
  run(sim, UNITS.saboteur.trainTime + 0.2);
  assert.equal(sim.recruits('A').length, 5);
  sim.teams.A.scrap = 1e5;
  for (let i = 0; i < 40; i++) sim.train('A', 'saboteur');
  assert.equal(sim.train('A', 'saboteur'), 'cap');
  assert.equal(sim.recruits('A').length + sim.teams.A.queue.length, UNIT_CAP);
  const scrap = sim.teams.A.scrap;
  sim.cancel('A', 0);
  assert.equal(sim.teams.A.scrap, scrap + UNITS.saboteur.cost);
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
  assert.equal(heroes.length, 3);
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
