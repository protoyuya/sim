import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { ENGINES } from '../js/presets.js';
import { stockCar } from '../js/physics.js';
import { planFlyby } from '../js/flyby.js';

const RATE = 48000;
const SOUND = 343;
const ASIDE = 8; // m, as in wasm-engine/gas-sim/flyby.hpp

// Drives the whole flyby. Returns both channels, and where the car was and how fast it revved after each frame.
function pass(rig) {
  const { physics } = rig;
  rig.run(1.5);
  rig.sound = [];
  rig.peak = 0;
  const log = [];
  physics.startFlyby();
  let limited = 0;
  while (physics.flybyPhase && log.length < 20 * rig.fps) {
    rig.frame();
    if (physics.limiterActive) limited++;
    log.push({ x: physics.flybyAheadM === null ? null : -physics.flybyAheadM, rpm: physics.rpm, v: physics.speedMps });
  }
  const samples = rig.sound.flatMap((block) => [...block]);
  const passed = log.findIndex(({ x }) => x > 0) / rig.fps;
  return { log, limited, passed, left: samples.filter((_, i) => i % 2 === 0), right: samples.filter((_, i) => i % 2) };
}

const level = (samples, from, to) => {
  const part = samples.slice(Math.round(from * RATE), Math.round(to * RATE));
  return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
};

// How strong one note is in 0.3 s of sound.
function note(samples, at, hz) {
  const n = 0.3 * RATE;
  const start = Math.round(at * RATE - n / 2);
  let [re, im] = [0, 0];
  for (let i = 0; i < n; i++) {
    const x = samples[start + i] * (1 - Math.cos((2 * Math.PI * i) / n));
    re += x * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += x * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return Math.hypot(re, im);
}

test('every car is planned to pass at speed, below its redline', () => {
  for (const id of Object.keys(ENGINES)) {
    const car = stockCar(id);
    const { speedMps, gear } = planFlyby(car);
    const top = car.getGearMaxSpeed(gear, 'kmh');
    assert.ok(speedMps * 3.6 > 150 && speedMps * 3.6 < 300, `${id}: ${speedMps * 3.6} km/h`);
    assert.ok(speedMps * 3.6 < top * 0.95, `${id}: ${speedMps * 3.6} km/h in gear ${gear}, which ends at ${top}`);
  }
});

test('the note of the engine is higher while the car comes and lower once it has gone, by as much as in reality', () => {
  const { log, passed, left, right } = pass(new CarRig('s54'));
  for (const [ear, at] of [[left, passed - 1.5], [right, passed + 2]]) {
    // The sound that is heard now set off when the car was somewhere else.
    const i = log.findIndex(({ x }, f) => x !== null && f / 60 + Math.hypot(x, ASIDE) / SOUND >= at);
    const { x, v, rpm } = log[i];
    const own = rpm / 20; // a six fires three times per turn
    const expected = own / (1 + (v * x) / Math.hypot(x, ASIDE) / SOUND);
    let heard = 0;
    for (let hz = own * 0.7; hz < own * 1.4; hz += 1) if (note(ear, at, hz) > note(ear, at, heard)) heard = hz;
    assert.ok(Math.abs(heard / expected - 1) < 0.02, `${heard} Hz instead of ${expected}, while the engine makes ${own}`);
  }
});

for (const id of ['s54', 'gt3_cup', 'nascar_cup', 'f1_v10_2004']) {
  test(`${id}: swells, moves from left to right, fades, and leaves the car idling`, () => {
    const rig = new CarRig(id);
    const { physics } = rig;
    const { passed, limited, left, right } = pass(rig);
    assert.ok(passed > 3.5 && passed < 5.5, `passes after ${passed} s`);
    assert.equal(limited, 0, 'hits the rev limiter');
    assert.ok(rig.peak > 0.3 && rig.peak <= 1, `peaks at ${rig.peak}`);
    const near = level(left, passed - 0.2, passed + 0.3);
    assert.ok(near > 5 * level(left, 1, 1.5) && near > 4 * level(right, passed + 3.5, passed + 4));
    assert.ok(level(left, passed - 2, passed - 1) > 2 * level(right, passed - 2, passed - 1));
    assert.ok(level(right, passed + 1, passed + 2) > 2 * level(left, passed + 1, passed + 2));

    // Back at the car it idles quietly. Unburnt fuel may still go off once in the exhaust while the revs settle.
    const peaks = Array.from({ length: 30 }, () => {
      rig.peak = 0;
      rig.run(0.1);
      return rig.peak;
    });
    assert.ok(Math.max(...peaks) > 0.02 && peaks.filter((peak) => peak >= 0.6).length <= 2, `${peaks} back at the car`);
    assert.equal(physics.status, 'running');
    assert.equal(physics.speedMps, 0);
    assert.equal(physics.perf.time0to60, null);
  });
}

test('a flyby can be stopped, and picking another car ends it', () => {
  const rig = new CarRig('s54');
  const { physics } = rig;
  for (const stop of [() => physics.stopFlyby(), () => physics.reset(), () => physics.applyEngineDefaults('s54')]) {
    physics.startFlyby();
    rig.run(1);
    assert.equal(physics.flybyPhase, 'passing');
    stop();
    rig.run(0.5);
    assert.equal(physics.flybyPhase, null);
    assert.equal(physics.speedMps, 0);
    assert.equal(physics.throttle, 0);
  }
});
