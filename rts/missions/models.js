// Models the campaign needs that no kit has, put together from pieces already loaded.
import * as T from '../vendor/three.js';
import { LOOK, toon } from '../view.js';

export function addMissionModels(view) {
  const root = new T.Group();
  const steel = toon(0x55607a), dark = toon(0x2b2740), lamp = new T.MeshBasicMaterial({ color: 0xef4444 });
  const part = (w, h, d, mat, x, y, z) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    return m;
  };
  part(2.6, 0.5, 2.6, dark, 0, 0.25, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { // four legs leaning in
    const leg = part(0.18, 5.2, 0.18, steel, x * 0.68, 2.9, z * 0.68);
    leg.rotation.set(-z * 0.11, 0, x * 0.11);
  }
  for (const [y, w] of [[1.7, 1.9], [3, 1.6], [4.3, 1.3]]) part(w, 0.14, w, dark, 0, y, 0);
  part(0.14, 1.6, 0.14, steel, 0, 6.2, 0);
  part(0.3, 0.3, 0.3, lamp, 0, 7, 0);
  for (const turn of [0, 2.1, 4.2]) {
    const dish = view.make('satellite_dish', { height: 1.5 });
    dish.position.set(Math.sin(turn) * 0.7, 4.6, Math.cos(turn) * 0.7);
    dish.rotation.y = turn;
    root.add(dish);
  }
  view.models.mast = { root, size: new T.Vector3(2.6, 7.15, 2.6), animations: [] };
  LOOK.mast = { model: 'mast', height: 7.15 };
}
