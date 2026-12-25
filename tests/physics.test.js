import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CarRig } from '../tools/car-rig.mjs';
import { ENGINES, LISTENER_POSITIONS } from '../js/presets.js';
import { SPEC_FIELDS, buildSimSpec } from '../js/audio/sim-spec.js';

const off = (value, target) => Math.abs(value / target - 1);
const range = (values) => [Math.min(...values), Math.max(...values)];

test('JavaScript and the simulation agree on the layout of the spec', () => {
  assert.equal(new CarRig('s54').core.wasm.spec_scalars(), SPEC_FIELDS.length);
});

test('the exhaust echo is a 48 kHz mono 16-bit file with a plain header', () => {
  const file = readFileSync(new URL('../assets/audio/exhaust-echo.wav', import.meta.url));
  assert.equal(file.toString('latin1', 36, 40), 'data');
  assert.deepEqual([file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)], [1, 48000, 16]);
});

test('0-60 mph does not depend on the frame rate', () => {
  const times = [30, 60, 144].map((fps) => {
    const rig = new CarRig('s54', {}, fps);
    rig.run(2);
    rig.physics.startDemoPull();
    while (rig.physics.perf.time0to60 === null && rig.time < 30) rig.frame();
    return rig.physics.perf.time0to60;
  });
  const [fast, slow] = range(times);
  assert.ok(slow / fast < 1.04, `0-60 times ${times.map((t) => t?.toFixed(2))} s`);
});

// Drives like a person: full throttle, and the next gear at the redline.
function handDrivenTo60(rig) {
  const { physics } = rig;
  const end = rig.time + 20;
  while (physics.perf.time0to60 === null && rig.time < end) {
    physics.throttle = 1;
    if (physics.rpm > physics.engine.redlineRpm * 0.97 && !physics.shifting && physics.gear < 3) {
      physics.shiftUp();
      rig.run(0.4);
    }
    rig.frame();
  }
  return physics.perf.time0to60;
}

test('the 0-60 timer does not count creeping in gear before the driver gives it gas', () => {
  const standing = new CarRig('s54');
  standing.run(3);
  standing.physics.requestShift(1);
  standing.run(1);
  const expected = handDrivenTo60(standing);
  assert.ok(expected > 4.9 && expected < 5.6, `${expected} s from a stop`);

  // Revving in neutral and then selecting 1st, or a blip in 1st, leaves the car rolling slowly
  const revThenFirst = (rig) => {
    rig.run(1.5, () => { rig.physics.throttle = 0.8; });
    rig.physics.throttle = 0;
    rig.physics.requestShift(1);
  };
  const blipInFirst = (rig) => {
    rig.physics.requestShift(1);
    rig.run(1);
    rig.run(0.24, () => { rig.physics.throttle = 0.92; });
    rig.physics.throttle = 0;
  };
  for (const start of [revThenFirst, blipInFirst]) {
    const rig = new CarRig('s54');
    rig.run(3);
    start(rig);
    rig.run(4);
    assert.ok(rig.physics.speedMps > 0.3, `${start.name} leaves it rolling at ${rig.physics.speedMps} m/s`);
    assert.equal(rig.physics.perf.state, 'READY');
    const sec = handDrivenTo60(rig);
    assert.ok(sec > expected - 0.7 && sec < expected + 0.2, `${start.name}: ${sec} s instead of ${expected}`);
  }
});

test('the revs of the S54 fall from 7200 to 2000 rpm in neutral in 2 to 2.8 s', () => {
  const rig = new CarRig('s54');
  rig.run(3);
  rig.run(1.5, () => { rig.physics.throttle = 1; });
  rig.physics.throttle = 0;
  const secondsTo = (rpm) => {
    while (rig.physics.rpm > rpm && rig.time < 20) rig.frame();
    return rig.time;
  };
  const sec = -secondsTo(7200) + secondsTo(2000);
  assert.ok(sec > 2 && sec < 2.8, `${sec} s`);
});

// 3rd gear at about half the redline, on a light throttle
function cruise(engineId, parts) {
  const rig = new CarRig(engineId, parts);
  const { physics } = rig;
  rig.run(2);
  physics.requestShift(1);
  for (const next of [2, 3]) {
    while (physics.rpm < physics.engine.redlineRpm * 0.75 && rig.time < 30) rig.run(0.05, () => { physics.throttle = 0.7; });
    physics.requestShift(next);
    rig.run(0.8);
  }
  physics.throttle = 0.3;
  rig.run(0.5);
  assert.equal(physics.gear, 3);
  return rig;
}
const wheelRpm = (physics) => (physics.getSpeedKmh() / physics.getGearMaxSpeed(physics.gear, 'kmh')) * physics.engine.redlineRpm;

test('engine speed follows the wheels in gear', () => {
  const { physics } = cruise('s54');
  assert.ok(off(physics.rpm, wheelRpm(physics)) < 0.05, `${physics.rpm} rpm, wheels ${wheelRpm(physics)}`);
});

test('a downshift raises the revs, and one that would over-rev the engine is refused', () => {
  const rig = cruise('s54');
  const { physics } = rig;
  const before = physics.rpm;
  physics.shiftDown();
  rig.run(1);
  assert.equal(physics.gear, 2);
  assert.ok(physics.rpm > before * 1.2, `${before} to ${physics.rpm} rpm`);
  while (physics.rpm < physics.engine.redlineRpm * 0.9) rig.run(0.05, () => { physics.throttle = 1; });
  physics.requestShift(1);
  rig.run(0.5);
  assert.equal(physics.gear, 2);
});

test('two quick taps go up two gears', () => {
  const rig = cruise('gt3_flat6');
  rig.physics.shiftUp();
  rig.frame();
  rig.physics.shiftUp();
  rig.run(1);
  assert.equal(rig.physics.gear, 5);
});

test('a manual gearbox needs the clutch when it is not automatic', () => {
  const rig = new CarRig('s54');
  const { physics } = rig;
  physics.config.autoClutch = false;
  rig.run(2);
  physics.requestShift(1);
  rig.run(0.5);
  assert.equal(physics.gear, 0);
  physics.clutch = 1;
  rig.run(0.3);
  physics.requestShift(1);
  rig.run(0.6);
  assert.equal(physics.gear, 1);
  assert.equal(physics.status, 'running');
});

test('reverse drives backwards, and not while rolling forwards', () => {
  const rig = new CarRig('s54');
  const { physics } = rig;
  rig.run(2);
  physics.requestShift(-1);
  rig.run(2, () => { physics.throttle = 0.3; });
  assert.ok(physics.speedMps < -1, `${physics.speedMps} m/s`);
  const moving = cruise('s54');
  moving.physics.requestShift(-1);
  moving.run(0.5);
  assert.equal(moving.physics.gear, 3);
});

test('switching the ignition off stops the engine, and on starts it again', () => {
  const rig = new CarRig('coyote_v8');
  const { physics } = rig;
  rig.run(2);
  physics.running = false;
  rig.run(3);
  assert.equal(physics.status, 'off');
  assert.ok(physics.rpm < 20, `${physics.rpm} rpm`);
  physics.running = true;
  rig.run(2.5);
  assert.equal(physics.status, 'running');
});

test('a bad fuel mix and too much spark advance cost power', () => {
  const rig = new CarRig('s54');
  const { combustion } = rig.physics;
  const best = rig.torqueAt(5000);
  combustion.targetAfr = 17.5;
  assert.ok(rig.torqueAt(5000) < best * 0.9);
  combustion.targetAfr = 13.2;
  combustion.autoTiming = false;
  combustion.manualTimingDeg = 42;
  assert.ok(rig.torqueAt(5000) < best * 0.97);
  combustion.manualTimingDeg = 0;
  assert.ok(rig.torqueAt(5000) < best * 0.97);
});

test('a part swapped while driving keeps the car moving', () => {
  const rig = cruise('s54');
  const { rpm, speedMps } = rig.physics;
  rig.physics.config.mufflerId = 'straight';
  rig.fit(true);
  rig.run(0.2);
  assert.ok(off(rig.physics.speedMps, speedMps) < 0.05);
  assert.ok(off(rig.physics.rpm, rpm) < 0.1);
});

test('the ECU keeps a standard engine from knocking, and a driver who sets the spark too early does not', () => {
  const share = (autoTiming) => {
    const rig = new CarRig('s54');
    const { physics } = rig;
    physics.combustion.autoTiming = autoTiming;
    physics.combustion.manualTimingDeg = 42;
    rig.run(2);
    physics.startDemoPull();
    let knocking = 0;
    let frames = 0;
    while (physics.demoPullPhase !== 'coast' && rig.time < 20) {
      rig.frame();
      frames++;
      if (physics.combustion.status === 'KNOCK!') knocking++;
    }
    return knocking / frames;
  };
  assert.ok(share(true) < 0.02, `${share(true)}`);
  assert.ok(share(false) > 0.1, `${share(false)}`);
});

test('a report from before a reset does not start the 0-60 timer', () => {
  const rig = cruise('gt3_flat6');
  while (rig.physics.getSpeedMph() < 70) rig.run(0.1, () => { rig.physics.throttle = 1; });
  const late = [rig.core.telemetry(), rig.core.trace()];
  rig.physics.reset();
  rig.physics.receive(...late);
  assert.equal(rig.physics.speedMps, 0);
  rig.run(1);
  assert.equal(rig.physics.perf.time0to60, null);
  assert.equal(rig.physics.status, 'running');
});

test('both S54 factory exhausts run, and make close to the real power', () => {
  for (const headersId of ['s54_us', 's54_euro']) {
    const rig = new CarRig('s54', { headersId, midpipeId: 'stock_cat', mufflerId: 'stock' });
    const hp = (rig.torqueAt(7900) * 7900) / 7127;
    assert.ok(off(hp, 333) < 0.08, `${headersId}: ${hp.toFixed(0)} hp`);
  }
});

test('a stronger muffler makes the exhaust quieter', () => {
  const [stock, sport, titanium, straight] = ['stock', 'sport', 'titanium', 'straight'].map((mufflerId) => {
    const rig = new CarRig('s54', { mufflerId });
    return 1 / rig.core.dyno(buildSimSpec(rig.physics), 7500, 0.3).levels[0];
  });
  assert.ok(stock < sport && sport < titanium && titanium < straight);
});

test('a turbo takes time to build boost, and lets it out when you lift off', () => {
  const rig = new CarRig('jz2_gte');
  rig.run(3);
  for (const gear of [1, 2, 3, 4]) {
    rig.physics.requestShift(gear);
    rig.run(0.6, () => { rig.physics.throttle = 0.25; });
  }
  rig.run(4, () => { rig.physics.throttle = 0.08; });
  const slow = rig.physics.turboRpm;
  rig.run(0.2, () => { rig.physics.throttle = 1; });
  assert.ok(rig.physics.boostPsi < 6, `${rig.physics.boostPsi} psi at once`);
  rig.run(3, () => { rig.physics.throttle = 1; });
  const fast = rig.physics.turboRpm;
  assert.ok(rig.physics.boostPsi > 10, `${rig.physics.boostPsi} psi in the end`);
  assert.ok(fast > 2 * slow);
  rig.run(0.4, () => { rig.physics.throttle = 0; });
  assert.ok(rig.physics.boostPsi < 0);
  assert.ok(rig.physics.turboRpm > 0.7 * fast, 'the wheel keeps spinning for a while');
});

test('louder parts are heard as louder, and full throttle is much louder than idle', () => {
  const loudness = (parts, throttle) => {
    const rig = new CarRig('s54', parts);
    rig.run(3);
    rig.physics.requestShift(3);
    rig.run(throttle ? 5 : 1, () => { rig.physics.throttle = throttle; });
    rig.sound = [];
    rig.run(1);
    const samples = rig.sound.flatMap((block) => [...block]);
    // The ear hears little of the lowest notes, so compare the steps between samples.
    return Math.sqrt(samples.slice(2).reduce((sum, x, i) => sum + (x - samples[i]) ** 2, 0) / samples.length);
  };
  const stock = loudness({}, 1);
  assert.ok(loudness({ mufflerId: 'straight' }, 1) > stock * 1.2);
  assert.ok(stock > loudness({}, 0) * 4);
});

test('every car starts with its factory parts', () => {
  for (const id of Object.keys(ENGINES)) {
    const { config } = new CarRig(id).physics;
    const open = id.startsWith('f1_') || id === 'nascar_cup';
    const cup = id === 'gt3_cup'; // has to keep a converter, but not a muffler
    assert.equal(config.midpipeId, open ? 'catless' : cup ? 'sport_cat' : 'stock_cat', id);
    assert.equal(config.mufflerId, open || cup ? 'straight' : 'stock', id);
  }
});

test('every listening position makes a sound of its own', () => {
  const sums = Object.keys(LISTENER_POSITIONS).map((listenerId) => {
    const rig = new CarRig('s54', { listenerId });
    rig.sound = [];
    rig.run(2);
    assert.ok(rig.peak > 0.05 && rig.peak <= 1, `${listenerId} peaks at ${rig.peak}`);
    return rig.sound.reduce((sum, block) => block.reduce((s, x) => s + Math.abs(x), sum), 0).toFixed(3);
  });
  assert.equal(new Set(sums).size, sums.length);
});

// The level control halves differences in dB, so 3 times here is 9 times at the car.
test('the wind does not hide the engine', () => {
  // The same car at the same speed, once coasting with the engine off: what is left is air and tyres.
  const loudness = (ignition) => {
    const rig = new CarRig('s54');
    rig.run(3);
    for (const gear of [1, 2, 3]) {
      rig.physics.requestShift(gear);
      rig.run(2.5, () => { rig.physics.throttle = 0.7; });
    }
    if (!ignition) {
      rig.physics.requestShift(0);
      rig.physics.running = false;
      rig.run(4.5, () => { rig.physics.throttle = 0; }); // the engine stops, then the volume adapts to the quiet
    }
    rig.sound = [];
    rig.run(0.5);
    const samples = rig.sound.flatMap((block) => [...block]);
    return Math.sqrt(samples.slice(2).reduce((sum, x, i) => sum + (x - samples[i]) ** 2, 0) / samples.length);
  };
  const engine = loudness(true), air = loudness(false);
  // Only half of a difference in decibels reaches the speakers, so 1.8 times is really about 3 times
  assert.ok(engine > air * 1.8, `engine ${engine}, air ${air}`);
});

// Seconds until an automatic pull is over, or null
function pullSeconds(rig, limit) {
  const start = rig.time;
  while (rig.physics.demoPullActive && rig.time - start < limit) rig.frame();
  return rig.physics.demoPullActive ? null : rig.time - start;
}

test('an automatic pull ends, also on a build that cannot reach the redline', () => {
  for (const [engineId, parts, afr] of [['gt3_flat6', { finalDrive: 3.13 }], ['s54', {}, 18.5]]) {
    const rig = new CarRig(engineId, parts);
    if (afr) rig.physics.combustion.targetAfr = afr;
    rig.run(2);
    rig.physics.startDemoPull();
    assert.ok(pullSeconds(rig, 80), `${engineId} is still pulling, in gear ${rig.physics.gear}`);
  }
});

test('an automatic pull starts the engine, and switching the ignition off ends it', () => {
  const { physics } = new CarRig('s54');
  physics.setIgnition(false);
  physics.startDemoPull();
  assert.ok(physics.running);
  physics.setIgnition(false);
  assert.ok(!physics.demoPullActive);
});

test('changing the engine at speed starts from a standstill, with no time and stock tuning', () => {
  const rig = cruise('s54');
  const { physics } = rig;
  assert.ok(physics.getSpeedMph() > 20);
  physics.combustion.targetAfr = 17;
  physics.applyEngineDefaults('coyote_v8');
  // The old car is still in the simulation while the new one is being measured
  rig.run(1, () => { physics.throttle = 0.5; });
  assert.equal(physics.perf.state, 'READY');
  assert.equal(physics.perf.time0to60, null);
  assert.ok(physics.getSpeedMph() < 1);
  assert.equal(physics.combustion.targetAfr, 13.2);
});
