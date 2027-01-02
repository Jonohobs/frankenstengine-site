// Every number that shapes the battle lives here.

export const HEROES = { A: ['luddite', 'spinner', 'architect', 'larper'], B: ['editor'] };
// When the computer commands your side, it earns less: the hero is meant to make the difference.
export const ALLY_PAY = 0.6;
// Seconds out of the fight after falling. It grows as the battle goes on, so late losses decide things.
export const heroReturn = (time) => 10 + Math.min(15, time / 40);

// The standing rule for the hurt: below this share of health a unit leaves for the aid post, and comes back once mended.
// With a Spinner close by, anyone light enough is hauled out on a thread instead of walking.
export const RULES = [0, 0.3, 0.5];
// What each kind of unit does by default. The player can change any of these for their own side.
export const HABITS = {
  idle: { // with no orders
    march: 'March in waves', guard: 'Hold their ground', hunt: 'Go after the enemy', take: 'Take scrap points', defend: 'Defend the base', escort: 'Stay with a hero',
  },
  work: { dig: 'Dig scrap', mend: 'Build and mend first', guard: 'Wait for orders' }, // workers with no orders
  first: { near: 'Whoever is closest', weak: 'The weakest', heavy: 'The toughest', hero: 'Heroes', base: 'Buildings' },
};
// Ultimates charge by fighting (and slowly by themselves), and wind up before they land.
export const ULT = { trickle: 90, damage: 900, heal: 700, windup: 1, fizzle: 0.5 };

export const FLIP = { time: 0.8, jump: 9.5, back: 1.3 }; // the Larper's backflip: how long, how high, how fast backwards
export const HANG = 4; // seconds the Spinner can hang from a cut thread

export const HABIT = { idle: 'guard', first: 'near', hurt: 0, powers: true };
export const WAVE = 25; // seconds between the waves that march out, as in a MOBA
export const LULL = 8; // seconds a unit waits where you sent it before going back to its habits
export const AID = { back: 0.9, radius: 6, heal: 8, calm: 3 };
export const HAUL = { reach: 26, pull: 30, speed: 24, cooldown: 2.5, heaviest: 1 };

export const STEP = 1 / 30;

// Army size: your base and every depot feed a few more, up to a limit.
export const MAX_SUPPLY = 36;

// A: the Luddites (you). B: the Censorate (the machines).
// income: what trickles in with no workers at all, so nobody is ever completely stuck.
export const TEAMS = {
  A: { name: 'Luddites', startScrap: 150, income: 0.6, worker: 'scavenger', workers: 4, guards: 4, trains: ['scavenger', 'saboteur', 'breaker'], builds: ['workshop', 'depot', 'turret', 'foundry', 'uplink', 'reactor', 'projector', 'wall'] },
  B: { name: 'Censorate', startScrap: 250, income: 2, worker: 'hauler', workers: 5, guards: 6, trains: ['hauler', 'sentry', 'stalker', 'warden'], builds: ['workshop', 'depot', 'turret', 'foundry', 'uplink', 'reactor', 'projector', 'wall'] },
};
export const POINT_INCOME = 0.8;
export const CAPTURE_TIME = 5;
export const CAPTURE_RADIUS = 5;

export const UNITS = {
  saboteur: {
    name: 'Saboteur', role: 'Rifle', team: 'A', hp: 70, speed: 5.4, radius: 0.55, height: 2, eye: 1.65,
    range: 17, damage: 8, cooldown: 0.5, accuracy: 0.72, cost: 50, trainTime: 4,
    abilities: { power: { name: 'Grenade', kind: 'blast', cooldown: 12, reach: 22, radius: 3.5, damage: 50, tip: 'Blow up a small patch where you aim' } },
    hands: { damage: 17, cooldown: 0.12, mag: 30, reload: 1.3, spread: 0.012, fov: 72, scopeFov: 22 },
  },
  breaker: {
    name: 'Breaker', role: 'Heavy walker', team: 'A', hp: 300, speed: 3.6, radius: 1.3, height: 3.1, eye: 2.9,
    range: 15, damage: 30, cooldown: 1.4, accuracy: 0.85, splash: 2.6, cost: 160, trainTime: 11, supply: 2,
    abilities: { power: { name: 'Stomp', kind: 'jam', cooldown: 14, radius: 6, time: 1.5, damage: 40, tip: 'Stagger and hurt everyone around you' } },
    hands: { damage: 60, cooldown: 0.55, mag: 8, reload: 2.2, spread: 0.006, splash: 3.2, fov: 72, scopeFov: 34 },
  },
  // Workers carry scrap home from the heaps, and build and mend.
  scavenger: {
    name: 'Scavenger', role: 'Worker', team: 'A', worker: true, hp: 55, speed: 4.8, radius: 0.45, height: 1.8,
    range: 1.5, damage: 5, cooldown: 1, accuracy: 1, melee: true, cost: 40, trainTime: 6, carry: 7, loadTime: 3.2, mend: 20, eye: 1.6,
    hands: { damage: 14, cooldown: 0.6, reach: 2.8, arc: 0.9, mag: 0, fov: 80, third: true },
  },
  hauler: {
    name: 'Hauler', role: 'Worker', team: 'B', worker: true, hp: 55, speed: 4.8, radius: 0.45, height: 1.7,
    range: 1.5, damage: 5, cooldown: 1, accuracy: 1, melee: true, cost: 40, trainTime: 6, carry: 7, loadTime: 3.2, mend: 20,
  },
  // Heroes. One of each per battle; they come back after a while when they fall.
  luddite: {
    name: 'The Luddite', role: 'Tank', team: 'A', hero: true, hp: 520, speed: 5.4, radius: 0.8, height: 2.3, eye: 1.95,
    range: 2.6, damage: 28, cooldown: 0.8, accuracy: 1, melee: true,
    blurb: 'Gets close and stays there. Charges in, then shuts the machines down.',
    hands: { damage: 48, cooldown: 0.55, reach: 4.6, arc: 0.85, mag: 0, fov: 80, third: true },
    abilities: {
      move: { name: 'Charge', kind: 'charge', cooldown: 7, reach: 13, speed: 26, arc: 0.4, damage: 45, radius: 3.2, tip: 'Slam into whatever is ahead' },
      power: { name: 'Jammer', kind: 'jam', cooldown: 13, radius: 10, time: 3, tip: 'Freeze every machine around you' },
      alt: { name: 'Guard', kind: 'guard', cooldown: 0, tip: 'Hold to block most damage from in front' },
      ult: { name: 'Blackout', kind: 'jam', radius: 14, time: 3.5, damage: 70, tip: 'Shut down and wreck every machine near you' },
    },
  },
  spinner: {
    name: 'The Spinner', role: 'Flanker', team: 'A', hero: true, hp: 240, speed: 6.4, radius: 0.55, height: 1.9, eye: 1.7,
    range: 17, damage: 9, cooldown: 0.28, accuracy: 0.75,
    blurb: 'Swings across the map on nanotube threads and pins enemies in webs.',
    hands: { damage: 14, cooldown: 0.09, mag: 40, reload: 1.2, spread: 0.02, fov: 80, scopeFov: 45 },
    abilities: {
      move: { name: 'Thread', kind: 'thread', cooldown: 4.5, reach: 32, speed: 30, arc: 3.2, tip: 'Pull yourself to where you aim. Press again to stop and hang' },
      power: { name: 'Web', kind: 'web', cooldown: 10, reach: 28, radius: 5.5, time: 3.5, damage: 20, tip: 'Pin everyone where you aim' },
      alt: { name: 'Yank', kind: 'yank', cooldown: 8, reach: 26, tip: 'Drag one enemy to you, or fling a barrel at theirs' },
      ult: { name: 'Cocoon', kind: 'web', reach: 34, radius: 9, time: 5, damage: 70, tip: 'A huge web where you aim' },
    },
  },
  architect: {
    name: 'The Architect', role: 'Support', team: 'A', hero: true, hp: 290, speed: 5.6, radius: 0.55, height: 2, eye: 1.75,
    range: 18, damage: 17, cooldown: 0.7, accuracy: 0.8,
    blurb: 'Keeps the army standing, and hits harder than a cleric should.',
    hands: { damage: 42, cooldown: 0.38, mag: 12, reload: 1.5, spread: 0.004, fov: 78, scopeFov: 30 },
    abilities: {
      move: { name: 'Phase', kind: 'phase', cooldown: 6, reach: 9, speed: 45, arc: 0, tip: 'Blink the way you are moving' },
      power: { name: 'Sanctuary', kind: 'heal', cooldown: 15, radius: 7, time: 7, heal: 17, tip: 'Raise a circle that heals your side and mends buildings' },
      alt: { name: 'Mend', kind: 'mend', cooldown: 4, reach: 30, heal: 70, tip: 'Heal the comrade you aim at' },
      ult: { name: 'Overclock', kind: 'rally', radius: 14, time: 8, tip: 'For 8 seconds your side nearby hits harder and shrugs off half the damage' },
    },
  },
  larper: {
    name: 'The Larper', role: 'Acrobat', team: 'A', hero: true, hp: 250, speed: 6, radius: 0.55, height: 2, eye: 1.75,
    range: 17, damage: 12, cooldown: 0.5, accuracy: 0.75,
    blurb: 'A circus performer with an AI voice. Flips and rolls out of trouble, and fills the field with people who are not there.',
    hands: { damage: 22, cooldown: 0.24, mag: 20, reload: 1.4, spread: 0.014, fov: 80, scopeFov: 40, third: true },
    abilities: {
      move: { name: 'Stunt roll', kind: 'phase', cooldown: 3, reach: 9, speed: 18, arc: 0, tip: 'Roll the way you are moving. Hard to hit mid-roll' },
      power: { name: 'War song', kind: 'song', cooldown: 14, radius: 12, time: 6, tip: 'Your side nearby moves much faster' },
      alt: { name: 'False voice', kind: 'lure', cooldown: 10, reach: 28, radius: 9, time: 3, tip: 'Throw a voice: machines near it walk over to look' },
      ult: { name: 'Troupe', kind: 'decoys', radius: 12, time: 12, tip: 'Six phantom soldiers march out. They look real and do no harm' },
    },
  },
  editor: {
    name: 'The Editor', role: 'Overseer', team: 'B', hero: true, hp: 800, speed: 5, radius: 1, height: 2.9, eye: 2.4,
    range: 18, damage: 22, cooldown: 0.5, accuracy: 0.75,
    blurb: 'Everything curated. Everyone silenced.',
    hands: { damage: 30, cooldown: 0.3, mag: 20, reload: 1.6, spread: 0.01, fov: 80, scopeFov: 35 },
    abilities: {
      move: { name: 'Cut', kind: 'phase', cooldown: 7, reach: 10, speed: 45, arc: 0, tip: 'Blink the way you are moving' },
      power: { name: 'Redact', kind: 'redact', cooldown: 12, reach: 24, radius: 4.5, time: 1.8, damage: 25, tip: 'Stun everyone where you aim' },
      alt: { name: 'Strike out', kind: 'redact', cooldown: 7, reach: 28, radius: 1.6, time: 0.4, damage: 60, tip: 'A heavy hit on one spot' },
      ult: { name: 'Burn the Archive', kind: 'redact', reach: 28, radius: 9, time: 2, damage: 110, tip: 'Stun and burn a wide area' },
    },
  },
  sentry: {
    name: 'Sentry', role: 'Gunner', team: 'B', hp: 70, speed: 4.6, radius: 0.7, height: 1.9,
    range: 16, damage: 8, cooldown: 0.6, accuracy: 0.65, cost: 50, trainTime: 4,
  },
  stalker: {
    name: 'Stalker', role: 'Rusher', team: 'B', hp: 60, speed: 7.2, radius: 0.7, height: 1.6,
    range: 1.6, damage: 14, cooldown: 0.7, accuracy: 1, melee: true, cost: 40, trainTime: 3,
  },
  warden: {
    name: 'Warden', role: 'Heavy', team: 'B', hp: 320, speed: 3.2, radius: 1.3, height: 2.6,
    range: 15, damage: 26, cooldown: 1.5, accuracy: 0.8, splash: 2.2, cost: 170, trainTime: 12, supply: 2,
  },
  courier: { name: 'Courier', role: 'Carries loot', courier: true, hp: 60, speed: 9, radius: 0.45, height: 1.6, range: 0, damage: 0, cooldown: 1, accuracy: 0 },
  // Buildings. buildTime is for one worker; more hands make it quicker.
  hq: {
    name: 'Headquarters', role: 'Trains workers, takes in scrap', building: true, hp: 4500, speed: 0, radius: 4, height: 4,
    range: 0, damage: 0, cooldown: 1, accuracy: 0, feeds: 14, dropoff: true, trains: ['scavenger', 'hauler'],
  },
  workshop: {
    name: 'Workshop', role: 'Trains foot soldiers', building: true, hp: 1100, speed: 0, radius: 2.6, height: 3, range: 0,
    cost: 100, buildTime: 14, trains: ['saboteur', 'sentry', 'stalker'],
  },
  depot: {
    name: 'Depot', role: '+8 army, takes in scrap', building: true, hp: 600, speed: 0, radius: 1.9, height: 2.2, range: 0,
    cost: 80, buildTime: 10, feeds: 8, dropoff: true,
  },
  wall: {
    name: 'Barricade', role: 'Cover. Your shots pass it, theirs stop', building: true, hp: 600, speed: 0, radius: 1.4, height: 2, range: 0,
    damage: 0, cooldown: 1, accuracy: 0, cost: 30, buildTime: 4,
  },
  turret: {
    name: 'Turret', role: 'Guards the area', building: true, hp: 850, speed: 0, radius: 1, height: 2,
    range: 20, damage: 18, cooldown: 0.5, accuracy: 0.75, cost: 120, buildTime: 14, needs: 'workshop',
  },
  foundry: {
    name: 'Foundry', role: 'Trains heavies', building: true, hp: 1400, speed: 0, radius: 3, height: 3.4, range: 0,
    cost: 180, buildTime: 22, needs: 'workshop', trains: ['breaker', 'warden'],
  },
  uplink: {
    name: 'Listening post', role: 'Breaks into enemy signals', building: true, hp: 500, speed: 0, radius: 1.5, height: 3, range: 0,
    cost: 90, buildTime: 10, needs: 'workshop', listens: true,
  },
  reactor: {
    name: 'Power plant', role: 'Runs two shield projectors', building: true, hp: 700, speed: 0, radius: 2, height: 2.6, range: 0,
    cost: 110, buildTime: 14, needs: 'workshop', powers: 2,
  },
  projector: {
    name: 'Projector', role: 'Shields every building near it. Needs power', building: true, hp: 500, speed: 0, radius: 1.4, height: 2.8, range: 0,
    cost: 130, buildTime: 14, needs: 'reactor', shield: 450, cover: 14,
  },
};

// Shields. Each projector makes one layer over the buildings around it; where domes overlap, layers add up.
export const SHIELD = { calm: 4, recharge: 25, restart: 0.35, upkeep: 0.3 }; // upkeep: scrap a second for each one running
// The rule a side's shields follow. Each has a way through, which hacking turns up.
export const DOCTRINES = {
  stack: { name: 'One at a time', says: 'The outer layer takes every hit while the inner ones charge.', counter: 'Keep the fire up. A pause gives it all back.' },
  share: { name: 'Shared load', says: 'Every hit is split across all the layers.', counter: 'They weaken together, so one long push opens everything.' },
  surge: { name: 'Power follows fire', says: 'The layer being hit keeps charging under fire.', counter: 'It shrugs off small raids. Bring everyone, or cut the power.' },
};
// Hacking: a listening post gathers signals, faster with every point you hold and with someone close to an enemy building.
export const HACK = {
  stages: ['layers', 'sources', 'power', 'rule'], need: 30,
  base: 0.8, perPoint: 0.4, tap: 1.5, tapReach: 14,
  tripCost: 150, tripTime: 12,
};
// Long battles wear buildings down: after this many seconds they take more and more damage, so every battle ends.
export const WEAR = { from: 480, per: 240 };
export const REFUND = 0.75; // share of the price back for a building you take down
export const GAP = 2.7; // clear ground left around every building, so nobody can be walled in

export const HALF = 62; // the battlefield runs from -HALF to +HALF on both axes

// The map is point-symmetric: every entry below is mirrored for the other side.
const mirror = (list) => list.flatMap((o) => (o.x === 0 && o.z === 0 ? [o] : [o, { ...o, x: -o.x, z: -o.z, flip: true }]));

export const OBSTACLES = mirror([
  { x: -23, z: 21, w: 8, d: 3, h: 3.2, kind: 'rock' },
  { x: -34, z: 10, w: 3.2, d: 9, h: 4.5, kind: 'rock' },
  { x: -14, z: 8, w: 4, d: 7, h: 4, kind: 'rock' },
  { x: -7, z: 15, w: 6, d: 2.6, h: 2.6, kind: 'crates' },
  { x: -10, z: -7, w: 7, d: 3, h: 3.5, kind: 'rock' },
  { x: -36, z: -6, w: 7, d: 3, h: 3, kind: 'rock' },
  { x: -15, z: -22, w: 3, d: 8, h: 4.2, kind: 'rock' },
  { x: -30, z: -30, w: 8, d: 4, h: 4.6, kind: 'rock' },
  { x: -10, z: -36, w: 6, d: 3, h: 3, kind: 'crates' },
  { x: -42, z: -20, w: 3, d: 7, h: 3.6, kind: 'rock' },
  { x: -16, z: 34, w: 3, d: 8, h: 3.4, kind: 'rock' },
  { x: -4.5, z: 4.5, w: 2.4, d: 2.4, h: 2.2, kind: 'crates' },
]);

// What holding a point gives, on top of the scrap.
export const PERKS = {
  charge: 'your ultimates charge twice as fast',
  power: 'your whole side hits 10% harder',
  heal: 'your units standing there are patched up',
};
// Explosive barrels. Nothing happens until one has taken enough damage; then it sounds an alarm and blows.
export const BARREL = { hp: 60, fuse: 3, radius: 6, damage: 170, radiusHit: 0.8, height: 1.4, back: 60, hush: 10, throw: 20 };
export const BARRELS = [[-14, 16], [14, -16], [-19, -15], [19, 15]]; // clear ground, mirrored

export const HASTE = 1.35; // how much quicker the Larper's song makes you
export const HACK_WALL = 3; // seconds a hero stands by an enemy barricade to turn it

export const POINTS = [
  { x: 0, z: 0, name: 'Centre', perk: 'charge' },
  { x: -25, z: 0, name: 'West ridge', perk: 'power' },
  { x: 25, z: 0, name: 'East ridge', perk: 'power' },
  { x: -4, z: 28, name: 'South yard', perk: 'heal' },
  { x: 4, z: -28, name: 'North yard', perk: 'heal' },
];

// Scrap heaps. Two by each base, and richer ones further out worth a depot and a guard.
// Loot. Heroes and heavies always drop something; others now and then. Heroes pick it up by walking over it.
export const LOOT = { chance: 0.2, reach: 1.9, stays: 60, courier: 20 };
export const ITEMS = {
  medkit: { name: 'Repair kit', tip: 'Heal 150', heal: 150, color: 0x4ade80 },
  cell: { name: 'Charge cell', tip: 'Ultimate ready at once', color: 0xfbbf24 },
  plating: { name: 'Plating', tip: 'For 10 seconds, hit harder and take half damage', time: 10, color: 0x60a5fa },
};

// Conveyor belts: ride them, and workers send scrap home on them. A hero standing on an enemy belt turns it round.
export const BELT = { speed: 6, price: 1.5, min: 5, max: 40, width: 1.1, hp: 150, reach: 9, drop: 8 };

// High ground: a flat top with one ramp up. From above you see and shoot further; from below you often miss.
export const HIGH = { height: 3, ramp: 8, width: 6, reach: 4, uphill: 0.7 };
const mirrorRamp = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' };
export const PLATEAUS = [
  { x: -22, z: -40, w: 10, d: 10, ramp: '-z' },
  { x: -52, z: -10, w: 10, d: 10, ramp: '-z' },
].flatMap((p) => [p, { ...p, x: -p.x, z: -p.z, ramp: mirrorRamp[p.ramp] }]);

/** The ramp as a rectangle, and which way is down it. */
export function rampOf(p) {
  const [sign, axis] = p.ramp, s = sign === '+' ? 1 : -1;
  const out = (axis === 'x' ? p.w : p.d) / 2 + HIGH.ramp / 2;
  return axis === 'x'
    ? { x: p.x + s * out, z: p.z, w: HIGH.ramp, d: HIGH.width, axis, s }
    : { x: p.x, z: p.z + s * out, w: HIGH.width, d: HIGH.ramp, axis, s };
}

/** How high the ground is here. */
export function heightAt(plateaus, x, z) {
  for (const p of plateaus) {
    if (Math.abs(x - p.x) <= p.w / 2 && Math.abs(z - p.z) <= p.d / 2) return HIGH.height;
    const r = rampOf(p);
    if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2) {
      const along = ((r.axis === 'x' ? x - r.x : z - r.z) * r.s) / HIGH.ramp; // -0.5 at the top, 0.5 at the foot
      return HIGH.height * (0.5 - along);
    }
  }
  return 0;
}

export const HEAPS = mirror([
  { x: -56, z: 35, scrap: 1100 },
  { x: -35, z: 56, scrap: 1100 },
  { x: -54, z: 0, scrap: 1500 },
  { x: 0, z: 51, scrap: 1500 },
]);
export const HEAP_RADIUS = 1.7;

// Where everyone starts on side A; side B is the mirror image.
export const START = { rally: { x: -32, z: 31 }, heroes: { x: -37, z: 24 }, workers: { x: -53, z: 39 } };

export const BUILDINGS = [
  { type: 'hq', team: 'A', x: -47, z: 45 },
  { type: 'hq', team: 'B', x: 47, z: -45 },
  { type: 'turret', team: 'A', x: -31, z: 40 },
  { type: 'turret', team: 'A', x: -43, z: 28 },
  { type: 'turret', team: 'B', x: 31, z: -40 },
  { type: 'turret', team: 'B', x: 43, z: -28 },
];

// The standard battle. A campaign mission passes its own level instead (see missions/).
export const SKIRMISH = { obstacles: OBSTACLES, points: POINTS, buildings: BUILDINGS, heaps: HEAPS, barrels: BARRELS, plateaus: PLATEAUS };
