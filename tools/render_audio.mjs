// Renders the car's sound to a WAV file without a browser, driving the real js/physics.js.
//   node tools/render_audio.mjs --engine s54 --mode gas --listener behind_car --out s54.wav
//   node tools/render_audio.mjs --engine s54 --rpm 4000 --throttle 1     (hold one speed)
// Modes: gas (wasm-engine/gas-sim), wasm (the older 1D pipe), synth.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DrivetrainPhysics } from '../js/physics.js';
import { buildGasSimSpec, buildGasSimDrive, toGasSimEvent } from '../js/audio/gas-sim-spec.js';

const names = ['engine', 'mode', 'rpm', 'throttle', 'seconds', 'out', 'intake', 'headers', 'midpipe', 'muffler', 'listener'];
const { values: args } = parseArgs({ options: Object.fromEntries(names.map((n) => [n, { type: 'string' }])) });
const RATE = 48000;
const FPS = 60;
const BLOCK = 128;
const engineId = args.engine || 's54';
const mode = args.mode || 'gas';
const holdRpm = Number(args.rpm || 0); // hold one speed instead of driving
const holdThrottle = Number(args.throttle ?? 1);
const seconds = Number(args.seconds || (holdRpm ? 4 : 22));

// ---- drive: idle, two blips, a pull through the gears, lift, brake down through the gears ----
const physics = new DrivetrainPhysics();
physics.applyEngineDefaults(engineId, true);
physics.rpm = physics.engine.idleRpm;
for (const key of ['intakeId', 'headersId', 'midpipeId', 'mufflerId', 'listenerId']) {
  const value = args[key.replace('Id', '')];
  if (value) physics.config[key] = value;
}

let pullStart = 0;
let braking = false;
function driver(t) {
  const p = physics;
  if (t < 6) {
    p.throttle = (t > 3 && t < 3.25) || (t > 4.4 && t < 4.75) ? 0.85 : 0;
    return;
  }
  if (!pullStart) {
    pullStart = t;
    p.gear = 1;
  }
  if (!braking) {
    p.throttle = 1;
    if (p.rpm > p.engine.redlineRpm * 0.965 && !p.shifting) {
      if (p.gear < 4) p.shiftUp();
      else braking = true;
    }
    if (t > seconds - 6) braking = true;
  } else {
    p.throttle = 0;
    p.brake = 0.35;
    if (p.rpm < p.engine.redlineRpm * 0.5 && p.gear > 2 && !p.shifting) p.shiftDown();
    if (p.speedMps < 6) p.gear = 0;
  }
}

// ---- sound sources: update(physics) once per frame, render(L, R) once per block ----
function gasSource() {
  const wasm = new WebAssembly.Module(readFileSync(new URL('../wasm-engine/pkg/gas_sim.wasm', import.meta.url)));
  const none = () => 8;
  const sim = new WebAssembly.Instance(wasm, {
    wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none },
  }).exports;
  sim._initialize();
  const view = (ptr, n) => new Float64Array(sim.memory.buffer, ptr, n);
  const setDrive = () => {
    const d = buildGasSimDrive(physics, 0.75);
    view(sim.drive_ptr(), d.length).set(d);
    sim.update();
  };
  const spec = buildGasSimSpec(physics);
  view(sim.spec_ptr(), spec.length).set(spec);
  const t0 = performance.now();
  sim.calibrate();
  console.log(`calibration ${(performance.now() - t0).toFixed(0)} ms`);
  setDrive();
  sim.load();
  return {
    update() {
      setDrive();
      for (const ev of physics.events.map(toGasSimEvent).filter(Boolean)) sim.event(...ev);
    },
    render(left, right) {
      const out = new Float32Array(sim.memory.buffer, sim.render(BLOCK), BLOCK * 2);
      for (let i = 0; i < BLOCK; i++) {
        left[i] = out[2 * i];
        right[i] = out[2 * i + 1];
      }
    },
  };
}

async function workletSource() {
  let Processor;
  globalThis.sampleRate = RATE;
  globalThis.AudioWorkletProcessor = class {
    constructor() {
      this.port = {};
    }
  };
  globalThis.registerProcessor = (_name, cls) => {
    Processor = cls;
  };
  await import('../js/audio/engine-worklet.js');
  const node = new Processor();
  const send = (data) => node.port.onmessage({ data });
  send({
    type: 'wasmModule',
    module: new WebAssembly.Module(readFileSync(new URL('../wasm-engine/pkg/gas_dynamics.wasm', import.meta.url))),
  });
  const { SoundEngine } = await import('../js/audio/sound-engine.js');
  const host = new SoundEngine();
  host.worklet = { port: { postMessage: send } };
  host.muted = false;
  host.wasmReady = true;
  host.setAudioMode(mode);
  host._updateConvolver = () => {};
  host.applyConfig(physics);
  return {
    update: () => host.update(physics),
    render: (left, right) => node.process([], [[left, right]]),
  };
}

const source = mode === 'gas' ? gasSource() : await workletSource();

const pcm = new Int16Array(seconds * RATE * 2);
const left = new Float32Array(BLOCK);
const right = new Float32Array(BLOCK);
let nextFrame = 0;
let audioMs = 0;
let worst = 0;
for (let at = 0; at + BLOCK <= seconds * RATE; at += BLOCK) {
  const t = at / RATE;
  if (t >= nextFrame) {
    nextFrame += 1 / FPS;
    if (!holdRpm) driver(t);
    physics.step(1 / FPS);
    if (holdRpm) {
      Object.assign(physics, {
        rpm: holdRpm, pedalThrottle: holdThrottle, throttle: holdThrottle, load: holdThrottle, limiterActive: false,
      });
    }
    source.update();
    physics.events.length = 0;
  }
  const t0 = performance.now();
  source.render(left, right);
  const ms = performance.now() - t0;
  audioMs += ms;
  if (at > RATE) worst = Math.max(worst, ms);
  for (let i = 0; i < BLOCK; i++) {
    pcm[2 * (at + i)] = Math.max(-1, Math.min(1, left[i])) * 32767;
    pcm[2 * (at + i) + 1] = Math.max(-1, Math.min(1, right[i])) * 32767;
  }
}

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + pcm.byteLength, 4);
header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(pcm.byteLength, 40);
const out = args.out || `${engineId}_${mode}.wav`;
writeFileSync(out, Buffer.concat([header, Buffer.from(pcm.buffer)]));
console.log(
  `${out}: ${seconds} s, ${((100 * audioMs) / (seconds * 1000)).toFixed(0)}% of real time, slowest block ${worst.toFixed(2)} of ${((BLOCK / RATE) * 1000).toFixed(2)} ms`
);
