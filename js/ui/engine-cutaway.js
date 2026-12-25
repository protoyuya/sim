// The inside of the running engine in slow motion. It replays cycles that the simulation has just gone through
// (js/audio/engine-cycle.js), so pistons, valves, flame, gas and pressure waves are what the car is doing and what is heard.
import { EngineCycle, LIT } from '../audio/engine-cycle.js';
import { layOut, viewHeight } from './engine-layout.js';
import { GasFlow, AIR, FUEL, BURNT } from './gas-flow.js';

const FADE_DEG = 25; // a new recording takes over during this much of the cycle
const AIR_COLOR = '#63b3ff';
const FUEL_COLOR = '#57e389';
const METAL = '#59616d';
const METAL_LIGHT = '#aab2bd';
const TEXT = '#dfe3e8';
const MUTED = '#9aa1ab';
const ACCENT = '#ff5a1f';
const FONT = '"Inter", -apple-system, "Segoe UI", sans-serif';
const STROKES = ['Intake', 'Compression', 'Power', 'Exhaust'];

// Colour of burnt gas by temperature, in K
const HEAT = [[400, [122, 92, 88]], [700, [170, 72, 58]], [1000, [222, 84, 44]], [1500, [255, 138, 50]], [2100, [255, 200, 92]], [2700, [255, 244, 206]]];

function heatRgb(kelvin) {
  const i = HEAT.findIndex(([k]) => k > kelvin);
  if (i === 0) return HEAT[0][1];
  if (i < 0) return HEAT.at(-1)[1];
  const [[k0, a], [k1, b]] = [HEAT[i - 1], HEAT[i]];
  return a.map((x, c) => Math.round(x + ((b[c] - x) * (kelvin - k0)) / (k1 - k0)));
}
const rgba = ([r, g, b], alpha = 1) => `rgba(${r}, ${g}, ${b}, ${alpha})`;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class EngineCutawayView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.speed = 'auto'; // seconds for a cycle ('auto' = 5, 'slow' = 15), a share of real speed, or 0 = paused
    this.deg = 0;
    this.cylinder = 0;
    this.visible = false;
    this.cycle = null;
    this._data = null;
    this._next = null; // newer recording, to use from the next cycle on
    this._engineId = null;
    this._strip = []; // where each cylinder of the overview can be tapped

    new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }).observe(canvas);
    canvas.addEventListener('click', (e) => this._pick(e));
    canvas.addEventListener('pointermove', (e) => {
      canvas.style.cursor = this._cylinderAt(e) === undefined ? '' : 'pointer';
    });
  }

  // Which cylinder the simulation should record, or -1.
  get watching() {
    return this.visible && this.speed !== '0' ? this.cylinder : -1;
  }

  setSpeed(speed) {
    this.speed = speed;
  }

  // How many times slower than the engine the picture runs.
  get slowdown() {
    if (!this.cycle) return 1;
    if (this.speed === 'auto') return 5 / this.cycle.seconds;
    if (this.speed === 'slow') return 15 / this.cycle.seconds;
    return 1 / Number(this.speed);
  }

  _cylinderAt(e) {
    const box = this.canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    return this._strip.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)?.cylinder;
  }

  _pick(e) {
    const cylinder = this._cylinderAt(e);
    if (cylinder === undefined || cylinder === this.cylinder) return;
    this.cylinder = cylinder;
    this._next = null;
  }

  // data: the newest recording from the sound engine, or null.
  render(dt, physics, data) {
    if (physics.engine.id !== this._engineId) {
      this._engineId = physics.engine.id;
      this.cylinder = 0;
      this.cycle = this._next = null;
    }
    if (!this.visible) return;
    const width = this.canvas.clientWidth;
    const height = viewHeight(width);
    this._fitCanvas(width, height);
    if (data !== this._data) {
      this._data = data;
      if (data) this._take(new EngineCycle(data), width, height);
    }
    const { ctx } = this;
    ctx.clearRect(0, 0, width, height);
    if (!this.cycle) {
      this._strip = [];
      this._text(physics.running && physics.status !== 'off' ? 'Starting the engine...' : 'Start the engine to look inside it', width / 2, height / 2, { size: 14, align: 'center', color: MUTED });
      return;
    }
    if (this.layout.width !== width) this._rebuild(width, height);
    if (this.speed !== '0' && physics.rpm > 60) this._play(dt);
    this._draw();
  }

  _fitCanvas(width, height) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(width * ratio) || this.canvas.height !== Math.round(height * ratio)) {
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
      this.canvas.style.height = `${height}px`;
    }
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  // A new recording waits for the next cycle, unless the driver has changed something that should show at once.
  _take(next, width, height) {
    const now = this.cycle;
    if (!now || !sameEngine(now, next)) {
      this.cycle = next;
      this._next = null;
      this._rebuild(width, height);
      return;
    }
    this._next = next;
    const changed = Math.abs(next.rpm / now.rpm - 1) > 0.06 || Math.abs(next.manifoldBar(0) - now.manifoldBar(0)) > 0.06
      || Math.abs(next.throttle - now.throttle) > 0.1;
    // Gas that is burning here cannot turn into a charge that never lit
    const fits = this.deg < 300 || next.lit === now.lit;
    if (next.focus !== now.focus || (changed && fits)) this._useNext();
  }

  _useNext() {
    if (!this._next) return;
    const moved = this._next.focus !== this.cycle.focus;
    this.cycle = this._next;
    this._next = null;
    if (moved || !samePipes(this.cycle, this.layout.cycle)) {
      this._rebuild(this.layout.width, this.layout.height);
      return;
    }
    // The pipes keep their places, and get the new temperatures.
    let i = 0;
    const { duct, runner, header, tail } = this.layout.lines;
    for (const line of [duct, runner, header, tail]) for (const part of line.parts) part.pipe = this.cycle.pipes[i++];
  }

  _rebuild(width, height) {
    this.layout = layOut(this.cycle, width, height);
    this.layout.cycle = this.cycle;
    this.flow = new GasFlow(this.layout, this.cycle, this.deg);
  }

  _play(dt) {
    const degrees = Math.min(180, ((dt / this.slowdown) / this.cycle.seconds) * 720);
    if (this.deg + degrees >= 720) this._useNext();
    this.deg = (this.deg + degrees) % 720;
    this.flow.advance(this.cycle, this.deg, degrees);
  }

  // ---- drawing ----

  _text(text, x, y, { size = 11, weight = 500, align = 'left', color = TEXT } = {}) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  _draw() {
    const { engine, lines, names, narrow } = this.layout;
    this._drawBox();
    for (const line of [lines.duct, lines.runner, lines.header, lines.tail]) this._drawPipes(line);
    this._drawThrottles();
    this._drawDotsInPipes();
    if (engine.rotary) this._drawRotary();
    else this._drawPiston();
    this._drawPuffs();
    for (const name of names) {
      const [x, y, dx] = lines.tail.track.place((name.from + name.to) / 2);
      // Beside a pipe that runs down, and above it in the bend
      if (Math.abs(dx) < 0.95) this._text(name.text, x - name.half - 8, y + 4 - (Math.abs(dx) > 0.2 ? name.half + 4 : 0), { align: 'right', color: MUTED });
      else this._text(name.text, x, narrow ? y - name.half - 7 : y + name.half + 16, { align: 'center', color: MUTED });
    }
    this._drawWave();
    this._drawPanel();
  }

  // The pressure at each place shows as a lighter or darker pipe.
  _drawPipes(line) {
    const { ctx, cycle, deg } = this;
    const exhaust = line === this.layout.lines.header || line === this.layout.lines.tail;
    const swing = exhaust ? Math.max(3000, cycle.exhaustSwing * 0.6) : 25000;
    ctx.lineCap = 'butt';
    for (const part of line.parts) {
      const steps = Math.max(2, Math.round(part.long / (this.layout.narrow ? 8 : 5)));
      const points = Array.from({ length: steps + 1 }, (_, i) => line.track.place(part.start + (part.long * i) / steps));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = METAL;
      ctx.lineWidth = part.half * 2 + 4;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      const shade = (share) => {
        const p = Math.max(-1, Math.min(1, cycle.pressure(part.pipe, share, deg) / swing));
        return `hsl(222, 16%, ${p > 0 ? 22 + 34 * Math.sqrt(p) : 22 - 14 * Math.sqrt(-p)}%)`;
      };
      ctx.lineWidth = part.half * 2;
      ctx.strokeStyle = shade(0.5); // under the seams between the pieces
      ctx.stroke();
      for (let i = 0; i < steps; i++) {
        const [a, b] = [points[i], points[i + 1]];
        ctx.strokeStyle = shade((i + 0.5) / steps);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0] + b[2] * 0.7, b[1] + b[3] * 0.7);
        ctx.stroke();
      }
      if (part.pipe.kind === 1) this._drawBrick(line, part);
      if (part.pipe.kind === 2) this._drawPacking(line, part);
    }
  }

  _across(line, part, distance, from, to) {
    const [x, y, dx, dy] = line.track.place(part.start + distance);
    this.ctx.moveTo(x - dy * from, y + dx * from);
    this.ctx.lineTo(x - dy * to, y + dx * to);
  }

  // The channels of a converter
  _drawBrick(line, part) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(170, 178, 189, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let lane = -part.half + 5; lane < part.half - 2; lane += 5) {
      const [a, b] = [line.track.place(part.start + 2), line.track.place(part.start + part.long - 2)];
      ctx.moveTo(a[0] - a[3] * lane, a[1] + a[2] * lane);
      ctx.lineTo(b[0] - b[3] * lane, b[1] + b[2] * lane);
    }
    ctx.stroke();
  }

  // Fibres around a perforated tube
  _drawPacking(line, part) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(170, 178, 189, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = 3; d < part.long - 1; d += 4) {
      this._across(line, part, d, part.half, part.half * 0.62);
      this._across(line, part, d, -part.half, -part.half * 0.62);
    }
    ctx.stroke();
  }

  _drawBox() {
    const { ctx } = this;
    const { box, narrow } = this.layout;
    ctx.fillStyle = 'hsl(222, 16%, 13%)';
    ctx.strokeStyle = METAL;
    ctx.lineWidth = 2;
    // Ways to the other cylinders
    if (this.cycle.cylinders > 1) {
      const n = narrow ? 2 : 3;
      ctx.fillStyle = METAL;
      for (let i = 0; i < n; i++) ctx.fillRect(box.x + (box.w * (i + 0.5)) / n - 5, box.y - 7, 10, 7);
    }
    ctx.fillStyle = 'hsl(222, 16%, 13%)';
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 6);
    ctx.fill();
    ctx.stroke();
    this._text(this.cycle.ownThrottles ? 'Airbox' : 'Manifold', box.x + box.w / 2, box.y - 13, { align: 'center', color: MUTED });
  }

  _drawThrottles() {
    const { ctx, cycle } = this;
    const { duct, runner } = this.layout.lines;
    const { narrow } = this.layout;
    const [line, distance] = cycle.ownThrottles
      ? [runner, runner.parts.at(-1).start]
      : [duct, duct.track.length * 0.84];
    const part = line.parts.at(-1);
    const [x, y, dx, dy] = line.track.place(distance);
    const turn = Math.atan2(dy, dx) + ((90 - 84 * clamp01(cycle.throttle)) * Math.PI) / 180;
    ctx.strokeStyle = METAL_LIGHT;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(turn) * part.half, y - Math.sin(turn) * part.half);
    ctx.lineTo(x + Math.cos(turn) * part.half, y + Math.sin(turn) * part.half);
    ctx.stroke();
    const beside = duct.track.place(duct.track.length * 0.84);
    if (cycle.ownThrottles) this._text('Throttle', x, line.track.place(0)[1] - part.half - 9, { align: 'center', color: MUTED });
    else if (!narrow) this._text('Throttle', beside[0] + duct.parts[0].half + 9, beside[1] + 4, { color: MUTED });
    const [mx, my] = duct.track.place(0);
    this._text('Air in', mx, my + 17, { align: 'center', color: AIR_COLOR });
    if (cycle.blown) this._drawBlower(duct);
  }

  // Turbo or supercharger. Its wheel turns with the simulated shaft, slowed down like everything else.
  _drawBlower(duct) {
    const { ctx, cycle } = this;
    const [x, y] = duct.track.place(duct.track.length * 0.38);
    const r = duct.parts[0].half + 7;
    ctx.fillStyle = '#1b1f26';
    ctx.strokeStyle = METAL_LIGHT;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    const speed = cycle.blown === 1 ? cycle.turboSpeed : cycle.rpm / 8000;
    this._wheel = ((this._wheel || 0) + (this.speed === '0' ? 0 : speed * 0.12)) % (2 * Math.PI);
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = this._wheel + (i * 2 * Math.PI) / 7;
      ctx.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3);
      ctx.quadraticCurveTo(x + Math.cos(a + 0.2) * r * 0.6, y + Math.sin(a + 0.2) * r * 0.6, x + Math.cos(a + 0.6) * (r - 4), y + Math.sin(a + 0.6) * (r - 4));
    }
    ctx.stroke();
    if (this.layout.narrow) {
      const [inX, inY] = duct.track.place(0);
      this._text(`+${cycle.boostBar.toFixed(1)} bar`, inX, inY + 32, { align: 'center', color: MUTED });
      return;
    }
    this._text(cycle.blown === 1 ? 'Turbo' : 'Supercharger', x + r + 7, y - 3, { color: MUTED });
    this._text(`+${cycle.boostBar.toFixed(2)} bar`, x + r + 7, y + 12, { color: MUTED });
  }

  _dots(dots, colorOf, place) {
    const { ctx } = this;
    const groups = new Map();
    for (const dot of dots) {
      const color = colorOf(dot);
      if (!groups.has(color)) groups.set(color, []);
      groups.get(color).push(dot);
    }
    for (const [color, group] of groups) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const dot of group) {
        const [x, y] = place(dot);
        const r = dot.kind === FUEL ? 1.5 : 1.9;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      }
      ctx.fill();
    }
  }

  _drawDotsInPipes() {
    const { lines, box } = this.layout;
    for (const [name, line] of Object.entries(lines)) {
      const colors = new Map(line.parts.map((part) => [part, rgba(heatRgb(part.pipe.kelvin))]));
      this._dots(this.flow.lines[name].dots, (dot) => (dot.kind === AIR ? AIR_COLOR : dot.kind === FUEL ? FUEL_COLOR : colors.get(dot.part)), (dot) => line.place(dot.at, dot.lane));
    }
    this._dots(this.flow.box, (dot) => (dot.kind === BURNT ? rgba(heatRgb(600)) : AIR_COLOR), (dot) => [box.x + 4 + dot.x * (box.w - 8), box.y + 4 + dot.y * (box.h - 8)]);
  }

  _drawPuffs() {
    const { ctx } = this;
    const { tail } = this.layout.lines;
    const [x, y, dx, dy] = tail.track.place(tail.track.length);
    const { half } = tail.parts.at(-1);
    for (const puff of this.flow.puffs) {
      ctx.globalAlpha = 1 - puff.age / 0.025;
      ctx.fillStyle = puff.kind === BURNT ? rgba(heatRgb(420)) : puff.kind === FUEL ? FUEL_COLOR : AIR_COLOR;
      const far = (puff.at || 0) * 70;
      const lane = puff.lane * (half - 2 + far * 0.35);
      ctx.beginPath();
      ctx.arc(x + dx * far - dy * lane, y + dy * far + dx * lane, 1.9, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Gas in one cylinder, or between the rotor and its housing. `outline` traces the space it fills.
  _drawChamber(chamber, outline) {
    const { ctx, cycle, deg } = this;
    const { shape } = chamber;
    const gas = cycle.cylinder(shape.cylinder, deg);
    ctx.save();
    ctx.beginPath();
    outline();
    ctx.clip();
    ctx.fillStyle = 'hsl(222, 16%, 13%)';
    ctx.fill();
    const phase = shape.phase(deg);
    if (chamber.alight) {
      const plug = shape.place(deg, ...shape.plug(deg));
      const fade = clamp01((gas.kelvin - 700) / 1500) * (phase < 540 ? 1 : 0.6);
      const reach = chamber.reach === Infinity ? 400 : Math.max(5, chamber.reach);
      const glow = ctx.createRadialGradient(plug[0], plug[1], 0, plug[0], plug[1], reach);
      const color = heatRgb(gas.kelvin);
      glow.addColorStop(0, rgba(color, 0.75 * fade));
      glow.addColorStop(0.85, rgba(color, 0.6 * fade));
      glow.addColorStop(1, rgba(color, chamber.reach === Infinity ? 0.5 * fade : 0));
      ctx.fillStyle = glow;
      ctx.fill();
    }
    const hot = rgba(heatRgb(Math.max(gas.kelvin, 500)));
    this._dots(chamber.dots, (dot) => (dot.kind === AIR ? AIR_COLOR : dot.kind === FUEL ? FUEL_COLOR : hot), (dot) => shape.place(deg, dot.u, dot.v));
    ctx.restore();

    if (chamber.spraying && cycle.direct) {
      const [x, y] = shape.place(deg, ...shape.injector(deg));
      ctx.fillStyle = 'rgba(87, 227, 137, 0.35)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 26, y + 10);
      ctx.lineTo(x + 14, y + 26);
      ctx.fill();
    }
    const since = phase - cycle.sparkDeg;
    const fires = shape.cylinder === cycle.focus ? cycle.lit !== LIT.noSpark : gas.burnt > 0;
    if (fires && since >= -2 && since < 16) this._drawSpark(shape.place(deg, ...shape.plug(deg)));
  }

  _drawSpark([x, y]) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#9ecbff';
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 2 * Math.PI;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9);
    }
    ctx.stroke();
    ctx.restore();
  }

  _metal(x0, x1) {
    const g = this.ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, '#4a515c');
    g.addColorStop(0.45, '#8f98a4');
    g.addColorStop(1, '#4a515c');
    return g;
  }

  _drawPiston() {
    const { ctx, cycle, deg } = this;
    const { engine } = this.layout;
    const { cx, bore, deck, gable, left, right, shaft, crank, crownHeight, motion } = engine;
    const now = motion(deg);
    const wall = 7;

    // Block and head
    ctx.fillStyle = '#2b3038';
    const skirt = shaft[1] - crank * 1.25;
    ctx.fillRect(left - wall, deck, wall, skirt - deck);
    ctx.fillRect(right, deck, wall, skirt - deck);
    ctx.beginPath();
    ctx.moveTo(left - wall, deck);
    ctx.lineTo(left, deck);
    ctx.lineTo(cx, deck - gable);
    ctx.lineTo(right, deck);
    ctx.lineTo(right + wall, deck);
    ctx.lineTo(right + wall, deck - gable - 5);
    ctx.lineTo(left - wall, deck - gable - 5);
    ctx.fill();
    // Ports through the head, up to the valve seats
    const { runner, header } = this.layout.lines;
    this._drawPort(runner, runner.track.length - 26, runner.track.length);
    this._drawPort(header, 0, 26);

    // Crank, rod, piston
    ctx.strokeStyle = '#3a414b';
    ctx.lineWidth = crank * 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shaft[0] - (now.pin[0] - shaft[0]) * 0.75, shaft[1] - (now.pin[1] - shaft[1]) * 0.75);
    ctx.lineTo(...now.pin);
    ctx.stroke();
    ctx.fillStyle = METAL_LIGHT;
    ctx.beginPath();
    ctx.arc(...shaft, crank * 0.26, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#79828e';
    ctx.lineWidth = Math.max(6, bore * 0.13);
    ctx.beginPath();
    ctx.moveTo(...now.pin);
    ctx.lineTo(cx, now.wrist);
    ctx.stroke();
    ctx.fillStyle = this._metal(left, right);
    ctx.beginPath();
    ctx.roundRect(left + 1.5, now.crown, bore - 3, crownHeight + bore * 0.2, 3);
    ctx.fill();
    ctx.fillStyle = '#2b3038';
    for (let i = 0; i < 3; i++) ctx.fillRect(left + 1.5, now.crown + 5 + i * 5, bore - 3, 1.6);
    ctx.beginPath();
    ctx.arc(cx, now.wrist, bore * 0.08, 0, 2 * Math.PI);
    ctx.arc(...now.pin, bore * 0.085, 0, 2 * Math.PI);
    ctx.fill();

    this._drawChamber(this.flow.chambers[0], () => {
      ctx.moveTo(left, deck);
      ctx.lineTo(cx, deck - gable);
      ctx.lineTo(right, deck);
      ctx.lineTo(right, now.crown);
      ctx.lineTo(left, now.crown);
      ctx.closePath();
    });

    // Valves and plug
    const gas = cycle.cylinder(cycle.focus, deg);
    for (const side of ['intake', 'exhaust']) {
      const { seat, axis, head, lift } = engine.valves[side];
      const open = gas[side] * lift;
      const at = [seat[0] + axis[0] * open, seat[1] + axis[1] * open];
      ctx.strokeStyle = METAL_LIGHT;
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(...at);
      ctx.lineTo(at[0] - axis[0] * 44, at[1] - axis[1] * 44);
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(at[0] - axis[1] * head, at[1] + axis[0] * head);
      ctx.lineTo(at[0] + axis[1] * head, at[1] - axis[0] * head);
      ctx.stroke();
    }
    ctx.fillStyle = TEXT;
    ctx.fillRect(cx - 3, deck - gable - 24, 6, 20);
    ctx.fillRect(cx - 1, deck - gable - 5, 2, 7);
  }

  _drawPort(line, from, to) {
    const { ctx } = this;
    const { half } = line === this.layout.lines.header ? line.parts[0] : line.parts.at(-1);
    ctx.strokeStyle = 'hsl(222, 16%, 22%)';
    ctx.lineWidth = half * 2;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let d = from; d <= to; d += 2) {
      const [x, y] = line.track.place(d);
      if (d === from) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const name = line === this.layout.lines.header ? 'header' : 'runner';
    const color = rgba(heatRgb(line.parts[0].pipe.kelvin));
    this._dots(this.flow.lines[name].dots.filter((dot) => {
      const d = dot.part.start + ((dot.at - dot.part.from) / dot.part.length) * dot.part.long;
      return d >= from && d <= to;
    }), (dot) => (dot.kind === AIR ? AIR_COLOR : dot.kind === FUEL ? FUEL_COLOR : color), (dot) => line.place(dot.at, dot.lane));
  }

  _drawRotary() {
    const { ctx, deg } = this;
    const { engine } = this.layout;
    const { centre, wall, hub, flank, e, R } = engine;
    const housing = () => {
      for (let i = 0; i <= 90; i++) {
        const p = wall((i / 90) * 2 * Math.PI);
        if (i) ctx.lineTo(...p);
        else ctx.moveTo(...p);
      }
      ctx.closePath();
    };
    ctx.strokeStyle = '#2b3038';
    ctx.lineWidth = 16;
    ctx.beginPath();
    housing();
    ctx.stroke();
    // Ports cut through the housing
    for (const side of ['intake', 'exhaust']) {
      const [a, b] = [engine.ports[side], engine.leaves[side]];
      ctx.strokeStyle = 'hsl(222, 16%, 22%)';
      ctx.lineWidth = 20;
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.stroke();
    }
    for (const chamber of this.flow.chambers) {
      const { place } = chamber.shape;
      this._drawChamber(chamber, () => {
        for (let i = 0; i <= 24; i++) ctx.lineTo(...place(deg, i / 24, 0));
        for (let i = 24; i >= 0; i--) ctx.lineTo(...place(deg, i / 24, 1));
        ctx.closePath();
      });
    }
    ctx.fillStyle = this._metal(engine.left, engine.right);
    ctx.beginPath();
    for (let face = 0; face < 3; face++) for (let i = 0; i <= 16; i++) ctx.lineTo(...flank(deg, face, i / 16));
    ctx.closePath();
    ctx.fill();
    // The shaft goes round three times while the rotor goes round once
    const h = hub(deg);
    ctx.fillStyle = '#2b3038';
    ctx.beginPath();
    ctx.arc(...h, R * 0.36, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#79828e';
    ctx.beginPath();
    ctx.arc(...h, R * 0.29, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#2b3038';
    ctx.beginPath();
    ctx.arc(...centre, e * 0.9, 0, 2 * Math.PI);
    ctx.fill();
    const [px, py] = wall(Math.PI / 2);
    ctx.fillStyle = TEXT;
    ctx.fillRect(px - 3, py + 1, 6, 20);
  }

  // The pressure along the exhaust as a line: this wave is the sound of the engine.
  _drawWave() {
    const { ctx, cycle, deg } = this;
    const { lines, narrow } = this.layout;
    const swing = Math.max(3000, cycle.exhaustSwing);
    const middle = this.layout.waveY;
    const from = narrow ? 18 : lines.header.track.place(lines.header.track.length * 0.5)[0];
    ctx.strokeStyle = '#363c46';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(from, middle);
    ctx.lineTo(this.layout.width - 34, middle);
    ctx.stroke();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false;
    for (const line of [lines.header, lines.tail]) {
      for (const part of line.parts) {
        for (let d = 0; d <= part.long; d += 3) {
          const [x, , dx] = line.track.place(part.start + d);
          if (narrow ? dx > -0.95 : x < from || dx < 0.95) continue;
          const p = Math.max(-1, Math.min(1, cycle.pressure(part.pipe, d / part.long, deg) / swing));
          const y = middle - Math.sign(p) * Math.sqrt(Math.abs(p)) * (narrow ? 14 : 20);
          if (started) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          started = true;
        }
      }
    }
    ctx.stroke();
  }

  // Pressure in the chosen cylinder over the whole cycle, what the gas in it is doing now, and all cylinders.
  _drawPanel() {
    const { ctx, cycle, deg } = this;
    const { panel, narrow } = this.layout;
    const gas = cycle.cylinder(cycle.focus, deg);
    const stroke = STROKES[Math.floor(deg / 180) % 4];
    const { x, y, w } = panel;
    this._text(stroke, x, y + 12, { size: 15, weight: 700 });
    this._text(`${gas.bar < 10 ? gas.bar.toFixed(1) : gas.bar.toFixed(0)} bar   ${Math.round((gas.kelvin - 273) / 10) * 10} °C`, x + w, y + 12, { size: 13, weight: 600, align: 'right' });

    const stripHeight = 58;
    const top = y + 40;
    const bottom = y + panel.h - stripHeight - (narrow ? 22 : 30);
    const { trace } = cycle;
    const peak = Math.max(...trace);
    const highest = Math.max(5, peak * 1.05);
    const at = (d, bar) => [x + (d / 720) * w, bottom - (bar / highest) * (bottom - top)];
    STROKES.forEach((name, i) => {
      this._text(narrow && i === 1 ? 'Compress' : name, x + (w * (i + 0.5)) / 4, top - 9, { align: 'center', color: name === stroke ? TEXT : MUTED });
      if (!i) return;
      ctx.fillStyle = '#282d35';
      ctx.fillRect(x + (w * i) / 4, top - 2, 1, bottom - top + 2);
    });
    ctx.fillStyle = '#3a414b';
    ctx.fillRect(x, bottom, w, 1);
    ctx.strokeStyle = METAL_LIGHT;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    trace.forEach((bar, i) => ctx.lineTo(...at((i / trace.length) * 720, bar)));
    ctx.stroke();
    const [nx, ny] = at(deg, gas.bar);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(nx - 0.75, top - 2, 1.5, bottom - top + 2);
    ctx.beginPath();
    ctx.arc(nx, ny, 4, 0, 2 * Math.PI);
    ctx.fill();
    this._text(`Peak ${peak.toFixed(0)} bar`, x + w, top + 11, { align: 'right', color: MUTED });
    this._drawOverview(x, bottom + (narrow ? 14 : 20), w, stripHeight);
  }

  // Every cylinder, or face of a rotor, in the order in which they fire
  _drawOverview(x, y, w, h) {
    const { ctx, cycle, deg } = this;
    const n = cycle.cylinders;
    const gap = n > 8 ? 4 : 7;
    const cell = Math.min(54, (w - gap * (n - 1)) / n);
    this._strip = [];
    for (let i = 0; i < n; i++) {
      const gas = cycle.cylinder(i, deg);
      const cx = x + i * (cell + gap);
      const chosen = i === cycle.focus;
      const down = clamp01((gas.volume - cycle.clearance) / (cycle.largestVolume - cycle.clearance));
      const tall = h - 17;
      const crown = y + 4 + down * (tall - 18);
      const burnt = gas.burnt > 0.02 || gas.exhaust > 0.02;
      const strength = clamp01(0.25 + 0.25 * Math.sqrt(gas.bar));
      ctx.fillStyle = '#1b1f26';
      ctx.fillRect(cx, y, cell, tall);
      ctx.fillStyle = burnt ? rgba(heatRgb(gas.kelvin), strength) : `rgba(99, 179, 255, ${strength})`;
      ctx.fillRect(cx, y, cell, crown - y);
      ctx.fillStyle = '#8f98a4';
      ctx.fillRect(cx, crown, cell, 9);
      ctx.strokeStyle = chosen ? ACCENT : '#3a414b';
      ctx.lineWidth = chosen ? 2 : 1;
      ctx.strokeRect(cx, y, cell, tall);
      this._text(String(i + 1), cx + cell / 2, y + h - 2, { align: 'center', weight: chosen ? 700 : 500, color: chosen ? TEXT : MUTED });
      this._strip.push({ cylinder: i, x: cx, y, w: cell, h });
    }
  }
}

const sameEngine = (a, b) => a.cylinders === b.cylinders && a.bore === b.bore && a.crankRadius === b.crankRadius && a.rotary === b.rotary;
const samePipes = (a, b) => a.sections === b.sections && a.ownThrottles === b.ownThrottles && a.blown === b.blown
  && a.pipes.every((p, i) => p.kind === b.pipes[i].kind && p.length === b.pipes[i].length && p.area === b.pipes[i].area);
