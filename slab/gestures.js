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
// `image` is the flat picture of the same hand. A camera judges depth badly, so two fingertips that
// plainly touch in the picture can seem far apart in 3D. The picture decides, and 3D only rules out
// a thumb that is far in front of or behind the finger.
export function readHand(joints, image = joints, aspect = 1) {
  const wrist = joints[0];
  const palm = dist(wrist, joints[9]) || 1e-6;
  const flat = (a, b) => Math.hypot((image[a].x - image[b].x) * aspect, image[a].y - image[b].y);
  const flatPalm = Math.max(flat(0, 9), flat(5, 17) * 1.4) || 1e-6;
  const fingers = {};
  for (const f of FINGERS) {
    const tip = dist(joints[f.tip], wrist);
    fingers[f.name] = {
      up: tip > dist(joints[f.pip], wrist) * 1.18,
      // A finger folded into the palm often has the thumb lying on it. That is a fist, not a pinch.
      folded: tip < dist(joints[f.mcp], wrist) * 0.95,
      gap: dist(joints[4], joints[f.tip]) / palm < 0.85 ? flat(4, f.tip) / flatPalm : Infinity,
    };
  }
  return fingers;
}

// `held` is the pinch already in progress: it takes a wider gap to let go than to start.
export function classify(joints, held = null, ease = 1, image = joints, aspect = 1, settling = false) {
  const f = readHand(joints, image, aspect);
  const enter = 0.4 * ease;
  const leave = 0.4 * ease + 0.22;
  const heldFinger = held?.startsWith('pinch-') ? held.slice(6) : null;
  // On the way to the ring finger the thumb can brush the index. For the first moment of a pinch, a
  // finger that ends up clearly closer takes over; after that the pinch is locked until it opens.
  if (heldFinger && f[heldFinger].gap < leave) {
    const closer = settling && Object.keys(f).filter((n) => !f[n].folded && f[n].gap < Math.min(enter, f[heldFinger].gap - 0.1)).sort((a, b) => f[a].gap - f[b].gap)[0];
    return closer ? `pinch-${closer}` : held;
  }

  // The next finger along often comes with the index, so the index wins unless another is clearly closer.
  const score = (name) => f[name].gap - (name === 'index' ? 0.05 : 0);
  let best = null;
  for (const name of Object.keys(f)) {
    if (!f[name].folded && f[name].gap < enter && (!best || score(name) < score(best))) best = name;
  }
  if (best) return `pinch-${best}`;
  if (!f.index.up) return null;
  if (!f.middle.up) return f.ring.up || f.pinky.up ? null : 'one-finger';
  if (!f.ring.up) return f.pinky.up ? null : 'two-fingers';
  return f.pinky.up ? 'open-hand' : 'three-fingers';
}

// The main pinch counts at once, since any wait feels like it was missed. The rest must be seen for a
// few frames. All of them survive a few missed ones.
export class Steady {
  constructor({ on = 3, off = 4 } = {}) { this.on = on; this.off = off; this.reset(); }
  reset() { this.current = null; this.candidate = null; this.count = 0; }
  push(raw) {
    if (raw === this.current) { this.candidate = null; this.count = 0; return this.current; }
    if (raw !== this.candidate) { this.candidate = raw; this.count = 0; }
    this.count += 1;
    if (this.count >= (this.current?.startsWith('pinch-') && raw?.startsWith('pinch-') ? 2 : raw === null || this.current?.startsWith('pinch-') ? this.off : { 'pinch-index': 1, 'pinch-middle': 2, 'pinch-ring': 2 }[raw] || this.on)) {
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
    this.missed = 0; this.state = null; this.age = 0;
  }
  see({ image, world, aspect = 4 / 3 }, dt, ease) {
    this.missed = 0;
    const gesture = this.steady.push(classify(world || image, this.steady.current, ease, image, aspect, this.age < 0.4));
    this.age = this.state?.gesture === gesture ? this.age + dt : 0;
    // The cursor sits in the gap between the thumb and whichever finger is closest to it, before the
    // pinch as well as during it, so closing the fingers does not drag the cursor off its target.
    const open = readHand(world || image, image, aspect);
    const near = Object.keys(open).reduce((a, b) => (open[b].gap < open[a].gap - 0.08 ? b : a), 'index');
    const at = ANCHOR[gesture] || (gesture === 'one-finger' || gesture === 'two-fingers' ? [8] : ANCHOR[`pinch-${near}`]);
    const x = at.reduce((s, i) => s + image[i].x, 0) / at.length;
    const y = at.reduce((s, i) => s + image[i].y, 0) / at.length;
    const size = Math.hypot(image[0].x - image[9].x, image[0].y - image[9].y);
    const pointing = (g) => g === 'one-finger' || g === 'two-fingers';
    if (this.state && pointing(gesture) !== pointing(this.state.gesture)) { this.fx = new Smooth(); this.fy = new Smooth(); }
    this.state = {
      gesture,
      // Mirrored, because people expect a webcam to behave like a mirror.
      x: this.fx.push(((0.5 - x) * 2) / REACH, dt),
      y: this.fy.push(((0.5 - y) * 2) / REACH, dt),
      size: this.fs.push(size, dt),
      anchor: { x, y },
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
  read(frame, dt, { helper = 'left', style = 'modes', both = 'fine', ease = 1 } = {}) {
    for (const side of ['left', 'right']) {
      const seen = frame.find((h) => h.side === side);
      if (seen) this.hands[side].see(seen, dt, ease); else this.hands[side].miss();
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
    // Either hand can work alone, but a pose from the helper only ever picks a mode or acts as shift.
    const helperActs = h?.gesture && !w?.gesture && !out.shift && !posing;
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
