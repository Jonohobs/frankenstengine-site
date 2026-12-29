// Sculpting on plain arrays of vertex positions. No three.js, so it can be tested on its own.

// Models repeat a vertex wherever its colour or crease changes. Weld maps the repeats
// to one point, so a seam moves as one and never tears open.
export function weld(pos, index = null) {
  let min = Infinity; let max = -Infinity;
  for (const v of pos) { if (v < min) min = v; if (v > max) max = v; }
  const grid = 1e5 / ((max - min) || 1);
  const n = pos.length / 3;
  const id = new Uint32Array(n);
  const seen = new Map();
  const first = [];
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos[i * 3] * grid)},${Math.round(pos[i * 3 + 1] * grid)},${Math.round(pos[i * 3 + 2] * grid)}`;
    let w = seen.get(key);
    if (w === undefined) { w = first.length; seen.set(key, w); first.push(i); }
    id[i] = w;
  }
  const count = index ? index.length : n;
  const tris = new Uint32Array(count);
  for (let i = 0; i < count; i++) tris[i] = index ? index[i] : i;
  const near = first.map(() => new Set());
  for (let t = 0; t < count; t += 3) {
    const [a, b, c] = [id[tris[t]], id[tris[t + 1]], id[tris[t + 2]]];
    if (a !== b) { near[a].add(b); near[b].add(a); }
    if (b !== c) { near[b].add(c); near[c].add(b); }
    if (a !== c) { near[a].add(c); near[c].add(a); }
  }
  return { id, first, tris, near: near.map((s) => [...s]) };
}

// Soft brush: full strength in the middle, none at the edge.
export function brush(pos, centre, radius) {
  const hits = []; const r2 = radius * radius;
  for (let i = 0; i < pos.length; i += 3) {
    const d2 = (pos[i] - centre[0]) ** 2 + (pos[i + 1] - centre[1]) ** 2 + (pos[i + 2] - centre[2]) ** 2;
    if (d2 < r2) hits.push({ i: i / 3, w: (1 - d2 / r2) ** 2, x: pos[i], y: pos[i + 1], z: pos[i + 2] });
  }
  return hits;
}

// Pull: everything under the brush follows the hand from where it was first held.
export function pull(pos, hits, dx, dy, dz) {
  for (const h of hits) {
    pos[h.i * 3] = h.x + dx * h.w; pos[h.i * 3 + 1] = h.y + dy * h.w; pos[h.i * 3 + 2] = h.z + dz * h.w;
  }
}

// Puff (amount > 0) or dent (amount < 0), along the surface's own direction at the brush.
export function puff(pos, hits, normals, amount) {
  let x = 0; let y = 0; let z = 0;
  for (const h of hits) { x += normals[h.i * 3] * h.w; y += normals[h.i * 3 + 1] * h.w; z += normals[h.i * 3 + 2] * h.w; }
  const len = Math.hypot(x, y, z) || 1;
  for (const h of hits) {
    pos[h.i * 3] += (x / len) * amount * h.w; pos[h.i * 3 + 1] += (y / len) * amount * h.w; pos[h.i * 3 + 2] += (z / len) * amount * h.w;
  }
}

export function smooth(pos, hits, w, strength = 0.5) {
  const next = new Map();
  for (const h of hits) {
    const id = w.id[h.i];
    if (next.has(id) || !w.near[id].length) continue;
    let x = 0; let y = 0; let z = 0;
    for (const n of w.near[id]) { const v = w.first[n] * 3; x += pos[v]; y += pos[v + 1]; z += pos[v + 2]; }
    const k = w.near[id].length; const s = strength * h.w; const v = w.first[id] * 3;
    next.set(id, [pos[v] + (x / k - pos[v]) * s, pos[v + 1] + (y / k - pos[v + 1]) * s, pos[v + 2] + (z / k - pos[v + 2]) * s]);
  }
  for (const h of hits) {
    const p = next.get(w.id[h.i]);
    if (p) { [pos[h.i * 3], pos[h.i * 3 + 1], pos[h.i * 3 + 2]] = p; }
  }
}

// Lighting directions, shared across seams so clay looks like one skin.
export function normals(pos, w, out) {
  const sum = new Float32Array(w.first.length * 3);
  const { tris, id } = w;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3; const b = tris[t + 1] * 3; const c = tris[t + 2] * 3;
    const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
    for (const v of [tris[t], tris[t + 1], tris[t + 2]]) { const s = id[v] * 3; sum[s] += nx; sum[s + 1] += ny; sum[s + 2] += nz; }
  }
  for (let i = 0; i < id.length; i++) {
    const s = id[i] * 3; const len = Math.hypot(sum[s], sum[s + 1], sum[s + 2]) || 1;
    out[i * 3] = sum[s] / len; out[i * 3 + 1] = sum[s + 1] / len; out[i * 3 + 2] = sum[s + 2] / len;
  }
}

// Which pieces is a mesh really made of? Returns lists of triangle starts, biggest first.
export function pieces(w) {
  const root = Uint32Array.from(w.first.keys());
  const find = (a) => { while (root[a] !== a) { root[a] = root[root[a]]; a = root[a]; } return a; };
  for (let t = 0; t < w.tris.length; t += 3) {
    const a = find(w.id[w.tris[t]]);
    root[find(w.id[w.tris[t + 1]])] = a; root[find(w.id[w.tris[t + 2]])] = a;
  }
  const groups = new Map();
  for (let t = 0; t < w.tris.length; t += 3) {
    const r = find(w.id[w.tris[t]]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(t);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

// One solid lump has no pieces to find, so crack it into shards around `count` points spread over it.
export function shards(pos, w, count = 6) {
  const mid = [];
  for (let t = 0; t < w.tris.length; t += 3) {
    const [a, b, c] = [w.tris[t] * 3, w.tris[t + 1] * 3, w.tris[t + 2] * 3];
    mid.push([0, 1, 2].map((k) => (pos[a + k] + pos[b + k] + pos[c + k]) / 3));
  }
  const d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const seeds = [mid[0]]; const far = mid.map((p) => d2(p, mid[0]));
  while (seeds.length < Math.min(count, mid.length)) {
    let best = 0;
    for (let i = 1; i < far.length; i++) if (far[i] > far[best]) best = i;
    seeds.push(mid[best]);
    mid.forEach((p, i) => { far[i] = Math.min(far[i], d2(p, mid[best])); });
  }
  const groups = seeds.map(() => []);
  mid.forEach((p, i) => {
    let best = 0;
    for (let s = 1; s < seeds.length; s++) if (d2(p, seeds[s]) < d2(p, seeds[best])) best = s;
    groups[best].push(i * 3);
  });
  return groups.filter((g) => g.length);
}
