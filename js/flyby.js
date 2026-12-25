// Works out how a car passes the listener beside the track: how fast, in which gear and from how far away.
import { SPEC_FIELDS, buildSimSpec } from './audio/sim-spec.js';

const AIR = 1.225; // kg/m3
const WATT_PER_HP = 745.7;
const SPEED_SHARE = 0.65; // of the top speed that power and drag allow, so that the car still pulls hard
const REVS_SHARE = 0.88; // of the redline, at most, when it sets off
const LAST_GEAR_REVS_SHARE = 0.75; // the same without a higher gear to change up to
const LEAD_SEC = 5; // before it passes, at the starting speed
const AFTER_SEC = 5; // after it has passed

// Where the engine is, in metres ahead of the middle of the car. Estimates from the layout of each car.
const FRONT_ENGINE_M = 1.4;
const MID_ENGINE_M = -0.8;
const ENGINE_M = { gt3_flat6: -1.9, gt3_cup: -1.9, ferrari_f136: MID_ENGINE_M };
// The Cup car's pipes come out in front of the rear wheels. The others' are at the tail.
const EXHAUST_M = { nascar_cup: -0.4 };
const TAIL_M = -2.2;

export function planFlyby(physics) {
  const { id, published, redlineRpm } = physics.engine;
  const spec = buildSimSpec(physics);
  const get = (name) => spec[SPEC_FIELDS.indexOf(name)];
  const topSpeed = Math.cbrt((2 * published.hp * WATT_PER_HP * get('efficiency')) / (AIR * get('cdA')));
  const speedAt = (gear, rpm) => ((rpm / 60) * 2 * Math.PI * get('wheelR')) / get(`ratio${gear}`);
  const last = physics.getMaxGear();
  const speedMps = Math.min(topSpeed * SPEED_SHARE, speedAt(last, redlineRpm * LAST_GEAR_REVS_SHARE));
  let gear = 1;
  while (gear < last && speedAt(gear, redlineRpm * REVS_SHARE) < speedMps) gear++;
  return {
    speedMps,
    gear,
    leadM: speedMps * LEAD_SEC,
    endM: speedMps * (LEAD_SEC + AFTER_SEC),
    engineM: ENGINE_M[id] ?? (id.startsWith('f1_') ? MID_ENGINE_M : FRONT_ENGINE_M),
    exhaustM: EXHAUST_M[id] ?? TAIL_M,
  };
}
