// One engine cycle as the simulation recorded it (wasm-engine/gas-sim/recorder.hpp), for drawing it in slow motion.

// Same order as Recorder::Field.
const CYCLE_FIELDS = [
  'steps', 'cylinders', 'focus', 'sections', 'points', 'seconds', 'rotary', 'ownThrottles', 'blown', 'direct',
  'bore', 'crankRadius', 'rodLength', 'clearance', 'rpm', 'throttle', 'boostBar', 'turboSpeed', 'afr', 'sparkDeg',
  'lit', 'injecting', 'injectOpen', 'injectShut', 'exhaustOpen', 'exhaustClose', 'intakeOpen', 'intakeClose',
];
const SECTION_FIELDS = ['role', 'kind', 'length', 'area', 'kelvin', 'points'];
const CYLINDER_FIELDS = ['bar', 'kelvin', 'volume', 'burnt', 'intake', 'exhaust'];

export const ROLE = { inletDuct: 0, trumpet: 1, runner: 2, header: 3, exhaust: 4 };
export const KIND = { open: 0, catalyst: 1, packed: 2, chamber: 3 };
export const LIT = { noSpark: 0, notBurning: 1, burning: 2 };

const RGAS = 287;
const ATMOSPHERE = 101325;

// Angles are in degrees of a four-stroke cycle of the recorded cylinder: 0 = top, start of the intake stroke.
export class EngineCycle {
  constructor(data) {
    this.data = data;
    CYCLE_FIELDS.forEach((name, i) => {
      this[name] = data[i];
    });
    let at = CYCLE_FIELDS.length;
    let point = 0;
    this.pipes = []; // from the air inlet to the tail
    for (let s = 0; s < this.sections; s++) {
      const pipe = Object.fromEntries(SECTION_FIELDS.map((name, i) => [name, data[at + i]]));
      pipe.firstPoint = point;
      point += pipe.points;
      this.pipes.push(pipe);
      at += SECTION_FIELDS.length;
    }
    this._start = at;
    this._pipesAt = 1 + this.cylinders * CYLINDER_FIELDS.length;
    this._stride = this._pipesAt + 2 * this.points;

    const whole = Array.from({ length: this.steps }, (_, i) => this.cylinder(this.focus, (i * 720) / this.steps));
    this.trace = whole.map((c) => c.bar); // pressure in the recorded cylinder
    this.largestVolume = Math.max(...whole.map((c) => c.volume));
  }

  // The value in column `offset` of the steps, between two of them.
  _read(offset, deg) {
    const x = ((((deg % 720) + 720) % 720) / 720) * this.steps;
    const i = Math.floor(x) % this.steps;
    const a = this.data[this._start + i * this._stride + offset];
    const b = this.data[this._start + ((i + 1) % this.steps) * this._stride + offset];
    return a + (b - a) * (x - Math.floor(x));
  }

  manifoldBar(deg) {
    return this._read(0, deg);
  }

  // All cylinders are read at the same moment, so deg is always that of the recorded one.
  cylinder(index, deg) {
    const at = 1 + index * CYLINDER_FIELDS.length;
    const c = {};
    for (let i = 0; i < CYLINDER_FIELDS.length; i++) c[CYLINDER_FIELDS[i]] = this._read(at + i, deg);
    return c;
  }

  // share: how far along the pipe, 0..1 in the direction of the tail. Pressure is in Pa against the air outside.
  _point(pipe, share, deg, column) {
    const x = Math.max(0, Math.min(1, share)) * (pipe.points - 1);
    const i = Math.min(pipe.points - 2, Math.floor(x));
    const at = this._pipesAt + 2 * (pipe.firstPoint + i) + column;
    const a = this._read(at, deg);
    return a + (this._read(at + 2, deg) - a) * (x - i);
  }

  pressure(pipe, share, deg) {
    return this._point(pipe, share, deg, 0);
  }

  // In kg/s, towards the tail.
  flow(pipe, share, deg) {
    return this._point(pipe, share, deg, 1);
  }

  // In kg/m3.
  density(pipe, share, deg) {
    return Math.max(0.1 * ATMOSPHERE, ATMOSPHERE + this.pressure(pipe, share, deg)) / (RGAS * pipe.kelvin);
  }

  // In m/s, towards the tail. The sound simulation has no upper limit, but real gas does not outrun sound in a pipe.
  speed(pipe, share, deg) {
    const sound = Math.sqrt(1.33 * RGAS * pipe.kelvin);
    return Math.max(-sound, Math.min(sound, this.flow(pipe, share, deg) / (this.density(pipe, share, deg) * pipe.area)));
  }

  // Largest pressure swing in the exhaust, in Pa.
  get exhaustSwing() {
    if (this._swing === undefined) {
      this._swing = 0;
      for (const pipe of this.pipes.filter((p) => p.role >= ROLE.header)) {
        for (let step = 0; step < this.steps; step++) {
          for (let i = 0; i < pipe.points; i++) {
            const p = this.data[this._start + step * this._stride + this._pipesAt + 2 * (pipe.firstPoint + i)];
            this._swing = Math.max(this._swing, Math.abs(p));
          }
        }
      }
    }
    return this._swing;
  }
}

// In kg.
export function gasMass({ bar, kelvin, volume }) {
  return (bar * 1e5 * volume) / (RGAS * kelvin);
}
