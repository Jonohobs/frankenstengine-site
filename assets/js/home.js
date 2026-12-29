import { FACTIONS } from './factions.js';

// ---------- the prompt and the kit ----------
const base = 'Read https://frankenstengine.com/llms.txt, then help me make a game. Ask what I want to build and what hardware I have, pick tools from the parts list that suit, and check each licence before you use it.';
const promptText = document.getElementById('prompt-text');
const kitBar = document.getElementById('kit'), kitLabel = document.getElementById('kit-label');
const cards = [...document.querySelectorAll('.part')];
const names = new Set(cards.map(c => c.dataset.name));
let kit = new Set();
try { kit = new Set(JSON.parse(localStorage.getItem('kit') || '[]').filter(n => names.has(n))); } catch { /* storage blocked or damaged: start empty */ }

const prompt = () => kit.size ? `${base} Start from these parts: ${[...kit].join(', ')}.` : base;

function showKit() {
  promptText.textContent = prompt();
  kitBar.hidden = kit.size === 0;
  kitLabel.textContent = `${kit.size} ${kit.size === 1 ? 'part' : 'parts'} in your kit`;
  cards.forEach(c => {
    const b = c.querySelector('.add'), on = kit.has(c.dataset.name);
    b.setAttribute('aria-pressed', on);
    b.textContent = on ? 'In your kit' : 'Add to kit';
  });
  try { localStorage.setItem('kit', JSON.stringify([...kit])); } catch { /* the kit just won't be remembered */ }
}

cards.forEach(c => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'add';
  b.setAttribute('aria-label', `Add ${c.dataset.name} to your kit`);
  b.addEventListener('click', () => { const n = c.dataset.name; kit.has(n) ? kit.delete(n) : kit.add(n); showKit(); });
  c.append(b);
});
document.getElementById('kit-clear').addEventListener('click', () => { kit.clear(); showKit(); });

document.querySelectorAll('[data-copy]').forEach(button => {
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(prompt()); button.textContent = 'Copied'; }
    catch {
      getSelection().selectAllChildren(promptText);
      promptText.scrollIntoView({ block: 'center' });
      button.textContent = 'Selected, now copy';
    }
    setTimeout(() => { button.textContent = label; }, 2200);
  });
});
showKit();

// ---------- parts filter ----------
const search = document.getElementById('parts-search'), hot = document.getElementById('parts-hot'), count = document.getElementById('parts-count');
function filter() {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hotOnly = hot.getAttribute('aria-pressed') === 'true';
  let shown = 0;
  cards.forEach(c => {
    const text = `${c.textContent} ${c.closest('.parts-group').querySelector('h3').textContent}`.toLowerCase();
    const ok = words.every(w => text.includes(w)) && (!hotOnly || c.dataset.heat === '5');
    c.hidden = !ok; shown += ok;
  });
  document.querySelectorAll('.parts-group').forEach(g => { g.hidden = !g.querySelector('.part:not([hidden])'); });
  count.textContent = shown ? `${shown} of ${cards.length} tools` : 'Nothing matches. Try a broader word.';
}
search.addEventListener('input', filter);
hot.addEventListener('click', () => { hot.setAttribute('aria-pressed', hot.getAttribute('aria-pressed') !== 'true'); filter(); });
document.querySelector('.tools').hidden = false;
filter();

// ---------- hero ----------
const hero = document.querySelector('.hero'), roster = document.getElementById('roster'), about = document.getElementById('faction-about');
let stage;
function choose(f) {
  hero.dataset.ink = f.ink;
  hero.style.background = f.field[1];
  about.style.setProperty('--accent', f.ink === 'dark' ? '#a8c4ff' : f.accent);
  about.replaceChildren(Object.assign(document.createElement('b'), { textContent: `${f.name}, ${f.role}` }), f.copy.split('. ')[0].replace(/\.?$/, '.'));
  roster.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === f.id));
  stage?.show(f.id);
}
FACTIONS.forEach(f => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: f.name.replace('The ', '') });
  b.dataset.id = f.id;
  b.addEventListener('click', () => choose(f));
  roster.insertBefore(b, about);
});
const first = FACTIONS.find(f => f.id === 'luddite');
choose(first);
try {
  const { Stage } = await import('./stage.js');
  const canvas = document.getElementById('hero-stage');
  // On wide screens the figure stands right of the copy; on phones, below it.
  stage = new Stage(canvas, first.id, {
    layout: (w, h) => innerWidth > 760
      ? { shift: Math.min(0.24, 0.12 + w / h * 0.07), lift: 0.055, zoom: 0.88 }
      : { zoom: (1.75 / (w / h)) / 2.5 * (w * 1.18 / h), lift: -(0.5 - (w * 0.6 + 185 * w / innerWidth) / h) }
  });
} catch (e) { console.warn('3D view unavailable', e); }
