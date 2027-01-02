// Short sounds, quieter the further away they happen.
const NAMES = ['shoot', 'hit', 'hurt', 'kill', 'big_kill', 'confirm', 'coin', 'ui', 'downed', 'level_up', 'boss', 'impact', 'dash'];

export class Sound {
  constructor() { this.on = true; this.buffers = {}; this.last = {}; this.ear = { x: 0, z: 0, reach: 50 }; }

  /** Browsers only allow sound after a click, so this runs from the start button. */
  async wake() {
    if (this.ctx) return this.ctx.resume();
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(this.ctx.destination);
    await Promise.all(NAMES.map(async (n) => {
      try {
        const r = await fetch(`assets/sounds/${n}.mp3`);
        this.buffers[n] = await this.ctx.decodeAudioData(await r.arrayBuffer());
      } catch { /* the game plays fine without a sound */ }
    }));
  }

  play(name, { at, volume = 1, rate = 1, gap = 0.04 } = {}) {
    const buffer = this.buffers[name];
    if (!this.on || !buffer) return;
    const now = this.ctx.currentTime;
    if (now - (this.last[name] ?? -1) < gap) return;
    if (at) volume *= Math.max(0, 1 - Math.hypot(at.x - this.ear.x, at.z - this.ear.z) / this.ear.reach) ** 1.5;
    if (volume < 0.02) return;
    this.last[name] = now;
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    gain.gain.value = volume;
    src.connect(gain).connect(this.out);
    src.start();
  }
}
