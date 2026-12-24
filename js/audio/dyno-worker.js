// Web Worker: runs each new build on a virtual dyno. First the loudness of the stock car, which the build is heard
// against, so that it can be fitted right away. Then the full-throttle torque curve.
import { SimCore } from './sim-core.js';

const CURVE_POINTS = 15;
const loudness = new Map(); // by engine
let sim = null;
let newest = 0;

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

self.onmessage = async ({ data }) => {
  if (data.module) {
    sim = new SimCore(data.module);
    return;
  }
  const { id, spec, stockSpec, engineId, idleRpm, redlineRpm, ecu } = data;
  newest = id;
  await pause(); // lets a newer build overtake this one
  if (id !== newest) return;
  if (!loudness.has(engineId)) loudness.set(engineId, sim.loudness(stockSpec, redlineRpm));
  self.postMessage({ id, levels: loudness.get(engineId) });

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
