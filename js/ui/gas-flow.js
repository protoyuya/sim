// The dots of gas in the engine view. Each stands for a fixed mass of gas in the part of the engine where it is,
// and moves as the recorded cycle (js/audio/engine-cycle.js) says the gas there moved. The drawing is in
// engine-cutaway.js; this file knows places only as metres along a pipe or as shares (u, v) of a chamber.
import { gasMass } from '../audio/engine-cycle.js';

export const AIR = 0;
export const FUEL = 1;
export const BURNT = 2;

const DOT_DENSITY = 0.0125; // dots per square pixel in gas of 1 kg/m3
const FUEL_DOTS = 4; // fuel weighs so little that each of its dots stands for a quarter of the mass
const STOICH = 14.7; // kg of air that burn 1 kg of petrol
const UNBURNT_DENSITY = 3.5; // against burnt gas at the same pressure
const MAX_STEP_DEG = 4;

const random = (from, to) => from + Math.random() * (to - from);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// Whether something that happens `expected` times on average happens now, and how often.
const times = (expected) => Math.floor(expected + Math.random());

export class GasFlow {
  // layout: from engine-cutaway.js. `lines` are runs of pipe: duct, runner, header and tail.
  constructor(layout, cycle, deg) {
    this.layout = layout;
    this.puffs = []; // left the tail
    this.lines = Object.fromEntries(
      Object.entries(layout.lines).map(([name, line]) => [name, {
        parts: line.parts, length: line.length, dots: [], waiting: [0, 0, 0], due: 0, speeds: [],
      }])
    );
    this.box = [];
    this.chambers = layout.chambers.map((shape) => ({ shape, dots: [], waiting: [0, 0, 0], alight: false, burnt: 0 }));
    this._measure(cycle);
    this._fill(cycle, deg);
  }

  // Mass of one dot, in each part of each pipe and in the chambers.
  _measure(cycle) {
    for (const line of Object.values(this.lines)) {
      for (const part of line.parts) {
        part.dotMass = (part.pipe.area * part.length) / (DOT_DENSITY * part.pixels);
      }
    }
    const { shape } = this.chambers[0];
    this.chamberDot = cycle.cylinder(shape.cylinder, 180).volume / (DOT_DENSITY * shape.pixels(180));
  }

  _partAt(line, at) {
    return line.parts.find((p) => at < p.from + p.length) || line.parts[line.parts.length - 1];
  }

  _fill(cycle, deg) {
    for (const [name, line] of Object.entries(this.lines)) {
      const kind = name === 'duct' || name === 'runner' ? AIR : BURNT;
      for (const part of line.parts) {
        for (let n = this._wanted(cycle, part, deg); n > 0; n--) this._addToLine(line, kind, part.from + Math.random() * part.length);
      }
    }
    this._settleBox(cycle, deg, 1);
    for (const chamber of this.chambers) {
      const gas = cycle.cylinder(chamber.shape.cylinder, deg);
      const burnt = chamber.shape.phase(deg) > 360;
      for (let n = gasMass(gas) / this.chamberDot; n > 0; n--) this._addToChamber(chamber, burnt ? BURNT : AIR, Math.random(), Math.random());
    }
  }

  _wanted(cycle, part, deg) {
    return cycle.density(part.pipe, 0.5, deg) * DOT_DENSITY * part.pixels;
  }

  _addToLine(line, kind, at) {
    line.dots.push({ kind, at, lane: random(-1, 1), part: this._partAt(line, at) });
  }

  _addToChamber(chamber, kind, u, v, du = 0, dv = 0) {
    chamber.dots.push({ kind, u, v, du, dv });
  }

  // Moves everything on by `degrees` of the cycle, to `deg`.
  advance(cycle, deg, degrees) {
    const steps = Math.ceil(degrees / MAX_STEP_DEG);
    const step = degrees / steps;
    for (let i = steps - 1; i >= 0; i--) this._step(cycle, (deg - i * step + 720) % 720, step);
    this._settleBox(cycle, deg, clamp01(degrees / 30));
    this._settle(cycle, deg, clamp01(degrees / 60));
  }

  _step(cycle, deg, step) {
    const seconds = (step / 720) * cycle.seconds;
    const { duct, runner, header, tail } = this.lines;
    for (const line of Object.values(this.lines)) this._readSpeeds(cycle, line, deg);

    // Out of the open air into the inlet, and out of the manifold into the runner
    this._pour(duct, 'start', seconds, () => AIR);
    this._pour(runner, 'start', seconds, () => (this.box.length ? this.box[Math.floor(Math.random() * this.box.length)].kind : AIR));
    // The other cylinders also breathe out into the collector
    this._pour(tail, 'start', seconds, (credit) => credit ?? BURNT);
    this._pour(header, 'end', seconds, () => BURNT);
    this._pour(tail, 'end', seconds, () => AIR);

    const open = (side) => this.chambers.reduce((best, c) => (this._valve(cycle, c, side, deg) > this._valve(cycle, best, side, deg) ? c : best));
    const filling = open('intake');
    const emptying = open('exhaust');

    this._inject(cycle, deg, step, filling);
    this._moveLine(duct, seconds, () => {}, (dot, mass) => { if (times(mass / this.boxDot)) this._addToBox(dot.kind); });
    this._moveLine(runner, seconds, () => {}, (dot, mass) => this._enter(filling, dot.kind, mass));
    this._moveLine(header, seconds, (dot, mass) => this._enter(emptying, dot.kind, mass), (dot, mass) => {
      tail.waiting[dot.kind] += mass / tail.parts[0].dotMass;
    });
    this._moveLine(tail, seconds, () => {}, (dot) => this.puffs.push({ kind: dot.kind, lane: dot.lane, age: 0, speed: Math.max(0, tail.speeds.at(-1).at(-1)) }));

    const runnerEnd = this._flow(cycle, runner, 'end', deg);
    const headerStart = this._flow(cycle, header, 'start', deg);
    for (const chamber of this.chambers) {
      const { shape } = chamber;
      this._arrive(chamber, shape.inlet(deg));
      const back = chamber === filling ? Math.max(0, -runnerEnd) * seconds : 0;
      const out = chamber === emptying ? Math.max(0, headerStart) * seconds : 0;
      this._stir(chamber, cycle, deg, step, out > back ? shape.outlet(deg) : shape.inlet(deg), Math.max(out, back));
      this._leave(chamber, back, shape.inlet(deg), runner, 'end');
      this._leave(chamber, out, shape.outlet(deg), header, 'start');
      this._burn(chamber, cycle, deg);
    }
    this._movePuffs(seconds);
  }

  _valve(cycle, chamber, side, deg) {
    return cycle.cylinder(chamber.shape.cylinder, deg)[side];
  }

  // ---- pipes ----

  _readSpeeds(cycle, line, deg) {
    line.speeds = line.parts.map(({ pipe }) =>
      Array.from({ length: pipe.points }, (_, i) => cycle.speed(pipe, i / (pipe.points - 1), deg)));
  }

  // Kilograms per second at one end, towards the tail.
  _flow(cycle, line, end, deg) {
    const { pipe } = end === 'start' ? line.parts[0] : line.parts.at(-1);
    return cycle.flow(pipe, end === 'start' ? 0 : 1, deg);
  }

  // Gas that comes in at one end of a pipe: as many dots as the stream there carries.
  _pour(line, end, seconds, kindOf) {
    const first = end === 'start';
    const part = first ? line.parts[0] : line.parts.at(-1);
    const speed = first ? line.speeds[0][0] : -line.speeds.at(-1).at(-1);
    if (speed <= 0) return;
    const moved = speed * seconds;
    const perMetre = (part.pixels / part.length) * DOT_DENSITY * (101325 / 287 / part.pipe.kelvin);
    for (let n = times(moved * perMetre); n > 0; n--) {
      const credit = line.waiting.findIndex((w, kind) => kind !== BURNT && w >= 1);
      if (credit >= 0) line.waiting[credit]--;
      const kind = kindOf(credit >= 0 ? credit : undefined);
      this._addToLine(line, kind, first ? Math.random() * moved : line.length - Math.random() * moved);
    }
    for (let kind = 0; kind < 3; kind++) line.waiting[kind] = Math.min(line.waiting[kind], 6);
  }

  _moveLine(line, seconds, backOut, out) {
    const kept = [];
    for (const dot of line.dots) {
      const before = dot.part;
      const speeds = line.speeds[line.parts.indexOf(before)];
      const x = clamp01((dot.at - before.from) / before.length) * (speeds.length - 1);
      const i = Math.min(speeds.length - 2, Math.floor(x));
      dot.at += (speeds[i] + (speeds[i + 1] - speeds[i]) * (x - i)) * seconds;
      const mass = before.dotMass / (dot.kind === FUEL ? FUEL_DOTS : 1);
      if (dot.at < 0) {
        backOut(dot, mass);
      } else if (dot.at >= line.length) {
        out(dot, mass);
      } else {
        dot.part = this._partAt(line, dot.at);
        // A dot stands for more or less gas in the next section, so there it becomes fewer or more dots.
        const copies = dot.part === before ? 1 : times(before.dotMass / dot.part.dotMass);
        for (let n = 0; n < copies; n++) kept.push(n ? { ...dot, lane: random(-1, 1) } : dot);
      }
    }
    line.dots = kept;
  }

  // ---- manifold or airbox ----

  _addToBox(kind) {
    this.box.push({ kind, x: Math.random(), y: 1, dx: random(-1, 1), dy: random(-1, 0), age: 0 });
  }

  _settleBox(cycle, deg, share) {
    const { box } = this.layout;
    const density = ((cycle.ownThrottles ? 1.01325 : cycle.manifoldBar(deg)) * 1e5) / (287 * 312);
    this.boxDot = box.volume / (DOT_DENSITY * box.pixels);
    const missing = density * DOT_DENSITY * box.pixels - this.box.length;
    for (let n = times(Math.max(0, missing) * share); n > 0; n--) {
      this.box.push({ kind: AIR, x: Math.random(), y: Math.random(), dx: random(-1, 1), dy: random(-1, 1), age: 0 });
    }
    // The other cylinders take their share
    for (let n = times(Math.max(0, -missing) * share); n > 0; n--) this.box.splice(Math.floor(Math.random() * this.box.length), 1);
    for (const dot of this.box) {
      for (const [at, speed] of [['x', 'dx'], ['y', 'dy']]) {
        dot[speed] = Math.max(-1, Math.min(1, dot[speed] + random(-0.3, 0.3) * share));
        dot[at] += dot[speed] * 0.35 * share;
        if (dot[at] < 0 || dot[at] > 1) dot[speed] *= -1;
        dot[at] = clamp01(dot[at]);
      }
    }
  }

  // Takes out the small errors that add up, so that every place holds as much gas as in the simulation.
  _settle(cycle, deg, share) {
    for (const line of Object.values(this.lines)) {
      const counts = new Map(line.parts.map((part) => [part, 0]));
      for (const dot of line.dots) if (dot.kind !== FUEL) counts.set(dot.part, counts.get(dot.part) + 1);
      for (const [part, count] of counts) {
        const wanted = this._wanted(cycle, part, deg);
        const kind = line === this.lines.duct || line === this.lines.runner ? AIR : BURNT;
        for (let n = times(Math.max(0, wanted * 0.8 - count) * share); n > 0; n--) this._addToLine(line, kind, part.from + Math.random() * part.length);
        for (let n = times(Math.max(0, count - wanted * 1.25) * share); n > 0; n--) {
          const i = line.dots.findIndex((dot) => dot.part === part && dot.kind !== FUEL);
          if (i >= 0) line.dots.splice(i, 1);
        }
      }
    }
    for (const chamber of this.chambers) {
      const wanted = gasMass(cycle.cylinder(chamber.shape.cylinder, deg)) / this.chamberDot;
      const gas = chamber.dots.filter((dot) => dot.kind !== FUEL);
      const error = wanted - gas.length;
      if (Math.abs(error) < 2 + wanted * 0.08) continue;
      for (let n = times(Math.abs(error) * share); n > 0 && gas.length; n--) {
        const dot = gas[Math.floor(Math.random() * gas.length)];
        if (error > 0) this._addToChamber(chamber, dot.kind, Math.random(), Math.random());
        else if (chamber.dots.includes(dot)) chamber.dots.splice(chamber.dots.indexOf(dot), 1);
      }
    }
  }

  // ---- cylinders ----

  _inject(cycle, deg, step, filling) {
    const passed = (((deg - cycle.injectOpen) % 720) + 720) % 720;
    const window = (((cycle.injectShut - cycle.injectOpen) % 720) + 720) % 720;
    for (const chamber of cycle.direct ? this.chambers : [filling]) {
      // Fuel goes in for each face of a rotor, one after the other
      const since = cycle.direct ? (((chamber.shape.phase(deg) - cycle.injectOpen) % 720) + 720) % 720 : passed % (720 / this.chambers.length);
      chamber.spraying = Boolean(cycle.injecting) && since < window;
      if (!chamber.spraying) continue;
      const { cylinder, phase } = chamber.shape;
      const charge = gasMass(cycle.cylinder(cylinder, deg + 300 - phase(deg))) / (1 + cycle.afr); // kg of fuel
      const fuel = ((charge / this.chamberDot) * FUEL_DOTS * step) / window;
      if (cycle.direct) {
        const at = chamber.shape.injector(deg);
        for (let n = times(fuel); n > 0; n--) this._addToChamber(chamber, FUEL, at[0], at[1], random(0.5, 3), random(0.5, 3));
      } else {
        const { runner } = this.lines;
        const part = runner.parts.at(-1);
        for (let n = times((fuel * this.chamberDot) / part.dotMass); n > 0; n--) this._addToLine(runner, FUEL, runner.length - random(0.1, 0.5) * part.length);
      }
    }
  }

  _enter(chamber, kind, mass) {
    chamber.waiting[kind] += (mass * (kind === FUEL ? FUEL_DOTS : 1)) / this.chamberDot;
  }

  // Dots that came through a valve
  _arrive(chamber, [u, v, du, dv]) {
    chamber.waiting.forEach((_, kind) => {
      while (chamber.waiting[kind] >= 1) {
        chamber.waiting[kind]--;
        this._addToChamber(chamber, kind, clamp01(u + random(-0.12, 0.12)), v + random(0, 0.05), du * random(0.4, 1.4) + random(-1, 1), dv * random(0.4, 1.4));
      }
    });
  }

  // mass: what leaves in this step, which draws the rest towards the valve.
  _stir(chamber, cycle, deg, step, [u, v], mass) {
    const [width, height] = chamber.shape.size(deg);
    const share = Math.min(0.5, mass / gasMass(cycle.cylinder(chamber.shape.cylinder, deg)));
    for (const dot of chamber.dots) {
      const calm = Math.exp(-step / 60);
      dot.du = dot.du * calm + random(-0.35, 0.35) * Math.sqrt(step);
      dot.dv = dot.dv * calm + random(-0.35, 0.35) * Math.sqrt(step);
      dot.u += (dot.du * step) / width + (u - dot.u) * share * 0.7;
      dot.v += (dot.dv * step) / Math.max(height, 8) + (v - dot.v) * share * 0.7;
      if (dot.u < 0 || dot.u > 1) { dot.u = clamp01(dot.u); dot.du *= -0.6; }
      if (dot.v < 0 || dot.v > 1) { dot.v = clamp01(dot.v); dot.dv *= -0.6; }
    }
  }

  // The dots nearest to the valve go out through it.
  _leave(chamber, mass, [u, v], line, end) {
    const n = Math.min(chamber.dots.length, times(mass / this.chamberDot));
    if (!n) return;
    const part = end === 'start' ? line.parts[0] : line.parts.at(-1);
    const far = (dot) => (dot.u - u) ** 2 + (dot.v - v) ** 2;
    chamber.dots.sort((a, b) => far(b) - far(a));
    for (const dot of chamber.dots.splice(chamber.dots.length - n, n)) {
      const inset = Math.random() * 0.05 * part.length;
      for (let copies = times(this.chamberDot / part.dotMass); copies > 0; copies--) {
        this._addToLine(line, dot.kind, end === 'start' ? inset : line.length - inset);
      }
    }
  }

  // The flame spreads from the plug. What it has passed is burnt, except for what had no partner left to burn with.
  _burn(chamber, cycle, deg) {
    const { shape } = chamber;
    const { burnt } = cycle.cylinder(shape.cylinder, deg);
    const phase = shape.phase(deg);
    if (phase < 270) {
      chamber.alight = false;
      chamber.reach = 0;
      return;
    }
    if (burnt < 0.003 || (chamber.alight && chamber.reach === Infinity)) return;
    if (!chamber.alight) {
      chamber.alight = true;
      const sparedFuel = Math.max(0, 1 - cycle.afr / STOICH);
      const sparedAir = Math.max(0, 1 - STOICH / cycle.afr);
      for (const dot of chamber.dots) dot.spared = Math.random() < (dot.kind === FUEL ? sparedFuel : dot.kind === AIR ? sparedAir : 0);
    }
    // Burnt gas is thin, so it fills more of the chamber than its share of the mass
    const filled = burnt / (burnt + (1 - burnt) / UNBURNT_DENSITY);
    chamber.reach = burnt > 0.985 ? Infinity : shape.reach(deg, filled);
    chamber.dots = chamber.dots.filter((dot) => {
      if (dot.kind === BURNT || dot.spared || shape.fromPlug(deg, dot.u, dot.v) > chamber.reach) return true;
      if (dot.kind === FUEL) return false;
      dot.kind = BURNT;
      return true;
    });
  }

  // ---- behind the car ----

  _movePuffs(seconds) {
    for (const puff of this.puffs) {
      puff.age += seconds;
      puff.at = (puff.at || 0) + puff.speed * seconds;
      puff.speed *= Math.exp(-seconds * 60);
    }
    this.puffs = this.puffs.filter((puff) => puff.age < 0.025);
  }
}
