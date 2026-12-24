// Runs the gas simulation (wasm-engine/gas-sim) on the audio thread.

// The module is built for WASI but only links its file calls for abort messages; nothing uses them.
const NO_FILES = { wasi_snapshot_preview1: { fd_close: () => 8, fd_seek: () => 8, fd_write: () => 8 } };
const SLEEP_AFTER_SEC = 2;

class GasSimProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sim = null;
    this.loaded = false;
    this.active = false;
    this.silentFor = 0;
    this.port.onmessage = (e) => this._onMessage(e.data);
  }

  _onMessage(msg) {
    if (msg.type === 'module') {
      this.sim = new WebAssembly.Instance(msg.module, NO_FILES).exports;
      this.sim._initialize();
    } else if (msg.type === 'engine' && this.sim) {
      this._view(this.sim.spec_ptr(), msg.spec.length).set(msg.spec);
      this._view(this.sim.levels_ptr(), 3).set(msg.levels);
      this.sim.load();
      this.loaded = true;
    } else if (msg.type === 'drive' && this.sim) {
      this.active = msg.active;
      this._view(this.sim.drive_ptr(), msg.drive.length).set(msg.drive);
      this.sim.update();
      for (const [kind, amount] of msg.events) this.sim.event(kind, amount);
    }
  }

  // Views are made fresh each time, because loading an engine can grow the memory.
  _view(ptr, length) {
    return new Float64Array(this.sim.memory.buffer, ptr, length);
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    if (!this.loaded || !left) return true;

    // Muted, switched off or another audio mode: fade out, then stop spending CPU.
    this.silentFor = this.active ? 0 : this.silentFor + left.length / sampleRate;
    if (this.silentFor > SLEEP_AFTER_SEC) return true;

    const ptr = this.sim.render(left.length);
    const samples = new Float32Array(this.sim.memory.buffer, ptr, left.length * 2);
    for (let i = 0; i < left.length; i++) {
      left[i] = samples[2 * i];
      if (right) right[i] = samples[2 * i + 1];
    }
    return true;
  }
}

registerProcessor('gas-sim-processor', GasSimProcessor);
