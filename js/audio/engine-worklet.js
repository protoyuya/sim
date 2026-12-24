// Real-Time Organic Car Engine, Intake, Exhaust & Transmission AudioWorkletProcessor
// Uses non-oscillatory asymmetric exhaust blowdown impulses + crank-modulated turbulent gas-flow roar
// (NO clean periodic sine oscillators for combustion -> organic, throaty, mechanical sound)

class SVFilter {
  constructor() {
    this.low = 0;
    this.band = 0;
  }
  process(input, freq, q, sampleRate) {
    const f = Math.min(0.82, 2 * Math.sin((Math.PI * Math.min(freq, sampleRate * 0.42)) / sampleRate));
    const damp = Math.max(0.08, 1 / Math.max(0.5, q));
    this.low += f * this.band;
    const high = input - this.low - damp * this.band;
    this.band += f * high;
    return { low: this.low, band: this.band, high };
  }
}

class EngineSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // Dynamic physics parameters (smoothed per sample)
    this.target = {
      rpm: 850,
      throttle: 0,
      load: 0.1,
      speedMps: 0,
      gear: 0,
      boostPsi: -8,
      turboRpm: 14000,
      wastegateOpen: 0,
      running: 1,
      limiterActive: 0,
      masterGain: 0.72,
      synthCombustionMix: 1.0,
      useWasm: 0,
    };

    this.cur = { ...this.target };
    this.prevThrottle = 0;
    this.throttleSnap = 0;

    // Engine & component acoustic config
    this.cfg = {
      cylinders: 6,
      strokeCycle: 720,
      firingAngles: [0, 120, 240, 360, 480, 600],
      cylinderGains: [1.0, 0.96, 1.03, 0.98, 1.02, 0.97],
      idleRpm: 850,
      redlineRpm: 8000,
      pulseSharpness: 0.78,
      raspAmount: 0.85,
      raspFreq: 1480,
      bodyFreq: 215,
      screamFreq: 2950,
      subHarmonic: 0.12,
      rotaryBrap: 0,
      idleJitter: 0.18,
      mechanicalWhine: 0.16,
      // Exhaust geometry (meters, speed of sound ~560 m/s in hot exhaust gas)
      runnerLenA: 0.54,
      runnerLenB: 0.63,
      pipeLenM: 1.65,
      pipeDiaScale: 1.0,
      raspPeakRpm: 3800,
      exhaustValveRpm: 0,
      // Intake & Turbo
      intakeGain: 0.88,
      intakeBark: 0.95,
      forcedInduction: 'none',
      maxBoostPsi: 0,
      turbineDamping: 0,
      // Exhaust
      raspMult: 1.25,
      brightness: 1.02,
      combMix: 0.46,
      combDelayMs: 7.4,
      unevenness: 0.34,
      volumeMult: 0.96,
      lowpassHz: 4200,
      drive: 1.55,
      metallicRing: 0.45,
      bassBoost: 1.18,
      // Transmission
      gearWhine: 0.06,
      // Listener Acoustic Position
      exhaustMix: 1.38,
      intakeMix: 0.24,
      fiMix: 0.42,
      mechMix: 0.28,
      listenerLpHz: 12000,
      reverbMix: 0.08,
      reverbDelayMs: 18,
      gainTrim: 1.08,
    };

    // Phase & crank accumulators
    this.crankDeg = 0;
    this.prevCrankDeg = 0;
    this.turboPhase = 0;
    this.scPhase = 0;
    this.gearWhinePhase = 0;
    this.mechPhase = 0;
    this.brapPhase = 0;

    // Active cylinder blowdown pressure impulses (pure non-oscillatory shockwave + gas roar)
    this.pulses = [];
    for (let i = 0; i < 16; i++) {
      this.pulses.push({
        active: false,
        amp: 0,
        attack: 0,
        decayEnv: 0,
        attackRate: 0.2,
        decayRate: 0.985,
        scavEnv: 0,
        scavRate: 0.99,
        turbEnv: 0,
        bank: 0,
      });
    }
    this.pulseIdx = 0;

    // One-shot transient effects (pops, BOV flutter, shift clunk, grind)
    this.popEnv = 0;
    this.popPhase = 0;
    this.popIntensity = 0;

    this.bovEnv = 0;
    this.bovFlutterPhase = 0;
    this.bovChirpPhase = 0;
    this.bovIntensity = 0;
    this.bovDecay = 0.99988;

    this.clunkEnv = 0;
    this.clunkPhase = 0;

    this.grindEnv = 0;
    this.grindPhase = 0;

    // Multi-Runner Acoustic Waveguide Buffers (Bank A, Bank B -> Main Collector Pipe)
    this.bankSize = 1024;
    this.bankABuf = new Float32Array(this.bankSize);
    this.bankBBuf = new Float32Array(this.bankSize);
    this.bankWrite = 0;

    this.combSize = 2048;
    this.combBuf = new Float32Array(this.combSize);
    this.combWrite = 0;

    // Listener distance / outdoor ambience delay line
    this.ambSize = 4096;
    this.ambBufL = new Float32Array(this.ambSize);
    this.ambBufR = new Float32Array(this.ambSize);
    this.ambWrite = 0;

    // Filters
    this.subFilter = new SVFilter();
    this.bodyFilter = new SVFilter();
    this.roarFilter = new SVFilter();
    this.raspFilter = new SVFilter();
    this.screamFilter = new SVFilter();
    this.intakeFilter = new SVFilter();
    this.bovFilter = new SVFilter();
    this.wgFilter = new SVFilter();
    this.popFilter = new SVFilter();
    this.mufflerLp1 = new SVFilter();
    this.mufflerLp2 = new SVFilter();
    this.listenerLp = new SVFilter();
    this.dcPrevIn = 0;
    this.dcPrevOut = 0;

    // Colored noise generators (white, pink, brown for authentic turbulent air/gas roar)
    this.noiseSeed = 22222;
    this.pink0 = 0;
    this.pink1 = 0;
    this.pink2 = 0;
    this.brown = 0;

    // Compiled WebAssembly 1D FDTD Gas-Dynamics Exhaust Solver instance
    this.wasmStep = null;
    this.wasmReset = null;

    this.port.onmessage = (e) => this._onMessage(e.data);
  }

  _onMessage(msg) {
    if (!msg) return;
    if (msg.type === 'state') {
      const s = msg.state;
      this.target.rpm = s.rpm;
      this.target.throttle = s.throttle;
      this.target.load = s.load;
      this.target.speedMps = s.speedMps;
      this.target.gear = s.gear;
      this.target.boostPsi = s.boostPsi;
      if (typeof s.turboRpm === 'number') this.target.turboRpm = s.turboRpm;
      if (typeof s.wastegateOpen === 'number') this.target.wastegateOpen = s.wastegateOpen;
      if (typeof s.synthCombustionMix === 'number') this.target.synthCombustionMix = s.synthCombustionMix;
      if (typeof s.useWasm === 'number') this.target.useWasm = s.useWasm;
      this.target.running = s.running ? 1 : 0;
      this.target.limiterActive = s.limiterActive ? 1 : 0;
      if (typeof s.masterGain === 'number') this.target.masterGain = s.masterGain;

      if (msg.events && msg.events.length) {
        for (const ev of msg.events) {
          this._triggerEvent(ev);
        }
      }
    } else if (msg.type === 'config') {
      Object.assign(this.cfg, msg.config);
    } else if (msg.type === 'wasmModule' && msg.module) {
      try {
        const inst = new WebAssembly.Instance(msg.module);
        this.wasmStep = inst.exports.step;
        this.wasmReset = inst.exports.reset;
        if (this.wasmReset) this.wasmReset();
      } catch (err) {
        this.wasmStep = null;
      }
    }
  }

  _triggerEvent(ev) {
    if (ev.type === 'overrunPop' || ev.type === 'upshiftPop') {
      const boost = ev.type === 'upshiftPop' ? 1.3 : 1.0;
      this.popEnv = Math.min(1.6, this.popEnv + ev.intensity * boost);
      this.popIntensity = Math.min(1.4, ev.intensity * boost);
      this.popPhase = 0;
    } else if (ev.type === 'bovFlutter') {
      this.bovEnv = 1.0;
      this.bovIntensity = Math.max(0.12, Math.min(1.0, ev.intensity || 0.5));
      const durSec = Math.max(0.18, Math.min(0.8, ev.duration || 0.45));
      this.bovDecay = Math.exp(-3.8 / (durSec * sampleRate));
      this.bovFlutterPhase = 0;
      this.bovChirpPhase = 0;
    } else if (ev.type === 'bovCancel') {
      // Rapidly fade out flutter over ~18ms when driver gets back on throttle
      this.bovDecay = Math.exp(-1 / (0.018 * sampleRate));
    } else if (ev.type === 'shiftClunk') {
      this.clunkEnv = ev.intensity || 0.55;
      this.clunkPhase = 0;
    } else if (ev.type === 'gearGrind') {
      this.grindEnv = ev.intensity || 0.7;
      this.grindPhase = 0;
    }
  }

  _whiteNoise() {
    this.noiseSeed = (this.noiseSeed * 16807) % 2147483647;
    return (this.noiseSeed / 1073741823.5) - 1.0;
  }

  _pinkNoise(w) {
    this.pink0 = 0.997 * this.pink0 + w * 0.029;
    this.pink1 = 0.985 * this.pink1 + w * 0.032;
    this.pink2 = 0.950 * this.pink2 + w * 0.048;
    return (this.pink0 + this.pink1 + this.pink2 + w * 0.14) * 1.5;
  }

  _brownNoise(w) {
    this.brown = Math.max(-1.0, Math.min(1.0, this.brown * 0.96 + w * 0.12));
    return this.brown * 2.2;
  }

  _spawnBlowdownImpulse(cylIndex, rpmNorm, load, sharpness) {
    const p = this.pulses[this.pulseIdx];
    this.pulseIdx = (this.pulseIdx + 1) % this.pulses.length;

    const baseGain = this.cfg.cylinderGains[cylIndex % this.cfg.cylinderGains.length] || 1.0;
    const unevenGain = 1.0 + (baseGain - 1.0) * (0.65 + this.cfg.unevenness * 2.4);

    // Chaotic cycle-to-cycle combustion turbulence (crucial for organic, non-electronic sound!)
    const jitterAmt = this.cfg.idleJitter * (1.15 - rpmNorm * 0.55) + 0.08;
    const ampJitter = 1.0 + this._whiteNoise() * jitterAmt * 0.45;
    const decayJitter = 1.0 + this._whiteNoise() * 0.18;

    p.active = true;
    p.amp = (0.65 + load * 1.05) * unevenGain * ampJitter;
    p.attack = 0.0;
    p.decayEnv = 1.0;
    p.scavEnv = 1.0; // negative rarefaction trough so pulse is bipolar (ZERO DC offset -> never muted by DC blocker!)
    p.turbEnv = 0.95 + load * 0.85;
    p.bank = cylIndex & 1;

    // Fast valve-opening pressure rise & firing-rate-capped decay so 19,000 RPM F1 V10 NEVER phase-cancels!
    const eventsPerRev = (this.cfg.firingAngles.length * 360) / (this.cfg.strokeCycle || 720);
    const firingHz = Math.max(15, (this.cur.rpm / 60) * eventsPerRev);
    const maxPulseSec = 0.42 / firingHz;

    const attackSec = Math.min(maxPulseSec * 0.25, Math.max(0.00012, 0.0005 * (1.2 - sharpness * 0.5) * (1 - rpmNorm * 0.4)));
    p.attackRate = 1 - Math.exp(-1 / (attackSec * sampleRate));

    const baseDecay = Math.max(0.00045, 0.0085 * (1 - rpmNorm * 0.58) * (1.25 - sharpness * 0.48) * decayJitter);
    const decaySec = Math.min(baseDecay, maxPulseSec);
    p.decayRate = Math.exp(-1 / (decaySec * sampleRate));
    p.scavRate = Math.exp(-1 / (Math.min(decaySec * 1.85, maxPulseSec * 1.45) * sampleRate));
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) return true;
    const outL = output[0];
    const outR = output[1] || outL;
    if (this.target.masterGain === 0 && this.cur.masterGain < 1e-5) return true; // silent: save the CPU
    const frames = outL.length;
    const sr = sampleRate;
    const dt = 1 / sr;
    const cfg = this.cfg;
    const firingAngles = cfg.firingAngles;
    const strokeCycle = cfg.strokeCycle || 720;

    const smoothFast = 0.008;
    const smoothMed = 0.003;

    for (let i = 0; i < frames; i++) {
      this.cur.rpm += (this.target.rpm - this.cur.rpm) * smoothFast;
      this.cur.throttle += (this.target.throttle - this.cur.throttle) * smoothFast;
      this.cur.load += (this.target.load - this.cur.load) * smoothFast;
      this.cur.speedMps += (this.target.speedMps - this.cur.speedMps) * smoothMed;
      this.cur.boostPsi += (this.target.boostPsi - this.cur.boostPsi) * smoothMed;
      this.cur.turboRpm += (this.target.turboRpm - this.cur.turboRpm) * smoothMed;
      this.cur.wastegateOpen += (this.target.wastegateOpen - this.cur.wastegateOpen) * smoothMed;
      this.cur.synthCombustionMix += (this.target.synthCombustionMix - this.cur.synthCombustionMix) * smoothMed;
      this.cur.running += (this.target.running - this.cur.running) * smoothMed;
      this.cur.limiterActive += (this.target.limiterActive - this.cur.limiterActive) * 0.06;
      this.cur.masterGain += (this.target.masterGain - this.cur.masterGain) * smoothMed;

      const rpm = Math.max(0, this.cur.rpm);
      const rpmNorm = Math.min(1.15, Math.max(0, (rpm - cfg.idleRpm) / Math.max(1000, cfg.redlineRpm - cfg.idleRpm)));
      const load = this.cur.load;
      const throttle = this.cur.throttle;

      const white = this._whiteNoise();
      const pink = this._pinkNoise(white);
      const brown = this._brownNoise(white);

      // Track sudden throttle opening for ITB / intake bark transient
      const dThrottle = throttle - this.prevThrottle;
      this.prevThrottle = throttle;
      if (dThrottle > 0.0005) {
        this.throttleSnap = Math.min(1.0, this.throttleSnap + dThrottle * 14);
      } else {
        this.throttleSnap *= 0.9982;
      }

      // 1. Advance crank angle & fire asymmetric exhaust-valve blowdown shockwaves
      // Subtle micro-jitter in crank phase prevents sterile electronic periodicity
      const degPerSample = (rpm / 60) * 360 * dt;
      this.prevCrankDeg = this.crankDeg;
      this.crankDeg += degPerSample;
      const wrapped = this.crankDeg >= strokeCycle;
      if (wrapped) this.crankDeg -= strokeCycle;

      const combustionAllowed = this.cur.running > 0.1 && this.cur.limiterActive < 0.5;
      if (combustionAllowed && rpm > 120) {
        for (let c = 0; c < firingAngles.length; c++) {
          const angle = firingAngles[c];
          const crossed = wrapped
            ? (angle >= this.prevCrankDeg || angle < this.crankDeg)
            : (angle >= this.prevCrankDeg && angle < this.crankDeg);
          if (crossed) {
            this._spawnBlowdownImpulse(c, rpmNorm, load, cfg.pulseSharpness);
          }
        }
      }

      // Sum pure pressure impulses + crank-modulated turbulent gas flow into Bank A & Bank B
      let bankASig = 0;
      let bankBSig = 0;
      let pulseEnvSum = 0;
      for (let pIdx = 0; pIdx < this.pulses.length; pIdx++) {
        const p = this.pulses[pIdx];
        if (!p.active) continue;
        // Bipolar asymmetric shockwave: positive blowdown spike + negative scavenging trough (zero DC offset!)
        p.attack += (1.0 - p.attack) * p.attackRate;
        const posSpike = p.attack * p.decayEnv;
        const negTrough = p.attack * p.scavEnv * 0.48;
        const pressureWave = p.amp * (posSpike - negTrough) * 1.45;
        // Subtle low-frequency brown-only exhaust rumble (NO bright white/pink SHHH hiss!)
        const lowRumble = brown * p.turbEnv * p.amp * 0.1;
        const sig = pressureWave + lowRumble;
        if (p.bank === 0) bankASig += sig;
        else bankBSig += sig;
        pulseEnvSum += Math.abs(pressureWave);

        p.decayEnv *= p.decayRate;
        p.scavEnv *= p.scavRate;
        p.turbEnv *= 0.96;
        if (p.scavEnv < 0.002 && p.decayEnv < 0.002) p.active = false;
      }

      const cutGain = combustionAllowed ? 1.0 : 0.14;

      // Iconic Mazda 13B Bridgeport Idle "BRAP-BRAP-BRAP-BRAP" (6.5 Hz rhythmic port-overlap lope below 2,500 RPM!)
      let brapMod = 1.0;
      if (cfg.rotaryBrap > 0.5 && rpm < 2600 && throttle < 0.35) {
        const brapDepth = Math.max(0, 1 - Math.max(0, rpm - 1100) / 1500) * Math.max(0, 1 - throttle / 0.35);
        this.brapPhase += 6.6 * dt * 6.2831853;
        if (this.brapPhase > 6.2831853) this.brapPhase -= 6.2831853;
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.brapPhase), 2.4);
        brapMod = (1 - brapDepth) + brapDepth * (0.22 + 1.35 * pulse);
      }

      // 2. Multi-Runner Acoustic Waveguide (Bank A + Bank B runners -> Collector -> Main Pipe w/ open-end reflection)
      const speedSound = 560;
      const delayA = Math.max(6, Math.min(this.bankSize - 2, Math.floor((cfg.runnerLenA / speedSound) * sr)));
      const delayB = Math.max(6, Math.min(this.bankSize - 2, Math.floor((cfg.runnerLenB / speedSound) * sr)));
      const readA = (this.bankWrite - delayA + this.bankSize) % this.bankSize;
      const readB = (this.bankWrite - delayB + this.bankSize) % this.bankSize;
      const outA = this.bankABuf[readA];
      const outB = this.bankBBuf[readB];

      // Uneven cross-plane V8 / rotary bank emphasis via pressure-wave modulation
      const bankMod = 1.0 + cfg.subHarmonic * 0.42;
      this.bankABuf[this.bankWrite] = bankASig * cutGain * bankMod * brapMod + outA * -0.32;
      this.bankBBuf[this.bankWrite] = bankBSig * cutGain * brapMod + outB * -0.32;
      this.bankWrite = (this.bankWrite + 1) % this.bankSize;

      const rawEngine = (outA + outB) * 0.72;

      // Main collector / X-pipe: either WebAssembly 1D FDTD Gas-Dynamics Solver OR JS waveguide
      let exhaustWave = 0;
      if (this.target.useWasm > 0.5 && this.wasmStep) {
        // Map physical exhaust pipe length (0.9m..2.5m) to 1D FDTD discrete cells (10..30)
        const cells = Math.max(10, Math.min(30, Math.round(cfg.pipeLenM * 14)));
        const waveC = 0.42; // Courant-stable wave speed (< 0.5)
        const damp = Math.max(0.955, Math.min(0.992, 0.968 + cfg.metallicRing * 0.022));
        exhaustWave = this.wasmStep(rawEngine * 0.85, waveC, damp, cells) * 1.65;
      } else {
        const pipeDelay = Math.max(
          10,
          Math.min(this.combSize - 2, Math.floor((cfg.pipeLenM / speedSound) * sr + cfg.combDelayMs * 0.0005 * sr))
        );
        const readIdx = (this.combWrite - pipeDelay + this.combSize) % this.combSize;
        const delayed = this.combBuf[readIdx];
        this.combBuf[this.combWrite] = rawEngine + delayed * -0.34;
        this.combWrite = (this.combWrite + 1) % this.combSize;
        exhaustWave = rawEngine * (1 - cfg.combMix * 0.35) + delayed * cfg.combMix;
      }

      // 3. Exhaust Acoustic Shaping (Sub-Bass Chest Thump + Turbulent Exhaust Roar + S54 Rasp + Titanium Scream)
      const turbDamp = cfg.forcedInduction === 'turbo' ? 1 - (cfg.turbineDamping || 0.4) : 1.0;
      const diaPitch = 1 / Math.max(0.75, Math.min(1.35, cfg.pipeDiaScale || 1.0));

      // Deep chesty exhaust sub-bass (55-145 Hz)
      const subFreq = (65 + rpmNorm * 85) * diaPitch;
      const subThump = this.subFilter.process(exhaustWave, subFreq, 1.3, sr).low * cfg.bassBoost * 0.95;

      // Warm exhaust body resonance
      const bodyDynFreq = cfg.bodyFreq * (0.76 + rpmNorm * 0.58) * diaPitch;
      const bodyRes = this.bodyFilter.process(exhaustWave, bodyDynFreq, 1.5, sr).band * cfg.bassBoost * 0.85;

      // Clean resonant midrange growl (driven by exhaustWave, NO constant pink-noise SHHH!)
      const roarFreq = (380 + rpmNorm * 1450 + load * 320) * diaPitch;
      const roarRes = this.roarFilter.process(exhaustWave * (0.45 + load * 0.85), roarFreq, 1.35, sr).band * 0.72;

      // S54 Section 1 resonant rasp peak (3,000-4,500 RPM)
      let s54RaspBump = 1.0;
      if (cfg.raspPeakRpm > 0) {
        const dist = (rpm - cfg.raspPeakRpm) / 1400;
        s54RaspBump = 1.0 + 0.65 * Math.exp(-dist * dist);
      }
      const raspPresence =
        cfg.raspAmount *
        cfg.raspMult *
        turbDamp *
        s54RaspBump *
        (0.2 + 0.8 * Math.pow(rpmNorm, 1.15)) *
        (0.32 + 0.68 * load);
      const raspDynFreq = cfg.raspFreq * (0.84 + rpmNorm * 0.36) * diaPitch;
      const raspRes = this.raspFilter.process(exhaustWave, raspDynFreq, 2.2, sr).band * raspPresence * 1.15;

      // Yamaha LFA dual-stage exhaust valve opening above 3,000 RPM
      let valveGain = 1.0;
      if (cfg.exhaustValveRpm > 0) {
        valveGain = rpm >= cfg.exhaustValveRpm ? 1.28 : 0.72;
      }
      const screamPresence =
        (0.16 + cfg.metallicRing * 0.9) * turbDamp * valveGain * Math.pow(rpmNorm, 1.45) * (0.3 + 0.7 * load);
      const screamDynFreq = cfg.screamFreq * (0.82 + rpmNorm * 0.38) * diaPitch;
      const screamRes = this.screamFilter.process(exhaustWave, screamDynFreq, 2.0, sr).band * screamPresence;

      let exhaustSig =
        (exhaustWave * 0.42 + subThump + bodyRes + roarRes + raspRes + screamRes) *
        (0.85 + 0.15 * valveGain) *
        this.cur.synthCombustionMix;

      // 4. Overrun / Upshift Exhaust Pops & Burbles (always active in both Pure Synth & Hybrid Sample modes!)
      if (this.popEnv > 0.002) {
        this.popPhase += dt;
        const popBurst = (white * 0.85 + brown * 0.95) * Math.exp(-this.popPhase * 28);
        const popFiltered = this.popFilter.process(popBurst, 280 + this.popEnv * 480, 1.1, sr).low;
        exhaustSig += popFiltered * this.popEnv * 3.2;
        this.popEnv *= 0.9958;
      }

      // Asymmetric exhaust tube saturation
      const drive = cfg.drive * (0.8 + 0.65 * load);
      exhaustSig = Math.tanh(exhaustSig * drive) / Math.tanh(Math.max(0.8, drive * 0.85));

      // Muffler & Cat Low-Pass Filter
      const dynamicLp = Math.min(12000, cfg.lowpassHz * (0.68 + 0.45 * load + 0.35 * rpmNorm));
      let exhaustOut = this.mufflerLp1.process(exhaustSig, dynamicLp, 0.82, sr).low;
      exhaustOut = this.mufflerLp2.process(exhaustOut, dynamicLp * 1.15, 0.75, sr).low;
      exhaustOut *= cfg.volumeMult;

      // 5. Intake Induction Roar & Carbon ITB Bark (only active on throttle opening in Pure Synth, zero idle hiss!)
      const intakeFreq = 280 + rpmNorm * 1150 + throttle * 420;
      const intakeBand = this.intakeFilter.process(
        rawEngine * 0.65 * throttle + brown * 0.18 * throttle * throttle,
        intakeFreq,
        1.6 + cfg.intakeBark * 1.1,
        sr
      ).band;
      const barkBoost = 1.0 + this.throttleSnap * cfg.intakeBark * 2.4;
      const intakeOut =
        intakeBand * cfg.intakeGain * throttle * throttle * barkBoost * 0.55 * this.cur.synthCombustionMix;

      // 6. Forced Induction (Real Shaft-RPM Turbo Spool + Wastegate Rush + Iconic JDM Turbo Flutter / Supercharger)
      let fiOut = 0;
      let bovOut = 0;
      if (cfg.forcedInduction === 'turbo') {
        const shaftNorm = Math.max(0, (this.cur.turboRpm - 22000) / 118000);
        const turboFreq = 1850 + shaftNorm * 6800;
        this.turboPhase += turboFreq * dt * 6.2831853;
        if (this.turboPhase > 6.2831853) this.turboPhase -= 6.2831853;
        const spoolTone = Math.sin(this.turboPhase) * 0.65 + Math.sin(this.turboPhase * 2) * 0.2;
        fiOut += spoolTone * Math.pow(shaftNorm, 1.35) * 0.16;

        if (this.cur.wastegateOpen > 0.04) {
          const wgNoise = this.wgFilter.process(white + rawEngine * 0.25, 1850 + rpmNorm * 1400, 1.9, sr).band;
          fiOut += wgNoise * this.cur.wastegateOpen * 0.24;
        }

        // Iconic Supra 2JZ Compressor Surge Turbo Flutter ("STU-TU-TU") — cancels immediately if driver accelerates!
        if (this.bovEnv > 0.004) {
          if (throttle > 0.24) {
            // Throttle reopened -> pressurized air flows into cylinders, flutter stops immediately!
            this.bovEnv *= 0.994;
          } else {
            this.bovEnv *= this.bovDecay;
          }
          const flutterHz = 10.5 + this.bovEnv * 7.5;
          this.bovFlutterPhase += flutterHz * dt * 6.2831853;
          const gateRaw = 0.5 + 0.5 * Math.sin(this.bovFlutterPhase);
          const surgeGate = gateRaw * gateRaw * gateRaw;

          const chirpFreq = 950 + this.bovEnv * 1550;
          this.bovChirpPhase += chirpFreq * dt * 6.2831853;
          if (this.bovChirpPhase > 6.2831853) this.bovChirpPhase -= 6.2831853;
          const whistle = Math.sin(this.bovChirpPhase) * 0.52 + Math.sin(this.bovChirpPhase * 1.98) * 0.22;
          const airChop = this.bovFilter.process(white * 0.85 + whistle, chirpFreq * 1.15, 4.2, sr).band;

          bovOut = (airChop * 1.2 + whistle * 0.26) * surgeGate * this.bovEnv * this.bovIntensity * 1.25;
        }
      } else if (cfg.forcedInduction === 'supercharger') {
        const scFreq = 460 + rpmNorm * 3950;
        this.scPhase += scFreq * dt * 6.2831853;
        if (this.scPhase > 6.2831853) this.scPhase -= 6.2831853;
        const scWave = Math.sin(this.scPhase) * 0.72 + Math.sin(this.scPhase * 2.0) * 0.28;
        fiOut += scWave * (0.04 + load * 0.22) * (0.3 + rpmNorm * 0.7);
      }

      // 7. Mechanical Valvetrain & Straight-Cut Transmission Gear Whine
      let mechOut = 0;
      if (cfg.mechanicalWhine > 0.01 && rpm > 400) {
        this.mechPhase += (rpm * 0.145) * dt * 6.2831853;
        if (this.mechPhase > 6.2831853) this.mechPhase -= 6.2831853;
        mechOut += Math.sin(this.mechPhase) * cfg.mechanicalWhine * 0.03 * (0.4 + rpmNorm * 0.6);
      }

      if (cfg.gearWhine > 0.01 && Math.abs(this.cur.speedMps) > 0.8 && this.cur.gear !== 0) {
        const speedNorm = Math.min(1.3, Math.abs(this.cur.speedMps) / 65);
        const gearWhineFreq = 260 + speedNorm * 2350 + (this.cur.gear === -1 ? 420 : 0);
        this.gearWhinePhase += gearWhineFreq * dt * 6.2831853;
        if (this.gearWhinePhase > 6.2831853) this.gearWhinePhase -= 6.2831853;
        const whineWave = Math.sin(this.gearWhinePhase) * 0.7 + Math.sin(this.gearWhinePhase * 2) * 0.25;
        mechOut += whineWave * cfg.gearWhine * (0.04 + 0.14 * load + 0.08 * speedNorm) * Math.min(1, speedNorm * 4);
      }

      // 8. Shifter Mechanical Clunk & Manual Gear Grind
      let transFx = 0;
      if (this.clunkEnv > 0.002) {
        this.clunkPhase += 145 * dt * 6.2831853;
        transFx += (Math.sin(this.clunkPhase) * 0.7 + white * 0.35) * this.clunkEnv * 0.45;
        this.clunkEnv *= 0.992;
      }
      if (this.grindEnv > 0.002) {
        this.grindPhase += 680 * dt * 6.2831853;
        transFx += Math.sign(Math.sin(this.grindPhase)) * white * this.grindEnv * 0.35;
        this.grindEnv *= 0.996;
      }

      // Mix all acoustic layers weighted by Listener Position (keep turbo flutter clearly audible from any spot!)
      const bovListenerGain = Math.max(0.75, cfg.fiMix);
      let mix =
        (exhaustOut * cfg.exhaustMix +
          intakeOut * cfg.intakeMix +
          fiOut * cfg.fiMix +
          bovOut * bovListenerGain +
          mechOut * cfg.mechMix) *
          this.cur.running +
        transFx;

      if (cfg.listenerLpHz < 11500) {
        mix = this.listenerLp.process(mix, cfg.listenerLpHz, 0.72, sr).low;
      }

      // DC blocker
      const dcOut = mix - this.dcPrevIn + 0.995 * this.dcPrevOut;
      this.dcPrevIn = mix;
      this.dcPrevOut = dcOut;

      // Outdoor distance / cabin reflection ambience (stereo slapback)
      const ambDelayL = Math.max(32, Math.min(this.ambSize - 4, Math.floor(cfg.reverbDelayMs * 0.001 * sr)));
      const ambDelayR = Math.max(32, Math.min(this.ambSize - 4, Math.floor(cfg.reverbDelayMs * 1.31 * 0.001 * sr)));
      const ambReadL = (this.ambWrite - ambDelayL + this.ambSize) % this.ambSize;
      const ambReadR = (this.ambWrite - ambDelayR + this.ambSize) % this.ambSize;
      const wetL = this.ambBufL[ambReadL];
      const wetR = this.ambBufR[ambReadR];
      this.ambBufL[this.ambWrite] = dcOut + wetR * 0.28;
      this.ambBufR[this.ambWrite] = dcOut + wetL * 0.24;
      this.ambWrite = (this.ambWrite + 1) % this.ambSize;

      const sigL = dcOut + wetL * cfg.reverbMix;
      const sigR = dcOut + wetR * cfg.reverbMix + (intakeOut * cfg.intakeMix - exhaustOut * 0.04) * 0.14;

      const gain = this.cur.masterGain * cfg.gainTrim * 1.15;
      outL[i] = Math.tanh(sigL * gain) * 0.92;
      if (outR !== outL) {
        outR[i] = Math.tanh(sigR * gain) * 0.92;
      }
    }

    return true;
  }
}

registerProcessor('engine-synth-processor', EngineSynthProcessor);
