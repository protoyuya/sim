// Dual-Bank Real Recorded Engine Sample Resynthesizer (Gran Turismo / Assetto Corsa Style)
// Bank A ("baritone"): 6-band deep baritone loops (loop_0..5.wav) -> V8, 2JZ-GTE, F1 V6 Hybrid
// Bank B ("screamer"): 4-band wide-range high-harmonic motorsport loops (sr_engine0/1/3/7.wav, 32->248 Hz!) -> S54, GT3, 458, LFA, Rotary, F1 V8/V10/V12
// Plus: On-Throttle (Load) vs Off-Throttle (Coast) timbre crossfade + Custom .wav Drop-In Loader

const SAMPLE_BANKS = {
  baritone: {
    urls: [
      './assets/audio/loop_0.wav',
      './assets/audio/loop_1.wav',
      './assets/audio/loop_2.wav',
      './assets/audio/loop_3.wav',
      './assets/audio/loop_4.wav',
      './assets/audio/loop_5.wav',
    ],
    centers: [0.06, 0.22, 0.40, 0.58, 0.78, 0.98],
    nativePitch: [1.0, 1.36, 1.45, 1.57, 1.65, 1.73],
    bandWidth: 0.21,
  },
  screamer: {
    urls: [
      './assets/audio/sr_engine0.wav',
      './assets/audio/sr_engine1.wav',
      './assets/audio/sr_engine3.wav',
      './assets/audio/sr_engine7.wav',
    ],
    // Exact FFT-measured fundamentals from tools/analyze_engine.py: 32.3, 64.6, 118.4, 247.6 Hz!
    centers: [0.05, 0.30, 0.62, 0.95],
    nativePitch: [1.0, 2.0, 3.66, 7.66],
    bandWidth: 0.27,
  },
};

const ENGINE_SAMPLE_PROFILES = {
  // Calibrated to real E46 M3 pull FFT: strong 188Hz body, huge 555Hz metallic bark peak, smooth >2.8kHz rolloff
  s54:           { bank: 'screamer', pitch: 1.04, bassDb: 3.5,  raspHz: 555,  raspDb: 6.5,  highDb: -1.5 },
  // Calibrated to real E92 M3 S65 pull FFT: deep 138Hz V8 growl, massive 450Hz bark, hot metallic top-end!
  s65_v8:        { bank: 'screamer', pitch: 0.94, bassDb: 5.5,  raspHz: 450,  raspDb: 6.2,  highDb: 4.5 },
  gt3_flat6:     { bank: 'screamer', pitch: 1.18, bassDb: 1.0,  raspHz: 1850, raspDb: 3.0,  highDb: 4.0 },
  jz2_gte:       { bank: 'baritone', pitch: 0.90, bassDb: 4.5,  raspHz: 1120, raspDb: 1.5,  highDb: 0.5 },
  coyote_v8:     { bank: 'baritone', pitch: 0.78, bassDb: 6.5,  raspHz: 960,  raspDb: 2.5,  highDb: 1.0 },
  rotary_13b:    { bank: 'screamer', pitch: 1.32, bassDb: -1.5, raspHz: 2100, raspDb: 5.0,  highDb: 3.5 },
  ferrari_f136:  { bank: 'screamer', pitch: 1.28, bassDb: 0.5,  raspHz: 2050, raspDb: 4.0,  highDb: 5.0 },
  lexus_lfa_v10: { bank: 'screamer', pitch: 1.42, bassDb: 0.0,  raspHz: 2350, raspDb: 4.2,  highDb: 6.0 },
  f1_v12_1995:   { bank: 'screamer', pitch: 1.95, bassDb: -3.5, raspHz: 2900, raspDb: 4.5,  highDb: 6.5 },
  f1_v10_2004:   { bank: 'screamer', pitch: 2.15, bassDb: -4.0, raspHz: 3200, raspDb: 5.5,  highDb: 7.5 },
  f1_v8_2012:    { bank: 'screamer', pitch: 1.85, bassDb: -2.5, raspHz: 2650, raspDb: 6.0,  highDb: 6.0 },
  f1_v6_hybrid:  { bank: 'baritone', pitch: 1.52, bassDb: 1.5,  raspHz: 1950, raspDb: 3.0,  highDb: 3.5 },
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

    this.banks = { baritone: [], screamer: [] };
    this.flutterPhase = 0;

    this.busGain = this.ctx.createGain();
    this.busGain.gain.value = 0;

    // --- ON-THROTTLE (LOAD) TIMBRE CHAIN ---
    this.loadGain = this.ctx.createGain();
    this.loadGain.gain.value = 0.5;

    this.bassEq = this.ctx.createBiquadFilter();
    this.bassEq.type = 'lowshelf';
    this.bassEq.frequency.value = 140;

    this.raspEq = this.ctx.createBiquadFilter();
    this.raspEq.type = 'peaking';
    this.raspEq.Q.value = 1.15;

    this.highEq = this.ctx.createBiquadFilter();
    this.highEq.type = 'highshelf';
    this.highEq.frequency.value = 2800;

    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = makeSaturationCurve(1.05);
    this.shaper.oversample = '2x';

    // --- OFF-THROTTLE (COAST / ENGINE-BRAKING) TIMBRE CHAIN ---
    this.coastGain = this.ctx.createGain();
    this.coastGain.gain.value = 0.5;

    this.coastHp = this.ctx.createBiquadFilter();
    this.coastHp.type = 'highpass';
    this.coastHp.frequency.value = 105;

    // Gentle warm low-mid body instead of narrow resonant bandpass (removes hollow/robotic coast tone)
    this.coastRes = this.ctx.createBiquadFilter();
    this.coastRes.type = 'peaking';
    this.coastRes.frequency.value = 420;
    this.coastRes.Q.value = 0.75;
    this.coastRes.gain.value = 2.5;

    this.coastLp = this.ctx.createBiquadFilter();
    this.coastLp.type = 'lowpass';
    this.coastLp.frequency.value = 2200;

    // Shared Muffler & 2D Listener Output Filter
    this.exhaustLp = this.ctx.createBiquadFilter();
    this.exhaustLp.type = 'lowpass';
    this.exhaustLp.frequency.value = 5000;
    this.exhaustLp.Q.value = 0.7;

    this.outputNode = this.ctx.createGain();
    this.outputNode.gain.value = 0.85;

    this.busGain.connect(this.loadGain);
    this.loadGain.connect(this.bassEq);
    this.bassEq.connect(this.raspEq);
    this.raspEq.connect(this.highEq);
    this.highEq.connect(this.shaper);
    this.shaper.connect(this.exhaustLp);

    this.busGain.connect(this.coastGain);
    this.coastGain.connect(this.coastHp);
    this.coastHp.connect(this.coastRes);
    this.coastRes.connect(this.coastLp);
    this.coastLp.connect(this.exhaustLp);

    this.exhaustLp.connect(this.outputNode);
  }

  async _loadBank(bankKey) {
    const def = SAMPLE_BANKS[bankKey];
    const buffers = await Promise.all(
      def.urls.map(async (url) => {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);
        const arr = await resp.arrayBuffer();
        return await this.ctx.decodeAudioData(arr);
      })
    );

    const layers = [];
    for (let i = 0; i < buffers.length; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffers[i];
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.busGain);
      src.start(0);
      layers.push({
        source: src,
        gain: g,
        center: def.centers[i],
        nativePitch: def.nativePitch[i],
        bandWidth: def.bandWidth,
      });
    }
    this.banks[bankKey] = layers;
  }

  async load() {
    if (this.loaded || this.loading) return this.loaded;
    this.loading = true;
    try {
      await Promise.all([this._loadBank('baritone'), this._loadBank('screamer')]);
      this.loaded = true;
      return true;
    } catch (err) {
      console.warn('SampleEngine failed to load .wav banks:', err);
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

    const bassDb = prof.bassDb + (muffler.bassBoost - 1.0) * 10 + (diaScale - 1.0) * 6;
    this.bassEq.gain.setTargetAtTime(Math.max(-6, Math.min(9, bassDb)), t, 0.03);

    const turbDamp = physics.intake.forcedInduction === 'turbo' ? 0.55 : 1.0;
    const raspDb = prof.raspDb * headers.raspMult * midpipe.raspMult * turbDamp * 0.65;
    this.raspEq.frequency.setTargetAtTime(prof.raspHz / Math.max(0.8, diaScale), t, 0.03);
    this.raspEq.gain.setTargetAtTime(Math.max(-3, Math.min(5.5, raspDb)), t, 0.03);

    const highDb = (prof.highDb + (muffler.metallicRing - 0.4) * 5 + (headers.brightness - 1.0) * 4) * 0.7;
    this.highEq.gain.setTargetAtTime(Math.max(-5, Math.min(6, highDb)), t, 0.03);

    const lpHz = Math.min(midpipe.lowpassHz, muffler.lowpassHz, listener.listenerLpHz);
    this.exhaustLp.frequency.setTargetAtTime(Math.max(900, lpHz), t, 0.03);

    // Subtle analog warmth only (prevents harsh digital/robotic distortion on real .wav loops)
    this.shaper.curve = makeSaturationCurve(Math.max(0.85, Math.min(1.22, muffler.drive * 0.85)));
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
    const activeBankKey = prof.bank || 'screamer';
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
    // Normalized continuous sweep guarantees F1 cars (4.2k->19k) sweep cleanly upward across all 4 screamer bands!
    const targetSweep =
      activeBankKey === 'screamer'
        ? 1.0 + rpmNorm * 6.8
        : 1.0 + rpmNorm * 1.45;

    // Subtle organic combustion micro-flutter (±0.35%) + Mazda 13B Bridgeport "BRAP-BRAP-BRAP" idle lope!
    this.flutterPhase += 0.19;
    let organicFlutter = 1.0 + Math.sin(this.flutterPhase) * 0.0035 * (1.2 - rpmNorm * 0.5);
    let brapVolMod = 1.0;
    if (eng.sound.rotaryBrap && physics.rpm < 2600 && physics.throttle < 0.35) {
      const brapDepth = Math.max(0, 1 - Math.max(0, physics.rpm - 1100) / 1500) * Math.max(0, 1 - physics.throttle / 0.35);
      const brapWave = Math.pow(0.5 + 0.5 * Math.sin(t * 6.6 * Math.PI * 2), 2.4);
      brapVolMod = (1 - brapDepth) + brapDepth * (0.28 + 1.18 * brapWave);
      organicFlutter *= 1.0 + brapDepth * (brapWave - 0.35) * 0.08;
    }

    // Multi-bank equal-power cosine crossfade (blends warm organic baritone body at low-mid RPM
    // smoothly into crisp high-RPM screamer bank on street/sport engines like the S54, GT3 & LFA!)
    const isF1 = eng.id.startsWith('f1_');
    let baritoneBankGain = activeBankKey === 'baritone' ? 1.0 : 0.0;
    let screamerBankGain = activeBankKey === 'screamer' ? 1.0 : 0.0;
    if (!isF1 && activeBankKey === 'screamer') {
      const xf = Math.max(0, Math.min(1, (rpmNorm - 0.18) / 0.54));
      baritoneBankGain = Math.cos(xf * 0.5 * Math.PI) * 0.78;
      screamerBankGain = Math.max(0.32, Math.cos((1.0 - xf) * 0.5 * Math.PI));
    }

    for (const [bankKey, layers] of Object.entries(this.banks)) {
      const bankGain = bankKey === 'baritone' ? baritoneBankGain : screamerBankGain;
      const bankSweep = bankKey === 'screamer' ? 1.0 + rpmNorm * 6.8 : 1.0 + rpmNorm * 1.65;
      const bankPitch = bankKey === 'baritone' ? Math.min(1.35, enginePitch * 0.92) : enginePitch;

      for (const layer of layers) {
        if (bankGain <= 0.005) {
          layer.gain.gain.setTargetAtTime(0, t, 0.025);
          continue;
        }
        const dist = Math.abs(rpmNorm - layer.center);
        const weight = dist < layer.bandWidth ? Math.cos((dist / layer.bandWidth) * (Math.PI * 0.5)) : 0;
        const rate = Math.max(0.5, Math.min(3.2, ((bankPitch * bankSweep) / layer.nativePitch) * organicFlutter));
        layer.source.playbackRate.setTargetAtTime(rate, t, 0.018);
        layer.gain.gain.setTargetAtTime(weight * bankGain * 0.82, t, 0.02);
      }
    }

    // Equal-power cosine On-Throttle (Load) vs Off-Throttle (Coast / Engine-Braking) crossfade
    const loadFrac = Math.max(0, Math.min(1, physics.load));
    const loadMix = Math.max(0.14, Math.cos((1.0 - loadFrac) * 0.5 * Math.PI));
    const coastMix = Math.cos(loadFrac * 0.5 * Math.PI) * (0.65 + rpmNorm * 0.35);
    this.loadGain.gain.setTargetAtTime(loadMix, t, 0.02);
    this.coastGain.gain.setTargetAtTime(coastMix, t, 0.02);
    this.coastRes.frequency.setTargetAtTime(340 + rpmNorm * 1150, t, 0.025);

    const limiterMult = physics.limiterActive ? 0.14 : 1.0;
    const loadVol = 0.48 + physics.load * 0.62 + rpmNorm * 0.22;
    const exhaustMult = Math.min(1.4, listener.exhaustMix * 0.85 + listener.intakeMix * 0.18);
    const vol =
      masterGain *
      listener.gainTrim *
      physics.muffler.volumeMult *
      loadVol *
      exhaustMult *
      limiterMult *
      brapVolMod *
      0.92;

    this.busGain.gain.setTargetAtTime(Math.max(0, Math.min(1.8, vol)), t, 0.012);

    const baseLp = Math.min(physics.midpipe.lowpassHz, physics.muffler.lowpassHz, listener.listenerLpHz);
    const dynLp = Math.min(14000, baseLp * (0.72 + physics.load * 0.48 + rpmNorm * 0.25));
    this.exhaustLp.frequency.setTargetAtTime(Math.max(800, dynLp), t, 0.025);
  }
}
