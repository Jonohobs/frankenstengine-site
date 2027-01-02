// Loot, couriers, belts and high ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../sim.js';
import { createNav } from '../nav.js';
import { STEP, LOOT, PLATEAUS, HIGH, rampOf, heightAt } from '../data.js';

const battle = async () => new Sim({ nav: await createNav(), ai: [] });
const run = (sim, seconds, each) => { for (let i = 0; i < seconds / STEP; i++) { sim.step(STEP); each?.(); } };
const only = (sim, ...keep) => { for (const u of [...sim.units.values()]) if (!u.def.building && !keep.includes(u)) sim.remove(u); };
const hero = (sim, type) => [...sim.units.values()].find((u) => u.type === type);
const put = (sim, u, x, z) => { sim.teleport(u, { x, z }); u.guard = { x, z }; u.order = { type: 'idle', hold: true }; };

test('a fallen hero leaves loot, which another picks up and uses', async () => {
  const sim = await battle();
  const a = hero(sim, 'luddite'), foe = hero(sim, 'editor');
  only(sim, a, foe);
  put(sim, foe, 0, 12); put(sim, a, 0, 20);
  sim.damage(foe, 1e4, a);
  assert.equal(sim.loot.length, 1);
  sim.loot[0].type = 'medkit';
  a.hp = 100;
  put(sim, a, sim.loot[0].x, sim.loot[0].z);
  run(sim, 0.2);
  assert.equal(a.item, null, 'a hurt computer hero uses a repair kit at once');
  assert.ok(a.hp >= 250);
});

test('a courier takes loot to a comrade, and drops it if ambushed', async () => {
  const sim = await battle();
  const a = hero(sim, 'luddite'), b = hero(sim, 'architect');
  only(sim, a, b);
  put(sim, a, -30, 30); put(sim, b, -20, 30);
  a.item = 'cell'; b.charge = 1;
  sim.useItem = () => false; // keep it in their pockets for this test
  const scrap = sim.teams.A.scrap;
  assert.equal(sim.send(a.id), null);
  assert.ok(sim.teams.A.scrap <= scrap - LOOT.courier + 1);
  run(sim, 20);
  assert.equal(b.item, 'cell');
  assert.equal(a.item, null);
  assert.equal([...sim.units.values()].filter((u) => u.type === 'courier').length, 0);

  b.item = null; a.item = 'plating';
  assert.equal(sim.send(a.id), null);
  run(sim, 20, () => { const c = hero(sim, 'courier'); if (c?.item) sim.damage(c, 1e4); });
  // It lands at the ambush, where a hero standing close can pick it straight back up.
  assert.equal(b.item, null);
  assert.ok(a.item === 'plating' || sim.loot.some((l) => l.type === 'plating'), 'the parcel fell with the courier');
});

test('a belt carries a driven hero, brings scrap home, and can be turned round or blown up', async () => {
  const sim = await battle();
  const a = hero(sim, 'luddite'), foe = hero(sim, 'editor'), hq = sim.teams.A.hq;
  only(sim, a, foe);
  put(sim, foe, 30, -30);
  const belt = sim.lay('A', { x: -30, z: 45 }, { x: hq.x + 7, z: 45 });
  assert.equal(typeof belt, 'object', String(belt));
  assert.equal(sim.lay('A', { x: 0, z: 0 }, { x: 60, z: 0 }), 'length');

  put(sim, a, -31 + 1.5, 45);
  sim.possess(a.id);
  const x = a.x;
  run(sim, 1, () => sim.drive(a.id, 0, 0, 0));
  assert.ok(a.x < x - 3, `carried from ${x} to ${a.x}`);
  sim.release(a.id);
  put(sim, a, 20, 20);

  const scrap = sim.teams.A.scrap;
  sim.cargo.push({ belt, s: 0, scrap: 7 });
  run(sim, 4);
  assert.ok(sim.teams.A.scrap >= scrap + 7);

  put(sim, foe, -33, 45);
  run(sim, 3.5, () => put(sim, foe, -33, 45));
  assert.equal(belt.team, 'B');
  assert.ok(belt.x1 < belt.x2, 'it runs the other way now');
  sim.wreck({ x: -34, z: 45 }, 3, 999, 'A');
  assert.equal(sim.belts.length, 0);
});

test('high ground can be walked up, and shooting down it is easier than shooting up', async () => {
  const sim = await battle();
  const p = PLATEAUS[0], r = rampOf(p);
  const a = hero(sim, 'architect'), foe = hero(sim, 'editor');
  only(sim, a, foe);
  put(sim, foe, 30, 30); put(sim, a, r.x, r.z - HIGH.ramp / 2 - 3);
  assert.equal(a.floor, 0);
  sim.orderMove([a.id], p.x, p.z);
  run(sim, 8);
  assert.ok(Math.abs(a.floor - HIGH.height) < 0.2, `floor ${a.floor} at ${a.x},${a.z}`);
  assert.equal(heightAt(PLATEAUS, p.x, p.z), HIGH.height);
  assert.equal(sim.fits('A', 'depot', p.x, p.z), 'blocked');

  // Well back from the edge, the top cannot be seen from right under the cliff.
  put(sim, a, p.x, p.z + 2); put(sim, foe, p.x + p.w / 2 + 2, p.z + 2);
  assert.equal(sim.clear(foe, a), false);
  // From far enough out it can, and a target above is reached less far than one below.
  put(sim, a, p.x + p.w / 2 - 1, p.z); put(sim, foe, p.x + p.w / 2 + 19, p.z);
  assert.equal(sim.clear(a, foe), true);
  assert.equal(sim.inRange(a, foe), true);
  assert.equal(sim.inRange(foe, a), false);
});

test('the Larper backflips away and rolls', async () => {
  const sim = await battle();
  const l = hero(sim, 'larper');
  only(sim, l);
  put(sim, l, -25, 30);
  sim.possess(l.id);
  run(sim, 0.2, () => sim.drive(l.id, 0, 0, 0));
  const z = l.z;
  sim.jump(l.id);
  assert.equal(sim.tricking(l), 'flip');
  run(sim, 0.7, () => sim.drive(l.id, 0, 0, 0));
  assert.ok(l.z < z - 2, `went from ${z} to ${l.z}`);
  run(sim, 0.5, () => sim.drive(l.id, 0, 0, 0));
  assert.equal(sim.use(l.id, 'move', { x: l.x + 20, z: l.z }), true);
  assert.equal(sim.tricking(l), 'roll');
});
