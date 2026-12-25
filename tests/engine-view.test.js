import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CarRig } from '../tools/car-rig.mjs';
import { EngineCycle, gasMass, LIT, ROLE } from '../js/audio/engine-cycle.js';
import { layOut, viewHeight } from '../js/ui/engine-layout.js';
import { GasFlow } from '../js/ui/gas-flow.js';

// Holds the engine at one throttle in neutral, and returns the last recorded cycle.
function record(engineId, { throttle = 1, watch = 0, seconds = 0.5 } = {}) {
  const rig = new CarRig(engineId);
  rig.run(3);
  rig.core.watch(watch);
  let cycle = null;
  rig.run(seconds, () => {
    rig.physics.throttle = throttle;
    cycle = rig.core.cycle() || cycle;
  });
  assert.ok(cycle, 'no cycle was recorded');
  return new EngineCycle(cycle);
}

const near = (value, target, share, what) => assert.ok(Math.abs(value / target - 1) < share, `${what}: ${value} instead of ${target}`);
const CARS = ['s54', 'coyote_v8', 'jz2_gte', 'rotary_13b', 'f1_v12_1995'];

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
    const cycle = record(id, { throttle: 0, seconds: 1.5 });
    near(cycle.seconds, (cycle.rotary ? 180 : 120) / cycle.rpm, 0.15, 'length of the cycle');
    assert.equal(cycle.lit, LIT.burning);
    assert.ok(cycle.sparkDeg > 300 && cycle.sparkDeg < 375, `spark at ${cycle.sparkDeg}`);

    // Pressed together, burnt, and let out again
    assert.ok(cycle.cylinder(0, 300).volume < cycle.cylinder(0, 180).volume);
    assert.equal(cycle.cylinder(0, 300).burnt, 0);
    assert.ok(cycle.cylinder(0, 480).burnt > 0.95);
    assert.ok(cycle.cylinder(0, 400).kelvin > 1000);

    // What the cylinder takes in is what the header carries away
    const perCycle = (pipe, end) => Array.from({ length: cycle.steps }, (_, i) => cycle.flow(pipe, end, i * 3)).reduce((a, b) => a + b) * (cycle.seconds / cycle.steps);
    const taken = perCycle(cycle.pipes.find((p) => p.role === ROLE.runner), 1);
    const left = perCycle(cycle.pipes.find((p) => p.role === ROLE.header), 0);
    near(left, taken, 0.25, 'gas through the exhaust valve');
  });

  test(`${id}: the drawn gas follows the simulation on a desktop and on a phone`, () => {
    const cycle = record(id);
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
