// Web Worker: runs each new engine on a virtual dyno to find its loudness, which is too slow for the audio thread.
const NO_FILES = { wasi_snapshot_preview1: { fd_close: () => 8, fd_seek: () => 8, fd_write: () => 8 } };
let sim = null;

self.onmessage = ({ data }) => {
  if (data.module) {
    sim = new WebAssembly.Instance(data.module, NO_FILES).exports;
    sim._initialize();
    return;
  }
  new Float64Array(sim.memory.buffer, sim.spec_ptr(), data.spec.length).set(data.spec);
  sim.calibrate();
  const levels = Array.from(new Float64Array(sim.memory.buffer, sim.levels_ptr(), 3));
  self.postMessage({ spec: data.spec, levels });
};
