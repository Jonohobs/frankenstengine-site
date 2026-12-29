// Spoken or typed words to commands. The same parser serves both, so typing always works.
const TOOLS = {
  move: ['move', 'drag', 'grab'], rotate: ['rotate', 'turn', 'twist'], scale: ['scale', 'resize'],
  pull: ['pull', 'stretch'], push: ['push', 'dent'], puff: ['puff', 'inflate'], smooth: ['smooth', 'smoother'],
  draw: ['draw', 'sketch'], depth: ['depth'], puppet: ['puppet', 'puppeteer', 'pose'], camera: ['camera', 'view', 'look'],
};
const DO = {
  undo: ['undo'], break: ['break', 'explode', 'smash'], animate: ['animate', 'dance'], stop: ['stop', 'freeze'],
  bigger: ['bigger', 'larger', 'grow'], smaller: ['smaller', 'shrink'], copy: ['copy', 'duplicate', 'clone'],
  delete: ['delete', 'remove'], reset: ['reset', 'recentre', 'recenter'],
};
const STYLE = { modes: ['modes', 'mode'], fingers: ['fingers'] };
const ADD = { clay: ['clay', 'ball'], monster: ['monster'], robot: ['robot'], fox: ['fox'] };
export const COLOURS = {
  red: '#d6402f', orange: '#f97316', yellow: '#f2c230', green: '#3fae5a', blue: '#3b78d8',
  purple: '#8b5cf6', pink: '#e879a6', white: '#e8e4da', black: '#26262c', grey: '#8b8f98', gray: '#8b8f98', brown: '#7a4a2b',
};

export function parse(text) {
  const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const find = (table) => Object.keys(table).find((k) => table[k].some((w) => words.includes(w)));
  const colour = words.find((w) => Object.hasOwn(COLOURS, w));
  const add = find(ADD);
  if (add && words.some((w) => ['add', 'new', 'make', 'load', 'bring', 'another'].includes(w))) return { type: 'add', what: add };
  const style = find(STYLE);
  if (style) return { type: 'style', what: style };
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
