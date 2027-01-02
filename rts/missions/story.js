// Shows a mission's objectives and dialogue. Quiet in an ordinary battle.
const $ = (id) => document.getElementById(id);

export class Story {
  reset(sim) {
    this.shown = null;
    this.until = 0;
    $('line').hidden = true;
    $('goals').hidden = !sim.mission;
    if (!sim.mission) return;
    $('goal-title').textContent = 'Objectives';
    $('goal-list').replaceChildren(...sim.mission.goals.map((g) => {
      const li = document.createElement('li');
      li.textContent = g.text;
      return li;
    }));
  }

  update(sim) {
    const m = sim.mission;
    if (!m) return;
    m.goals.forEach((g, i) => $('goal-list').children[i].classList.toggle('done', g.done));
    if (this.shown && sim.time < this.until) return;
    const next = m.lines.shift();
    if (!next && !this.shown) return;
    this.shown = next ?? null;
    $('line').hidden = !next;
    if (!next) return;
    this.until = sim.time + next.time;
    $('line').classList.toggle('foe', next.foe);
    $('speaker').textContent = next.who;
    $('words').textContent = next.text;
  }
}
