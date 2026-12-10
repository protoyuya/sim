// 6-Band Real Recorded Engine Sample Resynthesizer (Gran Turismo / Assetto Corsa Style)
// Features: Dual-layer On-Throttle (Load) vs Off-Throttle (Coast) timbre crossfade + Custom .wav Drop-In Loader

const SAMPLE_URLS = [
  './assets/audio/loop_0.wav',
  './assets/audio/loop_1.wav',
  './assets/audio/loop_2.wav',
  './assets/audio/loop_3.wav',
  './assets/audio/loop_4.wav',
  './assets/audio/loop_5.wav',
];

const BAND_CENTERS = [0.06, 0.22, 0.40, 0.58, 0.78, 0.98];
const BAND_NATIVE_PITCH = [1.0, 1.36, 1.45, 1.57, 1.65, 1.73];

const ENGINE_SAMPLE_PROFILES = {
  s54:           { pitch: 1.02, bassDb: 2.0,  raspHz: 1480, raspDb: 5.5,  highDb: 2.5 },
  gt3_flat6:     { pitch: 1.16, bassDb: 1.0,  raspHz: 1850, raspDb: 3.5,  highDb: 4.5 },
  jz2_gte:       { pitch: 0.88, bassDb: 4.5,  raspHz: 1120, raspDb: 1.5,  highDb: 0.5 },
  coyote_v8:     { pitch: 0.78, bassDb: 6.5,  raspHz: 960,  raspDb: 2.5,  highDb: 1.0 },
  rotary_13b:    { pitch: 1.28, bassDb: -1.0, raspHz: 2100, raspDb: 6.0,  highDb: 4.0 },
  ferrari_f136:  { pitch: 1.26, bassDb: 0.5,  raspHz: 2050, raspDb: 4.5,  highDb: 5.5 },
  lexus_lfa_v10: { pitch: 1.38, bassDb: 0.0,  raspHz: 2350, raspDb: 4.8,  highDb: 6.5 },
  f1_v12_1995:   { pitch: 1.92, bassDb: -3.5, raspHz: 2900, raspDb: 5.5,  highDb: 7.5 },
  f1_v10_2004:   { pitch: 2.08, bassDb: -4.0, raspHz: 3200, raspDb: 6.5,  highDb: 8.5 },
  f1_v8_2012:    { pitch: 1.82, bassDb: -2.5, raspHz: 2650, raspDb: 7.0,  highDb: 7.0 },
  f1_v6_hybrid:  { pitch: 1.48, bassDb: 1.5,  raspHz: 1950, raspDb: 3.0,  highDb: 3.5 },
};

function makeSaturationCurve(amount = 2.2) {
  const n = 512;
  const curve = new Float32Array(n);
  const norm = Math.tanh(amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

export class SampleEngine {
  constructor(audioCtx) {
    this.ctx = audioCtx;
    this.loaded = false;
    this.loading = false;
    this.enabled = true;

    this.layers = []; // built-in 6-band layers
    this.customLayer = null; // optional user-dropped custom .wav loop { source, gain, name }
    this.customSampleName = null;

    this.busGain = this.ctx.createGain();
    this.busGain.gain.value = 0;

    // --- ON-THROTTLE (LOAD) TIMBRE CHAIN: saturated, punchy, full-bodied ---
    this.loadGain = this.ctx.createGain();
    this.loadGain.gain.value = 0.5;

    this.bassEq = this.ctx.createBiquadFilter();
    this.bassEq.type = 'lowshelf';
    this.bassEq.frequency.value = 140;

    this.raspEq = this.ctx.createBiquadFilter();
    this.raspEq.type = 'peaking';
    this.raspEq.Q.value = 2.2;

    this.highEq = this.ctx.createBiquadFilter();
    this.highEq.type = 'highshelf';
    this.highEq.frequency.value = 2800;

    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = makeSaturationCurve(1.8);
    this.shaper.oversample = '2x';

    // --- OFF-THROTTLE (COAST / ENGINE-BRAKING) TIMBRE CHAIN: hollow vacuum overrun ---
    this.coastGain = this.ctx.createGain();
    this.coastGain.gain.value = 0.5;

    this.coastHp = this.ctx.createBiquadFilter();
    this.coastHp.type = 'highpass';
    this.coastHp.frequency.value = 135;

    this.coastRes = this.ctx.createBiquadFilter();
    this.coastRes.type = 'bandpass';
    this.coastRes.frequency.value = 540;
    this.coastRes.Q.value = 1.1;

    this.coastLp = this.ctx.createBiquadFilter();
    this.coastLp.type = 'lowpass';
    this.coastLp.frequency.value = 1950;

    // Shared Muffler & 2D Listener Output Filter
    this.exhaustLp = this.ctx.createBiquadFilter();
    this.exhaustLp.type = 'lowpass';
    this.exhaustLp.frequency.value = 5000;
    this.exhaustLp.Q.value = 0.7;

    this.outputNode = this.ctx.createGain();
    this.outputNode.gain.value = 0.85;

    // Wire Load branch
    this.busGain.connect(this.loadGain);
    this.loadGain.connect(this.bassEq);
    this.bassEq.connect(this.raspEq);
    this.raspEq.connect(this.highEq);
    this.highEq.connect(this.shaper);
    this.shaper.connect(this.exhaustLp);

    // Wire Coast branch
    this.busGain.connect(this.coastGain);
    this.coastGain.connect(this.coastHp);
    this.coastHp.connect(this.coastRes);
    this.coastRes.connect(this.coastLp);
    this.coastLp.connect(this.exhaustLp);

    this.exhaustLp.connect(this.outputNode);
  }

  async load() {
    if (this.loaded || this.loading) return this.loaded;
    this.loading = true;
    try {
      const buffers = await Promise.all(
        SAMPLE_URLS.map(async (url) => {
          const resp = await fetch(url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);
          const arr = await resp.arrayBuffer();
          return await this.ctx.decodeAudioData(arr);
        })
      );

      for (let i = 0; i < buffers.length; i++) {
        const src = this.ctx.createBufferSource();
        src.buffer = buffers[i];
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0;
        src.connect(g);
        g.connect(this.busGain);
        src.start(0);
        this.layers.push({ source: src, gain: g, center: BAND_CENTERS[i] });
      }
      this.loaded = true;
      return true;
    } catch (err) {
      console.warn('SampleEngine failed to load .wav loops:', err);
      this.loaded = false;
      return false;
    } finally {
      this.loading = false;
    }
  }

  async loadCustomAudioFile(file) {
    const arr = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(arr);

    this.clearCustomSample();

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0.85;
    src.connect(g);
    g.connect(this.busGain);
    src.start(0);

    this.customLayer = { source: src, gain: g };
    this.customSampleName = file.name;
    this.loaded = true;
    return file.name;
  }

  clearCustomSample() {
    if (this.customLayer) {
      try {
        this.customLayer.source.stop();
        this.customLayer.source.disconnect();
        this.customLayer.gain.disconnect();
      } catch (_) {}
      this.customLayer = null;
      this.customSampleName = null;
    }
  }

  connect(dest) {
    this.outputNode.connect(dest);
  }

  applyConfig(physics) {
    const t = this.ctx.currentTime;
    const prof = ENGINE_SAMPLE_PROFILES[physics.config.engineId] || ENGINE_SAMPLE_PROFILES.s54;
    const muffler = physics.muffler;
    const headers = physics.headers;
    const midpipe = physics.midpipe;
    const listener = physics.listener;
    const diaScale = physics.config.pipeDiaScale || 1.0;

    const bassDb = prof.bassDb + (muffler.bassBoost - 1.0) * 14 + (diaScale - 1.0) * 8;
    this.bassEq.gain.setTargetAtTime(Math.max(-8, Math.min(12, bassDb)), t, 0.03);

    const turbDamp = physics.intake.forcedInduction === 'turbo' ? 0.55 : 1.0;
    const raspDb = prof.raspDb * headers.raspMult * midpipe.raspMult * turbDamp;
    this.raspEq.frequency.setTargetAtTime(prof.raspHz / Math.max(0.8, diaScale), t, 0.03);
    this.raspEq.gain.setTargetAtTime(Math.max(-4, Math.min(11, raspDb)), t, 0.03);

    const highDb = prof.highDb + (muffler.metallicRing - 0.4) * 7 + (headers.brightness - 1.0) * 5;
    this.highEq.gain.setTargetAtTime(Math.max(-6, Math.min(10, highDb)), t, 0.03);

    const lpHz = Math.min(midpipe.lowpassHz, muffler.lowpassHz, listener.listenerLpHz);
    this.exhaustLp.frequency.setTargetAtTime(Math.max(900, lpHz), t, 0.03);

    this.shaper.curve = makeSaturationCurve(Math.max(1.1, muffler.drive * 1.15));
  }

  update(physics, masterGain, muted) {
    if (!this.loaded) return;
    const t = this.ctx.currentTime;

    if (!this.enabled || muted || !physics.running) {
      this.busGain.gain.setTargetAtTime(0, t, 0.03);
      return;
    }

    const eng = physics.engine;
    const prof = ENGINE_SAMPLE_PROFILES[physics.config.engineId] || ENGINE_SAMPLE_PROFILES.s54;
    const listener = physics.listener;
    const lenScale = physics.config.runnerLenScale || 1.0;
    const diaScale = physics.config.pipeDiaScale || 1.0;

    const rpmNorm = Math.max(
      0,
      Math.min(1.12, (physics.rpm - eng.idleRpm) / Math.max(1000, eng.redlineRpm - eng.idleRpm))
    );

    const geoPitch = (1.08 - 0.08 * lenScale) * (1.06 - 0.06 * diaScale);
    const enginePitch = prof.pitch * geoPitch;

    const rpmRatio = Math.max(0.7, physics.rpm / Math.max(500, eng.idleRpm));
    const targetSweep = Math.pow(rpmRatio, 0.72);

    if (this.customLayer) {
      // Custom dropped .wav file takes over cleanly
      const rate = Math.max(0.4, Math.min(4.0, targetSweep * geoPitch));
      this.customLayer.source.playbackRate.setTargetAtTime(rate, t, 0.015);
      this.customLayer.gain.gain.setTargetAtTime(0.95, t, 0.02);
      for (const layer of this.layers) {
        layer.gain.gain.setTargetAtTime(0, t, 0.02);
      }
    } else {
      for (let i = 0; i < this.layers.length; i++) {
        const layer = this.layers[i];
        const dist = Math.abs(rpmNorm - layer.center);
        const bandWidth = 0.24;
        const weight = dist < bandWidth ? Math.cos((dist / bandWidth) * (Math.PI * 0.5)) : 0;
        const rate = Math.max(0.45, Math.min(4.0, (enginePitch * targetSweep) / BAND_NATIVE_PITCH[i]));
        layer.source.playbackRate.setTargetAtTime(rate, t, 0.015);
        layer.gain.gain.setTargetAtTime(weight * 0.85, t, 0.018);
      }
    }

    // Dual-layer On-Throttle (Load) vs Off-Throttle (Coast / Engine-Braking) smooth timbre crossfade!
    const loadMix = Math.max(0.15, Math.min(1.0, physics.load * 1.15));
    const coastMix = (1.0 - loadMix) * (0.55 + rpmNorm * 0.45);
    this.loadGain.gain.setTargetAtTime(loadMix, t, 0.02);
    this.coastGain.gain.setTargetAtTime(coastMix, t, 0.02);
    this.coastRes.frequency.setTargetAtTime(340 + rpmNorm * 1150, t, 0.025);

    const limiterMult = physics.limiterActive ? 0.14 : 1.0;
    const loadVol = 0.48 + physics.load * 0.62 + rpmNorm * 0.22;
    const exhaustMult = Math.min(1.4, listener.exhaustMix * 0.85 + listener.intakeMix * 0.18);
    const vol = masterGain * listener.gainTrim * physics.muffler.volumeMult * loadVol * exhaustMult * limiterMult * 0.92;

    this.busGain.gain.setTargetAtTime(Math.max(0, Math.min(1.8, vol)), t, 0.012);

    const baseLp = Math.min(physics.midpipe.lowpassHz, physics.muffler.lowpassHz, listener.listenerLpHz);
    const dynLp = Math.min(14000, baseLp * (0.72 + physics.load * 0.48 + rpmNorm * 0.25));
    this.exhaustLp.frequency.setTargetAtTime(Math.max(800, dynLp), t, 0.025);
  }
}
