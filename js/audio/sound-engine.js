// Web Audio API Controller for the gas simulation (default), the hybrid .wav resynthesizer and the older synths
import { SampleEngine } from './sample-engine.js';
import { buildGasSimSpec, buildGasSimDrive, toGasSimEvent } from './gas-sim-spec.js';

export const AUDIO_MODES = {
  gas: 'Audio: Gas Simulation',
  hybrid: 'Audio: Real Samples',
  wasm: 'Audio: WASM 1D Gas',
  synth: 'Audio: Pure Synth',
};

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.worklet = null;
    this.sampleEngine = null;
    this.convolver = null;
    this.dryGain = null;
    this.wetGain = null;
    this.analyser = null;
    this.compressor = null;
    this.initialized = false;
    this._initPromise = null;
    this.muted = false;
    this.masterGain = 0.75;
    this.audioMode = 'gas'; // a key of AUDIO_MODES
    this.gasNode = null; // plays the gas simulation; the worklet above plays the older modes
    this.gasWorker = null; // measures the loudness of each new engine
    this.gasReady = false; // an engine is loaded and sounding
    this.gasBusy = false;
    this.gasNextSpec = null;
    this.wasmReady = false;
    this.pendingConfig = null;
    this.irCache = new Map();
    this.currentIrKey = null;
  }

  async init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return true;
    }
    if (this._initPromise) {
      return this._initPromise;
    }

    this._initPromise = this._doInit();
    try {
      return await this._initPromise;
    } finally {
      this._initPromise = null;
    }
  }

  async _doInit() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }

    this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 }); // the gas simulation runs at 48 kHz
    await this.ctx.audioWorklet.addModule('./js/audio/engine-worklet.js');

    this.worklet = new AudioWorkletNode(this.ctx, 'engine-synth-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    // Clean direct routing (no noisy convolver wash!) + subtle low-passed distance ambience only for Far Behind
    this.convolver = this.ctx.createConvolver();
    this.dryGain = this.ctx.createGain();
    this.wetGain = this.ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.wetGain.gain.value = 0.0;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -7;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.11;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;

    // Routing: (worklet + sampleEngine) -> (dryGain + convolver->wetGain) -> compressor -> analyser -> destination
    this.worklet.connect(this.dryGain);
    this.worklet.connect(this.convolver);

    this.sampleEngine = new SampleEngine(this.ctx);
    this.sampleEngine.connect(this.dryGain);
    this.sampleEngine.connect(this.convolver);
    this.sampleEngine.enabled = this.audioMode === 'hybrid';
    // Load the 6 CC0 real engine .wav loops asynchronously
    this.sampleEngine.load().then((ok) => {
      if (ok && this.pendingConfig) {
        this.sampleEngine.applyConfig(this.pendingConfig);
      }
    });

    await this._initGasSim();

    // Fetch & compile the 1D FDTD Gas-Dynamics WebAssembly module and pass it into the AudioWorklet thread
    this._loadWasmEngine();

    this.convolver.connect(this.wetGain);

    this.dryGain.connect(this.compressor);
    this.wetGain.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // The car stops moving in a hidden tab, so do not leave one note droning.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.ctx.suspend();
      else this.ctx.resume();
    });

    this.initialized = true;
    if (this.pendingConfig) {
      this.applyConfig(this.pendingConfig);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return true;
  }

  /**
   * Procedurally synthesizes a realistic exhaust-pipe + acoustic-space Impulse Response (IR)
   * combining dense metallic pipe modes with cabin/dyno-room/trackside early reflections.
   */
  _getImpulseResponse(irKey, { metallic, decaySec, brightness, roomEcho }) {
    if (this.irCache.has(irKey)) return this.irCache.get(irKey);
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * decaySec);
    const buf = this.ctx.createBuffer(2, length, sr);

    // Deterministic pseudo-random generator for clean, repeatable IRs
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 1073741823.5) - 1.0;
    };

    // Metallic pipe modal frequencies (thin-wall titanium/inconel vs damped steel)
    const pipeModes = metallic > 0.6
      ? [340, 720, 1180, 1740, 2450, 3380, 4420]
      : [210, 460, 820, 1280, 1920];

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      const lpCoeff = Math.min(0.95, Math.max(0.15, brightness));
      const chSpread = ch === 0 ? 1.0 : 1.037;

      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const env = Math.exp(-t / (decaySec * 0.28));

        // 1. Direct exhaust impulse + dense short pipe metallic ring (first 35ms)
        let sample = i === 0 ? 0.55 : 0;
        if (t < 0.055) {
          const pipeEnv = Math.exp(-t / (0.011 + metallic * 0.014));
          let modal = 0;
          for (let m = 0; m < pipeModes.length; m++) {
            modal += Math.sin(2 * Math.PI * pipeModes[m] * chSpread * t + m * 1.1) / (m + 1.2);
          }
          sample += modal * pipeEnv * (0.18 + metallic * 0.34);
        }

        // 2. Diffuse early reflections (dyno room / cabin / asphalt bounce)
        const noise = rand();
        lp = lp + lpCoeff * (noise - lp);
        sample += lp * env * (0.22 + roomEcho * 0.45);

        data[i] = sample * 0.48;
      }
    }

    this.irCache.set(irKey, buf);
    return buf;
  }

  _updateConvolver(physics) {
    if (!this.ctx || !this.convolver) return;
    const listenerId = physics.config.listenerId;
    const metallic = physics.muffler.metallicRing;
    const irKey = `${listenerId}_${metallic > 0.6 ? 'ti' : 'st'}`;

    if (irKey !== this.currentIrKey) {
      const isFar = listenerId === 'far_behind';
      const isCabin = listenerId === 'driver_seat';
      const ir = this._getImpulseResponse(irKey, {
        metallic,
        decaySec: isFar ? 0.42 : isCabin ? 0.14 : 0.22,
        brightness: isCabin ? 0.28 : isFar ? 0.45 : 0.78,
        roomEcho: isFar ? 0.85 : isCabin ? 0.35 : 0.48,
      });
      this.convolver.buffer = ir;
      this.currentIrKey = irKey;
    }

    if (this.wetGain && this.dryGain) {
      // Keep direct signal 100% clean; only add subtle warm trackside reflection in Far Behind mode (zero hiss!)
      const wet = listenerId === 'far_behind' ? 0.14 : 0.0;
      this.wetGain.gain.setTargetAtTime(wet, this.ctx.currentTime, 0.03);
      this.dryGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(vol) {
    this.masterGain = Math.max(0, Math.min(1, vol));
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  async _loadWasmEngine() {
    try {
      const resp = await fetch('./wasm-engine/pkg/gas_dynamics.wasm');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const bytes = await resp.arrayBuffer();
      const module = await WebAssembly.compile(bytes);
      if (this.worklet) {
        this.worklet.port.postMessage({ type: 'wasmModule', module });
        this.wasmReady = true;
      }
    } catch (err) {
      console.warn('WASM 1D Gas-Dynamics module failed to load:', err);
    }
  }

  // If this fails, the older synth keeps playing.
  async _initGasSim() {
    try {
      const [resp] = await Promise.all([
        fetch('./wasm-engine/pkg/gas_sim.wasm'),
        this.ctx.audioWorklet.addModule('./js/audio/gas-sim-worklet.js'),
      ]);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const module = await WebAssembly.compile(await resp.arrayBuffer());

      this.gasNode = new AudioWorkletNode(this.ctx, 'gas-sim-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      this.gasNode.port.postMessage({ type: 'module', module });
      this.gasNode.connect(this.dryGain); // it has its own room and microphones, so it skips the convolver

      this.gasWorker = new Worker('./js/audio/gas-sim-calibrator.js');
      this.gasWorker.postMessage({ module });
      this.gasWorker.onmessage = ({ data }) => {
        this.gasBusy = false;
        if (this.gasNextSpec) {
          this._measureGasSpec(this.gasNextSpec); // the sliders have moved on
          return;
        }
        this.gasNode.port.postMessage({ type: 'engine', spec: data.spec, levels: data.levels });
        this.gasReady = true;
      };
    } catch (err) {
      console.warn('Gas simulation failed to load:', err);
    }
  }

  _measureGasSpec(spec) {
    if (this.gasBusy) {
      this.gasNextSpec = spec;
      return;
    }
    this.gasNextSpec = null;
    this.gasBusy = true;
    this.gasWorker.postMessage({ spec });
  }

  setAudioMode(mode) {
    this.audioMode = mode in AUDIO_MODES ? mode : 'gas';
    if (this.sampleEngine) {
      this.sampleEngine.enabled = this.audioMode === 'hybrid';
    }
  }

  async loadCustomSample(file) {
    await this.init();
    this.setAudioMode('hybrid');
    const name = await this.sampleEngine.loadCustomAudioFile(file);
    if (this.pendingConfig) this.sampleEngine.applyConfig(this.pendingConfig);
    return name;
  }

  clearCustomSample() {
    if (this.sampleEngine) {
      this.sampleEngine.clearCustomSample();
    }
  }

  applyConfig(physics) {
    const eng = physics.engine;
    const intake = physics.intake;
    const headers = physics.headers;
    const midpipe = physics.midpipe;
    const muffler = physics.muffler;
    const trans = physics.transmission;
    const listener = physics.listener;

    // Derive physical Bank A & Bank B exhaust runner lengths (meters) scaled by user geometry tuner
    const baseRunners = eng.sound.runnerLenM || [0.54, 0.56];
    const lenScale = physics.config.runnerLenScale || 1.0;
    const diaScale = physics.config.pipeDiaScale || 1.0;
    const baseA = (baseRunners[0] || 0.54) * lenScale;
    const baseB = (baseRunners[1] || baseA) * lenScale;
    // Unequal-length headers add physical path-length asymmetry between banks
    const runnerLenA = baseA;
    const runnerLenB = headers.id === 'unequal' ? baseB + 0.16 * lenScale : baseB;
    const pipeLenM = (eng.sound.pipeLenM || 1.55) * (0.65 + 0.35 * lenScale);
    const wallRingBoost = eng.sound.wallMm ? Math.max(0.6, 1.35 / eng.sound.wallMm) : 1.0;

    const cfg = {
      cylinders: eng.cylinders,
      strokeCycle: eng.strokeCycle,
      firingAngles: eng.firingAngles,
      cylinderGains: eng.cylinderGains,
      idleRpm: eng.idleRpm,
      redlineRpm: eng.redlineRpm,
      pulseSharpness: eng.sound.pulseSharpness,
      raspAmount: eng.sound.raspAmount,
      raspFreq: eng.sound.raspFreq,
      bodyFreq: eng.sound.bodyFreq,
      screamFreq: eng.sound.screamFreq,
      subHarmonic: eng.sound.subHarmonic,
      rotaryBrap: eng.sound.rotaryBrap ? 1 : 0,
      idleJitter: eng.sound.idleJitter,
      mechanicalWhine: eng.sound.mechanicalWhine,
      // Exhaust geometry
      runnerLenA,
      runnerLenB,
      pipeLenM,
      pipeDiaScale: diaScale,
      raspPeakRpm: eng.sound.raspPeakRpm || 0,
      exhaustValveRpm: eng.sound.exhaustValveRpm || 0,
      // Intake & Turbo
      intakeGain: intake.intakeGain,
      intakeBark: intake.intakeBark,
      forcedInduction: intake.forcedInduction,
      maxBoostPsi: intake.maxBoostPsi,
      turbineDamping: intake.turbineDamping || 0,
      // Exhaust combined
      raspMult: headers.raspMult * midpipe.raspMult,
      brightness: headers.brightness,
      combMix: headers.combMix,
      combDelayMs: headers.combDelayMs,
      unevenness: headers.unevenness,
      volumeMult: midpipe.volumeMult * muffler.volumeMult,
      lowpassHz: Math.min(midpipe.lowpassHz, muffler.lowpassHz),
      drive: muffler.drive,
      metallicRing: muffler.metallicRing * Math.min(1.4, wallRingBoost),
      bassBoost: muffler.bassBoost * (0.85 + 0.25 * diaScale),
      // Transmission
      gearWhine: trans.gearWhine,
      // Listener Acoustic Position
      exhaustMix: listener.exhaustMix,
      intakeMix: listener.intakeMix,
      fiMix: listener.fiMix,
      mechMix: listener.mechMix,
      listenerLpHz: listener.listenerLpHz,
      reverbMix: listener.reverbMix,
      reverbDelayMs: listener.reverbDelayMs,
      gainTrim: listener.gainTrim,
    };

    this.pendingConfig = physics;
    if (this.worklet) {
      this.worklet.port.postMessage({ type: 'config', config: cfg });
      this._updateConvolver(physics);
    }
    if (this.sampleEngine) {
      this.sampleEngine.applyConfig(physics);
    }
    if (this.gasWorker) {
      this._measureGasSpec(buildGasSimSpec(physics));
    }
  }

  update(physics) {
    if (!this.worklet) return;
    const useGas = this.audioMode === 'gas' && this.gasReady;
    const useSamples = this.audioMode === 'hybrid' && this.sampleEngine && this.sampleEngine.loaded;
    const useWasm = this.audioMode === 'wasm' && this.wasmReady;
    const synthCombustionMix = useSamples ? 0.0 : 1.0;

    this.worklet.port.postMessage({
      type: 'state',
      state: {
        rpm: physics.rpm,
        throttle: physics.throttle,
        load: physics.load,
        speedMps: physics.speedMps,
        gear: physics.gear,
        boostPsi: physics.boostPsi,
        turboRpm: physics.turboRpm,
        wastegateOpen: physics.wastegateOpen,
        synthCombustionMix,
        useWasm: useWasm ? 1 : 0,
        running: physics.running,
        limiterActive: physics.limiterActive,
        masterGain: this.muted || useGas ? 0 : this.masterGain,
      },
      events: physics.events,
    });

    if (this.gasReady) {
      // With the ignition off you still hear the engine being turned over, but quietly.
      const volume = useGas && !this.muted ? this.masterGain * (physics.running ? 1 : 0.35) : 0;
      this.gasNode.port.postMessage({
        type: 'drive',
        drive: buildGasSimDrive(physics, volume),
        active: volume > 0 && (physics.running || physics.rpm > 30),
        events: useGas ? physics.events.map(toGasSimEvent).filter(Boolean) : [],
      });
    }

    if (this.sampleEngine) {
      this.sampleEngine.update(physics, this.masterGain, this.muted);
    }
  }
}
