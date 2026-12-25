// Drives a car without a browser, for tools and tests: it does what js/audio/sound-engine.js does, in one thread.
import { readFileSync } from 'node:fs';
import { DrivetrainPhysics, stockCar } from '../js/physics.js';
import { SimCore, RATE, BLOCK } from '../js/audio/sim-core.js';
import { buildSimSpec } from '../js/audio/sim-spec.js';

const module = new WebAssembly.Module(readFileSync(new URL('../wasm-engine/pkg/gas_sim.wasm', import.meta.url)));

const loudness = new Map(); // by engine

export class CarRig {
  constructor(engineId, parts = {}, fps = 60) {
    this.fps = fps;
    this.time = 0;
    this.cpuMs = 0;
    this.sound = null; // set to [] to keep the sound, as blocks of interleaved stereo
    this.peak = 0;
    this.physics = new DrivetrainPhysics();
    this.physics.applyEngineDefaults(engineId);
    Object.assign(this.physics.config, parts);
    this.core = new SimCore(module);
    this.fit(false);
  }

  // Fits the parts now in physics.config.
  fit(keep) {
    const spec = buildSimSpec(this.physics);
    const { id, redlineRpm } = this.physics.engine;
    if (!loudness.has(id)) loudness.set(id, this.core.loudness(buildSimSpec(stockCar(id)), redlineRpm));
    this.core.load(spec, loudness.get(id), keep);
  }

  torqueAt(rpm) {
    const { afr, advanceDeg } = this.physics.controls(0);
    return this.core.dyno(buildSimSpec(this.physics), rpm, 0.15, { afr, advanceDeg }).nm;
  }

  frame() {
    const { physics, core } = this;
    physics.step(1 / this.fps);
    const flyby = physics.flybyPhase === 'waiting' ? physics.beginFlyby() : null;
    core.setControls(physics.controls(0.75));
    if (physics.resetRequested) core.stopCar();
    physics.resetRequested = false;
    if (flyby) core.flyby(flyby);
    for (const gear of physics.shiftRequests.splice(0)) core.shift(gear);
    const started = performance.now();
    for (let left = Math.round(RATE / this.fps); left > 0; left -= BLOCK) {
      const samples = core.render(Math.min(BLOCK, left));
      if (this.sound) this.sound.push(samples.slice());
      for (const x of samples) if (!(Math.abs(x) <= this.peak)) this.peak = Math.abs(x);
    }
    this.cpuMs += performance.now() - started;
    physics.receive(core.telemetry(), core.trace());
    this.time += 1 / this.fps;
  }

  // drive(secondsSinceStart) is called before each frame. Returns the engine speed after each frame.
  run(seconds, drive = () => {}) {
    const rpms = [];
    for (let i = 0; i < Math.round(seconds * this.fps); i++) {
      drive(i / this.fps);
      this.frame();
      rpms.push(this.physics.rpm);
    }
    return rpms;
  }
}
