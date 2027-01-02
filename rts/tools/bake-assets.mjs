// Takes CC0 models and sounds from the published @netforge/asset-library-files package,
// strips what the game doesn't use, recolours the robots and writes rts/assets.
// Needs ffmpeg for the sounds.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join as joinMeshes, meshopt, palette, prune, unpartition } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pack = join(here, 'node_modules/@netforge/asset-library-files');
const out = join(here, '..', 'assets');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const CENSORATE = { Main: [0.72, 0.76, 0.86], Main2: [0.3, 0.34, 0.45], Edge: [0.05, 0.2, 0.75] };
const robotClips = ['Idle', 'Run', 'Walk', 'Shoot', 'Attack', 'Death'];

const heroClips = ['Idle', 'Idle_Gun_Pointing', 'Idle_Gun_Shoot', 'Run', 'Run_Shoot', 'Death'];
const LUDDITE = { Ninja_Main: [0.05, 0.05, 0.06], Ninja_Secondary: [0.5, 0.17, 0.02], Belt: [0.9, 0.35, 0.03], Birb_Secondary: [0.2, 0.2, 0.22] };
const SPINNER = { Brown: [0.1, 0.1, 0.42], Brown2: [0.14, 0.12, 0.6], DarkBrown: [0.04, 0.04, 0.16], LightBrown: [0.35, 0.36, 0.95], Metal: [0.65, 0.68, 1] };
const ARCHITECT = { Metal: [0.62, 0.78, 0.82], Metal_Dark: [0.05, 0.3, 0.38], Blue: [0.01, 0.42, 0.55], DarkBrown: [0.03, 0.09, 0.13] };
const SCAVENGER = { Shirt: [0.85, 0.3, 0.03], Pants: [0.1, 0.12, 0.2], Socks: [0.06, 0.06, 0.08] };
const HAULER = { 'Material.001': [0.05, 0.2, 0.75], 'Material.002': [0.3, 0.34, 0.45] };

const models = {
  ninja_brute: { colors: LUDDITE, clips: ['Idle', 'Run', 'Walk', 'Punch', 'Jump_Idle', 'Death'], drop: /sword|katana|weapon/i },
  hooded_adventurer: { colors: SPINNER, clips: heroClips, drop: /sword/i },
  monarch: { colors: ARCHITECT, clips: heroClips, drop: /sword/i },
  worker: { colors: SCAVENGER, clips: ['Man_Idle', 'Man_Run', 'Man_Walk', 'Man_Punch', 'Man_Death'] },
  robot_flyer: { colors: HAULER, clips: [...robotClips, 'Dead'] },
  soldier: { keepWeapon: 'AK', clips: ['Idle', 'Idle_Shoot', 'Run', 'Run_Gun', 'Death'] },
  mech: { clips: ['Idle', 'Run', 'Walk', 'Shoot_Big', 'Death'] },
  robot_gunner: { colors: CENSORATE, clips: robotClips },
  robot_walker: { colors: CENSORATE, clips: robotClips },
  robot_large: { colors: CENSORATE, clips: robotClips },
  robot_flyer_gun: { clips: [...robotClips, 'Dead'] },
  turret_double: {}, hangar: {}, generator_large: {}, generator: {}, satellite_dish: {},
  barrels: {}, rock_large: {}, rock_tall: {}, crystal_rock: {}, blaster_d: {}, blaster_h: {}, blaster_n: {}, building_c: {}, building_e: {}, truck_flat: {},
};
const WEAPONS = ['Revolver', 'Sniper', 'Revolver_Small', 'Pistol', 'SMG', 'GrenadeLauncher', 'ShortCannon',
  'Shotgun', 'Sniper_2', 'RocketLauncher', 'AK', 'Shovel', 'Knife_2', 'Knife_1'];

for (const [name, opts] of Object.entries(models)) {
  const doc = await io.read(join(pack, 'library/lowpoly', `${name}.glb`));
  const root = doc.getRoot();
  for (const node of root.listNodes()) node.setExtension('KHR_lights_punctual', null); // some exports carry their studio lights
  if (opts.keepWeapon) {
    for (const node of root.listNodes()) {
      if (WEAPONS.includes(node.getName()) && node.getName() !== opts.keepWeapon) node.dispose();
    }
  }
  if (opts.drop) for (const node of root.listNodes()) if (node.getMesh() && opts.drop.test(node.getName())) node.dispose();
  if (opts.clips) {
    for (const clip of root.listAnimations()) {
      const short = clip.getName().split('|').pop();
      if (opts.clips.includes(short)) { clip.setName(short); continue; }
      clip.listChannels().forEach((c) => c.dispose());
      clip.listSamplers().forEach((s) => s.dispose());
      clip.dispose();
    }
  }
  for (const mat of root.listMaterials()) {
    const color = opts.colors?.[mat.getName()];
    if (color) mat.setBaseColorFactor([...color, 1]);
    if (mat.getName() === 'Eye') mat.setEmissiveFactor([1, 0.03, 0.02]);
  }
  const flat = root.listMaterials().every((m) => !m.getBaseColorTexture());
  await doc.transform(
    ...(flat ? [palette({ min: 2 })] : []),
    joinMeshes(), dedup(), prune(), unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await io.write(join(out, 'models', `${name}.glb`), doc);
}

for (const s of ['shoot', 'hit', 'hurt', 'kill', 'big_kill', 'confirm', 'coin', 'ui', 'downed', 'level_up', 'boss', 'impact', 'dash']) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(pack, 'library/audio/sfx', `${s}.ogg`),
    '-ac', '1', '-b:a', '64k', join(out, 'sounds', `${s}.mp3`)]);
}
copyFileSync(join(pack, 'CC0-1.0.txt'), join(out, 'CC0-1.0.txt'));
