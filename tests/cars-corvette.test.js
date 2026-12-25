import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { checkCar } from './car-checks.mjs';

checkCar('ls3_v8');
checkCar('ls3_v8', { crankId: 'flat_plane' });

// Strength of a note in one channel, as a multiple of the crank's turns per second. The revs waver a little.
function strength(samples, crankHz, order) {
  let best = 0;
  for (let detune = -0.02; detune <= 0.02; detune += 0.005) {
    const step = (2 * Math.PI * crankHz * order * (1 + detune)) / 48000;
    let [re, im] = [0, 0];
    samples.forEach((x, i) => {
      const windowed = x * (1 - Math.cos((2 * Math.PI * i) / samples.length));
      re += windowed * Math.cos(step * i);
      im += windowed * Math.sin(step * i);
    });
    best = Math.max(best, Math.hypot(re, im));
  }
  return best;
}

test('the cross-plane crank rumbles, and the flat-plane crank does not', () => {
  // The rumble is the note at one and a half times the crank speed, against the second and fourth.
  const rumble = (crankId) => {
    const rig = new CarRig('ls3_v8', { crankId });
    rig.run(4);
    rig.sound = [];
    const rpms = rig.run(1);
    const left = rig.sound.flatMap((block) => [...block].filter((_, i) => i % 2 === 0));
    const crankHz = rpms.reduce((sum, rpm) => sum + rpm, 0) / rpms.length / 60;
    const [low, second, fourth] = [1.5, 2, 4].map((order) => strength(left, crankHz, order));
    return low / Math.hypot(second, fourth);
  };
  const [cross, flat] = ['cross_plane', 'flat_plane'].map(rumble);
  assert.ok(cross > 5 * flat, `${cross.toFixed(3)} and ${flat.toFixed(3)}`);
});

test('the crank can be changed while driving, and only engines with a choice have one', () => {
  const rig = new CarRig('ls3_v8');
  const { physics } = rig;
  assert.equal(physics.config.crankId, 'cross_plane');
  rig.run(3);
  physics.requestShift(1);
  rig.run(2, () => { physics.throttle = 0.4; });
  const speed = physics.speedMps;
  assert.ok(speed > 3);
  physics.config.crankId = 'flat_plane';
  rig.fit(true);
  rig.run(0.2);
  assert.equal(physics.status, 'running');
  assert.ok(Math.abs(physics.speedMps / speed - 1) < 0.15, `${speed} to ${physics.speedMps} m/s`);
  physics.applyEngineDefaults('coyote_v8');
  assert.equal(physics.crank, null);
});
