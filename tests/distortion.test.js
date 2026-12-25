import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';

// The left channel at full throttle, from second gear up.
function pull(engineId, listenerId) {
  const rig = new CarRig(engineId, { listenerId });
  rig.run(3);
  rig.physics.startDemoPull();
  while (rig.physics.gear < 2) rig.frame();
  rig.sound = [];
  rig.run(3);
  return Float64Array.from(rig.sound.flatMap((block) => [...block.filter((_, i) => i % 2 === 0)]));
}

const rms = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
// What is left above about 2 kHz
function highs(x) {
  let low = 0, low2 = 0;
  return x.map((v) => {
    low += 0.23 * (v - low);
    low2 += 0.23 * (v - low - low2);
    return v - low - low2;
  });
}

test('loud passages stay below the limiter\'s ceiling, where there is room for the echo', () => {
  for (const id of ['nascar_cup', 'gt3_cup', 'f1_v10_2004']) {
    const samples = pull(id, 'behind_car');
    const top = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    assert.ok(top < 0.81, `${id} peaks at ${top}`);
  }
});

test('the gears do not drown the engine in the driver\'s seat', () => {
  for (const id of ['nascar_cup', 'f1_v10_2004']) {
    const samples = pull(id, 'driver_seat');
    // 0.5 before the gears were turned down together with the car
    const share = rms(highs(samples)) / rms(samples);
    assert.ok(share < 0.4, `${id}: ${share.toFixed(2)}`);
  }
});
