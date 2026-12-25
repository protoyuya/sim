// Runs wasm-engine/pkg/gas_sim.wasm. The sound thread, the dyno worker, the tools and the tests all use this.

// The module is built for WASI but only links its file calls for abort messages; nothing uses them.
const NO_FILES = { wasi_snapshot_preview1: { fd_close: () => 8, fd_seek: () => 8, fd_write: () => 8 } };

export const RATE = 48000;
export const BLOCK = 128;

// What the simulation reports. Same order as measure() in wasm-engine/gas-sim/gas_sim.cpp.
export const TELEMETRY = [
  'clockS', 'rpm', 'throttle', 'manifoldPsi', 'turboHz', 'torqueNm', 'speedMps', 'gear', 'shifting', 'limiter',
  'running', 'dragN', 'downforceN', 'distanceM', 'slip', 'accelMps2', 'airMg', 'sparkAdvanceDeg', 'cylinderDeg',
  'cylinderBar', 'knock', 'misfire', 'sparking', 'launchHold',
];

// What the driver and the ECU sliders set. Same order as readControls() and render() in gas_sim.cpp.
export const CONTROLS = [
  'throttle', 'brake', 'clutch', 'ignition', 'autoClutch', 'autoBlip', 'afr', 'advanceDeg', 'volume', 'mic',
];
export const MICS = { behind_car: 0, engine_bay: 1, driver_seat: 2, far_behind: 3, standing_behind: 4, beside: 5, in_front: 6 };

const TYPICAL_LEVEL = 1 / 500; // of the exhaust of a stock road car, as dyno() returns it

export class SimCore {
  constructor(module) {
    this.wasm = new WebAssembly.Instance(module, NO_FILES).exports;
    this.wasm._initialize();
  }

  // Views are made fresh each time, because loading an engine can grow the memory.
  _doubles(ptr, length) {
    return new Float64Array(this.wasm.memory.buffer, ptr, length);
  }

  setControls(controls) {
    const view = this._doubles(this.wasm.controls_ptr(), CONTROLS.length);
    CONTROLS.forEach((name, i) => {
      view[i] = Number(controls[name]);
    });
  }

  // spec: from buildSimSpec(). levels: from dyno(). keep: the same car with another part, so it drives on.
  load(spec, levels, keep) {
    this._doubles(this.wasm.spec_ptr(), spec.length).set(spec);
    this._doubles(this.wasm.levels_ptr(), 3).set(levels);
    this.wasm.load(keep ? 1 : 0);
  }

  // Holds an engine at one speed and full throttle. Takes far longer than real time allows on the sound thread.
  dyno(spec, rpm, seconds, { afr = 13, advanceDeg = -1 } = {}) {
    this._doubles(this.wasm.spec_ptr(), spec.length).set(spec);
    this.setControls({ throttle: 1, brake: 0, clutch: 0, ignition: 1, autoClutch: 1, autoBlip: 1, afr, advanceDeg, volume: 0, mic: 0 });
    const nm = this.wasm.dyno(rpm, seconds);
    const [mapBar, airMg] = this._doubles(this.wasm.telemetry_ptr(), 2);
    return { rpm, nm, mapBar, airMg, levels: Array.from(this._doubles(this.wasm.levels_ptr(), 3)) };
  }

  // How much to turn up a car, from its stock version at full throttle: [exhaust, intake, engine noise].
  // Other parts are then as much louder or quieter as they really are. Of the difference between cars, 30% is left.
  loudness(stockSpec, redlineRpm) {
    const measured = [0.45, 0.65, 0.85].map((share) => this.dyno(stockSpec, redlineRpm * share, 0.2).levels);
    const [exhaust, , engine] = [0, 1, 2].map((i) => 1 / Math.sqrt(measured.reduce((sum, l) => sum + l[i] ** -2, 0) / measured.length));
    const gas = exhaust ** 0.7 * TYPICAL_LEVEL ** 0.3;
    return [gas, gas, engine];
  }

  shift(gear) {
    this.wasm.shift(gear);
  }

  // Drives the car past someone beside the track, until stopCar(). plan: from planFlyby() in js/flyby.js.
  flyby({ speedMps, gear, leadM, engineM, exhaustM }) {
    this.wasm.flyby(speedMps, gear, leadM, engineM, exhaustM);
  }

  // Puts the car back at standstill in neutral.
  stopCar() {
    this.wasm.stop_car();
  }

  // Moves the car on by `frames` samples and returns them as interleaved stereo.
  render(frames) {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.render(frames), frames * 2);
  }

  telemetry() {
    this.wasm.measure();
    return Array.from(this._doubles(this.wasm.telemetry_ptr(), TELEMETRY.length));
  }

  // Pressure in cylinder 1, in bar, every 10 degrees of its four strokes.
  trace() {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.trace_ptr(), 72).slice();
  }

  // Record what happens in one cylinder and in the pipes it breathes through, cycle after cycle; -1 = none.
  watch(cylinder) {
    this.wasm.watch(cylinder);
  }

  // The newest recorded cycle, for EngineCycle, or null if none was completed since the last call.
  cycle() {
    const size = this.wasm.cycle_size();
    return size ? new Float32Array(this.wasm.memory.buffer, this.wasm.cycle_ptr(), size).slice() : null;
  }
}
