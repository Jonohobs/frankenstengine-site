// Everything around the battlefield: numbers, buttons, the map.
import { Story } from './missions/story.js';
import { RULES, UNITS, TEAMS, HALF, CAPTURE_TIME } from './data.js';

const $ = (id) => document.getElementById(id);
const GREEN = '#22c55e', RED = '#ef4444', GREY = '#8d8aa8';
const paint = (team) => (team === 'A' ? GREEN : team === 'B' ? RED : GREY);

export class Hud {
  constructor(game) {
    this.game = game;
    this.map = $('minimap').getContext('2d');
    this.story = new Story();
    const option = (type, key, press) => {
      const def = UNITS[type], b = document.createElement('button');
      b.innerHTML = `<span>${def.name} <kbd>${key}</kbd></span><em></em>`;
      b.title = def.role;
      b.addEventListener('click', press);
      return { type, b, note: b.querySelector('em') };
    };
    this.trains = TEAMS.A.trains.map((type, i) => {
      const o = option(type, 'QRT'[i], () => game.train(type));
      o.b.addEventListener('contextmenu', () => game.sim.cancel('A', type));
      o.b.title += '. Right-click to cancel one';
      return o;
    });
    this.builds = TEAMS.A.builds.map((type, i) => option(type, i + 1, () => game.command.planFor(type)));
    $('trains').append(...this.trains.map((o) => o.b));
    $('builds').append(...this.builds.map((o) => o.b));
    for (const name of ['train', 'build']) $(`tab-${name}`).addEventListener('click', () => this.tab(name));
    this.tab('train');
    $('rule').addEventListener('click', () => {
      const { sim } = game;
      sim.setRule('A', RULES[(RULES.indexOf(sim.teams.A.rule) + 1) % RULES.length]);
    });
    $('aid').addEventListener('click', () => game.command.planAid());
    $('idle').addEventListener('click', () => game.command.nextIdle());
    $('all').addEventListener('click', () => game.command.all());
    $('stop').addEventListener('click', () => game.stop());
    $('drop').addEventListener('click', () => game.dropIn());
    $('pause').addEventListener('click', () => game.pause());
    $('sound').addEventListener('click', () => game.mute());

    const mini = $('minimap');
    const spot = (e) => {
      const r = mini.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width - 0.5) * 2 * HALF, ((e.clientY - r.top) / r.height - 0.5) * 2 * HALF];
    };
    mini.addEventListener('pointerdown', (e) => {
      if (e.button === 2) return game.command.sendTo(...spot(e));
      mini.setPointerCapture(e.pointerId);
      game.command.look(...spot(e));
    });
    mini.addEventListener('pointermove', (e) => { if (mini.hasPointerCapture(e.pointerId)) game.command.look(...spot(e)); });
    // Buttons shouldn't keep the keyboard: Space and F belong to the battle.
    $('hud').addEventListener('click', (e) => { if (e.detail) e.target.closest('button')?.blur(); });
  }

  /** Show what can be trained, or what can be built. */
  tab(name) {
    this.showing = name;
    for (const n of ['train', 'build']) {
      $(`${n}s`).hidden = n !== name;
      $(`tab-${n}`).ariaPressed = n === name;
    }
    if (name === 'train') this.game.command?.unplan();
  }

  reset(sim) {
    $('points').replaceChildren(...sim.points.map((p) => { const li = document.createElement('li'); li.title = p.name; return li; }));
    this.faces = '';
    this.story.reset(sim);
    this.tab('train');
    $('notice').classList.remove('on');
  }

  update() {
    const { sim, view } = this.game, me = sim.teams.A;
    this.story.update(sim);
    text('scrap', Math.floor(me.scrap));
    text('income', `+${me.income.toFixed(1)}/s`);
    text('army', sim.mission ? sim.recruits('A').length : `${sim.supply('A')}/${sim.cap('A')}`);
    text('clock', `${Math.floor(sim.time / 60)}:${String(Math.floor(sim.time % 60)).padStart(2, '0')}`);
    for (const t of ['A', 'B']) if (sim.teams[t].hq) $(`hq${t}`).value = Math.max(0, sim.teams[t].hq.hp / UNITS.hq.hp);
    [...$('points').children].forEach((li, i) => {
      const p = sim.points[i];
      li.className = p.owner ?? '';
      li.style.setProperty('--p', p.owner === p.claim ? 0 : p.progress / CAPTURE_TIME);
      li.style.setProperty('--claim', paint(p.claim));
      li.ariaLabel = `${p.name}: ${p.owner === 'A' ? 'yours' : p.owner === 'B' ? 'theirs' : 'open'}`;
    });

    text('rule', me.rule ? `below ${me.rule * 100}%` : 'never');
    $('aid').disabled = !me.rule;
    $('aid').classList.toggle('on', this.game.command.plan === 'aid');
    const idle = this.game.command.idlers().length;
    text('workers', sim.workers('A').length);
    text('idle', `${idle} idle`);
    $('idle').hidden = !idle;

    const mine = sim.buildings('A'), ready = mine.filter((b) => b.built === 1);
    for (const { type, b, note } of this.trains) {
      const def = UNITS[type], from = ready.filter((v) => v.def.trains?.includes(type));
      let waiting = 0, job = 0;
      for (const v of from) {
        waiting += v.queue.filter((j) => j.type === type).length;
        if (v.queue[0]?.type === type) job = Math.max(job, 1 - v.queue[0].left / def.trainTime);
      }
      b.style.setProperty('--job', job);
      b.classList.toggle('off', !from.length || (me.scrap < def.cost && !waiting));
      const label = from.length ? `${waiting ? `×${waiting}  ` : ''}${def.cost}` : `needs ${needs(type)}`;
      if (note.textContent !== label) note.textContent = label;
    }
    for (const { type, b, note } of this.builds) {
      const def = UNITS[type], open = !def.needs || sim.has('A', def.needs);
      const site = mine.find((v) => v.type === type && v.built < 1);
      b.style.setProperty('--job', site?.built ?? 0);
      b.classList.toggle('off', !open || me.scrap < def.cost);
      b.classList.toggle('on', this.game.command.plan === type);
      const label = open ? String(def.cost) : `needs ${UNITS[def.needs].name.toLowerCase()}`;
      if (note.textContent !== label) note.textContent = label;
    }

    const squad = [...view.selected].map((id) => sim.units.get(id)).filter(Boolean);
    const one = this.game.command.building;
    const kinds = {};
    for (const u of squad) kinds[u.def.name] = (kinds[u.def.name] ?? 0) + 1;
    text('who', squad.length ? Object.entries(kinds).map(([k, n]) => (k.startsWith('The ') || one ? k : `${n} ${k}${n > 1 ? 's' : ''}`)).join(', ') : 'No one selected');
    text('about', !one ? '' : one.built < 1 ? `Being built, ${Math.floor(one.built * 100)}%` : `${one.def.role}. ${Math.ceil(one.hp)}/${one.def.hp}`);
    text('stop-label', one ? 'Take down' : 'Hold');
    $('stop').disabled = !squad.length || one?.type === 'hq';
    $('drop').disabled = !squad.some((u) => u.def.hands);
    // Faces: who's in the squad, or what a building has in its queue.
    const faces = one
      ? one.queue.map((j, i) => ({ key: `${i}${j.type}`, def: UNITS[j.type], fill: i ? 0 : 1 - j.left / UNITS[j.type].trainTime, tip: 'Cancel', press: () => sim.cancel('A', j.type, one.id) }))
      : squad.map((u) => ({ key: u.id, def: u.def, fill: u.hp / u.def.hp, tip: 'Pick only', press: () => this.game.command.select([u.id]) }));
    const ids = (one?.id ?? '') + faces.map((f) => f.key).join();
    if (ids !== this.faces) {
      this.faces = ids;
      $('faces').replaceChildren(...faces.map((f) => {
        const b = document.createElement('button');
        b.textContent = f.def.name.replace('The ', '').slice(0, 2);
        b.classList.toggle('hero', !!f.def.hero);
        b.title = `${f.tip} this ${f.def.name}`;
        b.addEventListener('click', f.press);
        return b;
      }));
    }
    faces.forEach((f, i) => $('faces').children[i].style.setProperty('--hp', f.fill));

    const u = this.game.soldier.unit;
    if (u) {
      const p = sim.pilots.get(u.id), { mag } = u.def.hands;
      $('hp').value = u.hp / u.def.hp;
      text('ammo', p.reload > 0 ? 'Reloading' : mag ? `${p.ammo}/${mag}` : `${Math.ceil(u.hp)} hp`);
      text('weapon', `${u.def.name}, ${u.def.role.toLowerCase()}`);
      $('skills').hidden = !u.def.abilities;
      for (const slot of ['move', 'power']) {
        const a = u.def.abilities?.[slot], b = $(`skill-${slot}`);
        if (!a) continue;
        if (b.dataset.name !== a.name) { b.dataset.name = a.name; b.querySelector('b').textContent = a.name; b.title = a.tip; }
        const left = Math.max(0, u.ready[slot] - sim.time);
        b.style.setProperty('--wait', left / a.cooldown);
        b.classList.toggle('ready', left === 0);
        const n = b.querySelector('i'), label = left > 0 ? String(Math.ceil(left)) : '';
        if (n.textContent !== label) n.textContent = label;
      }
      const held = sim.time < u.stunUntil ? 'Redacted' : sim.time < u.rootUntil ? 'Pinned' : '';
      text('held', held);
    }
    this.signs();
    this.drawMap();
  }

  /** On the ground, the scrap points and bases are marked on the horizon. */
  signs() {
    const { sim, view, soldier } = this.game, u = soldier.unit, box = $('signs');
    box.hidden = !u;
    if (!u) return;
    const marks = sim.mission ? sim.mission.marks() : [...sim.points.map((p) => ({ x: p.x, z: p.z, y: 3, name: p.name, team: p.owner })),
      { ...sim.teams.B.hq, y: 5.5, name: 'Their base', team: 'B' }];
    while (box.children.length < marks.length) box.append(document.createElement('span'));
    while (box.children.length > marks.length) box.lastChild.remove();
    const taken = [];
    marks.forEach((m, i) => {
      const el = box.children[i], at = view.toScreen(m.x, m.y, m.z), d = Math.hypot(m.x - u.x, m.z - u.z);
      el.hidden = !at || at.x < 0 || at.x > innerWidth || at.y < 0 || d < 7;
      if (el.hidden) return;
      let y = Math.max(76, at.y);
      for (let n = 0; n < 5; n++) { const hit = taken.find((q) => Math.abs(q.x - at.x) < 125 && Math.abs(q.y - y) < 17); if (!hit) break; y = hit.y - 18; }
      taken.push({ x: at.x, y });
      el.style.transform = `translate(${at.x}px, ${y}px) translate(-50%, -100%)`;
      el.style.color = m.team === 'A' ? '#4ade80' : m.team === 'B' ? '#f87171' : '#dcdce6';
      const label = `${m.name} ${Math.round(d)}m`;
      if (el.textContent !== label) el.textContent = label;
    });
  }

  drawMap() {
    const { sim, view, command } = this.game, g = this.map, n = 200, k = n / (HALF * 2);
    const X = (v) => (v + HALF) * k;
    g.clearRect(0, 0, n, n);
    g.fillStyle = '#5a4a86';
    for (const o of sim.obstacles) g.fillRect(X(o.x - o.w / 2), X(o.z - o.d / 2), o.w * k, o.d * k);
    g.fillStyle = '#f9a23c';
    for (const h of sim.heaps) if (h.left > 0) { g.beginPath(); g.arc(X(h.x), X(h.z), 1.5 + 2.5 * (h.left / h.full), 0, 7); g.fill(); }
    for (const p of sim.points) {
      g.strokeStyle = paint(p.owner);
      g.lineWidth = 2;
      g.beginPath(); g.arc(X(p.x), X(p.z), 7, 0, 7); g.stroke();
    }
    for (const u of sim.units.values()) {
      g.fillStyle = view.selected.has(u.id) || u.id === this.game.soldier.id ? '#fff' : paint(u.team);
      const s = u.def.hero ? 7 : u.type === 'hq' ? 12 : u.def.building ? 4 + u.def.radius * 1.6 : u.def.worker ? 3 : u.def.radius > 1 ? 6 : 4;
      g.fillRect(X(u.x) - s / 2, X(u.z) - s / 2, s, s);
    }
    const corners = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => view.toGround(x, y));
    if (!this.game.soldier.unit && corners.every(Boolean)) {
      g.strokeStyle = '#ffffffb0';
      g.lineWidth = 1.5;
      g.beginPath();
      corners.forEach((c, i) => g[i ? 'lineTo' : 'moveTo'](X(c.x), X(c.z)));
      g.closePath(); g.stroke();
    }
  }

  say(message) {
    const el = $('notice');
    el.textContent = message;
    el.classList.add('on');
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => el.classList.remove('on'), 2600);
  }

  pain() { $('hurt').animate([{ opacity: 0.75 }, { opacity: 0 }], 350); }
}

/** The building that trains a unit, by name. */
const needs = (type) => Object.values(UNITS).find((d) => d.building && d.trains?.includes(type)).name.toLowerCase();

function text(id, value) {
  const el = $(id);
  value = String(value);
  if (el.textContent !== value) el.textContent = value;
}

/** One hint at a time, each gone once you've done the thing. */
export class Tips {
  constructor(touch) {
    this.done = new Set();
    this.list = touch ? [
      ['build', 'Open Build, choose Workshop and tap clear ground by your base'],
      ['select', 'Tap one of your soldiers, or press Whole army'],
      ['send', 'Tap a ringed scrap point to take it'],
      ['train', 'Train soldiers with your scrap, and more scavengers to earn it'],
      ['drop', 'Pick a hero and press Drop in'],
    ] : [
      ['build', 'Press B then 1, and click clear ground by your base to build a workshop'],
      ['select', 'Drag a box around your soldiers, or press E for everyone'],
      ['send', 'Right-click a ringed scrap point to take it'],
      ['train', 'Press R to train a Saboteur, or Q for another Scavenger to bring in scrap'],
      ['drop', 'Select a hero and press F to fight as them'],
    ];
    this.show();
  }
  did(what) { if (!this.done.has(what)) { this.done.add(what); this.show(); } }
  show() { text('tip', this.list.find(([k]) => !this.done.has(k))?.[1] ?? ''); }
}
