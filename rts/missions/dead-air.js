// Mission 1, Dead Air: on foot, smash three relay masts and take the Censorate off the air.
import { Mission } from './mission.js';

const HERO = 'luddite';
const FREEZE = 4; // seconds the machines stop when a mast comes down
const FREEZE_RADIUS = 30;

const wall = (x, z, w, d, h = 4.5) => ({ x, z, w, d, h, kind: 'rock' });
const crates = (x, z, w, d, flip) => ({ x, z, w, d, h: 2.4, kind: 'crates', flip });

// The mission uses the middle of the battlefield: solid rock from 50 out to the edge.
const rim = [-54.25, -38.75, -23.25, -7.75, 7.75, 23.25, 38.75, 54.25].flatMap((t, i) => [-56, 56].flatMap((side) => [
  wall(side, t, 12, 15.5, 5 + (i % 3)),
  ...(Math.abs(t) < 50 ? [wall(t, side, 15.5, 12, 5 + ((i + 1) % 3))] : []),
]));

// Three yards joined by two gaps, walked as an S: up the west side, across, then down the east.
const obstacles = [
  ...rim,
  wall(-17, 44, 4, 12), wall(-17, 32, 4, 12), wall(-17, 20, 4, 12),
  wall(-17, -18, 4, 12), wall(-17, -30, 4, 12), wall(-17, -43, 4, 14),
  wall(17, 44, 4, 12), wall(17, 32, 4, 12), wall(17, 20, 4, 12), wall(17, 8, 4, 12), wall(17, -4, 4, 12),
  wall(17, -43, 4, 14),
  // west yard
  crates(-40, 27, 6, 2.6, false), crates(-27, 21, 2.6, 6, false), wall(-44, 12, 7, 3, 3.5), crates(-27, 3, 2.6, 5, true),
  // middle yard
  crates(-7, 4, 2.6, 6, true), wall(6, 10, 7, 3, 3.5), crates(-7, 21, 5, 2.6, true), crates(8, -14, 2.6, 6, true), wall(-4, -24, 8, 3, 3.5),
  // east yard
  crates(30, -24, 6, 2.6, true), wall(42, -14, 7, 3, 3.5), crates(25, -6, 2.6, 6, true), crates(38, 3, 6, 2.6, true), wall(27, 24, 7, 3, 3.5),
];

const MASTS = [
  { x: -35, z: -4, name: 'First mast', from: { x: -34, z: -38 }, waves: [[['stalker', 5]], [['sentry', 2]]] },
  { x: 1, z: 33, name: 'Second mast', from: { x: 2, z: -42 }, waves: [[['stalker', 5]], [['sentry', 4]]] },
  { x: 36, z: 15, name: 'Third mast', from: { x: 42, z: -40 }, waves: [[['stalker', 6], ['sentry', 3]], [['stalker', 5], ['sentry', 3]]] },
];

class DeadAir extends Mission {
  constructor(sim) {
    super(sim);
    this.masts = [...sim.units.values()].filter((u) => u.type === 'mast');
    this.goals = MASTS.map((m, i) => ({ id: i, text: `Smash the ${m.name.toLowerCase()}`, done: false }));
    sim.spawn(HERO, 'A', -38, 42);
    this.squad('saboteur', 'A', -38, 42, 6, 3);

    this.squad('sentry', 'B', -33, 19, 4);
    this.squad('sentry', 'B', -33, 2, 4, 3.5);
    this.squad('sentry', 'B', -2, -4, 4, 3);
    this.squad('stalker', 'B', 3, 20, 3);
    this.squad('sentry', 'B', 1, 27, 5, 4);
    this.squad('stalker', 'B', 26, -28, 4);
    this.squad('warden', 'B', 34, -10);
    this.squad('sentry', 'B', 35, 8, 6, 4);

    this.say(
      ['The Broadcast!', 'Good evening. Everything is fine. Please do not think about it.'],
      ['Saboteur', 'Three relay masts carry that voice. We can hold the machines off while you swing.'],
      ['The Luddite', 'Then let us give everybody some quiet.'],
    );
  }

  get hero() { return this.sim.army('A').find((u) => u.type === HERO); }

  script() {
    const { sim } = this;
    this.masts.forEach((mast, i) => {
      if (mast.hp < mast.def.hp && this.once(`alarm ${i}`)) this.alarm(i);
      if (mast.hp < mast.def.hp * 0.55 && mast.hp > 0 && this.once(`second wave ${i}`)) this.reinforce(i, 1);
      if (!sim.units.has(mast.id) && this.once(`down ${i}`)) this.down(mast, i);
    });

    const hero = this.hero;
    if (hero && this.once('foes', sim.near(hero, 24, 'B').length > 0)) {
      this.say(['Saboteur', 'Sentries. Charge them, then set off your jammer and they will freeze.']);
    }
    if (hero && this.once('warden', [...sim.units.values()].some((u) => u.type === 'warden' && Math.hypot(u.x - hero.x, u.z - hero.z) < 24))) {
      this.say(['Saboteur', 'Warden! Do not stand still in front of it.']);
    }
    // The Saboteurs are your way back up. Fall with none of them left and it's over.
    if (!hero && !sim.recruits('A').length) sim.end('B');
  }

  /** Someone is hitting a mast: help comes. */
  alarm(i) {
    this.hush();
    this.say([['The Broadcast!', 'A technician has been sent. Please stop that.'],
      ['The Broadcast!', 'You are spoiling this for everybody.'],
      ['The Broadcast!', 'Nobody will remember that you did this. I will see to it.']][i]);
    this.reinforce(i, 0);
    this.sim.emit('alarm', { mast: i });
  }

  reinforce(i, n) {
    const { from, waves } = MASTS[i], { sim } = this;
    for (const [type, count] of waves[n]) {
      const ids = this.squad(type, 'B', from.x, from.z, count, 2.5).map((u) => u.id);
      sim.orderMove(ids, this.masts[i].x, this.masts[i].z, 'amove');
    }
  }

  /** A mast is down: the machines it was talking to freeze, and two listeners wake up and join. */
  down(mast, i) {
    const { sim } = this;
    this.complete(i);
    this.hush();
    for (const e of sim.near(mast, FREEZE_RADIUS, 'B')) sim.stun(e, FREEZE, mast);
    for (const u of sim.army('A')) u.hp = Math.min(u.def.hp, u.hp + u.def.hp * 0.5);
    sim.emit('silence', { x: mast.x, z: mast.z, radius: FREEZE_RADIUS, time: FREEZE, left: this.goals.filter((g) => !g.done).length });

    if (this.goals.every((g) => g.done)) {
      this.say(
        ['The Broadcast!', 'Good ev\u2014'],
        ['Saboteur', 'It is off. It is really off. Wait. What is that humming?'],
        ['The Luddite', 'Something that was here before the voice. Something big.'],
      );
      this.after(14, () => sim.end('A'));
      return;
    }
    const joined = this.squad('saboteur', 'A', mast.x + 3, mast.z - 3, 2);
    const hero = this.hero;
    if (hero) sim.orderFollow(joined.map((u) => u.id), hero.id, 4.5);
    this.say(i === 0
      ? ['Listener', 'My head. It is so quiet. Who are you people? Never mind, I am coming with you.']
      : ['Listener', 'I have not had a thought of my own in six years. Give me a rifle.']);
  }

  wayBack(fallen) {
    const d = (u) => Math.hypot(u.x - fallen.x, u.z - fallen.z);
    const foes = (u) => this.sim.near(u, 18, 'B').length;
    return this.sim.recruits('A').sort((a, b) => foes(a) - foes(b) || d(a) - d(b))[0] ?? null;
  }

  marks() {
    return this.masts.map((m, i) => ({ x: m.x, z: m.z, y: 8, name: MASTS[i].name, team: 'B' })).filter((m, i) => !this.goals[i].done);
  }
}

export const deadAir = {
  title: 'Mission 1: Dead Air',
  brief: 'Smash three relay masts on foot as the Luddite',
  hero: HERO,
  won: 'The broadcast is off the air, and under the silence something is humming.',
  lost: 'Nobody was left to drag you clear. The voice carries on.',
  level: {
    obstacles,
    points: [],
    buildings: MASTS.map(({ x, z }) => ({ type: 'mast', team: 'B', x, z })),
    kinds: { mast: { name: 'Relay mast', role: 'Broadcasts', building: true, hp: 1600, speed: 0, radius: 1.5, height: 7, range: 0, damage: 0, cooldown: 1, accuracy: 0 } },
    heroReturn: 6,
    mission: (sim) => new DeadAir(sim),
  },
};
