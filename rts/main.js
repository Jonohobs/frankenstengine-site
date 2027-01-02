// Ties the parts together: loads, runs the clock, moves the camera between the two views.
import { Sim } from './sim.js';
import { createNav } from './nav.js';
import { View } from './view.js';
import { Command } from './command.js';
import { Soldier } from './soldier.js';
import { Hud, Tips } from './hud.js';
import { Sound } from './audio.js';
import { RULES, START, HACK, STEP, HEROES, UNITS, ALLY_PAY, TEAMS, SKIRMISH, POINT_INCOME, PERKS, ITEMS, LOOT, BELT } from './data.js';
import { MISSIONS } from './missions/index.js';
import { addMissionModels } from './missions/models.js';

const $ = (id) => document.getElementById(id);

class Game {
  constructor() {
    this.canvas = $('stage');
    this.touch = matchMedia('(pointer: coarse)').matches;
    document.body.classList.toggle('touch', this.touch);
    this.role = 'commander'; // or 'hero': the computer commands and you fight
    this.playing = false;
    this.clock = 0;
    this.blend = 1; // 0..1 along the swoop between overhead and first person
    this.sound = new Sound();
    this.view = new View(this.canvas);
    this.tips = new Tips(this.touch);
    this.command = new Command(this);
    this.soldier = new Soldier(this);
    this.hud = new Hud(this);
    addEventListener('resize', () => this.view.resize(innerWidth, innerHeight));
    this.view.resize(innerWidth, innerHeight);
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing) this.pause(); });
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey) return;
      if (e.code === 'KeyP' && (this.playing || this.paused)) this.paused ? this.resume() : this.pause();
      if (e.code === 'KeyM') this.mute();
      if (e.code === 'KeyJ' && this.playing && !this.soldier.unit) this.hud.orders();
    });
    $('start').addEventListener('click', () => this.begin('commander'));
    $('resume').addEventListener('click', () => this.resume());
    $('missions').append(...MISSIONS.map((m) => {
      const b = document.createElement('button');
      b.disabled = true;
      b.className = 'go';
      b.textContent = m.title;
      b.title = m.brief;
      b.addEventListener('click', () => this.begin('hero', m.hero, m));
      return b;
    }));
    $('heroes').append(...HEROES.A.map((type) => {
      const b = document.createElement('button'), d = UNITS[type], { move, power } = d.abilities;
      b.disabled = true;
      b.innerHTML = `<b>${d.name}</b><em>${d.role}</em><span>${d.blurb}</span><small>${move.name}, ${power.name}</small>`;
      b.addEventListener('click', () => this.begin('hero', type));
      return b;
    }));
  }

  async load() {
    await this.view.load((p) => { $('start').textContent = `Loading ${Math.round(p * 100)}%`; });
    addMissionModels(this.view);
    await this.newBattle();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
    $('start').textContent = 'Command the army';
    for (const b of document.querySelectorAll('#roles button')) b.disabled = false;
  }

  async newBattle(role = 'commander', mission = null) {
    const level = mission?.level ?? SKIRMISH;
    const nav = await createNav(level);
    this.sim?.nav.destroy();
    this.role = role;
    this.mission = mission;
    const helped = role === 'hero' && !mission;
    this.sim = new Sim({
      nav, seed: Math.floor(Math.random() * 1e9), level, ai: mission ? [] : helped ? ['A', 'B'] : ['B'], pay: { A: helped ? ALLY_PAY : 1 },
    });
    this.sim.practice = this.hud.practice;
    if (!mission) {
      this.sim.setRule('A', RULES[1]);
      // Your soldiers march by themselves unless you say otherwise.
      for (const type of TEAMS.A.trains) if (!UNITS[type].worker) this.sim.setHabit('A', type, { idle: 'march' });
      for (const [type, habit] of Object.entries(this.hud.habits)) if (this.sim.kinds('A').includes(type)) this.sim.setHabit('A', type, habit);
    }
    this.view.bind(this.sim);
    this.hud.reset(this.sim);
    this.command.look(START.rally.x - 7, START.rally.z + 6);
    this.command.groups = {};
    this.command.unplan();
    this.clock = 0;
    this.alarm = undefined;
    this.paused = false;
    this.soldier.exit();
  }

  async begin(role, hero, mission = null) {
    this.sound.wake();
    $('screen').hidden = true;
    if (role !== this.role || this.used || mission) await this.newBattle(role, mission);
    this.used = true;
    this.hero = hero;
    $('hud').hidden = false;
    document.body.classList.toggle('ground', role === 'hero');
    document.body.classList.toggle('mission', !!mission);
    this.playing = true;
    if (role === 'hero') this.join(this.sim.army('A').find((u) => u.type === hero));
  }

  pause() {
    if (!this.playing || this.sim.winner) return;
    if (this.soldier.unit && this.role === 'commander') this.stepOut();
    if (this.soldier.unit) this.soldier.letGo();
    this.playing = false;
    this.paused = true;
    document.exitPointerLock?.();
    this.card('Paused', 'Carry on, or start a new battle.', true);
  }

  resume() {
    this.paused = false;
    this.playing = true;
    this.last = performance.now();
    $('screen').hidden = true;
    if (this.soldier.unit) this.soldier.grab();
  }

  mute() {
    this.sound.on = !this.sound.on;
    $('sound').textContent = this.sound.on ? 'Sound on' : 'Sound off';
    $('sound').ariaPressed = this.sound.on;
  }

  card(title, blurb, resumable = false) {
    $('title').textContent = title;
    $('blurb').textContent = blurb;
    $('resume').hidden = !resumable;
    $('screen').hidden = false;
    $(resumable ? 'resume' : 'start').focus({ preventScroll: true });
  }

  say(message) { this.hud.say(message); }

  train(type) {
    if (!this.playing) return;
    const no = this.sim.train('A', type);
    if (no) return this.refuse(no, type);
    this.sound.play('coin', { volume: 0.5 });
    this.tips.did('train');
  }

  /** Say why something can't be built or trained. */
  refuse(why, type) {
    const def = UNITS[type] ?? {}, name = (k) => (UNITS[k]?.name ?? k).toLowerCase();
    this.say({
      scrap: def.cost ? `Not enough scrap. A ${name(type)} costs ${def.cost}` : 'Not enough scrap',
      cap: 'Your army needs another depot before it can grow',
      full: 'Your army is as big as it gets',
      needs: `Build a ${def.needs && name(def.needs)} first`,
      building: `Build a ${name(Object.keys(UNITS).find((k) => UNITS[k].building && UNITS[k].trains?.includes(type)) ?? 'hq')} first`,
      workers: 'You need a worker to build that',
      intel: 'Break all four of their codes first',
      none: 'They have no shields to trip',
      blocked: 'No room there. Buildings need clear ground all round',
      length: `A belt is ${BELT.min} to ${BELT.max} metres long`,
      flat: 'A belt needs flat, open ground all the way',
    }[why] ?? "You can't do that now");
  }

  /** Send what this one is carrying to a comrade. */
  sendLoot(id) {
    const no = this.sim.send(id);
    if (!no) return this.sound.play('confirm', { volume: 0.6 });
    this.say({
      nothing: 'Nothing to send', nobody: 'No hero has room for it', nodepot: 'No depot to call a courier from',
      coming: 'A courier is already on the way', scrap: `A courier costs ${LOOT.courier} scrap`,
    }[no]);
  }

  /** Use everything the listening post found to knock their shields out. */
  trip() {
    if (!this.playing) return;
    const no = this.sim.trip('A');
    if (no === 'scrap') this.say(`Tripping their shields costs ${HACK.tripCost} scrap`);
    else if (no) this.refuse(no);
  }

  /** Hold position, or take down the selected building. */
  stop() {
    const { sim, view, command } = this, b = command.building;
    if (!b) return sim.orderStop([...view.selected]);
    if (!sim.scrap(b.id)) this.say("Your headquarters stays where it is");
  }

  // ---- in and out of a soldier ----

  dropIn(pointed) {
    const { sim, view } = this;
    if (!this.playing || this.soldier.unit) return;
    // Whoever is under the cursor, or else the best of the selection.
    const under = pointed ? view.unitAt(pointed.x, pointed.y, (u) => u.team === 'A' && u.def.hands) : null;
    const squad = (under ? [under] : [...view.selected].map((id) => sim.units.get(id))).filter((u) => u?.def.hands && !sim.pilots.has(u.id));
    if (!squad.length) { this.say(this.touch ? 'Select a soldier first' : 'Point at a soldier, or select one'); return; }
    const foes = [...sim.units.values()].filter((u) => u.team === 'B');
    const near = (u) => Math.min(...foes.map((f) => Math.hypot(f.x - u.x, f.z - u.z)));
    const u = squad.length === 1 ? squad[0] : squad.sort((a, b) => !!b.def.hero - !!a.def.hero || near(a) - near(b))[0]; // heroes first, then whoever's closest to the fight
    this.join(u);
    this.tips.did('drop');
  }

  join(u, swap = false) {
    if (!u || !this.sim.possess(u.id)) return;
    const { yaw } = this.soldier;
    if (swap) { this.sim.release(this.soldier.id); if (this.soldier.gun) this.soldier.gun.visible = false; }
    this.from = this.pose;
    this.blend = 0;
    this.soldier.enter(u.id, swap ? yaw : undefined);
    if (this.mission) this.soldier.rally(); // a mission squad is always at your heels
    this.say(`You are ${u.def.hero ? u.def.name : `a ${u.def.name}`}`);
    this.sound.play('dash', { volume: 0.7 });
  }

  /** The player asked to stop being this unit. A hero player has nowhere else to be, so that pauses. */
  leave() {
    if (this.role === 'hero') this.pause(); else this.stepOut();
  }

  stepOut(fell) {
    const u = this.soldier.unit;
    this.from = this.pose;
    this.blend = 0;
    this.view.hidden = null;
    this.sim.release(this.soldier.id);
    this.soldier.exit();
    this.command.look(u?.x ?? this.from.x, u?.z ?? this.from.z);
    if (fell && this.role === 'commander') this.say('They fell. Pick someone else');
    else if (fell && this.sim.army('A').some((v) => v.type === this.hero)) this.say('They fell. Back to your hero');
    else if (fell) this.say(this.mission ? 'You fell. The Saboteurs are dragging you clear' : 'You fell. Back in a moment');
    else this.sound.play('dash', { volume: 0.5, rate: 0.8 });
  }

  // ---- the loop ----

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { sim, view } = this;
    const live = this.playing && !sim.winner;
    if (live) {
      this.command.update(dt);
      if (this.role === 'hero' && !this.soldier.unit) this.wait();
      this.clock += dt;
      while (this.clock >= STEP) {
        this.clock -= STEP;
        for (const u of sim.units.values()) { u.px = u.x; u.py = u.y; u.pz = u.z; }
        this.soldier.step();
        const inside = this.soldier.id;
        sim.step(STEP);
        for (const e of sim.drain()) this.hear(e, inside);
        if (inside && !this.soldier.unit) this.stepOut(true);
        if (sim.winner) break;
      }
    }
    // Once it's over, let the wreckage settle.
    view.plan(this.command.ghost);
    view.frame(live || sim.winner ? dt : 0, live ? this.clock / STEP : 1, now / 1000);
    this.aim(dt);
    this.hud.update();
    view.render();
  }

  /** A fallen hero watches from above until they're back. */
  wait() {
    const h = this.sim.fallen.find((f) => f.type === this.hero && f.team === 'A');
    if (h && this.mission) this.hud.say(`On your feet in ${Math.ceil(h.at - this.sim.time)}`);
    else if (h) this.hud.say(`Back in ${Math.ceil(h.at - this.sim.time)}`);
    else this.join(this.sim.army('A').find((u) => u.type === this.hero));
  }

  /** Put the camera where it belongs, swooping when the view changes. */
  aim(dt) {
    const { view, command, soldier } = this;
    const inside = !!soldier.unit;
    const goal = inside ? soldier.pose(dt) : command.pose();
    let p = goal;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.55);
      const k = this.blend * this.blend * (3 - 2 * this.blend), a = this.from;
      const turn = Math.atan2(Math.sin(goal.yaw - a.yaw), Math.cos(goal.yaw - a.yaw));
      p = { yaw: a.yaw + turn * k };
      for (const key of ['x', 'y', 'z', 'pitch', 'fov']) p[key] = a[key] + (goal[key] - a[key]) * k;
    }
    this.pose = p;
    view.eyes = soldier.unit ? soldier.id : null;
    view.hidden = inside && this.blend > 0.8 && soldier.back < 0.3 ? soldier.id : null;
    if (inside && this.blend < 0.8) soldier.gun.visible = false;
    const c = view.camera;
    c.position.set(p.x, p.y, p.z);
    c.rotation.set(p.pitch, p.yaw + Math.PI, 0, 'YXZ');
    if (c.fov !== p.fov) { c.fov = p.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
    const u = soldier.unit;
    if (u) view.light(u.x + Math.sin(p.yaw) * 14, u.z + Math.cos(p.yaw) * 14, 28);
    else view.light(command.x, command.z - command.zoom * 0.15, Math.max(24, Math.min(70, command.zoom * 1.25)));
    Object.assign(this.sound.ear, u ? { x: u.x, z: u.z, reach: 45 } : { x: command.x, z: command.z, reach: 25 + command.zoom });
  }

  /** Turn sim events into pictures, sounds and words. */
  hear(e, inside) {
    const { sim, view, sound } = this;
    const mine = e.id === inside;
    const at = view.units.get(e.id);
    view.event(e, mine && e.hands ? this.soldier.muzzle() : null);
    if (e.type === 'shot') {
      const heavy = e.unit === 'breaker' || e.unit === 'warden';
      sound.play(e.unit === 'stalker' || e.unit === 'luddite' ? 'hit' : 'shoot', { at: mine ? null : at, volume: mine ? 0.55 : 0.3, rate: heavy ? 0.6 : e.team === 'A' ? 1 : 1.25 });
    } else if (e.type === 'blast') sound.play('impact', { at: e.at, volume: 0.6 });
    else if (e.type === 'swing') sound.play('dash', { at: mine ? null : at, volume: 0.35, rate: 1.4 });
    else if (e.type === 'warn') sound.play('boss', { at: mine ? null : e.at, volume: 0.8, rate: 1.6 });
    else if (e.type === 'hacked') { this.say(e.team === 'A' ? 'Barricade hacked: it covers your side now' : 'They hacked one of your barricades'); sound.play('ui', { volume: 0.7, rate: 0.7 }); }
    else if (e.type === 'beep') sound.play('ui', { at: e.at, volume: 0.8, rate: 2 });
    else if (e.type === 'fizzle') { if (mine) this.say('Your ultimate was interrupted'); }
    else if (e.type === 'ability') {
      const name = { song: 'level_up', lure: 'ui', decoys: 'dash', mend: 'level_up', rally: 'level_up', blast: 'impact', yank: 'dash', jam: 'boss', web: 'dash', thread: 'dash', heal: 'level_up', redact: 'downed' }[e.kind] ?? 'dash';
      sound.play(name, { at: mine ? null : at, volume: 0.7, rate: e.kind === 'thread' ? 1.5 : 1 });
    } else if (e.type === 'returned' && e.team === 'A' && this.role === 'commander') this.say(`${UNITS[e.unit].name} is back at base`);
    else if (e.type === 'hurt') {
      if (mine) { this.hud.pain(); sound.play('hurt', { volume: 0.5, gap: 0.25 }); }
      const hit = e.team === 'A' && sim.units.get(e.id);
      if (hit && (hit.def.building || hit.def.worker) && sim.time - (this.alarm ?? -99) > 20) {
        this.alarm = sim.time;
        this.say(hit.def.worker ? 'Your workers are under attack' : 'Your base is under attack');
        sound.play('downed', { volume: 0.8 });
      }
      if (e.by === inside && inside && e.team === 'B') sound.play('hit', { volume: 0.35 });
    } else if (e.type === 'died') {
      sound.play(sim.kind(e.unit).building || e.unit === 'breaker' || e.unit === 'warden' ? 'big_kill' : 'kill', { at: e, volume: 0.8 });
    } else if (e.type === 'captured') {
      const gain = PERKS[sim.points[e.point].perk];
      this.say(e.team === 'A' ? `${e.name} is yours: ${gain}, and +${POINT_INCOME} scrap a second` : `The Censorate took ${e.name}`);
      sound.play(e.team === 'A' ? 'level_up' : 'downed', { volume: 0.6 });
    } else if (e.type === 'wave') {
      this.say(e.team === 'B' ? 'A Censorate attack is on its way to your base' : 'Your commander is sending everyone at their base. Go with them');
      sound.play('boss', { volume: 0.6 });
    } else if (e.type === 'trained' && e.team === 'A') sound.play('confirm', { volume: 0.4 });
    else if (e.type === 'alarm') sound.play('boss', { volume: 0.6 });
    else if (e.type === 'silence') {
      this.say(e.left ? `Mast down. ${e.left} to go` : 'Dead air');
      sound.play('big_kill', { volume: 0.9, rate: 0.6 });
      sound.play('level_up', { volume: 0.7 });
    }
    else if (e.type === 'intel' && e.team === 'A') {
      this.say(INTERCEPTS[e.stage - 1]);
      sound.play('level_up', { volume: 0.5, rate: 1.3 });
    } else if (e.type === 'tripped') {
      this.say(e.team === 'A' ? `Their shields are down for ${HACK.tripTime} seconds. Go!` : 'The Censorate tripped your shields');
      sound.play('boss', { volume: 0.7 });
    } else if (e.type === 'layer') {
      this.say(e.team === 'A' ? 'One of your shields is down' : 'A shield layer is down');
      sound.play('downed', { volume: 0.6, rate: 1.3 });
    } else if (e.type === 'shielded') { if (e.by === inside && inside) sound.play('ui', { volume: 0.3, rate: 0.7 }); }
    else if (e.type === 'haul') sound.play('dash', { at, volume: 0.6, rate: 1.5 });
    else if (e.type === 'retreat' && e.team === 'A') {
      if (!this.explained) this.say(`${UNITS[sim.units.get(e.id)?.type]?.name ?? 'Someone'} is hurt and heading for the aid post`);
      this.explained = true;
    } else if (e.type === 'built' && e.team === 'A') {
      this.say(`${UNITS[e.unit].name} finished`);
      sound.play('level_up', { at: this.role === 'hero' ? at : null, volume: 0.5 });
    } else if (e.type === 'empty') this.say('A scrap heap has run out');
    else if (e.type === 'scrapped') sound.play('impact', { at: e, volume: 0.6 });
    else if (e.type === 'delivered' && e.team === 'A') {
      sound.play('coin', { at, volume: mine ? 0.5 : 0.12, gap: 0.5 });
      if (mine) this.say('Scrap delivered');
    }
    else if (e.type === 'picked' && mine) { this.say(`${ITEMS[e.item].name}: ${ITEMS[e.item].tip.toLowerCase()}. Z to use, B to send it on`); sound.play('coin', { volume: 0.8 }); }
    else if (e.type === 'used' && mine) sound.play('level_up', { volume: 0.6, rate: 1.4 });
    else if (e.type === 'parcel' && e.team === 'A') { this.say(`${sim.units.get(e.id)?.def.name} got the ${ITEMS[e.item].name.toLowerCase()}`); sound.play('level_up', { volume: 0.5 }); }
    else if (e.type === 'broke') { this.say(e.team === 'A' ? 'One of your belts is wrecked' : 'Their belt is wrecked'); sound.play('impact', { volume: 0.6 }); }
    else if (e.type === 'turned') { this.say(e.team === 'A' ? 'Belt turned: it runs your way now' : 'They turned one of your belts around'); sound.play('ui', { volume: 0.7, rate: 0.7 }); }
    else if (e.type === 'over') this.finish(e.winner);
  }

  /** The end of a campaign mission. */
  debrief(winner, at) {
    this.command.look(at.x, at.z);
    const won = winner === 'A', { won: after, lost } = this.mission;
    const time = $('clock').textContent, { killed } = this.sim.teams.A;
    setTimeout(() => {
      this.playing = false;
      this.card(won ? 'Mission complete' : 'Mission failed', `${won ? after : lost} ${time} on the clock, ${killed} destroyed, ${this.sim.recruits('A').length} still standing with you.`);
      $('missions').firstChild.focus({ preventScroll: true });
    }, 3500);
  }

  finish(winner) {
    const at = this.soldier.unit ?? this.command;
    if (this.soldier.unit) this.stepOut();
    if (this.mission) return this.debrief(winner, at);
    const hq = this.sim.teams[winner === 'A' ? 'B' : 'A'].hq;
    this.command.look(hq.x, hq.z);
    const { lost, killed } = this.sim.teams.A;
    const time = $('clock').textContent;
    setTimeout(() => {
      this.playing = false;
      this.card(winner === 'A' ? 'Victory' : 'Defeat',
        `${winner === 'A' ? "The Censorate's base is scrap." : 'The Censorate has edited you out.'} ${time} on the clock, ${killed} destroyed, ${lost} lost. Play again?`);
    }, 3500);
  }
}

const INTERCEPTS = [
  'Intercepted: now you can read how many shields they have',
  'Intercepted: their shield projectors are marked',
  'Intercepted: you can see what powers each shield',
  'Intercepted: you know the rule their shields follow. You can trip them',
];

const game = new Game();
globalThis.rts = game; // handy in the console, and used by the browser test
game.load().catch((err) => {
  console.error(err);
  $('start').textContent = "Couldn't load";
  $('blurb').textContent = 'The game needs WebGL and WebAssembly. Try a current version of Chrome, Edge, Firefox or Safari, or reload the page.';
});
