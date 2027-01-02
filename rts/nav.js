// Pathfinding and crowd movement, from Recast/Detour (the library behind most big engines' navmeshes).
import { init, Crowd, NavMeshQuery, generateTileCache } from './vendor/recast.js';
import { HALF, SKIRMISH, HIGH, rampOf, heightAt } from './data.js';

const MARGIN = 0.9; // how far paths keep from anything solid
const REACH = { halfExtents: { x: 6, y: 1.5, z: 6 } };

function geometry(level) {
  const positions = [];
  const indices = [];
  const quad = (a, b, c, d) => {
    const i = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  // Rocks are kept lower than an agent is tall, so the floor inside one is never walkable.
  const box = (x, z, w, d, h = 1) => {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    quad([x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0]);
    quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);
    quad([x1, 0, z0], [x1, h, z0], [x1, h, z1], [x1, 0, z1]);
    quad([x0, 0, z0], [x0, h, z0], [x1, h, z0], [x1, 0, z0]);
    quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);
  };
  const H = HALF;
  quad([-H, 0, -H], [-H, 0, H], [H, 0, H], [H, 0, -H]);
  for (const o of level.obstacles) box(o.x, o.z, o.w, o.d);
  for (const p of level.plateaus ?? []) {
    const r = rampOf(p), h = HIGH.height;
    const [px0, px1, pz0, pz1] = [p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2];
    quad([px0, h, pz0], [px0, h, pz1], [px1, h, pz1], [px1, h, pz0]);
    const wall = (ax, az, bx, bz) => quad([ax, 0, az], [ax, h, az], [bx, h, bz], [bx, 0, bz]);
    // Walls all round, with a doorway where the ramp comes in.
    for (const z of [pz0, pz1]) {
      if (r.axis === 'z' && (r.z - p.z) * (z - p.z) > 0) { wall(px0, z, r.x - r.w / 2, z); wall(r.x + r.w / 2, z, px1, z); }
      else wall(px0, z, px1, z);
    }
    for (const x of [px0, px1]) {
      if (r.axis === 'x' && (r.x - p.x) * (x - p.x) > 0) { wall(x, pz0, x, r.z - r.d / 2); wall(x, r.z + r.d / 2, x, pz1); }
      else wall(x, pz0, x, pz1);
    }
    const x0 = r.x - r.w / 2, x1 = r.x + r.w / 2, z0 = r.z - r.d / 2, z1 = r.z + r.d / 2;
    const y = (x, z) => heightAt([p], x, z);
    const at = (x, z) => [x, y(x, z), z];
    quad(at(x0, z0), at(x0, z1), at(x1, z1), at(x1, z0));
    // Side walls, so that the only way onto a ramp is from its foot.
    if (r.axis === 'x') for (const z of [z0, z1]) quad([x0, 0, z], at(x0, z), at(x1, z), [x1, 0, z]);
    else for (const x of [x0, x1]) quad([x, 0, z0], at(x, z0), at(x, z1), [x, 0, z1]);
  }
  return [positions, indices];
}

export async function createNav(level = SKIRMISH) {
  await init();
  const cs = 0.3;
  const [positions, indices] = geometry(level);
  const { success, navMesh, tileCache, error } = generateTileCache(positions, indices, {
    cs, ch: 0.2, tileSize: 48, walkableRadius: MARGIN / cs, walkableHeight: 10, walkableClimb: 2,
    expectedLayersPerTile: 2, maxObstacles: 128,
  });
  if (!success) throw new Error(`navmesh: ${error}`);
  const query = new NavMeshQuery(navMesh);
  const ground = (x, z) => heightAt(level.plateaus ?? [], x, z);
  const crowd = new Crowd(navMesh, { maxAgents: 128, maxAgentRadius: 1.6 });

  const settle = () => { for (let i = 0; i < 40 && !tileCache.update(navMesh).upToDate; i++); };

  return {
    /** The nearest spot a unit can stand on. */
    closest(x, z) {
      const r = query.findClosestPoint({ x, y: ground(x, z), z }, REACH);
      return r.success && r.polyRef ? { x: r.point.x, z: r.point.z } : null;
    },
    add(x, z, { radius, height, speed }) {
      return crowd.addAgent({ x, y: ground(x, z), z }, {
        radius, height, maxSpeed: speed, maxAcceleration: 30,
        collisionQueryRange: radius * 10, pathOptimizationRange: 20, separationWeight: 1.5,
      });
    },
    /** Something solid appears: a building or a scrap heap, as a square. Returns a handle for clear(). */
    block(x, z, half) {
      const h = half + MARGIN;
      const { obstacle } = tileCache.addBoxObstacle({ x, y: 0, z }, { x: h, y: 1, z: h }, 0);
      settle();
      return obstacle;
    },
    clear(obstacle) { tileCache.removeObstacle(obstacle); settle(); },
    remove: (agent) => crowd.removeAgent(agent),
    update: (dt) => crowd.update(dt),
    destroy() { crowd.destroy(); query.destroy(); tileCache.destroy(); navMesh.destroy(); },
  };
}
