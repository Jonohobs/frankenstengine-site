// What each gesture does. These are only the defaults: people change them on the page.
import { GESTURES, MODE_POSES } from './gestures.js';

export const ACTIONS = {
  tool: { label: 'Selected tool' },
  move: { label: 'Move' },
  depth: { label: 'Nearer / further' },
  rotate: { label: 'Rotate' },
  scale: { label: 'Scale' },
  pull: { label: 'Pull clay' },
  puff: { label: 'Puff up' },
  push: { label: 'Dent' },
  smooth: { label: 'Smooth' },
  draw: { label: 'Draw clay' },
  puppet: { label: 'Puppet' },
  camera: { label: 'Look' },
  animate: { label: 'Animate', once: true },
  break: { label: 'Break apart', once: true },
  undo: { label: 'Undo', once: true },
  none: { label: 'Nothing' },
};

const FINGERS = {
  plain: {
    'pinch-index': 'tool', 'pinch-middle': 'pull', 'pinch-ring': 'rotate', 'pinch-pinky': 'scale',
    'one-finger': 'move', 'two-fingers': 'none',
  },
  shift: {
    'pinch-index': 'depth', 'pinch-middle': 'smooth', 'pinch-ring': 'draw', 'pinch-pinky': 'undo',
    'one-finger': 'none', 'two-fingers': 'none',
  },
  modes: { 'one-finger': 'move', 'two-fingers': 'pull', 'three-fingers': 'puppet', 'open-hand': 'camera' },
};
export const PRESETS = {
  // Forgiving on purpose: a pinch read as the finger next door still works, and nothing else fires by accident.
  modes: {
    ...FINGERS, style: 'modes', both: 'fine',
    plain: { 'pinch-index': 'tool', 'pinch-middle': 'tool', 'pinch-ring': 'none', 'pinch-pinky': 'none', 'one-finger': 'none', 'two-fingers': 'none' },
  },
  fingers: { ...FINGERS, style: 'fingers', both: 'camera' },
};
export const DEFAULTS = { helper: 'left', ease: 1, ...PRESETS.fingers };

// Saved settings can be old or wrong, so keep only what still makes sense.
export function clean(saved) {
  const out = structuredClone(DEFAULTS);
  if (!saved || typeof saved !== 'object') return out;
  if (saved.helper === 'right') out.helper = 'right';
  if (Object.hasOwn(PRESETS, saved.style)) out.style = saved.style;
  if (saved.both === 'camera' || saved.both === 'fine') out.both = saved.both;
  if (saved.ease >= 0.5 && saved.ease <= 1.8) out.ease = Number(saved.ease);
  for (const [layer, poses] of [['plain', GESTURES], ['shift', GESTURES], ['modes', MODE_POSES]]) {
    for (const { id } of poses) {
      const action = saved[layer]?.[id];
      if (typeof action === 'string' && Object.hasOwn(ACTIONS, action) && !(layer === 'modes' && !isMode(action))) out[layer][id] = action;
    }
  }
  return out;
}
export const isMode = (action) => action === 'none' || (action !== 'tool' && !ACTIONS[action].once);

const KEY = 'frankenstengine.slab.hands.2';
export function load() { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(null); } }
export function save(b) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private browsing */ } }
