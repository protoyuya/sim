import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { EngineCycle, gasMass, LIT, ROLE } from '../js/audio/engine-cycle.js';
import { layOut, viewHeight } from '../js/ui/engine-layout.js';
import { GasFlow } from '../js/ui/gas-flow.js';

// Holds the engine at one throttle in neutral. Returns the recorded cycles, and the air that the simulation itself
// counted in each charge, in mg.
function record(engineId, throttle, seconds) {
  const rig = new CarRig(engineId);
  rig.run(3);
  rig.core.watch(0);
  const cycles = [];
  const air = [];
  rig.run(seconds, () => {
    rig.physics.throttle = throttle;
    const data = rig.core.cycle();
    if (data) cycles.push(new EngineCycle(data));
    air.push(rig.physics.combustion.airMassMg);
  });
  return { cycles, airMg: mean(air) };
}

const mean = (values) => values.reduce((a, b) => a + b) / values.length;
const near = (value, target, share, what) => assert.ok(Math.abs(value / target - 1) < share, `${what}: ${value} instead of ${target}`);
const CARS = ['s54', 'coyote_v8', 'jz2_gte', 'rotary_13b', 'f1_v12_1995', 'ls3_v8', 'nascar_cup', 'gt3_cup'];

test('recording does not change the sound', () => {
  const [a, b] = [-1, 0].map((watch) => {
    const rig = new CarRig('s54');
    rig.sound = [];
    rig.core.watch(watch);
    rig.run(2, () => rig.core.cycle());
    return rig.sound;
  });
  assert.deepEqual(a, b);
});

for (const id of CARS) {
  test(`${id}: a recorded cycle idles like the engine, and its gas adds up`, () => {
    const { cycles, airMg } = record(id, 0, 4);
    const cycle = cycles.findLast((c) => c.lit === LIT.burning);
    near(cycle.seconds, (cycle.rotary ? 180 : 120) / cycle.rpm, 0.15, 'length of the cycle');
    assert.ok(cycle.sparkDeg > 300 && cycle.sparkDeg < 375, `spark at ${cycle.sparkDeg}`);

    // Pressed together, burnt, and let out again
    assert.ok(cycle.cylinder(0, 300).volume < cycle.cylinder(0, 180).volume);
    assert.equal(cycle.cylinder(0, 300).burnt, 0);
    assert.ok(cycle.cylinder(0, 480).burnt > 0.95);
    assert.ok(cycle.cylinder(0, 440).kelvin > 1.2 * cycle.cylinder(0, 280).kelvin, 'the flame did not heat the gas');

    // The header carries away what the cylinders behind it took in
    const out = cycles.map((c) => {
      const header = c.pipes.find((p) => p.role === ROLE.header);
      return mean(Array.from({ length: c.steps }, (_, i) => c.flow(header, 0, i * 3))) * c.seconds * 1e6;
    });
    near(mean(out) / (cycle.rotary ? 3 : 1), airMg, 0.15, 'mg of gas through the exhaust valve');
  });

  test(`${id}: the drawn gas follows the simulation on a desktop and on a phone`, () => {
    // One that ends as it began, so that it can be replayed over and over
    const mass = (c, deg) => gasMass(c.cylinder(0, deg));
    const cycle = record(id, 1, 0.8).cycles.findLast((c) => c.lit === LIT.burning && Math.abs(mass(c, 717) - mass(c, 0)) < 0.05 * mass(c, 300));
    assert.ok(cycle, 'no steady cycle at full throttle');
    for (const width of [820, 340]) {
      const layout = layOut(cycle, width, viewHeight(width));
      const flow = new GasFlow(layout, cycle, 0);
      let deg = 0;
      for (let frame = 0; frame < 900; frame++) {
        deg = (deg + 2.4) % 720;
        flow.advance(cycle, deg, 2.4);
        if (frame % 25) continue;
        const dots = Object.values(flow.lines).flatMap((line) => line.dots);
        assert.ok(dots.length < 2500, `${dots.length} dots in the pipes`);
        for (const chamber of flow.chambers) {
          const wanted = gasMass(cycle.cylinder(chamber.shape.cylinder, deg)) / flow.chamberDot;
          const drawn = chamber.dots.filter((d) => d.kind !== 1).length;
          assert.ok(Math.abs(drawn - wanted) < 12 + wanted * 0.35, `${drawn} dots in cylinder ${chamber.shape.cylinder} at ${deg.toFixed(0)}, ${wanted.toFixed(0)} wanted`);
          for (const d of chamber.dots) {
            const [x, y] = chamber.shape.place(deg, d.u, d.v);
            assert.ok(x >= 0 && x <= width && y >= 0 && y <= layout.height, `a dot at ${x}, ${y}`);
          }
        }
      }
    }
  });
}
