const sets = [
  { title: 'HD shaded forms', prefix: 'sprite_hd_', count: 8, smooth: true },
  { title: 'High-bit ships', prefix: 'sprite_highbit_', count: 12 },
  { title: 'Invaders', prefix: 'sprite_invader_', count: 7 },
  { title: 'Detailed ships and characters', prefix: 'sprite_detailed_', count: 7 },
  { title: 'Items and glyphs', prefix: 'sprite_item_', count: 6 }
];
const $ = id => document.getElementById(id);
const preview = $('sprite-preview'), title = $('sprite-title'), swatches = $('sprite-swatches'), save = $('sprite-save'), note = $('sprite-note');

// Most common colours, grouped so near-identical shades count as one.
function palette(img) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const key = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | d[i + 2] >> 5, b = bins.get(key) || [0, 0, 0, 0];
    b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++; bins.set(key, b);
  }
  return [...bins.values()].sort((a, b) => b[3] - a[3]).slice(0, 5)
    .map(([r, gr, b, n]) => '#' + [r, gr, b].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join(''));
}

function pick(button, set, i) {
  document.querySelectorAll('.sheet [aria-pressed=true]').forEach(b => b.setAttribute('aria-pressed', false));
  button.setAttribute('aria-pressed', true);
  const src = `assets/sprites/${set.prefix}${i}.png`;
  title.textContent = `${set.title}, no. ${i + 1}`;
  save.href = src; save.download = `${set.prefix}${i}.png`;
  note.textContent = 'Tap a colour to copy it.';
  preview.className = set.smooth ? 'smooth' : '';
  preview.alt = title.textContent;
  preview.onload = () => swatches.replaceChildren(...palette(preview).map(hex => {
    const b = Object.assign(document.createElement('button'), { type: 'button', title: hex });
    b.style.background = hex; b.setAttribute('aria-label', `Copy ${hex}`);
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(hex); note.textContent = `Copied ${hex}`; } catch { note.textContent = hex; }
    });
    return b;
  }));
  preview.src = src;
}

const gallery = $('sprite-gallery');
let start;
for (const set of sets) {
  const batch = document.createElement('section'); batch.className = 'batch';
  const sheet = document.createElement('div'); sheet.className = 'sheet';
  batch.append(Object.assign(document.createElement('h3'), { textContent: set.title }), sheet);
  for (let i = 0; i < set.count; i++) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: set.smooth ? 'smooth' : '' });
    b.setAttribute('aria-pressed', false);
    b.append(Object.assign(new Image(), { src: `assets/sprites/${set.prefix}${i}.png`, alt: `${set.title}, no. ${i + 1}` }));
    b.addEventListener('click', () => pick(b, set, i));
    sheet.append(b);
    if (set.prefix === 'sprite_highbit_' && i === 3) start = () => pick(b, set, i);
  }
  gallery.append(batch);
}
start();

// ---------- turntable ----------
const modes = {
  duke: { count: 16, copy: 'Chunky sprite. Sixteen small frames in a handful of colours, swapped like an old first-person shooter.' },
  hades: { count: 8, copy: 'Painterly. Eight larger frames, regraded for heat and contrast.' },
  myst: { count: 6, copy: 'Quiet. Six still, heavy frames with the colour turned down.' }
};
const frame = $('lab-frame'), figure = frame.parentElement, scrub = $('lab-angle'), copy = $('lab-copy'), readout = $('lab-readout');
let mode = 'duke', angle = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches, resume;
const file = (m, i) => `assets/sprites/luddite-turntable/${m}_${String(i).padStart(2, '0')}.png`;
function draw() {
  const { count } = modes[mode], i = Math.round(angle / 360 * count) % count;
  frame.src = file(mode, i); frame.classList.toggle('px', mode === 'duke');
  scrub.value = Math.round(angle); readout.textContent = `Frame ${i + 1} of ${count}`;
}
function hold() { paused = true; clearTimeout(resume); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) resume = setTimeout(() => { paused = false; }, 2500); }
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  mode = b.dataset.mode; copy.textContent = modes[mode].copy;
  document.querySelectorAll('[data-mode]').forEach(o => o.setAttribute('aria-pressed', o === b));
  for (let i = 0; i < modes[mode].count; i++) new Image().src = file(mode, i);
  draw();
}));
scrub.addEventListener('input', () => { hold(); angle = +scrub.value; draw(); });
let last = null;
figure.addEventListener('pointerdown', e => { last = e.clientX; figure.setPointerCapture(e.pointerId); hold(); });
figure.addEventListener('pointermove', e => { if (last === null) return; hold(); angle = (angle + (e.clientX - last) * 0.8 + 720) % 360; last = e.clientX; draw(); });
for (const type of ['pointerup', 'pointercancel']) figure.addEventListener(type, () => { last = null; });
let onScreen = false;
new IntersectionObserver(e => { onScreen = e[0].isIntersecting; }).observe(figure);
setInterval(() => { if (!paused && onScreen) { angle = (angle + 360 / 32) % 360; draw(); } }, 140);
draw();
