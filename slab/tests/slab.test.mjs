// node --test slab/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, HandReader, Reach, Steady } from '../gestures.js';
import { clean, DEFAULTS } from '../bindings.js';
import { parse } from '../voice.js';
import * as Clay from '../clay.js';

// A flat right hand: wrist at the bottom, fingers up the page. Fold or pinch from there.
function hand({ up = [], pinch = null, x = 0.5, y = 0.8 } = {}) {
  const j = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  [['index', 5, -0.03], ['middle', 9, 0], ['ring', 13, 0.03], ['pinky', 17, 0.06]].forEach(([name, base, dx]) => {
    const tall = up.includes(name) ? [0.1, 0.15, 0.18, 0.21] : [0.1, 0.13, 0.11, 0.09];
    tall.forEach((h, k) => { j[base + k] = { x: dx, y: -h, z: 0 }; });
  });
  j[4] = { x: -0.1, y: -0.08, z: 0 };
  if (pinch) {
    const tip = { index: 8, middle: 12, ring: 16, pinky: 20 }[pinch];
    j[tip] = { x: -0.04, y: -0.14, z: -0.03 }; j[4] = { x: -0.05, y: -0.13, z: -0.03 };
  }
  return j.map((p) => ({ x: p.x + x, y: p.y + y, z: p.z }));
}
const seen = (side, opts) => ({ side, image: hand(opts), world: hand(opts) });
const run = (reader, frame, opts, n = 5) => { let r; for (let i = 0; i < n; i++) r = reader.read(frame, 1 / 30, opts); return r; };
const POINT = { up: ['index'] };

test('reads every pinch and pose', () => {
  for (const f of ['index', 'middle', 'ring', 'pinky']) assert.equal(classify(hand({ pinch: f })), `pinch-${f}`);
  assert.equal(classify(hand(POINT)), 'one-finger');
  assert.equal(classify(hand({ up: ['index', 'middle'] })), 'two-fingers');
  assert.equal(classify(hand({ up: ['index', 'middle', 'ring'] })), 'three-fingers');
  assert.equal(classify(hand({ up: ['index', 'middle', 'ring', 'pinky'] })), 'open-hand');
  assert.equal(classify(hand()), null);
});

test('a fist with the thumb across the fingers is not a pinch', () => {
  const fist = hand(); fist[4] = { ...fist[12] };
  assert.equal(classify(fist), null);
});

test('one odd frame changes nothing', () => {
  const s = new Steady();
  for (let i = 0; i < 4; i++) s.push('pinch-index');
  assert.equal(s.push(null), 'pinch-index');
  assert.equal(s.push('pinch-index'), 'pinch-index');
});

test('modes: the helper picks and the other hand works', () => {
  const r = run(new HandReader(), [seen('left', { up: ['index', 'middle'] }), seen('right', { pinch: 'index' })], { style: 'modes' });
  assert.deepEqual([r.mode, r.gesture, r.main, r.shift], ['two-fingers', 'pinch-index', 'right', false]);
  const alone = run(new HandReader(), [seen('left', POINT)], { style: 'modes' });
  assert.deepEqual([alone.mode, alone.gesture], ['one-finger', null]);
});

test('modes: hands swap for left-handers', () => {
  const r = run(new HandReader(), [seen('right', POINT), seen('left', { pinch: 'index' })], { style: 'modes', helper: 'right' });
  assert.deepEqual([r.mode, r.gesture, r.main], ['one-finger', 'pinch-index', 'left']);
});

test('fingers: a raised helper finger is shift, but only beside the other hand', () => {
  const o = { style: 'fingers', both: 'camera' };
  assert.equal(run(new HandReader(), [seen('left', POINT), seen('right', { pinch: 'ring' })], o).shift, true);
  const alone = run(new HandReader(), [seen('left', POINT)], o);
  assert.deepEqual([alone.shift, alone.gesture], [false, 'one-finger']);
});

test('both hands pinching is the camera or fine control, as set', () => {
  const two = (a, b) => [seen('left', { pinch: a, x: 0.3 }), seen('right', { pinch: b, x: 0.7 })];
  const cam = run(new HandReader(), two('index', 'index'), { both: 'camera' });
  assert.equal(cam.gesture, 'both-pinch'); assert.ok(cam.spread > 0.5);
  const fine = run(new HandReader(), two('index', 'index'), { both: 'fine' });
  assert.deepEqual([fine.fine, fine.gesture, fine.main], [true, 'pinch-index', 'right']);
  assert.equal(run(new HandReader(), two('middle', 'index'), { both: 'fine' }).fine, false);
});

test('the picture is mirrored: a hand on the left of the camera image lands on the right', () => {
  assert.ok(run(new HandReader(), [seen('right', { pinch: 'index', x: 0.2 })], {}).x > 0);
});

test('fine control never jumps', () => {
  const r = new Reach().start(0, 0);
  r.push(0.4, 0, 1); assert.ok(Math.abs(r.x - 0.4) < 1e-9);
  r.push(0.4, 0, 0.25); assert.ok(Math.abs(r.x - 0.4) < 1e-9);
  r.push(0.8, 0, 0.25); assert.ok(Math.abs(r.x - 0.5) < 1e-9);
  r.push(0.9, 0, 1); assert.ok(Math.abs(r.x - 0.6) < 1e-9);
});

test('damaged saved settings fall back to the defaults', () => {
  assert.deepEqual(clean('rubbish'), DEFAULTS);
  const c = clean({ style: 'constructor', plain: { 'pinch-index': 'toString', 'pinch-ring': 'draw' }, modes: { 'one-finger': 'undo' }, sensitivity: 99 });
  assert.equal(c.style, 'modes'); assert.equal(c.plain['pinch-index'], 'tool'); assert.equal(c.plain['pinch-ring'], 'draw');
  assert.equal(c.modes['one-finger'], 'move'); assert.equal(c.sensitivity, 1);
});

test('plain speech becomes commands', () => {
  const is = (text, type, what) => assert.deepEqual(parse(text), { type, what });
  is('Rotate.', 'tool', 'rotate'); is('make this bit bigger', 'do', 'bigger'); is('make it blue', 'colour', 'blue');
  is('add a robot', 'add', 'robot'); is('break it apart', 'do', 'break'); is('pull', 'tool', 'pull'); is('smooth', 'tool', 'smooth');
  assert.equal(parse('what a lovely day'), null);
});

// Two separate tetrahedra, with every corner repeated per face, as real model files have.
const tetra = (dx) => { const p = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => [v[0] + dx, v[1], v[2]]); return [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]].flatMap((f) => f.flatMap((i) => p[i])); };
const twins = () => new Float32Array([...tetra(0), ...tetra(5)]);

test('finds separate pieces, and cracks a single one without losing any of it', () => {
  const pos = twins(); const w = Clay.weld(pos);
  assert.deepEqual(Clay.pieces(w).map((g) => g.length), [4, 4]);
  const bits = Clay.shards(pos, w, 3);
  assert.equal(bits.length, 3); assert.equal(new Set(bits.flat()).size, 8);
});

test('pulling and smoothing never tear a seam', () => {
  const pos = twins(); const w = Clay.weld(pos);
  Clay.pull(pos, Clay.brush(pos, [0, 1, 0], 1.2), 0.3, 0.4, 0);
  for (let i = 0; i < 5; i++) Clay.smooth(pos, Clay.brush(pos, [0, 0.5, 0], 3), w);
  for (let i = 0; i < w.id.length; i++) for (let k = 0; k < 3; k++) assert.equal(pos[i * 3 + k], pos[w.first[w.id[i]] * 3 + k]);
});
