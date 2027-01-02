// Everything around the battlefield: numbers, buttons, the map.
import { Story } from './missions/story.js';
import { RULES, HABITS, HACK, DOCTRINES, UNITS, TEAMS, HALF, CAPTURE_TIME, ITEMS, LOOT, BELT } from './data.js';

const $ = (id) => document.getElementById(id);
const GREEN = '#22c55e', RED = '#ef4444', GREY = '#8d8aa8';
const paint = (team) => (team === 'A' ? GREEN : team === 'B' ? RED : GREY);

// One simple drawing per kind of move, on a 24 by 24 grid.
const ICONS = {
  attack: 'M4 20l3-1L19 7V4h-3L4 16z', guard: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', charge: 'M3 12h13M11 5l8 7-8 7',
  jam: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3', blast: 'M12 8a7 7 0 100 14 7 7 0 000-14zM15 9l3-4 3 1',
  web: 'M12 2v20M2 12h20M5 5l14 14M19 5L5 19M12 7l5 5-5 5-5-5z', thread: 'M4 20L18 6M11 5h8v8', yank: 'M20 4L9 15M9 7v8h8M5 19h2',
  mend: 'M9 4h6v5h5v6h-5v5H9v-5H4V9h5z', phase: 'M4 5l7 7-7 7M13 5l7 7-7 7', heal: 'M12 2a10 10 0 100 20 10 10 0 000-20zM12 7v10M7 12h10',
  rally: 'M12 2l3 7h7l-6 4 3 8-7-5-7 5 3-8-6-4h7z', song: 'M9 18V5l10-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM19 16a3 3 0 11-6 0 3 3 0 016 0z',
  lure: 'M4 9h4l5-4v14l-5-4H4zM17 9a5 5 0 010 6', decoys: 'M8 8a3 3 0 100-6 3 3 0 000 6zM16 10a3 3 0 100-6 3 3 0 000 6zM2 20c0-8 12-8 12 0M12 21c0-7 10-7 10 0', redact: 'M3 9h18v6H3z',
};
const icon = (kind) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[kind] ?? ICONS.attack}"/></svg>`;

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
    const belt = document.createElement('button');
    belt.innerHTML = `<span>Conveyor belt <kbd>${TEAMS.A.builds.length + 1}</kbd></span><em>${BELT.price}/m</em>`;
    belt.title = 'Ride it, and workers send scrap home on it';
    belt.addEventListener('click', () => game.command.planBelt());
    $('builds').append(this.belt = belt);
    $('use-item').addEventListener('click', (e) => { e.currentTarget.blur(); game.sim.useItem(game.soldier.id); });
    $('send-item').addEventListener('click', (e) => { e.currentTarget.blur(); game.sendLoot(game.soldier.id); });
    for (const name of ['train', 'build']) $(`tab-${name}`).addEventListener('click', () => this.tab(name));
    this.tab('train');
    this.habits = {};
    // On while you're learning the moves. It's remembered once you switch it off.
    this.practice = true;
    try { this.practice = localStorage.getItem('rts-practice') !== 'off'; } catch { /* private window */ }
    $('practice').addEventListener('click', (e) => { e.currentTarget.blur(); this.togglePractice(); });
    $('practice').textContent = this.practiceLabel();
    try { this.habits = JSON.parse(localStorage.getItem('rts-habits')) ?? {}; } catch { /* private window: start fresh */ }
    for (const id of ['habits', 'habits-done']) $(id).addEventListener('click', () => this.orders());
    $('trip').addEventListener('click', () => game.trip());
    $('swap').addEventListener('click', () => game.soldier.swap());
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

  /** Spell out what whoever you've become can do, for a while. */
  kit(u) {
    const { hands, abilities = {}, worker } = u.def, box = $('kit');
    const rows = [['Left mouse', 'attack', worker ? 'Hammer' : hands.reach ? 'Blade' : 'Shoot', worker ? 'Stand by scrap or a building site to work it' : hands.reach ? 'Swing at whoever is in front' : 'Hold to keep firing']];
    for (const [slot, key] of [['alt', 'Right mouse'], ['move', 'Shift'], ['power', 'E'], ['ult', 'Q']]) {
      const a = abilities[slot];
      if (a) rows.push([key, a.kind, slot === 'ult' ? `${a.name}, ultimate` : a.name, slot === 'ult' ? `${a.tip}. Charges as you fight` : a.tip]);
    }
    if (u.type === 'larper') rows.push(['Space', 'phase', 'Backflip', 'Flip up and back, out of reach']);
    if (!abilities.alt && hands.scopeFov) rows.push(['Right mouse', 'heal', 'Scope', 'Hold to zoom in']);
    box.querySelector('ul').innerHTML = rows.map(([key, kind, name, tip]) => `<li>${icon(kind)}<kbd>${key}</kbd><b>${name}</b><small>${tip}</small></li>`).join('');
    text('kit-name', u.def.name);
    box.hidden = false;
    clearTimeout(this.kitTimer);
    this.kitTimer = setTimeout(() => { box.hidden = true; }, 12000);
  }

  practiceLabel() { return `Cooldowns ${this.practice ? 'off' : 'on'} (O)`; }

  togglePractice() {
    this.practice = !this.practice;
    if (this.game.sim) this.game.sim.practice = this.practice;
    $('practice').textContent = this.practiceLabel();
    try { localStorage.setItem('rts-practice', this.practice ? 'on' : 'off'); } catch { /* same */ }
  }

  toggleKit() {
    clearTimeout(this.kitTimer);
    $('kit').hidden = !$('kit').hidden;
  }

  /** The table of default behaviours, one row for each kind of unit. */
  orders() {
    const box = $('orders'), { sim } = this.game;
    box.hidden = !box.hidden;
    if (box.hidden) return;
    this.game.command.unplan();
    const pick = (type, key, options) => {
      const s = document.createElement('select');
      for (const [value, label] of options) s.add(new Option(label, value));
      s.value = String(sim.habit({ team: 'A', type })[key]);
      s.ariaLabel = `${UNITS[type].name}: ${{ idle: 'when free', first: 'goes for', hurt: 'pulls back', powers: 'powers' }[key]}`;
      s.addEventListener('change', () => {
        const value = key === 'hurt' ? Number(s.value) : key === 'powers' ? s.value === 'true' : s.value;
        sim.setHabit('A', type, { [key]: value });
        this.habits[type] = { ...this.habits[type], [key]: value };
        try { localStorage.setItem('rts-habits', JSON.stringify(this.habits)); } catch { /* same */ }
      });
      return s;
    };
    $('habit-rows').replaceChildren(...sim.kinds('A').map((type) => {
      const d = UNITS[type], row = document.createElement('tr'), name = document.createElement('th');
      name.textContent = d.name;
      const cells = [
        pick(type, 'idle', Object.entries(d.worker ? HABITS.work : HABITS.idle)),
        d.worker ? null : pick(type, 'first', Object.entries(HABITS.first)),
        pick(type, 'hurt', RULES.map((v) => [v, v ? `Below ${v * 100}%` : 'Never'])),
        d.abilities ? pick(type, 'powers', [['true', 'Use them'], ['false', 'Leave to me']]) : null,
      ];
      const heads = ['When free', 'Goes for', 'Pulls back', 'Powers'];
      row.append(name, ...cells.map((c, i) => { const td = document.createElement('td'); td.dataset.head = heads[i]; if (c) td.append(c); else td.className = 'none'; return td; }));
      return row;
    }));
    $('habit-rows').querySelector('select').focus({ preventScroll: true });
  }

  /** What the listening post has found out, a stage at a time. */
  intercepts() {
    const { sim } = this.game, { intel } = sim.teams.A, box = $('intel');
    const on = intel.stage > 0 || sim.has('A', 'uplink');
    box.hidden = !on;
    if (!on) return;
    const theirs = sim.buildings('B', 'projector').filter((p) => p.built === 1), up = theirs.filter((p) => p.up);
    const charge = theirs.reduce((n, p) => n + (p.charge ?? 0), 0) / Math.max(1, theirs.length * UNITS.projector.shield);
    const plants = sim.buildings('B', 'reactor').length, rule = DOCTRINES[sim.teams.B.doctrine];
    const known = intel.stage, n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
    text('intel-layers', known > 0 ? (theirs.length ? `${n(up.length, 'layer', 'layers')} up, ${Math.round(charge * 100)}% charged` : 'None yet') : 'Unknown');
    text('intel-sources', known > 1 ? (theirs.length ? `${n(theirs.length, 'projector', 'projectors')}, marked` : 'None yet') : 'Unknown');
    text('intel-power', known > 2 ? (plants ? `${n(plants, 'power plant', 'power plants')}, marked` : 'None yet') : 'Unknown');
    text('intel-rule', known > 3 ? `${rule.name}. ${rule.says}` : 'Unknown');
    text('intel-counter', known > 3 ? rule.counter : '');
    const done = known >= HACK.stages.length;
    $('intel-bar').hidden = done;
    $('intel-bar').value = intel.progress / HACK.need;
    text('intel-hint', done ? '' : intel.rate === 0 ? 'No signal. The listening post is down' : intel.tapped ? 'Strong signal: someone is close to their base' : 'Hold points or get close to their buildings to speed this up');
    $('trip').hidden = !done || this.game.role === 'hero' || !theirs.length;
    $('trip').classList.toggle('off', sim.teams.A.scrap < HACK.tripCost);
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
    $('orders').hidden = true;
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

    this.intercepts();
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

    this.belt.classList.toggle('on', this.game.command.plan === 'belt');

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
    if (!u) this.kitFor = null;
    $('pouch').hidden = !u?.item;
    if (u?.item) {
      text('item-name', `${ITEMS[u.item].name}: ${ITEMS[u.item].tip.toLowerCase()}`);
      text('courier-price', LOOT.courier);
    }
    const look = u && this.game.soldier.gaze();
    $('swap').hidden = !look;
    if (look) text('swap-name', look.def.name);
    if (u) {
      const p = sim.pilots.get(u.id), { mag } = u.def.hands;
      $('hp').value = u.hp / u.def.hp;
      text('hp-now', String(Math.ceil(u.hp)));
      text('hp-full', `/ ${u.def.hp}`);
      text('ammo', p.reload > 0 ? 'Reloading' : mag ? `${p.ammo}/${mag}` : '');
      text('weapon', `${u.def.name}, ${u.def.role.toLowerCase()}`);
      $('skills').hidden = !u.def.abilities;
      text('k-right', u.def.abilities?.alt?.name.toLowerCase() ?? 'scope');
      if (this.kitFor !== u.id) { this.kitFor = u.id; this.kit(u); }
      for (const slot of ['alt', 'move', 'power', 'ult']) {
        const a = u.def.abilities?.[slot], b = $(`skill-${slot}`);
        b.hidden = !a;
        if (!a) continue;
        if (b.dataset.name !== a.name) { b.dataset.name = a.name; b.querySelector('b').textContent = a.name; b.querySelector('span').innerHTML = icon(a.kind); b.title = a.tip; }
        const left = slot === 'ult' ? 1 - u.charge : Math.max(0, u.ready[slot] - sim.time);
        b.style.setProperty('--wait', slot === 'ult' ? left : left / (a.cooldown || 1));
        b.classList.toggle('ready', left === 0);
        b.classList.toggle('on', slot === 'alt' && u.guarding);
        const n = b.querySelector('i'), label = left === 0 ? '' : slot === 'ult' ? `${Math.floor(u.charge * 100)}%` : String(Math.ceil(left));
        if (n.textContent !== label) n.textContent = label;
      }
      const held = sim.time < u.stunUntil ? 'Redacted' : sim.time < u.rootUntil ? 'Pinned' : u.hang > sim.time ? 'Hanging. Shift or Space to drop' : '';
      text('held', held || (u.def.worker ? sim.handJob(u) : ''));
    }
    this.signs();
    this.drawMap();
  }

  /** On the ground, the scrap points and bases are marked on the horizon. */
  signs() {
    const { sim, view, soldier } = this.game, u = soldier.unit, box = $('signs');
    // What hacking has turned up is marked from overhead too.
    const found = [
      ...(sim.knows('A', 'sources') ? sim.buildings('B', 'projector').map((b) => ({ x: b.x, z: b.z, y: 3.6, name: b.up ? 'Projector' : 'Projector, down', team: 'B' })) : []),
      ...(sim.knows('A', 'power') ? sim.buildings('B', 'reactor').map((b) => ({ x: b.x, z: b.z, y: 3.4, name: 'Power plant', team: 'B' })) : []),
    ];
    const marks = !u ? found : sim.mission ? sim.mission.marks() : [...found, ...sim.points.map((p) => ({ x: p.x, z: p.z, y: 3, name: p.name, team: p.owner })),
      { ...sim.teams.B.hq, y: 5.5, name: 'Their base', team: 'B' }];
    while (box.children.length > marks.length) box.lastChild.remove();
    while (box.children.length < marks.length) box.append(document.createElement('span'));
    const taken = [];
    marks.forEach((m, i) => {
      const el = box.children[i], at = view.toScreen(m.x, m.y, m.z), d = u ? Math.hypot(m.x - u.x, m.z - u.z) : 99;
      el.hidden = !at || at.x < 0 || at.x > innerWidth || at.y < 0 || d < 7;
      if (el.hidden) return;
      let y = Math.max(76, at.y);
      for (let n = 0; n < 5; n++) { const hit = taken.find((q) => Math.abs(q.x - at.x) < 125 && Math.abs(q.y - y) < 17); if (!hit) break; y = hit.y - 18; }
      taken.push({ x: at.x, y });
      el.style.transform = `translate(${at.x}px, ${y}px) translate(-50%, -100%)`;
      el.style.color = m.team === 'A' ? '#4ade80' : m.team === 'B' ? '#f87171' : '#dcdce6';
      const label = u ? `${m.name} ${Math.round(d)}m` : m.name;
      if (el.textContent !== label) el.textContent = label;
    });
  }

  drawMap() {
    const { sim, view, command } = this.game, g = this.map, n = 200, k = n / (HALF * 2);
    const X = (v) => (v + HALF) * k;
    g.clearRect(0, 0, n, n);
    g.fillStyle = '#7d64b8';
    for (const p of sim.plateaus) g.fillRect(X(p.x - p.w / 2), X(p.z - p.d / 2), p.w * k, p.d * k);
    for (const b of sim.belts) {
      g.strokeStyle = paint(b.team); g.lineWidth = 2;
      g.beginPath(); g.moveTo(X(b.x1), X(b.z1)); g.lineTo(X(b.x2), X(b.z2)); g.stroke();
    }
    for (const l of sim.loot) { g.fillStyle = '#fff'; g.fillRect(X(l.x) - 1.5, X(l.z) - 1.5, 3, 3); }
    g.fillStyle = '#5a4a86';
    for (const o of sim.obstacles) g.fillRect(X(o.x - o.w / 2), X(o.z - o.d / 2), o.w * k, o.d * k);
    g.fillStyle = '#f9a23c';
    for (const h of sim.heaps) if (h.left > 0) { g.beginPath(); g.arc(X(h.x), X(h.z), 1.5 + 2.5 * (h.left / h.full), 0, 7); g.fill(); }
    for (const p of sim.points) {
      g.strokeStyle = paint(p.owner);
      g.lineWidth = 2;
      g.beginPath(); g.arc(X(p.x), X(p.z), 7, 0, 7); g.stroke();
    }
    for (const team of ['A', 'B']) {
      for (const p of sim.buildings(team, 'projector')) {
        if (!p.up) continue;
        g.fillStyle = team === 'A' ? '#22c55e22' : '#ef444422';
        g.beginPath(); g.arc(X(p.x), X(p.z), p.def.cover * k, 0, 7); g.fill();
      }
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
      ['drop', 'Pick anyone and press Drop in to become them'],
    ] : [
      ['build', 'Press B then 1, and click clear ground by your base to build a workshop'],
      ['select', 'Drag a box around your soldiers, or press E for everyone'],
      ['send', 'Right-click a ringed scrap point to take it'],
      ['train', 'Press R to train a Saboteur, or Q for another Scavenger to bring in scrap'],
      ['drop', 'Middle-click one of your soldiers to become them'],
    ];
    this.show();
  }
  did(what) { if (!this.done.has(what)) { this.done.add(what); this.show(); } }
  show() { text('tip', this.list.find(([k]) => !this.done.has(k))?.[1] ?? ''); }
}
