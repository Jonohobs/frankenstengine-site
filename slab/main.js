// Joins it all up: hands, voice, mouse and touch in; actions on the stage out.
import { GESTURES, MODE_POSES, HandReader, Reach } from './gestures.js';
import { ACTIONS, PRESETS, DEFAULTS, isMode, load, save, clean } from './bindings.js';
import { startCamera, drawHands } from './hands.js';
import { createStage } from './stage.js';
import { STARTERS } from './models.js';
import { MODEL_LIBRARIES, TOOL_LIBRARIES } from './libraries.js';
import { parse, listen, canListen, COLOURS } from './voice.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = (text) => { $('say').textContent = text; };
const canvas = $('stage');
const stage = createStage(canvas, say);
let settings = load(); let tool = 'move';

// --- tools: the selected one is what a mouse drag or a thumb-and-index pinch does --------
const TOOLS = ['move', 'rotate', 'scale', 'pull', 'puff', 'push', 'smooth', 'draw', 'puppet', 'camera'];
const HINT = {
  move: 'Grab a model and move it', rotate: 'Grab and turn it', scale: 'Up for bigger, down for smaller', pull: 'Grab the surface and pull',
  puff: 'Hold on the surface to build it up', push: 'Hold on the surface to press it in', smooth: 'Rub the lumps out', draw: 'Draw a line of clay',
  puppet: 'Grab an arm, a leg or an ear and wave it', camera: 'Drag to look around', depth: 'Towards the camera is nearer',
};
const toolButtons = {};
for (const t of TOOLS) { toolButtons[t] = el('button', { textContent: ACTIONS[t].label, onclick: () => setTool(t) }); $('tools').append(toolButtons[t]); }
for (const a of ['break', 'animate', 'undo']) $('tools').append(el('button', { textContent: ACTIONS[a].label, className: 'once', onclick: () => stage.once[a]() }));
function setTool(t, quiet) {
  tool = t;
  for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', k === t);
  if (!quiet) say(HINT[t]);
}
setTool('move', true);

// --- mouse and touch ----------------------------------------------------------------------
const touches = new Map(); let mouse = null;
const place = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2 }; };
const two = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) }; };
canvas.addEventListener('pointerdown', (e) => {
  if (live?.held) return; // a hand is already holding something
  canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, place(e));
  if (touches.size === 2) { stage.cancel(); stage.begin('camera', two()); mouse = null; return; }
  if (touches.size > 2) return;
  mouse = place(e);
  if (e.button === 2 || e.shiftKey || !stage.begin(tool, mouse)) stage.begin('camera', mouse);
});
canvas.addEventListener('pointermove', (e) => {
  const p = place(e);
  if (touches.has(e.pointerId)) { touches.set(e.pointerId, p); if (touches.size === 2) stage.update(two(), 0.016); else mouse = p; }
  stage.hover(p, tool);
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { if (touches.delete(e.pointerId)) { mouse = null; stage.end(); } });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); stage.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
let before = performance.now();
(function hold(now = performance.now()) { if (mouse && touches.size === 1) stage.update(mouse, (now - before) / 1000); before = now; requestAnimationFrame(hold); }());
addEventListener('keydown', (e) => {
  if (e.target.closest('input,select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); stage.once.undo(); } else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (/^[0-9]$/.test(e.key)) setTool(TOOLS[(Number(e.key) + 9) % 10]);
  else if (e.key === 'Delete' || e.key === 'Backspace') stage.once.delete();
});

// --- hands ----------------------------------------------------------------------------------
const reader = new HandReader(); const reach = new Reach();
const cursors = { left: el('i', { className: 'cursor', hidden: true }), right: el('i', { className: 'cursor', hidden: true }) };
$('cursors').append(cursors.left, cursors.right);
let live = null; // { gesture, main, action, held, started }
let rest = false; // after a two-handed move, wait until both hands let go
let pose = { id: null, time: 0 }; let stopCamera = null;

const actionFor = (r) => {
  if (r.gesture === 'both-pinch') return 'camera';
  const action = settings[r.shift ? 'shift' : 'plain'][r.gesture] || 'none';
  return action === 'tool' ? tool : action;
};
function letGo() {
  // A hold this short is a slip on the way to another gesture, so put things back.
  if (live?.held) { if (live.time < 0.25 && live.gesture !== 'both-pinch') stage.cancel(); else stage.end(); }
  live = null;
}
function onFrame(frame, dt) {
  const r = reader.read(frame, dt, settings);
  if (r.mode !== pose.id) pose = { id: r.mode, time: 0 };
  else if (pose.id && pose.time >= 0) {
    pose.time += dt;
    const mode = settings.modes[pose.id];
    if (pose.time > 0.25) { pose.time = -1; if (mode && mode !== 'none' && mode !== tool) { letGo(); setTool(mode); } }
  }
  if (rest) { if (!r.gesture) rest = false; } else if (live && live.gesture === r.gesture && live.main === r.main) {
    live.time += dt;
    if (live.held) { const p = reach.push(r.x, r.y, r.fine ? 0.25 : 1); stage.update({ x: p.x, y: p.y, size: r.size, spread: r.spread }, dt); }
  } else if (live && live.gesture === 'both-pinch') { letGo(); rest = Boolean(r.gesture); } else {
    letGo();
    if (r.gesture) {
      const action = actionFor(r);
      live = { gesture: r.gesture, main: r.main, action, held: false, time: 0 };
      if (ACTIONS[action].once) stage.once[action]();
      else if (action !== 'none' && !mouse) {
        reach.start(r.x, r.y);
        live.held = stage.begin(action, r);
        if (live.held) say(HINT[action]);
      }
    }
  }
  show(r, frame);
}
function show(r, frame) {
  const { clientWidth: w, clientHeight: h } = canvas;
  for (const side of ['left', 'right']) {
    const s = r.hands[side]; const c = cursors[side];
    c.hidden = !s;
    if (!s) continue;
    const at = live?.held && r.main === side ? reach : s;
    c.style.transform = `translate(${((Math.max(-1, Math.min(1, at.x)) + 1) / 2) * w}px,${((1 - Math.max(-1, Math.min(1, at.y))) / 2) * h}px)`;
    const helping = side === settings.helper && (r.shift || r.mode);
    c.className = `cursor${helping ? ' helper' : ''}${live?.held && (r.main === side || r.main === 'both') ? (r.fine ? ' fine' : ' on') : ''}`;
  }
  drawHands($('bones'), frame, settings.helper, r.shift || r.mode);
  const next = r.gesture && !rest ? live?.action || actionFor(r) : null;
  const name = r.gesture === 'both-pinch' ? 'Both hands' : GESTURES.find((g) => g.id === r.gesture)?.label;
  $('seen').textContent = !frame.length ? 'Show me a hand' : name ? `${name}: ${ACTIONS[next || 'none'].label}${r.fine ? ', fine' : ''}` : r.shift ? 'Shift is on' : r.mode ? `Mode: ${ACTIONS[tool].label}` : 'Ready. Pinch to start';
  for (const row of document.querySelectorAll('[data-pose]')) row.classList.toggle('live', row.dataset.pose === (row.dataset.layer === 'modes' ? r.mode : row.dataset.layer === (r.shift ? 'shift' : 'plain') ? r.gesture : null));
  if (r.gesture && !live?.held) stage.hover(r, next); else if (live?.held) stage.hover(reach, live.action);
}
function handsOff(message) {
  stopCamera?.(); stopCamera = null; letGo(); reader.reset(); rest = false;
  $('mirror').hidden = true; cursors.left.hidden = cursors.right.hidden = true;
  $('camera').textContent = 'Use my hands'; if (message) say(message);
}
$('camera').onclick = async () => {
  if (stopCamera) { handsOff('Camera off'); return; }
  const button = $('camera'); button.disabled = true; button.textContent = 'Getting ready…';
  $('mirror').hidden = false; $('seen').textContent = 'Loading hand tracking, about 17 MB the first time';
  try {
    stopCamera = await startCamera($('video'), onFrame, () => handsOff('The camera stopped'));
    button.textContent = 'Stop camera'; say('Hold up a hand, then pinch your thumb and index finger');
  } catch (e) {
    console.error(e);
    handsOff({ NotAllowedError: 'The camera is blocked here. A mouse or a finger works too', NotFoundError: 'No camera found. A mouse or a finger works too', NotReadableError: 'Another app is using the camera' }[e.name] || 'Hand tracking could not start. A mouse or a finger works too');
  }
  button.disabled = false;
};

// --- voice, and the same commands typed ------------------------------------------------------
async function command(text) {
  const c = parse(text);
  if (!c) { say(`I heard “${text}”. Try “rotate”, “bigger” or “break it”`); return; }
  if (c.type === 'tool') setTool(c.what);
  if (c.type === 'do') stage.once[c.what]();
  if (c.type === 'colour') { stage.colour(COLOURS[c.what]); say(`Now ${c.what}`); }
  if (c.type === 'style') { usePreset(c.what); }
  if (c.type === 'add') await addStarter(c.what);
}
let stopVoice = null;
$('voice').hidden = !canListen();
$('voice').onclick = () => {
  if (stopVoice) { stopVoice(); return; }
  stopVoice = listen({
    onText: command,
    onState: (s) => {
      $('voice').textContent = s === 'on' ? 'Stop listening' : 'Use my voice';
      if (s === 'on') say('Say “rotate”, “bigger”, “make it blue” or “break it”');
      else { stopVoice = null; say(s === 'blocked' ? 'Voice is not available here. You can type commands under Hands' : 'Not listening'); }
    },
  });
};

// --- panels ------------------------------------------------------------------------------------
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(tab) { for (const t of tabs) { const on = t === tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on; } }
tabs.forEach((t, i) => {
  t.onclick = () => openTab(t);
  t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; openTab(n); n.focus(); } };
});
openTab(tabs[0]);

function change(patch) { settings = clean({ ...settings, ...patch }); save(settings); handsPanel(); }
function usePreset(style) { change(structuredClone(PRESETS[style])); say(style === 'modes' ? 'One hand picks, the other does' : 'Every finger has its own job'); }
const bind = (layer, { id, label }) => {
  const pick = el('select', { ariaLabel: `${label}${layer === 'shift' ? ' with shift' : ''}`, onchange: () => { settings[layer][id] = pick.value; save(settings); } });
  for (const [a, { label: name }] of Object.entries(ACTIONS)) if (layer !== 'modes' || isMode(a)) pick.append(el('option', { value: a, textContent: name, selected: settings[layer][id] === a }));
  const row = el('label', { className: 'row' }, el('span', { textContent: label }), pick);
  row.dataset.pose = id; row.dataset.layer = layer;
  return row;
};
const typed = el('input', { type: 'text', id: 'typed', placeholder: 'make it bigger', ariaLabel: 'Type a command', autocomplete: 'off' });
function handsPanel() {
  const { helper, style, both } = settings; const worker = helper === 'left' ? 'right' : 'left';
  const choice = (label, on, go) => { const b = el('button', { textContent: label, onclick: go }); b.setAttribute('aria-pressed', on); return b; };
  const top = $('hands').scrollTop;
  $('hands').replaceChildren(
    el('h2', { textContent: 'Try both, keep your favourite' }),
    el('div', { className: 'pair' }, choice('One hand picks', style === 'modes', () => usePreset('modes')), choice('A job per finger', style === 'fingers', () => usePreset('fingers'))),
    el('p', { textContent: style === 'modes' ? `Your ${helper} hand picks the mode. Your ${worker} hand pinches to do it. The mode stays until you pick another.` : `Each pinch does its own thing. Raise your ${helper} index finger for a second set.` }),
    ...(style === 'modes' ? [el('h2', { textContent: `${helper === 'left' ? 'Left' : 'Right'} hand picks` }), ...MODE_POSES.map((p) => bind('modes', p))] : []),
    el('h2', { textContent: style === 'modes' ? `${worker === 'left' ? 'Left' : 'Right'} hand does` : 'Either hand' }), ...GESTURES.map((g) => bind('plain', g)),
    ...(style === 'fingers' ? [el('h2', { textContent: `With your ${helper} finger raised` }), ...GESTURES.map((g) => bind('shift', g))] : []),
    el('h2', { textContent: 'Pinching with both hands' }),
    el('div', { className: 'pair' }, choice('Fine control', both === 'fine', () => change({ both: 'fine' })), choice('Turn and zoom', both === 'camera', () => change({ both: 'camera' }))),
    el('p', { textContent: both === 'fine' ? 'Pinch the same fingers on both hands and everything moves a quarter as far.' : 'Move both hands to look around. Pull them apart to zoom in.' }),
    slider('Pinch: strict to easy', 0.7, 1.4, settings.sensitivity, (v) => { settings.sensitivity = v; save(settings); }),
    slider('Brush size', 0.2, 1.1, brush, (v) => { brush = v; stage.setBrush(v); }),
    el('div', { className: 'wrap' },
      el('button', { textContent: 'Swap hands', onclick: () => change({ helper: worker }) }),
      el('button', { textContent: 'Reset', onclick: () => change(structuredClone(DEFAULTS)) })),
    el('h2', { textContent: 'Say it or type it' }),
    el('p', { textContent: 'Rotate, pull, puppet, bigger, smaller, make it blue, copy, break it, animate, stop, undo, add a robot.' }),
    typed,
    el('p', { textContent: 'Your camera picture stays on this device. Voice uses your browser’s speech service, which may send sound to its maker.', style: 'margin-top:14px' }),
  );
  $('hands').scrollTop = top;
}
let brush = 0.5;
function slider(label, min, max, value, go) {
  const s = el('input', { type: 'range', min, max, step: 0.05, oninput: () => go(Number(s.value)) }); s.value = value;
  return el('label', { className: 'row' }, el('span', { textContent: label }), s);
}
typed.onkeydown = (e) => { if (e.key === 'Enter' && typed.value.trim()) { command(typed.value.trim()); typed.value = ''; } };
handsPanel();

async function addStarter(id) {
  try { await stage.starter(id); say(`${STARTERS[id].name || STARTERS[id].label} is on the slab`); } catch (e) { say(e.message); }
}
async function openFile(file) {
  if (!file) return;
  try {
    if (!/\.(glb|gltf)$/i.test(file.name)) throw new Error('That needs to be a GLB file. Most libraries offer one');
    await stage.open(await file.arrayBuffer(), file.name.replace(/\.\w+$/, '')); say(`${file.name} is on the slab`);
  } catch (e) { say(/GLB|3D shape/.test(e.message) ? e.message : 'That file would not open. Try a GLB without compression'); }
}
async function saveFile() {
  if (!stage.parts.length) { say('The slab is empty'); return; }
  try {
    const data = new Blob([await stage.exportGLB()], { type: 'model/gltf-binary' });
    const helper = globalThis.claude?.use ? await globalThis.claude.use('downloads') : null;
    if (helper) await helper.save({ filename: 'slab.glb', data });
    else { const a = el('a', { href: URL.createObjectURL(data), download: 'slab.glb' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
    say('Saved as slab.glb');
  } catch (e) { console.error(e); say('That could not be saved'); }
}
const list = (items) => el('ol', {}, ...items.map((i) => el('li', {}, el('span', { textContent: i.licence }), el('a', { href: i.url, target: '_blank', rel: 'noopener', textContent: i.name }), el('div', { textContent: i.why }))));
const file = el('input', { type: 'file', accept: '.glb,.gltf', hidden: true, onchange: () => { openFile(file.files[0]); file.value = ''; } });
$('models').append(
  el('h2', { textContent: 'Put something on the slab' }),
  el('div', { className: 'wrap' }, ...Object.entries(STARTERS).map(([id, s]) => el('button', { textContent: s.label, onclick: () => addStarter(id) }))),
  el('div', { className: 'wrap' }, el('button', { textContent: 'Open a GLB', onclick: () => file.click() }), el('button', { textContent: 'Save as GLB', onclick: saveFile }), el('button', { textContent: 'Clear', onclick: () => { stage.clear(); say('Cleared. Undo brings it back'); } })), file,
  el('h2', { textContent: 'Model libraries, most useful first' }), el('p', { textContent: 'Download a GLB, then drop it on the slab.' }), list(MODEL_LIBRARIES),
  el('p', { textContent: 'Robot: Quaternius, CC0. Fox: PixelMannen, CC0; rigging by tomkranis and glTF by @AsoboStudio and @scurest, CC-BY 4.0.', style: 'margin-top:14px' }),
);
$('parts').append(el('h2', { textContent: 'Tool libraries, most useful first' }), el('p', { textContent: 'Free, open tools to finish in, learn from or stitch in next.' }), list(TOOL_LIBRARIES));

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drop'); openFile(e.dataTransfer.files[0]); });

await stage.starter('monster');
stage.forget();
// For the browser tests, and for trying another hand source: feed onFrame your own joints.
globalThis.slab = { stage, onFrame, command, get settings() { return settings; }, get tool() { return tool; } };
