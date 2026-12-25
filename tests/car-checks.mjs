// Checks that every car has to pass. The cars are split over several test files, which run in parallel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { ENGINES } from '../js/presets.js';

const POWER_TOLERANCE = 0.08;
// What each stock car did when these were noted, from a standing start through Dyno Pull. A car that gets faster or
// slower by accident fails here. After a change that is meant to do that, update the number.
const TIME_TOLERANCE = 0.05;
const SEC_0_TO_60 = {
  s54: 5.31, s65_v8: 4.53, gt3_flat6: 3.36, gt3_cup: 3.27, jz2_gte: 5.42, coyote_v8: 4.6, ls3_v8: 4.37, rotary_13b: 5.37,
  ferrari_f136: 3.27, lexus_lfa_v10: 3.57, nascar_cup: 2.96,
  f1_v12_1995: 2.38, f1_v10_2004: 2.3, f1_v8_2012: 2.34, f1_v6_hybrid: 2.39,
};
const off = (value, target) => Math.abs(value / target - 1);
const range = (values) => [Math.min(...values), Math.max(...values)];

// secTo60: for a car with another gearbox, which has a time of its own.
export function checkCar(engineId, parts = {}, secTo60 = SEC_0_TO_60[engineId]) {
  const name = [engineId, ...Object.values(parts)].join(' ');
  const { published, idleRpm, redlineRpm } = ENGINES[engineId];

  test(`${name}: power and torque are close to the real engine`, () => {
    const rig = new CarRig(engineId, parts);
    const hp = (rig.torqueAt(published.hpRpm) * published.hpRpm) / 7127;
    assert.ok(off(hp, published.hp) < POWER_TOLERANCE, `${hp.toFixed(0)} hp instead of ${published.hp}`);
    if (!published.nm) return;
    const nm = rig.torqueAt(published.nmRpm);
    assert.ok(off(nm, published.nm) < POWER_TOLERANCE, `${nm.toFixed(0)} Nm instead of ${published.nm}`);
  });

  test(`${name}: starts, idles, stops at the redline, launches and comes back to idle`, () => {
    const rig = new CarRig(engineId, parts);
    const { physics } = rig;
    rig.run(3);
    assert.equal(physics.status, 'running');
    let [low, high] = range(rig.run(2));
    assert.ok(low > idleRpm * 0.7 && high < idleRpm * 1.4, `idles at ${low.toFixed(0)}-${high.toFixed(0)}`);

    rig.run(1.5, () => { physics.throttle = 1; });
    [low, high] = range(rig.run(1));
    assert.ok(low > redlineRpm * 0.93 && high < redlineRpm * 1.03, `limiter at ${low.toFixed(0)}-${high.toFixed(0)}`);

    physics.throttle = 0;
    rig.run(4);
    physics.startDemoPull();
    const gears = new Set();
    for (let i = 0; i < 90 * rig.fps && physics.demoPullActive; i++) {
      rig.frame();
      gears.add(physics.gear);
    }
    assert.ok(!physics.demoPullActive, 'the pull never ended');
    assert.ok([1, 2, 3, 4].every((g) => gears.has(g)), `used gears ${[...gears]}`);
    const sec = physics.perf.time0to60;
    assert.ok(off(sec, secTo60) < TIME_TOLERANCE, `0-60 in ${sec} s instead of ${secTo60}`);
    rig.run(1);
    [low, high] = range(rig.run(1));
    assert.equal(physics.status, 'running');
    assert.ok(low > idleRpm * 0.6 && high < idleRpm * 1.6, `idles at ${low.toFixed(0)}-${high.toFixed(0)} afterwards`);
    assert.ok(rig.peak <= 1, `sound peaks at ${rig.peak}`);
  });
}
