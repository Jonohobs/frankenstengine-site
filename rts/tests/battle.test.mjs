// Whole battles, computer against computer. Slow, so kept apart from sim.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../sim.js';
import { createNav } from '../nav.js';
import { STEP } from '../data.js';

const battle = async (opts) => new Sim({ nav: await createNav(), ...opts });
const run = (sim, seconds) => { for (let i = 0; i < seconds / STEP && !sim.winner; i++) sim.step(STEP); };

test('the enemy wins against someone who does nothing, but not at once', async () => {
  const sim = await battle({ ai: ['B'], seed: 3 });
  run(sim, 1500);
  assert.equal(sim.winner, 'B');
  assert.ok(sim.time > 150, `lost after ${sim.time.toFixed(0)}s`);
});

test('two computer players always finish a battle', async () => {
  const wins = { A: 0, B: 0, none: 0 };
  for (let seed = 1; seed <= 6; seed++) {
    const sim = await battle({ ai: ['A', 'B'], seed });
    run(sim, 2400);
    wins[sim.winner ?? 'none']++;
  }
  assert.equal(wins.none, 0);
});
