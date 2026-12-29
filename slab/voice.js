// Spoken or typed words to commands. The same parser serves both, so typing always works.
const TOOLS = {
  move: ['move', 'drag', 'grab'], rotate: ['rotate', 'rotates', 'turn', 'twist'], scale: ['scale', 'resize'],
  pull: ['pull', 'stretch'], push: ['push', 'dent'], puff: ['puff', 'inflate'], smooth: ['smooth', 'smooths', 'smoother'],
  draw: ['draw', 'draws', 'sketch'], depth: ['depth'], puppet: ['puppet', 'puppeteer', 'pose'], camera: ['camera', 'view', 'look'],
};
const DO = {
  undo: ['undo'], break: ['break', 'explode', 'smash'], animate: ['animate', 'dance'], stop: ['stop', 'freeze'],
  bigger: ['bigger', 'larger', 'grow'], smaller: ['smaller', 'shrink'], copy: ['copy', 'duplicate', 'clone'],
  delete: ['delete', 'remove'], reset: ['reset', 'recentre', 'recenter'],
};
// "ring finger does draw", "make two fingers rotate", "shift and middle finger is dent"
const POSES = [
  ['two-fingers', /\b(two|2) fingers?\b/], ['three-fingers', /\b(three|3) fingers?\b/], ['one-finger', /\b(one|1) finger\b/], ['open-hand', /\bopen (hand|palm)\b/],
  ['pinch-middle', /\bmiddle\b/], ['pinch-ring', /\bring\b/], ['pinch-pinky', /\b(pinky|pinkie|little)\b/], ['pinch-index', /\bindex\b/],
];
// Things to say to the page itself, tried in order.
const PAGE = [
  ['modes', /\b((one|other) hand picks|modes? style)\b/], ['fingers', /\b((job|tool) per finger|finger style|fingers style)\b/],
  ['swap', /\bswap (my )?hands\b/], ['fine', /\bfine control\b/], ['resethands', /\breset (my )?(hands|gestures|fingers)\b/],
  ['brushup', /\b(bigger|larger) brush\b|\bbrush (bigger|larger)\b/], ['brushdown', /\bsmaller brush\b|\bbrush smaller\b/],
  ['hide', /\b(hide|close) (the )?(panel|menu|sidebar)\b/], ['panel', /\b(show|open) (the )?(panel|menu|sidebar)\b/],
  ['models', /\b(show|open) (me )?(the )?models\b/], ['parts', /\b(show|open) (me )?(the )?tools\b/], ['hands', /\b(show|open) (me )?(the )?(hands|gestures|settings)\b/],
  ['easier', /\b(easier pinch(ing)?|pinch(ing)? easier)\b/], ['stricter', /\b(stricter pinch(ing)?|pinch(ing)? (stricter|harder))\b/],
  ['save', /\b(save|export)\b/], ['clear', /\bclear\b/], ['handsoff', /\b(stop|turn off) (the )?(camera|hands)\b/], ['quiet', /\bstop listening\b/], ['help', /\b(help|what can i say)\b/],
];
const ADD = { clay: ['clay', 'ball'], monster: ['monster'], robot: ['robot'], fox: ['fox'] };
export const COLOURS = {
  red: '#d6402f', orange: '#f97316', yellow: '#f2c230', green: '#3fae5a', blue: '#3b78d8',
  purple: '#8b5cf6', pink: '#e879a6', white: '#e8e4da', black: '#26262c', grey: '#8b8f98', gray: '#8b8f98', brown: '#7a4a2b',
};

export function parse(text) {
  const plain = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = plain.split(' ');
  const find = (table) => Object.keys(table).find((k) => table[k].some((w) => words.includes(w)));
  if (/\bzoom\b|\b(go|come|move) (closer|back)\b/.test(plain)) return { type: 'do', what: /\b(out|back|away)\b/.test(plain) ? 'zoomout' : 'zoomin' };
  const pose = POSES.find(([, r]) => r.test(plain))?.[0];
  if (pose) {
    const action = find(TOOLS) || find({ undo: DO.undo, break: DO.break, animate: DO.animate });
    if (action) return { type: 'bind', pose, what: action, shift: words.includes('shift'), hand: words.find((w) => w === 'left' || w === 'right') || null };
  }
  const page = PAGE.find(([, r]) => r.test(plain))?.[0];
  if (page) return { type: 'page', what: page };
  const colour = words.find((w) => Object.hasOwn(COLOURS, w));
  const add = find(ADD);
  if (add && words.some((w) => ['add', 'new', 'make', 'load', 'bring', 'another'].includes(w))) return { type: 'add', what: add };
  const act = find(DO);
  if (act) return { type: 'do', what: act };
  if (colour) return { type: 'colour', what: colour };
  const tool = find(TOOLS);
  if (tool) return { type: 'tool', what: tool };
  return add ? { type: 'add', what: add } : null;
}

export const canListen = () => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

export function listen({ onText, onState }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Recognition();
  rec.continuous = true; rec.interimResults = false; rec.lang = navigator.language || 'en-GB';
  let wanted = true; let started = 0; let quick = 0;
  rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim()); };
  rec.onerror = (e) => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) { wanted = false; onState('blocked'); }
  };
  // Browsers end a session after a silence. Start again, but give up if it keeps dying at once.
  rec.onend = () => {
    quick = Date.now() - started < 1000 ? quick + 1 : 0;
    if (wanted && quick < 5) setTimeout(() => wanted && go(), 300);
    else if (wanted) { wanted = false; onState('blocked'); }
  };
  const go = () => { started = Date.now(); try { rec.start(); } catch { /* already running */ } };
  go(); onState('on');
  return () => { wanted = false; rec.stop(); onState('off'); };
}
