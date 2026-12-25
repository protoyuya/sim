// Renders the car's sound to a WAV file without a browser, with the same simulation as the page.
//   node tools/render_audio.mjs --engine s54 --listener behind_car --out s54.wav
//   node tools/render_audio.mjs --engine ls3_v8 --crank flat_plane --out corvette-flat.wav
//   node tools/render_audio.mjs --engine gt3_flat6 --gearbox porsche_cup6 --listener driver_seat --out cup.wav
//   node tools/render_audio.mjs --engine nascar_cup --flyby --out flyby.wav
//   node tools/render_audio.mjs --engine s54 --echo 0        (without the recorded exhaust echo)
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CarRig } from './car-rig.mjs';
import { ECHO_MIX, normalizeEcho } from '../js/audio/sound-engine.js';

const names = ['engine', 'seconds', 'out', 'echo', 'intake', 'headers', 'midpipe', 'muffler', 'listener', 'crank', 'gearbox'];
const { values: args } = parseArgs({
  options: { ...Object.fromEntries(names.map((n) => [n, { type: 'string' }])), flyby: { type: 'boolean' } },
});
const RATE = 48000;
const engineId = args.engine || 's54';
const parts = {};
for (const name of ['crank', 'intake', 'headers', 'midpipe', 'muffler', 'listener']) {
  if (args[name]) parts[`${name}Id`] = args[name];
}

const rig = new CarRig(engineId, parts);
const { physics } = rig;
if (args.gearbox) {
  physics.setTransmission(args.gearbox);
  rig.fit(false);
}
rig.sound = [];
rig.run(args.flyby ? 0.1 : 3.5);
if (args.flyby) {
  rig.sound = [];
  physics.startFlyby();
  while (physics.flybyPhase) rig.frame();
} else {
  startAndPull();
}

// Idle, three blips, then the launch and pull through the gears of the page's "Dyno Pull" button.
function startAndPull() {
  for (const hold of [0.2, 0.25, 0.4]) {
    rig.run(hold, () => { physics.throttle = 0.9; });
    physics.throttle = 0;
    rig.run(1.3);
  }
  rig.run(1);
  physics.startDemoPull();
  const seconds = Number(args.seconds || 32);
  while (rig.time < seconds) rig.frame();
}

const length = rig.sound.reduce((n, block) => n + block.length / 2, 0);
const channels = [new Float64Array(length), new Float64Array(length)];
let at = 0;
for (const block of rig.sound) {
  for (let i = 0; i < block.length; i += 2, at++) {
    channels[0][at] = block[i];
    channels[1][at] = block[i + 1];
  }
}

const echoMix = Number(args.echo ?? ECHO_MIX[args.flyby ? 'flyby' : physics.config.listenerId]);
if (echoMix > 0) {
  const file = readFileSync(new URL('../assets/audio/exhaust-echo.wav', import.meta.url));
  const samples = new Int16Array(file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length));
  const echo = normalizeEcho(Float64Array.from(samples));
  for (const dry of channels) {
    const wet = convolve(dry, echo);
    for (let i = 0; i < length; i++) dry[i] += echoMix * wet[i];
  }
}

// The page has a limiter for this. A file can simply be turned down.
const peak = Math.max(...channels.map((c) => c.reduce((max, x) => Math.max(max, Math.abs(x)), 0)));
const gain = Math.min(1, 0.97 / peak);
const pcm = new Int16Array(length * 2);
for (let i = 0; i < length; i++) {
  pcm[2 * i] = channels[0][i] * gain * 32767;
  pcm[2 * i + 1] = channels[1][i] * gain * 32767;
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
const out = args.out || `${engineId}.wav`;
writeFileSync(out, Buffer.concat([header, Buffer.from(pcm.buffer)]));
console.log(`${out}: ${(length / RATE).toFixed(0)} s, simulated at ${((100 * rig.cpuMs) / (rig.time * 1000)).toFixed(0)}% of real time`);

// ---- fast convolution, block by block ----
function convolve(signal, kernel) {
  const size = 1 << Math.ceil(Math.log2(kernel.length * 4));
  const step = size - kernel.length + 1;
  const [kr, ki] = [new Float64Array(size), new Float64Array(size)];
  kr.set(kernel);
  fft(kr, ki);
  const result = new Float64Array(signal.length + size);
  for (let start = 0; start < signal.length; start += step) {
    const [re, im] = [new Float64Array(size), new Float64Array(size)];
    re.set(signal.subarray(start, start + step));
    fft(re, im);
    // Multiply, and conjugate so that the same transform also takes it back
    for (let i = 0; i < size; i++) {
      const real = re[i] * kr[i] - im[i] * ki[i];
      im[i] = -(re[i] * ki[i] + im[i] * kr[i]);
      re[i] = real;
    }
    fft(re, im);
    for (let i = 0; i < size; i++) result[start + i] += re[i] / size;
  }
  return result;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos((-2 * Math.PI * k) / len);
      const wi = Math.sin((-2 * Math.PI * k) / len);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const xr = re[j] * wr - im[j] * wi;
        const xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr;
        im[j] = im[i] - xi;
        re[i] += xr;
        im[i] += xi;
      }
    }
  }
}
