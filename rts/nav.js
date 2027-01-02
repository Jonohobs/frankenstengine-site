// Pathfinding and crowd movement, from Recast/Detour (the library behind most big engines' navmeshes).
import { init, Crowd, NavMeshQuery, generateTileCache } from './vendor/recast.js';
import { HALF, SKIRMISH } from './data.js';

const MARGIN = 0.9; // how far paths keep from anything solid
const REACH = { halfExtents: { x: 6, y: 0.5, z: 6 } };

function geometry(level) {
  const positions = [];
  const indices = [];
  const quad = (a, b, c, d) => {
    const i = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const box = (x, z, w, d) => {
    // Kept lower than an agent is tall, so the floor inside a box is never walkable.
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, h = 1;
    quad([x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0]);
    quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);
    quad([x1, 0, z0], [x1, h, z0], [x1, h, z1], [x1, 0, z1]);
    quad([x0, 0, z0], [x0, h, z0], [x1, h, z0], [x1, 0, z0]);
    quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);
  };
  const H = HALF;
  quad([-H, 0, -H], [-H, 0, H], [H, 0, H], [H, 0, -H]);
  for (const o of level.obstacles) box(o.x, o.z, o.w, o.d);
  return [positions, indices];
}

export async function createNav(level = SKIRMISH) {
  await init();
  const cs = 0.3;
  const [positions, indices] = geometry(level);
  const { success, navMesh, tileCache, error } = generateTileCache(positions, indices, {
    cs, ch: 0.2, tileSize: 48, walkableRadius: MARGIN / cs, walkableHeight: 10, walkableClimb: 1,
    expectedLayersPerTile: 2, maxObstacles: 128,
  });
  if (!success) throw new Error(`navmesh: ${error}`);
  const query = new NavMeshQuery(navMesh);
  const crowd = new Crowd(navMesh, { maxAgents: 128, maxAgentRadius: 1.6 });

  const settle = () => { for (let i = 0; i < 40 && !tileCache.update(navMesh).upToDate; i++); };

  return {
    /** The nearest spot a unit can stand on. */
    closest(x, z) {
      const r = query.findClosestPoint({ x, y: 0, z }, REACH);
      return r.success && r.polyRef ? { x: r.point.x, z: r.point.z } : null;
    },
    add(x, z, { radius, height, speed }) {
      return crowd.addAgent({ x, y: 0, z }, {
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
