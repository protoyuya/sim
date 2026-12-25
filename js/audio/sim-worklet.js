// Runs the car on the sound thread: every block of sound also moves the engine and the car on.
import { SimCore, BLOCK } from './sim-core.js';

const REPORT_EVERY_BLOCKS = 6; // 16 ms
const CYCLE_GAP_BLOCKS = 45; // 120 ms between two recorded engine cycles
const SWAP_GAP_BLOCKS = 30; // 80 ms, so that one crossfade ends before the next begins

class SimProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sim = null;
    this.next = null; // the newest engine still waiting to be fitted
    this.fitted = false;
    this.flyby = null; // a flyby that waits for the newest engine
    this.sinceSwap = SWAP_GAP_BLOCKS;
    this.sinceReport = 0;
    this.watched = -1; // cylinder that the page is drawing, or -1
    this.sinceCycle = 0;
    this.port.onmessage = ({ data }) => this._onMessage(data);
  }

  _onMessage(msg) {
    if (msg.module) this.sim = new SimCore(msg.module);
    if (!this.sim) return;
    if (msg.spec) this.next = msg;
    if (msg.controls) this.sim.setControls(msg.controls);
    if (msg.watch !== undefined) this.watched = msg.watch;
    if (msg.stopCar) {
      this.flyby = null;
      this.sim.stopCar();
    }
    if (msg.flyby) this.flyby = msg.flyby;
    for (const gear of msg.shifts || []) this.sim.shift(gear);
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    if (!this.sim) return true;
    if (this.next && this.sinceSwap >= SWAP_GAP_BLOCKS) {
      this.sim.load(this.next.spec, this.next.levels, this.next.keep);
      this.next = null;
      this.fitted = true;
      this.sinceSwap = 0;
    }
    this.sinceSwap++;
    if (!this.fitted) return true;
    if (this.flyby && !this.next) {
      this.sim.flyby(this.flyby);
      this.flyby = null;
    }

    for (let at = 0; at < left.length; at += BLOCK) {
      const frames = Math.min(BLOCK, left.length - at);
      const samples = this.sim.render(frames);
      for (let i = 0; i < frames; i++) {
        left[at + i] = samples[2 * i];
        right[at + i] = samples[2 * i + 1];
      }
    }
    this._recordCycle();
    if (++this.sinceReport >= REPORT_EVERY_BLOCKS) {
      this.sinceReport = 0;
      this.port.postMessage({ telemetry: this.sim.telemetry(), trace: this.sim.trace() });
    }
    return true;
  }

  _recordCycle() {
    this.sim.watch(++this.sinceCycle >= CYCLE_GAP_BLOCKS ? this.watched : -1);
    const cycle = this.sim.cycle();
    if (!cycle) return;
    this.sinceCycle = 0;
    this.port.postMessage({ cycle }, [cycle.buffer]);
  }
}

registerProcessor('sim-processor', SimProcessor);
