import { FACTIONS } from './factions.js';
const cast = document.getElementById('cast');
const cards = FACTIONS.map(f => {
  const card = document.getElementById(f.id) || cast.appendChild(document.createElement('article'));
  return [f, card.querySelector('canvas')];
});
try {
  const { Stage } = await import('./stage.js');
  cards.forEach(([f, canvas]) => new Stage(canvas, f.id, { layout: () => ({ zoom: 0.8, lift: 0.1 }) }));
} catch (e) { console.warn('3D view unavailable', e); }
