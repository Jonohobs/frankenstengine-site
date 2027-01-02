// Every number that shapes the battle lives here.

export const HEROES = { A: ['luddite', 'spinner', 'architect'], B: ['editor'] };
// When the computer commands your side, it earns less: the hero is meant to make the difference.
export const ALLY_PAY = 0.35;
export const HERO_RETURN = 12; // seconds out of the fight after falling

export const STEP = 1 / 30;
export const UNIT_CAP = 22;

// A: the Luddites (you). B: the Censorate (the machines).
export const TEAMS = {
  A: { name: 'Luddites', startScrap: 120, income: 2.2, trains: ['saboteur', 'breaker'] },
  B: { name: 'Censorate', startScrap: 200, income: 3.4, trains: ['sentry', 'stalker', 'warden'] },
};
export const POINT_INCOME = 1.1;
export const CAPTURE_TIME = 5;
export const CAPTURE_RADIUS = 5;

export const UNITS = {
  saboteur: {
    name: 'Saboteur', role: 'Rifle', team: 'A', hp: 70, speed: 5.4, radius: 0.55, height: 2, eye: 1.65,
    range: 17, damage: 8, cooldown: 0.5, accuracy: 0.72, cost: 50, trainTime: 4,
    hands: { damage: 17, cooldown: 0.12, mag: 30, reload: 1.3, spread: 0.012, fov: 72, scopeFov: 22 },
  },
  breaker: {
    name: 'Breaker', role: 'Heavy walker', team: 'A', hp: 300, speed: 3.6, radius: 1.3, height: 3.1, eye: 2.9,
    range: 15, damage: 30, cooldown: 1.4, accuracy: 0.85, splash: 2.6, cost: 160, trainTime: 11,
    hands: { damage: 60, cooldown: 0.55, mag: 8, reload: 2.2, spread: 0.006, splash: 3.2, fov: 72, scopeFov: 34 },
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
    },
  },
  spinner: {
    name: 'The Spinner', role: 'Flanker', team: 'A', hero: true, hp: 240, speed: 6.4, radius: 0.55, height: 1.9, eye: 1.7,
    range: 17, damage: 9, cooldown: 0.28, accuracy: 0.75,
    blurb: 'Swings across the map on nanotube threads and pins enemies in webs.',
    hands: { damage: 14, cooldown: 0.09, mag: 40, reload: 1.2, spread: 0.02, fov: 80, scopeFov: 45 },
    abilities: {
      move: { name: 'Thread', kind: 'thread', cooldown: 4.5, reach: 32, speed: 30, arc: 3.2, tip: 'Pull yourself to where you aim, over anything' },
      power: { name: 'Web', kind: 'web', cooldown: 10, reach: 28, radius: 5.5, time: 3.5, damage: 20, tip: 'Pin everyone where you aim' },
    },
  },
  architect: {
    name: 'The Architect', role: 'Support', team: 'A', hero: true, hp: 290, speed: 5.6, radius: 0.55, height: 2, eye: 1.75,
    range: 18, damage: 17, cooldown: 0.7, accuracy: 0.8,
    blurb: 'Keeps the army standing, and hits harder than a cleric should.',
    hands: { damage: 42, cooldown: 0.38, mag: 12, reload: 1.5, spread: 0.004, fov: 78, scopeFov: 30 },
    abilities: {
      move: { name: 'Phase', kind: 'phase', cooldown: 6, reach: 9, speed: 45, arc: 0, tip: 'Blink the way you are moving' },
      power: { name: 'Sanctuary', kind: 'heal', cooldown: 15, radius: 7, time: 7, heal: 17, tip: 'Raise a circle that heals your side' },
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
    range: 15, damage: 26, cooldown: 1.5, accuracy: 0.8, splash: 2.2, cost: 170, trainTime: 12,
  },
  turret: {
    name: 'Turret', role: 'Defence', building: true, hp: 850, speed: 0, radius: 1, height: 2,
    range: 20, damage: 18, cooldown: 0.5, accuracy: 0.75,
  },
  hq: {
    name: 'Headquarters', role: 'Trains units', building: true, hp: 4500, speed: 0, radius: 4, height: 4,
    range: 0, damage: 0, cooldown: 1, accuracy: 0,
  },
};

export const HALF = 50; // the battlefield runs from -HALF to +HALF on both axes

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

export const POINTS = [
  { x: 0, z: 0, name: 'Centre' },
  { x: -25, z: 0, name: 'West ridge' },
  { x: 25, z: 0, name: 'East ridge' },
  { x: -4, z: 28, name: 'South yard' },
  { x: 4, z: -28, name: 'North yard' },
];

export const BUILDINGS = [
  { type: 'hq', team: 'A', x: -38, z: 36 },
  { type: 'hq', team: 'B', x: 38, z: -36 },
  { type: 'turret', team: 'A', x: -28, z: 33 },
  { type: 'turret', team: 'A', x: -36, z: 26 },
  { type: 'turret', team: 'B', x: 28, z: -33 },
  { type: 'turret', team: 'B', x: 36, z: -26 },
];

// The standard battle. A campaign mission passes its own level instead (see missions/).
export const SKIRMISH = { obstacles: OBSTACLES, points: POINTS, buildings: BUILDINGS };
