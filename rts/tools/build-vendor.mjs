// Bundles the open-source libraries the game uses into rts/vendor.
import { build } from 'esbuild';
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const vendor = join(here, '..', 'vendor');
const bundle = (contents, outfile) => build({
  stdin: { contents, resolveDir: here },
  bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'inline',
  external: ['module', 'fs', 'path', 'node:*'],
  outfile: join(vendor, outfile),
});

await bundle(`
  export * from 'three';
  export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
  export { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
  export { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
`, 'three.js');

await bundle(`
  export { init, Crowd, NavMeshQuery } from '@recast-navigation/core';
  export { generateSoloNavMesh } from '@recast-navigation/generators';
`, 'recast.js');

copyFileSync(join(here, 'node_modules/three/LICENSE'), join(vendor, 'LICENSE-three.txt'));
copyFileSync(join(here, 'node_modules/@recast-navigation/core/LICENSE'), join(vendor, 'LICENSE-recast-navigation-js.txt'));
