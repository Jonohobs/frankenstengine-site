// Mission 1, played headless. The computer drives the Luddite the way a player would walk it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../sim.js';
import { createNav } from '../nav.js';
import { STEP } from '../data.js';
import { deadAir } from '../missions/dead-air.js';

const { level } = deadAir;
const begin = async (seed = 1) => new Sim({ nav: await createNav(level), ai: [], level, seed });
const run = (sim, seconds, each) => {
  for (let i = 0; i < seconds / STEP && !sim.winner; i++) { sim.step(STEP); each?.(sim); }
};
const hero = (sim) => sim.army('A').find((u) => u.def.hero);

/** Walk to each standing mast in turn and hit it, with the squad in tow. */
function play(sim, log = {}) {
  let falls = 0;
  run(sim, 900, () => {
    for (const e of sim.drain()) if (e.type === 'died' && e.unit === 'luddite') falls++;
    if (sim.tick % 30) return;
    const u = hero(sim), goal = sim.mission.marks()[0];
    if (!u || !goal) return;
    const mast = sim.mission.masts.find((m) => m.x === goal.x && m.z === goal.z);
    const foe = sim.near(u, 20, 'B').filter((e) => e !== mast)[0];
    if (u.order.type === 'idle' || (u.order.type === 'attack' && foe)) {
      if (foe || Math.hypot(u.x - goal.x, u.z - goal.z) > 8) sim.orderMove([u.id], goal.x, goal.z + 3, 'amove');
      else sim.orderAttack([u.id], mast.id);
    }
    const idle = sim.recruits('A').filter((s) => s.order.type === 'idle').map((s) => s.id);
    if (idle.length) sim.orderFollow(idle, u.id);
  });
  return Object.assign(log, { winner: sim.winner, time: Math.round(sim.time), falls, left: sim.recruits('A').length, goals: sim.mission.goals.filter((g) => g.done).length });
}

test('starts with the Luddite, six Saboteurs and three standing masts, and no economy', async () => {
  const sim = await begin();
  assert.equal(hero(sim).type, 'luddite');
  assert.equal(sim.recruits('A').length, 6);
  assert.equal(sim.mission.marks().length, 3);
  const scrap = sim.teams.A.scrap;
  run(sim, 5);
  assert.equal(sim.teams.A.scrap, scrap);
  assert.equal(sim.winner, null);
});

test('every mast can be walked to from the start', async () => {
  for (const at of [0, 1, 2]) {
    const sim = await begin();
    for (const e of sim.army('B')) sim.damage(e, 1e4);
    const u = hero(sim), mast = sim.mission.masts[at];
    sim.orderMove([u.id], mast.x, mast.z);
    run(sim, 60);
    assert.ok(Math.hypot(u.x - mast.x, u.z - mast.z) < 6, `mast ${at}: stopped at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
  }
});

test('a falling mast freezes machines nearby, heals the squad and brings two recruits', async () => {
  const sim = await begin();
  const [mast] = sim.mission.masts, u = hero(sim);
  const near = sim.near(mast, 15, 'B').filter((e) => !e.def.building);
  assert.ok(near.length >= 3);
  u.hp = 100;
  sim.damage(mast, 1e5, u);
  sim.step(STEP);
  assert.ok(near.every((e) => sim.time < e.stunUntil));
  assert.ok(u.hp > 300);
  assert.equal(sim.recruits('A').length, 8);
  assert.ok(sim.mission.goals[0].done);
  assert.equal(sim.winner, null);
});

test('the Luddite gets up beside a living Saboteur, and the mission is lost when none are left', async () => {
  const sim = await begin();
  sim.damage(hero(sim), 1e5);
  run(sim, 7);
  const u = hero(sim);
  assert.ok(u, 'back on their feet');
  assert.ok(sim.recruits('A').some((s) => Math.hypot(s.x - u.x, s.z - u.z) < 4));
  for (const s of sim.recruits('A')) sim.damage(s, 1e5);
  sim.step(STEP);
  assert.equal(sim.winner, null, 'the Luddite can carry on alone');
  sim.damage(u, 1e5);
  sim.step(STEP);
  assert.equal(sim.winner, 'B');
});

test('the mission can be won by walking it', async () => {
  const results = [];
  for (let seed = 1; seed <= 6; seed++) results.push(play(await begin(seed)));
  if (process.env.SHOW) console.log(results);
  assert.ok(results.filter((r) => r.winner === 'A').length >= 3, JSON.stringify(results));
  assert.ok(results.every((r) => r.winner), 'nobody gets stuck');
});
