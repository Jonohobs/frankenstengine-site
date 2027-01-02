// What every campaign mission needs: objectives, dialogue, and one-off triggers.
// Like the sim, it knows nothing about the screen: story.js shows it, tests run it headless.
export class Mission {
  constructor(sim) {
    this.sim = sim;
    this.goals = []; // { id, text, done }
    this.lines = []; // { who, text, foe, time }
    this.seen = new Set();
    this.timers = [];
  }

  /** Queue lines of dialogue: [who, text] pairs. Enemy speakers end in "!". */
  say(...lines) {
    for (const [who, text] of lines) {
      this.lines.push({ who: who.replace('!', ''), foe: who.endsWith('!'), text, time: 1.8 + text.length * 0.055 });
    }
  }

  /** Drop lines nobody has heard yet, so what's said next is about now. */
  hush() { this.lines.length = 0; }

  /** True the first time it's asked about a name, if the condition holds. */
  once(name, when = true) {
    if (!when || this.seen.has(name)) return false;
    this.seen.add(name);
    return true;
  }

  after(seconds, run) { this.timers.push({ at: this.sim.time + seconds, run }); }

  complete(id) { this.goals.find((g) => g.id === id).done = true; }

  squad(type, team, x, z, n = 1, spread = 2) {
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2, r = n > 1 ? spread : 0;
      return this.sim.spawn(type, team, x + Math.cos(a) * r, z + Math.sin(a) * r);
    });
  }

  update() {
    const due = this.timers.filter((t) => t.at <= this.sim.time);
    this.timers = this.timers.filter((t) => t.at > this.sim.time);
    for (const t of due) t.run();
    this.script();
  }

  script() {}
  /** Places to mark on the horizon: { x, y, z, name, team }. */
  marks() { return []; }
  /** Where a fallen hero gets up again, or null for nowhere. */
  wayBack(fallen) { return fallen; }
}
