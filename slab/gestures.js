// Hands in, gestures out. No DOM, no camera and no three.js in here, so another
// hand source (a headset's WebXR hands, say) can feed the same tracker: give it
// 21 joints per hand in MediaPipe order and it will not know the difference.

export const GESTURES = [
  { id: 'pinch-index', label: 'Thumb + index pinch' },
  { id: 'pinch-middle', label: 'Thumb + middle pinch' },
  { id: 'pinch-ring', label: 'Thumb + ring pinch' },
  { id: 'pinch-pinky', label: 'Thumb + little finger pinch' },
  { id: 'one-finger', label: 'One finger up' },
  { id: 'two-fingers', label: 'Two fingers up' },
];
// Extra poses that only the helper hand uses, to pick a mode.
export const MODE_POSES = [
  { id: 'one-finger', label: 'One finger' },
  { id: 'two-fingers', label: 'Two fingers' },
  { id: 'three-fingers', label: 'Three fingers' },
  { id: 'open-hand', label: 'Open hand' },
];

const FINGERS = [
  { name: 'index', mcp: 5, pip: 6, tip: 8 },
  { name: 'middle', mcp: 9, pip: 10, tip: 12 },
  { name: 'ring', mcp: 13, pip: 14, tip: 16 },
  { name: 'pinky', mcp: 17, pip: 18, tip: 20 },
];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

// Work in units of palm length, so near hands, far hands, big and small ones all agree.
export function readHand(joints) {
  const wrist = joints[0];
  const palm = dist(wrist, joints[9]) || 1e-6;
  const fingers = {};
  for (const f of FINGERS) {
    const tip = dist(joints[f.tip], wrist);
    fingers[f.name] = {
      up: tip > dist(joints[f.pip], wrist) * 1.18,
      // A finger folded into the palm often has the thumb lying on it. That is a fist, not a pinch.
      folded: tip < dist(joints[f.mcp], wrist) * 1.12,
      gap: dist(joints[4], joints[f.tip]) / palm,
    };
  }
  return fingers;
}

// `held` is the pinch already in progress: it takes a wider gap to let go than to start.
export function classify(joints, held = null, sensitivity = 1) {
  const f = readHand(joints);
  const enter = 0.3 * sensitivity;
  const leave = 0.5 * sensitivity;
  const heldFinger = held?.startsWith('pinch-') ? held.slice(6) : null;
  if (heldFinger && f[heldFinger].gap < leave) return held;

  let best = null;
  for (const name of Object.keys(f)) {
    if (!f[name].folded && f[name].gap < enter && (!best || f[name].gap < f[best].gap)) best = name;
  }
  if (best) return `pinch-${best}`;
  if (!f.index.up) return null;
  if (!f.middle.up) return f.ring.up || f.pinky.up ? null : 'one-finger';
  if (!f.ring.up) return f.pinky.up ? null : 'two-fingers';
  return f.pinky.up ? 'open-hand' : 'three-fingers';
}

// A gesture counts once it has been seen for a few frames, and survives a few missed ones.
export class Steady {
  constructor({ on = 3, off = 3 } = {}) { this.on = on; this.off = off; this.reset(); }
  reset() { this.current = null; this.candidate = null; this.count = 0; }
  push(raw) {
    if (raw === this.current) { this.candidate = null; this.count = 0; return this.current; }
    if (raw !== this.candidate) { this.candidate = raw; this.count = 0; }
    this.count += 1;
    if (this.count >= (raw === null ? this.off : this.on)) {
      this.current = raw; this.candidate = null; this.count = 0;
    }
    return this.current;
  }
}

// One Euro filter (Casiez, Roussel and Vogel, 2012): steady when still, quick when moving.
export class Smooth {
  constructor(minCutoff = 1.4, beta = 4) { this.minCutoff = minCutoff; this.beta = beta; this.x = null; this.dx = 0; }
  push(x, dt) {
    if (this.x === null) { this.x = x; return x; }
    const mix = (cutoff) => { const t = 1 / (2 * Math.PI * cutoff); return 1 / (1 + t / dt); };
    this.dx += mix(1) * ((x - this.x) / dt - this.dx);
    this.x += mix(this.minCutoff + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}

const ANCHOR = { 'pinch-index': [4, 8], 'pinch-middle': [4, 12], 'pinch-ring': [4, 16], 'pinch-pinky': [4, 20] };
const REACH = 0.72; // the middle 72% of the picture covers the whole stage, so nobody has to stretch

class Hand {
  constructor() { this.steady = new Steady(); this.reset(); }
  reset() {
    this.steady.reset(); this.fx = new Smooth(); this.fy = new Smooth(); this.fs = new Smooth(1, 1);
    this.missed = 0; this.state = null;
  }
  see({ image, world }, dt, sensitivity) {
    this.missed = 0;
    const gesture = this.steady.push(classify(world || image, this.steady.current, sensitivity));
    const at = ANCHOR[gesture] || [8];
    const x = at.reduce((s, i) => s + image[i].x, 0) / at.length;
    const y = at.reduce((s, i) => s + image[i].y, 0) / at.length;
    const size = Math.hypot(image[0].x - image[9].x, image[0].y - image[9].y);
    if (this.state && gesture !== this.state.gesture) { this.fx = new Smooth(); this.fy = new Smooth(); }
    this.state = {
      gesture,
      // Mirrored, because people expect a webcam to behave like a mirror.
      x: this.fx.push(((0.5 - x) * 2) / REACH, dt),
      y: this.fy.push(((0.5 - y) * 2) / REACH, dt),
      size: this.fs.push(size, dt),
    };
  }
  miss() { this.missed += 1; if (this.missed > 6) this.reset(); }
}

// Frames in: [{ side: 'left' | 'right', image: joints, world: joints }].
// Out: which gesture is live, where the acting hand is (-1 to 1), and what the helper hand says.
//   style 'modes':   the helper hand's pose picks a mode, the other hand does the work
//   style 'fingers': each finger has its own job, and the helper's raised finger is shift
//   both 'camera' or 'fine': what pinching with both hands at once means
export class HandReader {
  constructor() { this.hands = { left: new Hand(), right: new Hand() }; }
  reset() { this.hands.left.reset(); this.hands.right.reset(); }
  read(frame, dt, { helper = 'left', style = 'modes', both = 'fine', sensitivity = 1 } = {}) {
    for (const side of ['left', 'right']) {
      const seen = frame.find((h) => h.side === side);
      if (seen) this.hands[side].see(seen, dt, sensitivity); else this.hands[side].miss();
    }
    const states = { left: this.hands.left.state, right: this.hands.right.state };
    const worker = helper === 'left' ? 'right' : 'left';
    const pinch = (h) => h?.gesture?.startsWith('pinch-');
    const [h, w] = [states[helper], states[worker]];
    const out = { shift: false, fine: false, mode: null, hands: states };
    if (pinch(h) && pinch(w)) {
      if (both === 'camera') {
        return { ...out, gesture: 'both-pinch', main: 'both', x: (h.x + w.x) / 2, y: (h.y + w.y) / 2, size: 0, spread: Math.hypot(h.x - w.x, h.y - w.y) };
      }
      out.fine = h.gesture === w.gesture;
    }
    const posing = h?.gesture && !pinch(h);
    if (style === 'modes') out.mode = posing ? h.gesture : null;
    else out.shift = Boolean(w) && h?.gesture === 'one-finger';
    // Either hand can work alone, but a pose from the helper in modes style only ever picks a mode.
    const helperActs = h?.gesture && !w?.gesture && !out.shift && !(style === 'modes' && posing);
    const main = helperActs ? helper : worker;
    const hand = states[main];
    return { ...out, gesture: hand?.gesture || null, main, x: hand?.x ?? 0, y: hand?.y ?? 0, size: hand?.size ?? 0 };
  }
}

// Fine control: the hand keeps its place but moves the work a quarter as far. Switching it on or
// off part-way through never makes the model jump.
export class Reach {
  start(x, y) { this.px = this.x = x; this.py = this.y = y; return this; }
  push(x, y, gain) {
    this.x += (x - this.px) * gain; this.y += (y - this.py) * gain; this.px = x; this.py = y;
    return this;
  }
}
