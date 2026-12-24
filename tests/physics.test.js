import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrivetrainPhysics } from '../js/physics.js';
import { ENGINES } from '../js/presets.js';

const FRAME_RATES = [30, 60, 144];
const MAX_0_TO_60_SPREAD = 0.03;
const MAX_CRUISE_RPM_ERROR = 0.05;

function car(engineId) {
  const physics = new DrivetrainPhysics();
  physics.applyEngineDefaults(engineId, true);
  return physics;
}

// Full throttle from the car's own launch rpm, shifting up at 96% of redline
function zeroToSixty(engineId, fps) {
  const physics = car(engineId);
  physics.startDemoPull(); // sets the launch rpm and first gear
  physics.stopDemoPull();
  for (let t = 0; t < 30 && physics.perf.time0to60 === null; t += 1 / fps) {
    physics.throttle = 1;
    const nearRedline = physics.rpm >= physics.engine.redlineRpm * 0.96;
    if (nearRedline && !physics.shifting && physics.gear < physics.getMaxGear()) physics.shiftUp();
    physics.step(1 / fps);
    physics.events.length = 0;
  }
  return physics.perf.time0to60;
}

// Largest gap between engine speed and wheel speed over a second of steady driving in 3rd
function cruiseRpmError(engineId, fps) {
  const physics = car(engineId);
  const cruiseRpm = physics.engine.redlineRpm * 0.6;
  physics.gear = 3;
  physics.rpm = cruiseRpm;
  physics.speedMps = (physics.getGearMaxSpeed(3, 'kmh') / 3.6) * 0.6;
  let worst = 0;
  for (let frame = 0; frame < fps * 2; frame++) {
    physics.throttle = 0.4;
    physics.step(1 / fps);
    physics.events.length = 0;
    if (frame < fps) continue; // let the clutch settle
    const wheelRpm = (physics.getSpeedKmh() / physics.getGearMaxSpeed(3, 'kmh')) * physics.engine.redlineRpm;
    worst = Math.max(worst, Math.abs(physics.rpm - wheelRpm) / physics.engine.redlineRpm);
  }
  return worst;
}

for (const engineId of Object.keys(ENGINES)) {
  test(`${engineId}: 0-60 mph is the same at 30, 60 and 144 fps`, () => {
    const times = FRAME_RATES.map((fps) => zeroToSixty(engineId, fps));
    assert.ok(times.every((t) => t > 0), `never reached 60 mph: ${times}`);
    const spread = (Math.max(...times) - Math.min(...times)) / Math.min(...times);
    assert.ok(spread < MAX_0_TO_60_SPREAD, `0-60 times ${times.map((t) => t.toFixed(2))} s`);
  });

  test(`${engineId}: engine speed follows the wheels in gear`, () => {
    for (const fps of FRAME_RATES) {
      const error = cruiseRpmError(engineId, fps);
      assert.ok(error < MAX_CRUISE_RPM_ERROR, `${(error * 100).toFixed(1)}% of redline off at ${fps} fps`);
    }
  });
}

test('a manual shift is still queued for the sound after the physics step', () => {
  const physics = car('s54');
  physics.shiftUp();
  physics.step(1 / 60);
  assert.ok(physics.events.some((e) => e.type === 'shiftClunk'));
});
