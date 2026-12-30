import { BEAT, PROG, chordAtBeat, TOTAL_BEATS, SONG_END_BEAT } from './chart.js';

// Procedural layered soundtrack. Every city you celebrate adds its own instrument,
// so the music grows from a soft pad into a full world-party band.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class MusicEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.playing = false;
    this.layers = new Set();
    this.startTime = 0;
    this.nextStep = 0;
    this.hiss = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      this.master.connect(comp);
      comp.connect(ctx.destination);
      this.music = ctx.createGain();
      this.music.gain.value = 0.62;
      this.music.connect(this.master);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.9;
      this.sfx.connect(this.master);
      // reverb
      const len = Math.floor(ctx.sampleRate * 2.2);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      this.verb = ctx.createConvolver();
      this.verb.buffer = ir;
      this.verbIn = ctx.createGain();
      this.verbIn.gain.value = 0.32;
      this.verbIn.connect(this.verb);
      this.verb.connect(this.master);
      // noise
      const nl = Math.floor(ctx.sampleRate * 1.5);
      this.noise = ctx.createBuffer(1, nl, ctx.sampleRate);
      const nd = this.noise.getChannelData(0);
      for (let i = 0; i < nl; i++) nd[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  get latency() {
    if (!this.ctx) return 0;
    return Math.min(0.12, (this.ctx.outputLatency || 0) || (this.ctx.baseLatency || 0));
  }

  start() {
    this.ensure();
    this.layers.clear();
    this.startTime = this.ctx.currentTime + 0.15;
    this.nextStep = 0;
    this.playing = true;
  }

  stop() {
    this.playing = false;
    this.stopHiss();
  }

  songTime() {
    if (!this.ctx || !this.playing) return 0;
    return this.ctx.currentTime - this.startTime - this.latency;
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.03);
    return this.muted;
  }

  unlock(i) { this.layers.add(i); }

  // -------------------------------------------------------------------------
  tick() {
    if (!this.playing || !this.ctx) return;
    const ahead = this.ctx.currentTime + 0.2;
    const stepDur = BEAT / 4;
    while (this.startTime + this.nextStep * stepDur < ahead) {
      if (this.nextStep >= TOTAL_BEATS * 4) break;
      this._step(this.nextStep, this.startTime + this.nextStep * stepDur);
      this.nextStep++;
    }
  }

  _env(g, t, a, peak, dur, rel = 0.08) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(0.0001, t + Math.max(a, dur), rel);
  }

  _osc(type, freq, t, dur, peak, dest, a = 0.005, rel = 0.08, detune = 0) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.value = detune;
    this._env(g, t, a, peak, dur, rel);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + rel * 6 + 0.05);
    return { o, g };
  }

  _noise(t, dur, peak, filterType, freq, q, dest, rel = 0.04) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    this._env(g, t, 0.002, peak, dur, rel);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.0);
    s.stop(t + dur + rel * 6 + 0.05);
    return { s, f, g };
  }

  _lp(freq, q = 0.7, dest = this.music) {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
    f.connect(dest);
    return f;
  }

  _step(step, t) {
    const beat = step / 4;
    const s16 = step % 16;
    const inFinale = beat >= SONG_END_BEAT;
    const finalBar = beat >= TOTAL_BEATS - 8;
    const chord = finalBar ? { root: 48, tones: [0, 4, 7] } : chordAtBeat(beat);
    const L = (i) => inFinale || this.layers.has(i);
    const M = this.music;

    // ---- base: kick, sub, pad, soft hats ----
    if (step % 4 === 0 && !(finalBar && beat > TOTAL_BEATS - 4)) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(beat < 4 ? 0.25 : 0.5, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g); g.connect(M);
      o.start(t); o.stop(t + 0.26);
    }
    if (s16 === 0) {
      const dur = finalBar ? BEAT * 7 : BEAT * 3.9;
      const lp = this._lp(finalBar ? 2400 : 1300, 0.6);
      lp.connect(this.verbIn);
      for (const tn of chord.tones) {
        for (const dt of [-8, 8]) this._osc('sawtooth', mtof(chord.root + tn), t, dur, finalBar ? 0.05 : 0.032, lp, 0.25, 0.4, dt);
      }
      this._osc('sine', mtof(chord.root - 12), t, BEAT * 1.8, 0.2, M, 0.01, 0.1);
    }
    if (s16 === 8) this._osc('sine', mtof(chord.root - 12), t, BEAT * 1.6, 0.16, M, 0.01, 0.1);
    if (beat >= 4 && step % 4 === 2) this._noise(t, 0.03, 0.06, 'highpass', 8000, 0.7, M);

    // ---- 0 Auckland: glassy bell arpeggio eighths ----
    if (L(0) && step % 2 === 0) {
      const tn = chord.tones[(step / 2) % 3];
      const oct = (step / 2) % 6 >= 3 ? 24 : 12;
      this._bell(mtof(chord.root + tn + oct), t, 0.045, 0.35, this.verbIn);
    }
    // ---- 1 Sydney: bouncy bassline ----
    if (L(1) && [0, 3, 6, 8, 11, 14].includes(s16)) {
      const n = [0, 0, 7, 0, 12, 7][[0, 3, 6, 8, 11, 14].indexOf(s16)];
      const lp = this._lp(700, 4);
      this._osc('sawtooth', mtof(chord.root - 12 + n), t, BEAT * 0.35, 0.13, lp, 0.004, 0.05);
    }
    // ---- 2 Tokyo: koto plucks (pentatonic) ----
    if (L(2) && [2, 7, 10, 13].includes(s16)) {
      const penta = [0, 2, 4, 7, 9];
      const n = 72 + penta[(step * 3) % 5];
      this._pluck(mtof(n), t, 0.09);
    }
    // ---- 3 Dubai: claps + shaker ----
    if (L(3)) {
      if (s16 === 4 || s16 === 12) {
        for (let k = 0; k < 3; k++) this._noise(t + k * 0.009, 0.012, 0.16, 'bandpass', 1500, 1.2, M, 0.03);
        this._noise(t + 0.03, 0.06, 0.1, 'bandpass', 1300, 1, this.verbIn, 0.06);
      }
      if (step % 2 === 1) this._noise(t, 0.02, 0.045, 'highpass', 6000, 1, M, 0.02);
    }
    // ---- 4 Paris: off-beat chord stabs ----
    if (L(4) && step % 4 === 2) {
      const lp = this._lp(1800, 1);
      for (const tn of chord.tones) this._osc('square', mtof(chord.root + 12 + tn), t, 0.08, 0.025, lp, 0.003, 0.05);
    }
    // ---- 5 London: warm brass counter-line ----
    if (L(5) && (s16 === 0 || s16 === 10)) {
      const n = chord.root + 12 + chord.tones[s16 === 0 ? 1 : 2];
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(500, t);
      lp.frequency.linearRampToValueAtTime(2200, t + 0.12);
      lp.frequency.setTargetAtTime(900, t + 0.2, 0.2);
      lp.connect(M); lp.connect(this.verbIn);
      for (const dt of [-6, 6]) this._osc('sawtooth', mtof(n), t, s16 === 0 ? BEAT * 2.2 : BEAT * 1.2, 0.05, lp, 0.04, 0.12, dt);
    }
    // ---- 6 Rio: agogo / samba bells ----
    if (L(6) && [0, 3, 6, 10, 12, 14].includes(s16)) {
      const hi = s16 === 3 || s16 === 10 || s16 === 14;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = hi ? 1800 : 1250; bp.Q.value = 6;
      bp.connect(M);
      this._osc('square', hi ? 900 : 620, t, 0.05, 0.06, bp, 0.002, 0.04);
    }
    // ---- 7 New York: lead hook ----
    if (L(7)) {
      const hook = [[0, 12, 3], [3, 14, 1], [4, 16, 3], [8, 19, 2], [10, 16, 2], [12, 14, 2], [14, 12, 2]];
      for (const [st, deg, len] of hook) {
        if (s16 === st) {
          const scale = [0, 2, 4, 5, 7, 9, 11];
          const n = 60 + (deg >= 12 ? 12 : 0) + scale[deg % 7] + (deg >= 19 ? 12 : 0);
          const fit = this._fitToChord(n, chord);
          const lp = this._lp(2600, 1.2);
          lp.connect(this.verbIn);
          for (const dt of [-10, 10]) this._osc('sawtooth', mtof(fit), t, BEAT * len * 0.25 * 0.95, 0.04, lp, 0.01, 0.08, dt);
          this._osc('square', mtof(fit), t, BEAT * len * 0.25 * 0.95, 0.015, lp, 0.01, 0.08);
        }
      }
    }
    // ---- 8 San Francisco: sparkling 16th arp ----
    if (L(8)) {
      const seq = [0, 1, 2, 1];
      const tn = chord.tones[seq[step % 4]];
      const oct = 24 + (Math.floor(step / 4) % 2) * 12;
      this._osc('triangle', mtof(chord.root + tn + oct), t, 0.06, 0.028, this.verbIn, 0.002, 0.05);
      this._osc('triangle', mtof(chord.root + tn + oct), t, 0.06, 0.02, M, 0.002, 0.05);
    }
    // ---- 9 Honolulu: steel drum ----
    if (L(9) && [0, 3, 6, 9, 12].includes(s16)) {
      const n = chord.root + 12 + chord.tones[[0, 3, 6, 9, 12].indexOf(s16) % 3] + (s16 === 12 ? 12 : 0);
      this._steel(mtof(n), t);
    }
    // ---- finale crash on downbeats ----
    if (inFinale && s16 === 0 && !finalBar) this._noise(t, 0.6, 0.12, 'highpass', 5000, 0.5, this.verbIn, 0.4);
    if (finalBar && s16 === 0 && beat === TOTAL_BEATS - 8) {
      this._noise(t, 1.6, 0.18, 'highpass', 4000, 0.5, this.verbIn, 0.9);
      for (const n of [60, 64, 67, 72, 76]) this._bell(mtof(n + 12), t + 0.02, 0.05, 2.0, this.verbIn);
    }
  }

  _fitToChord(n, chord) {
    const pcs = chord.tones.map((x) => (chord.root + x) % 12);
    const pc = ((n % 12) + 12) % 12;
    if (pcs.includes(pc)) return n;
    for (const d of [1, -1, 2, -2]) if (pcs.includes(((pc + d) % 12 + 12) % 12)) return n + d;
    return n;
  }

  _bell(freq, t, peak, dur, dest) {
    const ctx = this.ctx;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    const g = ctx.createGain();
    car.type = 'sine'; mod.type = 'sine';
    car.frequency.value = freq;
    mod.frequency.value = freq * 3.5;
    mg.gain.setValueAtTime(freq * 2.2, t);
    mg.gain.exponentialRampToValueAtTime(freq * 0.05, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    mod.connect(mg); mg.connect(car.frequency);
    car.connect(g); g.connect(dest); g.connect(this.music);
    car.start(t); mod.start(t);
    car.stop(t + dur + 0.4); mod.stop(t + dur + 0.4);
  }

  _pluck(freq, t, peak) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(600, t + 0.25);
    lp.connect(this.music); lp.connect(this.verbIn);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq * 1.01, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g); g.connect(lp);
    o.start(t); o.stop(t + 0.5);
  }

  _steel(freq, t) {
    for (const [mul, pk, dur] of [[1, 0.07, 0.5], [2.0, 0.035, 0.3], [3.01, 0.02, 0.18]]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq * mul;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(pk, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.music); g.connect(this.verbIn);
      o.start(t); o.stop(t + dur + 0.05);
    }
  }

  // ---------------------------------------------------------------- SFX ----
  hit(pitch, judge) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.005;
    const bright = judge === 'PERFECT' ? 1 : judge === 'GREAT' ? 0.8 : 0.6;
    this._bell(mtof(pitch), t, 0.16 * bright, 0.6, this.verbIn);
    this._osc('triangle', mtof(pitch), t, 0.12, 0.09 * bright, this.sfx, 0.003, 0.06);
    this.boom(t + 0.01, 0.8 * bright);
  }

  boom(t, amt = 1) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.32 * amt, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + 0.5);
    this._noise(t, 0.08, 0.12 * amt, 'lowpass', 900, 0.7, this.sfx, 0.08);
    const n = 6 + Math.floor(Math.random() * 6);
    for (let k = 0; k < n; k++) {
      const tt = t + 0.25 + Math.random() * 0.7;
      this._noise(tt, 0.006, 0.05 * amt * Math.random(), 'highpass', 3000 + Math.random() * 3000, 1, this.sfx, 0.01);
    }
  }

  miss() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noise(t, 0.18, 0.08, 'bandpass', 900, 2, this.sfx, 0.06);
    n.f.frequency.setValueAtTime(1100, t);
    n.f.frequency.exponentialRampToValueAtTime(260, t + 0.2);
  }

  whoosh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this._noise(t, 0.22, 0.14, 'bandpass', 500, 3, this.sfx, 0.05);
    n.f.frequency.setValueAtTime(400, t);
    n.f.frequency.exponentialRampToValueAtTime(4200, t + 0.22);
  }

  startHiss() {
    if (!this.ctx || this.hiss) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.05);
    s.connect(f); f.connect(g); g.connect(this.sfx);
    s.start(t);
    this.hiss = { s, g };
  }

  stopHiss() {
    if (!this.hiss || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss.g.gain.setTargetAtTime(0.0001, t, 0.03);
    this.hiss.s.stop(t + 0.2);
    this.hiss = null;
  }

  cityLit() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    [72, 76, 79, 84].forEach((n, k) => this._bell(mtof(n), t + k * 0.06, 0.07, 0.5, this.verbIn));
    // crowd cheer: band-passed noise with wobble
    const c = this._noise(t, 0.9, 0.05, 'bandpass', 1400, 0.9, this.sfx, 0.35);
    const lfo = this.ctx.createOscillator();
    const lg = this.ctx.createGain();
    lfo.frequency.value = 7; lg.gain.value = 0.02;
    lfo.connect(lg); lg.connect(c.g.gain);
    lfo.start(t); lfo.stop(t + 1.6);
  }

  cityDim() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._osc('triangle', mtof(57), t, 0.18, 0.06, this.sfx, 0.01, 0.1);
    this._osc('triangle', mtof(52), t + 0.16, 0.25, 0.06, this.sfx, 0.01, 0.12);
  }

  finaleBoom(delay = 0) {
    if (!this.ctx) return;
    this.boom(this.ctx.currentTime + delay, 1.2);
  }

  tap() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._osc('sine', 1400, t, 0.03, 0.03, this.sfx, 0.002, 0.03);
  }
}

export { PROG };
