import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { ENGINES, TRANSMISSIONS, gearboxesFor } from '../js/presets.js';
import { SPEC_FIELDS, buildSimSpec } from '../js/audio/sim-spec.js';
import { DrivetrainPhysics } from '../js/physics.js';
import { RATE } from '../js/audio/sim-core.js';
import { checkCar } from './car-checks.mjs';

checkCar('gt3_flat6', { transmissionId: 'porsche_cup6', finalDrive: 3.74 }, 3.83);
checkCar('s54', { transmissionId: 'quaife_69g' }, 5.79);

function fitted(engineId, gearboxId) {
  const physics = new DrivetrainPhysics();
  physics.applyEngineDefaults(engineId);
  physics.setTransmission(gearboxId);
  const spec = buildSimSpec(physics);
  return { physics, get: (name) => spec[SPEC_FIELDS.indexOf(name)] };
}

// Loudness of one note in the left channel.
function note(samples, hz) {
  let [re, im] = [0, 0];
  for (let i = 0; i < samples.length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / samples.length);
    re += samples[i] * window * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += samples[i] * window * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return Math.hypot(re, im) / samples.length;
}

test('race gearboxes are offered only for the cars that have one', () => {
  const ids = (engineId) => gearboxesFor(engineId).map((t) => t.id);
  for (const [id, engine] of Object.entries(ENGINES)) assert.ok(ids(id).includes(engine.sound.defaultTransmission), id);
  assert.ok(ids('gt3_flat6').includes('porsche_cup6') && !ids('gt3_flat6').includes('quaife_69g'));
  assert.ok(ids('s54').includes('quaife_69g') && !ids('s54').includes('porsche_cup6'));
  assert.ok(!ids('ferrari_f136').includes('quaife_69g'));
});

test('a gearbox without a final drive keeps the axle of the car', () => {
  assert.equal(fitted('jz2_gte', 'quaife_69g').physics.config.finalDrive, 3.13);
  assert.equal(fitted('s54', 'quaife_69g').physics.config.finalDrive, 3.62);
});

test('the teeth add up to the gear ratios', () => {
  for (const [engineId, gearbox] of [['s54', 'quaife_69g'], ['gt3_flat6', 'porsche_cup6'], ['nascar_cup', 'nascar_seq5'], ['f1_v10_2004', 'f1_seq7'], ['f1_v6_hybrid', 'f1_seq8']]) {
    const { physics, get } = fitted(engineId, gearbox);
    const pair = (a, b) => (get(a) ? get(b) / get(a) : 1);
    for (let g = 1; g < TRANSMISSIONS[gearbox].gears.length; g++) {
      if (TRANSMISSIONS[gearbox].teeth.direct === g) continue; // straight through, past the input gears
      const axle = get('finalA') ? 1 : physics.config.finalDrive; // outside this gearbox
      const teeth = pair('inputA', 'inputB') * pair(`teeth${g}A`, `teeth${g}B`) * pair('finalA', 'finalB') * axle;
      assert.ok(Math.abs(teeth / get(`ratio${g}`) - 1) < 0.05, `${gearbox} gear ${g}: ${teeth} for ${get(`ratio${g}`)}`);
    }
  }
});

test('road gearboxes have no simulated teeth', () => {
  assert.equal(fitted('s54', 'getrag_420g').get('dogs'), 0);
});

test('the whine is teeth times turns per second', () => {
  const rig = new CarRig('gt3_flat6', { transmissionId: 'porsche_cup6', finalDrive: 3.74, listenerId: 'driver_seat' });
  const { physics } = rig;
  rig.run(2);
  physics.startDemoPull();
  while (physics.demoPullPhase !== 'coast') rig.frame();
  rig.run(1);
  rig.sound = [];
  const before = physics.rpm;
  rig.run(0.1);
  const turns = (before + physics.rpm) / 2 / 60;
  const samples = rig.sound.flatMap((block) => Array.from(block.filter((_, i) => i % 2 === 0)));
  // Fourth gear: 24 teeth on a shaft that the bevel gears turn at 15/23 of the engine's speed.
  // The engine covers the note itself, but its first overtone stands clear.
  const mesh = 2 * turns * (15 / 23) * 24;
  const loudest = (from, to) => {
    let max = 0;
    for (let hz = mesh * from; hz < mesh * to; hz += 4) max = Math.max(max, note(samples, hz));
    return max;
  };
  assert.ok(loudest(0.98, 1.02) > 3 * loudest(1.04, 1.07), `no whine at ${mesh.toFixed(0)} Hz`);
});
