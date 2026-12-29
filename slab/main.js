// Joins it all up: hands, voice, mouse and touch in; actions on the stage out.
import { GESTURES, MODE_POSES, HandReader, Reach } from './gestures.js';
import { ACTIONS, PRESETS, DEFAULTS, isMode, load, save, clean } from './bindings.js';
import { startCamera, drawHands, drawGloves } from './hands.js';
import { createStage } from './stage.js';
import { STARTERS } from './models.js';
import { MODEL_LIBRARIES, TOOL_LIBRARIES } from './libraries.js';
import { parse, listen, canListen, COLOURS } from './voice.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = (text) => { $('say').textContent = text; };
const canvas = $('stage');
const stage = createStage(canvas, say);
let brush = 0.5; let settings = load(); let tool = 'move';

// --- tools: the selected one is what a mouse drag or a thumb-and-index pinch does --------
const TOOLS = ['move', 'rotate', 'scale', 'pull', 'puff', 'push', 'smooth', 'draw', 'puppet', 'camera'];
const HINT = {
  move: 'Grab a model and move it', rotate: 'Grab and turn it', scale: 'Up for bigger, down for smaller', pull: 'Grab the surface and pull',
  puff: 'Hold on the surface to build it up', push: 'Hold on the surface to press it in', smooth: 'Rub the lumps out', draw: 'Draw a line of clay',
  puppet: 'Grab an arm, a leg or an ear and wave it', camera: 'Move to look around. Hand nearer or further to zoom', depth: 'Towards the camera is nearer',
};
const toolButtons = {};
for (const t of TOOLS) { toolButtons[t] = el('button', { textContent: ACTIONS[t].label, onclick: () => setTool(t) }); $('tools').append(toolButtons[t]); }
for (const a of ['break', 'animate', 'undo']) $('tools').append(el('button', { textContent: ACTIONS[a].label, className: 'once', onclick: () => stage.once[a]() }));
function setTool(t, quiet) {
  if (live?.held && tool !== t) letGo(); // a pinch already held carries on with the new tool
  tool = t;
  for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', k === t);
  if (!quiet) say(HINT[t]);
}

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
let pose = { id: null, time: 0 }; let stopCamera = null; let unseen = 0;
setTool('move', true);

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
  unseen = frame.length ? 0 : unseen + dt;
  if (unseen > 4) { say('The camera is on, but I can’t see a hand. Hold one up, palm forward, with some light on it'); unseen = -20; }
  if (r.mode !== pose.id) pose = { id: r.mode, time: 0 };
  else if (pose.id && pose.time >= 0) {
    pose.time += dt;
    const mode = settings.modes[pose.id];
    if (pose.time > 0.25) { pose.time = -1; if (mode && mode !== 'none' && mode !== tool) { letGo(); setTool(mode); } }
  }
  if (rest) { if (!r.gesture) rest = false; } else if (live && live.gesture === r.gesture && live.main === r.main) {
    live.time += dt;
    // Pinched beside the model? Pick it up as soon as the hand slides on to it.
    if (!live.held && !mouse && live.action !== 'none' && !ACTIONS[live.action].once) {
      reach.start(r.x, r.y); live.time = 0; live.held = stage.begin(live.action, { ...r, hand: r.gesture !== 'one-finger' }); if (live.held) say(HINT[live.action]);
    } else
    if (live.held) { const p = reach.push(r.x, r.y, r.fine ? 0.25 : 1); stage.update({ x: p.x, y: p.y, size: r.size, spread: r.spread }, dt); }
  } else if (live && live.gesture === 'both-pinch') { letGo(); rest = Boolean(r.gesture); } else {
    letGo();
    if (r.gesture) {
      const action = actionFor(r);
      live = { gesture: r.gesture, main: r.main, action, held: false, time: 0 };
      if (ACTIONS[action].once) stage.once[action]();
      else if (action !== 'none' && !mouse) {
        reach.start(r.x, r.y);
        live.held = stage.begin(action, { ...r, hand: r.gesture !== 'one-finger' });
        if (live.held) say(HINT[action]);
      }
    }
  }
  show(r, frame);
}
const TIPS = { 'pinch-index': 8, 'pinch-middle': 12, 'pinch-ring': 16, 'pinch-pinky': 20 };
const tipNames = (shift) => Object.entries(TIPS).map(([id, j]) => { const a = settings[shift ? 'shift' : 'plain'][id]; return [j, a === 'none' ? '' : ACTIONS[a === 'tool' ? tool : a].label]; }).filter(([, n]) => n);
function show(r, frame) {
  const { clientWidth: w, clientHeight: h } = canvas; const spots = {};
  const edge = (v) => Math.max(-1, Math.min(1, v));
  for (const side of ['left', 'right']) {
    const s = r.hands[side]; const c = cursors[side];
    c.hidden = !s;
    if (!s) continue;
    const at = live?.held && r.main === side ? reach : s;
    spots[side] = [((edge(at.x) + 1) / 2) * w, ((1 - edge(at.y)) / 2) * h];
    c.style.transform = `translate(${spots[side][0]}px,${spots[side][1]}px)`;
    const helping = side === settings.helper && (r.shift || r.mode);
    c.className = `cursor${helping ? ' helper' : ''}${live?.held && (r.main === side || r.main === 'both') ? (r.fine ? ' fine' : ' on') : ''}`;
  }
  drawGloves($('gloves'), r.hands, frame, (side) => spots[side], (side) => ({
    colour: side === settings.helper ? '#38d6ee' : '#f97316', holding: Boolean(live?.held && (r.main === side || r.main === 'both')),
    names: side === settings.helper && (r.shift || settings.style === 'modes') ? [] : tipNames(r.shift),
  }));
  drawHands($('bones'), frame, settings.helper, r.shift || r.mode);
  const next = r.gesture && !rest ? live?.action || actionFor(r) : null;
  const name = r.gesture === 'both-pinch' ? 'Both hands' : GESTURES.find((g) => g.id === r.gesture)?.label;
  $('seen').textContent = !frame.length ? 'Show me a hand' : name ? `${name}: ${ACTIONS[next || 'none'].label}${r.fine ? ', fine' : ''}` : r.shift ? 'Shift is on' : r.mode ? `Mode: ${ACTIONS[tool].label}` : 'Ready. Pinch to start';
  for (const row of document.querySelectorAll('[data-pose]')) row.classList.toggle('live', row.dataset.pose === (row.dataset.layer === 'modes' ? r.mode : row.dataset.layer === (r.shift ? 'shift' : 'plain') ? r.gesture : null));
  if (r.gesture && !live?.held) stage.hover(r, next); else if (live?.held) stage.hover(reach, live.action);
}
function handsOff(message) {
  stopCamera?.(); stopCamera = null; letGo(); reader.reset(); rest = false; unseen = 0;
  $('mirror').hidden = true; cursors.left.hidden = cursors.right.hidden = true;
  const g = $('gloves'); g.getContext('2d').clearRect(0, 0, g.width, g.height);
  buttons(); if (message) say(message);
}
async function handsOn() {
  $('mirror').hidden = false; $('seen').textContent = 'Loading hand tracking, about 17 MB the first time'; say('Getting your hands ready…');
  try {
    stopCamera = await startCamera($('video'), onFrame, () => handsOff('The camera stopped'));
    say('Hold up a hand. Pinch thumb and index finger to grab'); buttons();
    return true;
  } catch (e) {
    console.error(e);
    handsOff({
      NotAllowedError: 'The camera is blocked here. If you just allowed it, press Start again. In the Claude app, open this page in Chrome instead',
      NotFoundError: 'No camera found. A mouse or a finger works too', NotReadableError: 'Another app is using the camera. Close it and try again',
    }[e.name] || `Hand tracking could not start (${String(e.message || e).slice(0, 90)}). A mouse works too`);
    return false;
  }
}

// --- voice, and the same commands typed ------------------------------------------------------
let stopVoice = null;
function voiceOn() {
  if (!canListen() || stopVoice) return;
  stopVoice = listen({
    onText: command,
    onState: (s) => {
      if (s !== 'on') { stopVoice = null; if (s === 'blocked' && !stopCamera) say('Voice is not available here. You can type commands under Hands'); }
      setTimeout(buttons); // after stopVoice is set
    },
  });
}
async function command(text) {
  const c = parse(text);
  if (!c) { say(`I heard “${text}”. Try “rotate”, “bigger” or “ring finger draws”`); return; }
  if (live?.held) letGo(); // finish this bit; a pinch still held picks up again on the next frame
  if (c.type === 'tool') setTool(c.what);
  if (c.type === 'do') stage.once[c.what]();
  if (c.type === 'colour') { stage.colour(COLOURS[c.what]); say(`Now ${c.what}`); }
  if (c.type === 'add') await addStarter(c.what);
  if (c.type === 'bind') rebind(c);
  if (c.type === 'page') PAGE[c.what]();
}
// “Ring finger draws”: change what a gesture does without touching anything.
function rebind({ pose: id, what, shift, hand }) {
  const canPick = MODE_POSES.some((p) => p.id === id); const canDo = GESTURES.some((g) => g.id === id);
  const picks = !shift && canPick && (!canDo || (settings.style === 'modes' && hand !== (settings.helper === 'left' ? 'right' : 'left')));
  if (picks && !isMode(what)) { say(`${ACTIONS[what].label} happens once, so it can’t be a mode. Try it on a pinch`); return; }
  const layer = picks ? 'modes' : shift ? 'shift' : 'plain';
  change({ [layer]: { ...settings[layer], [id]: what } });
  say(`${(picks ? MODE_POSES : GESTURES).find((p) => p.id === id).label}${shift ? ' with shift' : ''}: ${ACTIONS[what].label}`);
}
const setBrush = (v) => { brush = Math.max(0.2, Math.min(1.1, v)); stage.setBrush(brush); handsPanel(); say(`Brush ${Math.round(brush * 100)}`); };
const PAGE = {
  modes: () => usePreset('modes'), fingers: () => usePreset('fingers'), swap: () => { change({ helper: settings.helper === 'left' ? 'right' : 'left' }); say(`Your ${settings.helper} hand is the helper now`); },
  fine: () => { change({ both: 'fine' }); say('Pinch with both hands for fine control'); }, resethands: () => { change(structuredClone(DEFAULTS)); say('Gestures are back to how they started'); },
  easier: () => { change({ ease: Math.min(1.8, settings.ease + 0.25) }); say('Pinching is easier now'); }, stricter: () => { change({ ease: Math.max(0.5, settings.ease - 0.25) }); say('Pinching is stricter now'); },
  brushup: () => setBrush(brush + 0.2), brushdown: () => setBrush(brush - 0.2),
  hide: () => panel(false), panel: () => panel(true),
  models: () => { panel(true); openTab($('tab-models')); }, parts: () => { panel(true); openTab($('tab-parts')); }, hands: () => { panel(true); openTab($('tab-hands')); },
  save: () => saveFile(), clear: () => { stage.clear(); say('Cleared. Say undo to bring it back'); },
  handsoff: () => handsOff('Hands off'), quiet: () => { stopVoice?.(); say('Not listening'); },
  help: () => say('Try: rotate, bigger, make it blue, break it, ring finger draws, two fingers smooth, swap hands, hide the panel'),
};
function panel(open) {
  document.body.classList.toggle('wide', !open); $('panel').inert = !open;
  $('hide').textContent = open ? 'Hide panel' : 'Show panel'; $('hide').setAttribute('aria-expanded', open);
}
$('hide').onclick = () => panel(document.body.classList.contains('wide'));

// --- one start for both -----------------------------------------------------------------------
function buttons() {
  const on = Boolean(stopCamera || stopVoice);
  $('go').hidden = on; $('camera').hidden = !on; $('voice').hidden = !on || !canListen();
  for (const [id, name, state] of [['camera', 'Hands', stopCamera], ['voice', 'Voice', stopVoice]]) { $(id).textContent = `${name}: ${state ? 'on' : 'off'}`; $(id).setAttribute('aria-pressed', Boolean(state)); }
}
$('camera').onclick = async () => { if (stopCamera) handsOff('Hands off'); else { $('camera').disabled = true; await handsOn(); $('camera').disabled = false; } };
$('voice').onclick = () => { if (stopVoice) stopVoice(); else voiceOn(); };
// Some viewers reload the page when someone allows the camera, so remember that they pressed Start.
const WANT = 'slab.start';
const want = { get() { try { return JSON.parse(sessionStorage.getItem(WANT)); } catch { return null; } }, set(v) { try { if (v) sessionStorage.setItem(WANT, JSON.stringify(v)); else sessionStorage.removeItem(WANT); } catch { /* fine without */ } } };
async function start(tries = 0) {
  want.set({ at: Date.now(), tries });
  $('go').disabled = true; $('go').textContent = 'Getting ready…';
  await handsOn(); // one permission question at a time; voice still starts if the camera can't
  voiceOn();
  $('go').disabled = false; $('go').textContent = 'Start hands and voice'; buttons();
  if (stopCamera) setTimeout(() => want.set(null), 20000);
}
$('go').onclick = () => start();

// --- panels ------------------------------------------------------------------------------------
const tabs = [...document.querySelectorAll('[role=tab]')];
function openTab(tab) { for (const t of tabs) { const on = t === tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on; } }
tabs.forEach((t, i) => {
  t.onclick = () => openTab(t);
  t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; openTab(n); n.focus(); } };
});
openTab(tabs[0]);

function change(patch) { settings = clean({ ...settings, ...patch }); save(settings); handsPanel(); }
function usePreset(style) { change(structuredClone(PRESETS[style])); say(style === 'modes' ? 'One hand picks, the other does' : 'Every finger is its own tool'); }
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
    el('h2', { textContent: 'How your hands work' }),
    el('div', { className: 'pair' }, choice('A tool per finger', style === 'fingers', () => usePreset('fingers')), choice('Other hand picks', style === 'modes', () => usePreset('modes'))),
    el('p', { textContent: style === 'modes' ? `Your ${helper} hand picks the mode. Your ${worker} hand pinches to do it. The mode stays until you pick another.` : `Touch your thumb to a different finger for each tool. Hold up your ${helper} index finger for a second set.` }),
    ...(style === 'modes' ? [el('h2', { textContent: `${helper === 'left' ? 'Left' : 'Right'} hand picks` }), ...MODE_POSES.map((p) => bind('modes', p))] : []),
    el('h2', { textContent: style === 'modes' ? `${worker === 'left' ? 'Left' : 'Right'} hand does` : 'Either hand' }), ...GESTURES.map((g) => bind('plain', g)),
    ...(style === 'fingers' ? [el('h2', { textContent: `With your ${helper} finger raised` }), ...GESTURES.map((g) => bind('shift', g))] : []),
    el('h2', { textContent: 'Pinching with both hands' }),
    el('div', { className: 'pair' }, choice('Fine control', both === 'fine', () => change({ both: 'fine' })), choice('Turn and zoom', both === 'camera', () => change({ both: 'camera' }))),
    el('p', { textContent: both === 'fine' ? 'Pinch the same fingers on both hands and everything moves a quarter as far.' : 'Move both hands to look around. Pull them apart to zoom in, together to zoom out.' }),
    slider('Pinch: strict to easy', 0.5, 1.8, settings.ease, (v) => { settings.ease = v; save(settings); }),
    slider('Brush size', 0.2, 1.1, brush, (v) => { brush = v; stage.setBrush(v); }),
    el('div', { className: 'wrap' },
      el('button', { textContent: 'Swap hands', onclick: () => change({ helper: worker }) }),
      el('button', { textContent: 'Reset', onclick: () => change(structuredClone(DEFAULTS)) })),
    el('h2', { textContent: 'Say it or type it' }),
    el('p', { textContent: 'Works while your hands are busy. Try: rotate, bigger, make it blue, break it, add a robot, undo.' }),
    el('p', { textContent: 'Change your hands by voice too: “ring finger draws”, “two fingers smooth”, “swap hands”, “easier pinch”, “hide the panel”.' }),
    typed,
    el('p', { textContent: 'Your camera picture stays on this device. Voice uses your browser’s speech service, which may send sound to its maker.', style: 'margin-top:14px' }),
  );
  $('hands').scrollTop = top;
}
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
const again = want.get(); want.set(null);
if (again && again.tries < 2 && Date.now() - again.at < 120000) start(again.tries + 1);
// For the browser tests, and for trying another hand source: feed onFrame your own joints.
globalThis.slab = { stage, onFrame, command, get settings() { return settings; }, get tool() { return tool; } };
