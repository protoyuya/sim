// Web Worker: runs each new build on a virtual dyno. First its loudness, so that it can be fitted right away,
// then the full-throttle torque curve.
import { SimCore } from './sim-core.js';

const CURVE_POINTS = 15;
const LEVEL_AT = 0.55; // share of redline
let sim = null;
let newest = 0;

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

self.onmessage = async ({ data }) => {
  if (data.module) {
    sim = new SimCore(data.module);
    return;
  }
  const { id, spec, idleRpm, redlineRpm, ecu } = data;
  newest = id;
  await pause(); // lets a newer build overtake this one
  if (id !== newest) return;
  const { levels } = sim.dyno(spec, redlineRpm * LEVEL_AT, 0.4);
  self.postMessage({ id, levels });

  const curve = [];
  const from = Math.max(idleRpm * 1.3, redlineRpm * 0.15);
  for (let i = 0; i < CURVE_POINTS; i++) {
    await pause();
    if (id !== newest) return;
    const rpm = from + ((redlineRpm - from) * i) / (CURVE_POINTS - 1);
    curve.push([rpm, sim.dyno(spec, rpm, 0.1, ecu).nm]);
  }
  self.postMessage({ id, curve });
};
