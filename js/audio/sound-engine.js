// Connects the page to the simulation on the sound thread, and the simulation to the speakers.
import { buildSimSpec } from './sim-spec.js';
import { RATE } from './sim-core.js';
import { stockCar } from '../physics.js';

const WASM_URL = './wasm-engine/pkg/gas_sim.wasm';
const ECHO_URL = './assets/audio/exhaust-echo.wav';
// How much of a real exhaust's echo each microphone hears, added to the direct sound.
export const ECHO_MIX = { behind_car: 0.5, far_behind: 0.5, engine_bay: 0.15, driver_seat: 0.25, standing_behind: 0.5, beside: 0.35, in_front: 0.2, flyby: 0.3 };

// Scales a recorded echo so that at a mix of 1 it is as loud as the direct sound.
export function normalizeEcho(samples) {
  const energy = samples.reduce((sum, x) => sum + x * x, 0);
  return samples.map((x) => x / Math.sqrt(energy));
}

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.node = null;
    this.echoGain = null;
    this.muted = false;
    this.volume = 0.75;
    this.failed = null; // why there is no engine to hear: 'unsupported', 'load', or null
    this._starting = null;
    this._module = null; // promise of the compiled simulation
    this._worker = null;
    this._report = null; // newest telemetry, not yet read by update()
    this.watched = -1; // cylinder to record for the engine view, or -1 while nobody looks
    this.cycle = null; // the newest recording, as numbers for EngineCycle
    this._fitted = false; // the simulation has reported at least once

    this._measureId = 0;
    this._measuredKey = '';
    this._job = null; // the newest build, kept to measure it again after a failure
    this._measureFailed = false;
    this._wanted = null; // build that is on the dyno
    this._ready = null; // newest build with known loudness
    this._engineOnTrack = null;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  // The car keeps running, silently.
  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  // Call from a click or a key press. Browsers do not allow sound before that.
  // Safe to call again: it tries whatever failed once more, and resumes sound that the browser paused.
  async init() {
    if (!window.AudioWorkletNode || !window.WebAssembly || !window.Worker) {
      this.failed = 'unsupported';
      throw new Error('This browser has no AudioWorklet, WebAssembly or Worker');
    }
    this.failed = null;
    if (this._measureFailed) this._measure(this._job);
    this._starting ??= this._start().catch((err) => {
      this._starting = null; // so that the next click tries again
      this.ctx?.close(); // a context does not load a worklet again after a failure
      this.ctx = null;
      this.failed = 'load';
      throw err;
    });
    await this._starting;
    // Not only 'suspended': iPhones also report 'interrupted', for example after a call
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  get paused() {
    return Boolean(this.node) && this.ctx.state !== 'running';
  }

  async _start() {
    this.ctx ??= new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
    const [module] = await Promise.all([
      this._loadModule(),
      this.ctx.audioWorklet.addModule('./js/audio/sim-worklet.js'),
    ]);
    const { ctx } = this;
    this.node = new AudioWorkletNode(ctx, 'sim-processor', { numberOfInputs: 0, outputChannelCount: [2] });
    this.node.port.postMessage({ module });
    this.node.port.onmessage = ({ data }) => {
      if (data.cycle) this.cycle = data.cycle;
      else this._report = data;
    };

    const safety = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 6, ratio: 8, attack: 0.002, release: 0.12 });
    this.analyser = new AnalyserNode(ctx, { fftSize: 1024, smoothingTimeConstant: 0.78 });
    this.echoGain = new GainNode(ctx, { gain: 0 });
    this.node.connect(safety);
    this.echoGain.connect(safety);
    // A compressor node also turns everything up, by 2 to 3 dB here, and the speakers cut off whatever goes past 1.
    const headroom = new GainNode(ctx, { gain: 0.8 });
    safety.connect(headroom).connect(this.analyser).connect(ctx.destination);
    this._loadEcho();

    // The page stops sending pedals in a hidden tab, so stop the car as well.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend();
      else ctx.resume().catch(() => {}); // the next tap tries again
    });
    this._fit();
  }

  _loadModule() {
    this._module ??= fetch(WASM_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`${WASM_URL}: HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((bytes) => WebAssembly.compile(bytes))
      .catch((err) => {
        this._module = null;
        throw err;
      });
    return this._module;
  }

  // The car also works without the recorded echo.
  async _loadEcho() {
    try {
      const response = await fetch(ECHO_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      buffer.copyToChannel(normalizeEcho(buffer.getChannelData(0)), 0);
      const convolver = new ConvolverNode(this.ctx, { buffer, disableNormalization: true });
      this.node.connect(convolver).connect(this.echoGain);
    } catch (err) {
      console.warn('Exhaust echo failed to load:', err);
    }
  }

  // Call after any change to the car, its parts or its ECU settings, also before the sound has started.
  applyConfig(physics) {
    const { afr, advanceDeg } = physics.controls(0);
    const spec = buildSimSpec(physics);
    const key = [...spec, afr, advanceDeg].join();
    if (key === this._measuredKey) return; // moved the microphone, for example
    this._measuredKey = key;
    physics.dynoCurve = null;
    const { id: engineId, idleRpm, redlineRpm } = physics.engine;
    this._wanted = { id: ++this._measureId, spec, engineId, physics };
    const stockSpec = buildSimSpec(stockCar(engineId));
    this._job = { id: this._measureId, spec, stockSpec, engineId, idleRpm, redlineRpm, ecu: { afr, advanceDeg } };
    this._measure(this._job);
  }

  async _measure(job) {
    this._measureFailed = false;
    try {
      const module = await this._loadModule();
      if (!this._worker) {
        this._worker = new Worker(new URL('./dyno-worker.js', import.meta.url), { type: 'module' });
        this._worker.postMessage({ module });
        this._worker.onmessage = ({ data }) => this._onMeasured(data);
        this._worker.onerror = (event) => {
          this._worker.terminate();
          this._worker = null;
          this._onMeasureFailed(event);
        };
      }
      this._worker.postMessage(job);
    } catch (err) {
      this._onMeasureFailed(err);
    }
  }

  _onMeasureFailed(err) {
    this._measureFailed = true;
    this.failed = 'load';
    console.error('The simulation failed to load:', err);
  }

  _onMeasured({ id, levels, curve }) {
    if (id !== this._measureId) return;
    this.failed = null;
    if (curve) this._wanted.physics.dynoCurve = curve;
    if (levels) {
      this._ready = { ...this._wanted, levels };
      this._fit();
    }
  }

  // Puts the newest measured build in the car. The same engine drives on; another engine is another car.
  _fit() {
    if (!this.node || !this._ready) return;
    const { spec, levels, engineId } = this._ready;
    this.node.port.postMessage({ spec, levels, keep: engineId === this._engineOnTrack });
    if (engineId !== this._engineOnTrack) this.cycle = null;
    this._engineOnTrack = engineId;
    this._ready = null;
  }

  // Once per frame: sends the pedals and reads back what the car did.
  update(physics) {
    if (!this.node) {
      physics.status = this._starting && physics.running && !this.failed ? 'loading' : 'off';
      return;
    }
    // Wait for the car that is picked: until it has been measured, another one is still running.
    const isFitted = this._engineOnTrack === physics.config.engineId;
    const flyby = physics.flybyPhase === 'waiting' && isFitted ? physics.beginFlyby() : null;
    this.node.port.postMessage({
      controls: physics.controls(this.muted ? 0 : this.volume),
      watch: this.watched,
      stopCar: physics.resetRequested,
      flyby,
      shifts: physics.shiftRequests.splice(0),
    });
    physics.resetRequested = false;
    const place = physics.flybyPhase && physics.flybyPhase !== 'waiting' ? 'flyby' : physics.config.listenerId;
    this.echoGain.gain.setTargetAtTime(ECHO_MIX[place] ?? 0, this.ctx.currentTime, 0.03);

    if (this._report) {
      physics.receive(this._report.telemetry, this._report.trace);
      this._report = null;
      this._fitted = true;
    } else if (!this._fitted) {
      physics.status = physics.running && !this.failed ? 'loading' : 'off';
    }
  }
}
