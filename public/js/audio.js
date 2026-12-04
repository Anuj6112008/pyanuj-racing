/* PYANUJ RACING — original synthesised audio (WebAudio).
 * Engine (rpm-mapped oscillators), tyre skid, collision, nitro whoosh,
 * countdown beeps, finish jingle and UI clicks. No external files required;
 * CC0 samples may be layered in later (see ASSET_MANIFEST.md). */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volume = 0.7;
    this._engineOn = false;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    // ---- engine ----
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 1400;
    engineFilter.Q.value = 2.4;
    this.engineFilter = engineFilter;

    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 60;
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.osc2.frequency.value = 61.5;
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.35;

    this.osc1.connect(engineFilter);
    this.osc2.connect(osc2Gain).connect(engineFilter);
    engineFilter.connect(this.engineGain).connect(this.master);
    this.osc1.start();
    this.osc2.start();

    // intake noise
    const noiseBuf = this._noiseBuffer(2);
    this.noiseSrc = ctx.createBufferSource();
    this.noiseSrc.buffer = noiseBuf;
    this.noiseSrc.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 900;
    noiseFilter.Q.value = 0.8;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    this.noiseSrc.connect(noiseFilter).connect(this.noiseGain).connect(this.master);
    this.noiseSrc.start();
    this.noiseFilter = noiseFilter;

    // ---- skid ----
    this.skidSrc = ctx.createBufferSource();
    this.skidSrc.buffer = noiseBuf;
    this.skidSrc.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'highpass';
    skidFilter.frequency.value = 1600;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSrc.connect(skidFilter).connect(this.skidGain).connect(this.master);
    this.skidSrc.start();

    // ---- nitro loop ----
    this.nitroSrc = ctx.createBufferSource();
    this.nitroSrc.buffer = noiseBuf;
    this.nitroSrc.loop = true;
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 3200;
    nitroFilter.Q.value = 1.4;
    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0;
    this.nitroSrc.connect(nitroFilter).connect(this.nitroGain).connect(this.master);
    this.nitroSrc.start();

    this.ready = true;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /**
   * @param {number} dt
   * @param {{rpm:number, throttle:number, speedRatio:number, drifting:number, boosting:boolean}} s
   */
  update(dt, s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // rpm 0..1 -> 35..340 Hz fundamental
    const freq = 34 + s.rpm * 300 + (s.throttle || 0) * 18;
    this.osc1.frequency.setTargetAtTime(freq, t, 0.05);
    this.osc2.frequency.setTargetAtTime(freq * 1.007 + 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(700 + s.rpm * 3600 + (s.throttle || 0) * 700, t, 0.08);

    const load = 0.05 + (s.throttle || 0) * 0.24 + s.rpm * 0.1;
    this.engineGain.gain.setTargetAtTime(load, t, 0.07);
    this.noiseGain.gain.setTargetAtTime(0.01 + (s.throttle || 0) * 0.05, t, 0.1);
    this.noiseFilter.frequency.setTargetAtTime(600 + s.rpm * 2400, t, 0.1);

    this.skidGain.gain.setTargetAtTime(Math.min(0.3, (s.drifting || 0) * 0.3), t, 0.06);
    this.nitroGain.gain.setTargetAtTime(s.boosting ? 0.16 : 0, t, 0.08);
  }

  muteEngine() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(0, t, 0.1);
    this.nitroGain.gain.setTargetAtTime(0, t, 0.1);
    this.noiseGain.gain.setTargetAtTime(0, t, 0.1);
  }

  beep(high = false) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = high ? 990 : 550;
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.3);
  }

  collision(force = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const f = Math.min(1, force / 18);
    // thump
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(160 + f * 120, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.22);
    g.gain.setValueAtTime(0.5 * f, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.32);
    // crash noise
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.4);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(4200, t);
    flt.frequency.exponentialRampToValueAtTime(400, t + 0.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.4 * f, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(flt).connect(ng).connect(this.master);
    src.start(t);
  }

  nitroStart() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.5);
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(600, t);
    flt.frequency.exponentialRampToValueAtTime(5200, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t);
  }

  jingle(win = true) {
    if (!this.ready) return;
    const notes = win ? [523, 659, 784, 1047, 1319] : [392, 370, 349, 330];
    const ctx = this.ctx;
    notes.forEach((n, i) => {
      const t = ctx.currentTime + i * 0.13;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = n;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.55);
    });
  }

  click() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = 720;
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.08);
  }
}
