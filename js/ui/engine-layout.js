// Where everything in the engine view goes, in pixels. Sizes come from the recorded cycle, so a long stroke, a wide
// bore or an open exhaust look like what is being simulated. Pipes are drawn half as wide as the cylinder's scale.
import { ROLE, KIND } from '../audio/engine-cycle.js';

const PIPE_WIDTH = 0.5;
const ROTOR_RADIUS = 7; // in eccentricities, as in the 13B
const SHORTEST_PX = 16;

const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

// A line through corner points, with rounded corners, that can be asked for the place at any distance.
class Track {
  constructor(corners, radius = 16) {
    const points = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
      const near = (p) => {
        const d = Math.hypot(p[0] - b[0], p[1] - b[1]);
        const r = Math.min(radius, d / 2) / d;
        return [b[0] + (p[0] - b[0]) * r, b[1] + (p[1] - b[1]) * r];
      };
      const [from, to] = [near(a), near(c)];
      for (let t = 0; t <= 1; t += 0.125) {
        points.push([0, 1].map((k) => (1 - t) ** 2 * from[k] + 2 * t * (1 - t) * b[k] + t * t * to[k]));
      }
    }
    points.push(corners.at(-1));
    this.points = points;
    this.at = [0];
    for (let i = 1; i < points.length; i++) {
      this.at.push(this.at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    this.length = this.at.at(-1);
  }

  // [x, y, direction x, direction y]
  place(distance) {
    const d = clamp(distance, 0, this.length);
    let i = 1;
    while (i < this.at.length - 1 && this.at[i] < d) i++;
    const [a, b] = [this.points[i - 1], this.points[i]];
    const long = this.at[i] - this.at[i - 1] || 1;
    const t = (d - this.at[i - 1]) / long;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / long, (b[1] - a[1]) / long];
  }
}

// Lays pipes end to end along a track. Short ones get more room than their share, or they could not be seen.
function runOfPipes(pipes, track, scale, widest) {
  const room = pipes.map((p) => p.length ** 0.7);
  const total = room.reduce((a, b) => a + b, 0);
  const lengths = room.map((r) => Math.max(SHORTEST_PX, (r / total) * track.length));
  const fit = track.length / lengths.reduce((a, b) => a + b, 0);
  let metres = 0;
  let px = 0;
  const parts = pipes.map((pipe, i) => {
    const width = clamp(2 * Math.sqrt(pipe.area / Math.PI) * scale * PIPE_WIDTH, 9, widest);
    const long = lengths[i] * fit;
    const part = { pipe, from: metres, length: pipe.length, start: px, long, half: width / 2, pixels: long * width };
    metres += pipe.length;
    px += long;
    return part;
  });
  const place = (at, lane) => {
    const part = parts.find((p) => at < p.from + p.length) || parts.at(-1);
    const [x, y, dx, dy] = track.place(part.start + ((at - part.from) / part.length) * part.long);
    const side = lane * (part.half - 2.5);
    return [x - dy * side, y + dx * side];
  };
  return { parts, length: metres, track, place };
}

// ---- a cylinder with a piston ----
// u runs across the bore, v from the roof down to the piston. The roof is a flat gable, twice as high as the
// clearance on average, so that the area on the screen is in proportion to the volume.
function pistonChamber(cycle, { cx, top, scale }) {
  const area = (Math.PI * cycle.bore ** 2) / 4;
  const bore = cycle.bore * scale;
  const gable = ((2 * cycle.clearance) / area) * scale;
  const [crank, rod] = [cycle.crankRadius * scale, cycle.rodLength * scale];
  const crown = cycle.bore * 0.34 * scale; // from the pin to the top of the piston
  const deck = top + gable;
  const shaft = [cx, deck + crown + rod + crank];
  const roof = (u) => deck - gable * (1 - Math.abs(2 * u - 1));
  const motion = (deg) => {
    const a = (deg * Math.PI) / 180;
    const pin = [shaft[0] + crank * Math.sin(a), shaft[1] - crank * Math.cos(a)];
    const wrist = pin[1] - Math.sqrt(rod ** 2 - (pin[0] - cx) ** 2);
    return { pin, wrist, crown: wrist - crown };
  };
  const place = (deg, u, v) => {
    const y = roof(u);
    return [cx + (u - 0.5) * (bore - 3), y + v * (motion(deg).crown - y)];
  };
  const slope = Math.atan2(gable, bore / 2);
  const valve = (side) => ({
    seat: [cx + side * bore * 0.25, deck - gable / 2],
    axis: [-side * Math.sin(slope), Math.cos(slope)], // the way it opens
    head: bore * 0.19,
    lift: cycle.bore * 0.12 * scale,
  });
  return {
    cx, bore, deck, gable, crank, rod, shaft, crownHeight: crown, motion,
    left: cx - bore / 2, right: cx + bore / 2, top, bottom: shaft[1] + crank * 1.5,
    valves: { intake: valve(-1), exhaust: valve(1) },
    chambers: [{
      cylinder: cycle.focus,
      phase: (deg) => deg,
      place,
      size: (deg) => [bore, motion(deg).crown - deck + gable / 2],
      pixels: (deg) => bore * (motion(deg).crown - deck + gable / 2),
      inlet: () => [0.25, 0.04, 0.5, 1.2],
      outlet: () => [0.75, 0],
      injector: () => [0.06, 0.1],
      plug: () => [0.5, 0],
    }],
    ports: { intake: valve(-1).seat, exhaust: valve(1).seat },
    leaves: { intake: [cx - bore * 0.34, top - 8], exhaust: [cx + bore * 0.34, top - 8] },
  };
}

// ---- a rotary ----
// The housing is the curve that the three tips of the rotor follow. Seen like this the rotor turns to the left, draws
// air in on the left and breathes out on the right; the plug is at the bottom. Ports sit where the simulated timing puts them.
function rotaryChambers(cycle, { cx, top, scale }) {
  const e = 0.015 * scale; // metres in the 13B
  const R = ROTOR_RADIUS * e;
  const centre = [cx, top + R];
  const wall = (tip) => [
    centre[0] + e * Math.cos(3 * tip) + R * Math.cos(tip),
    centre[1] + e * Math.sin(3 * tip) + R * Math.sin(tip),
  ];
  const rad = Math.PI / 180;
  // deg: of the recorded face. Its middle points straight down when it fires, at 360.
  const middle = (deg, face) => (90 - (deg - 360) / 2 + face * 120) * rad;
  const hub = (deg) => {
    const a = 3 * (middle(deg, 0) + Math.PI / 3);
    return [centre[0] + e * Math.cos(a), centre[1] + e * Math.sin(a)];
  };
  const bulge = R - 2 * e - R / 2 - e * 0.12;
  // A point on one flank of the rotor. u runs from its trailing tip to its leading one.
  const flank = (deg, face, u) => {
    const m = middle(deg, face);
    const [hx, hy] = hub(deg);
    const along = (0.5 - u) * R * Math.sqrt(3);
    const out = R / 2 + bulge * 4 * u * (1 - u);
    return [hx + Math.cos(m) * out - Math.sin(m) * along, hy + Math.sin(m) * out + Math.cos(m) * along];
  };
  const tipAt = (deg, face, u) => middle(deg, face) + (0.5 - u) * ((2 * Math.PI) / 3);
  // Where a place on the housing is along a face
  const along = (deg, face, angle) => {
    let d = middle(deg, face) - angle;
    d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    return clamp(0.5 + d / ((2 * Math.PI) / 3), 0, 1);
  };
  // A port opens when the leading tip passes one edge, and shuts when the trailing tip passes the other
  const port = (open, close) => (90 - ((open + close) / 2) / 2) * rad;
  const angles = { intake: port(cycle.intakeOpen, cycle.intakeClose), exhaust: port(cycle.exhaustOpen, cycle.exhaustClose) };
  const place = (face) => (deg, u, v) => {
    const [a, b] = [wall(tipAt(deg, face, u)), flank(deg, face, u)];
    return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v];
  };
  const first = cycle.focus - (cycle.focus % 3);
  const chambers = [0, 1, 2].map((face) => {
    const at = place(face);
    const pixels = (deg) => {
      let sum = 0;
      for (let i = 0; i < 12; i++) {
        const [a, b, c, d] = [at(deg, i / 12, 0), at(deg, (i + 1) / 12, 0), at(deg, (i + 1) / 12, 1), at(deg, i / 12, 1)];
        sum += Math.abs((c[0] - a[0]) * (d[1] - b[1]) - (d[0] - b[0]) * (c[1] - a[1])) / 2;
      }
      return sum;
    };
    return {
      cylinder: first + ((cycle.focus - first + face) % 3),
      phase: (deg) => (deg - face * 240 + 720) % 720,
      place: at,
      size: (deg) => [R * 1.7, pixels(deg) / (R * 1.7)],
      pixels,
      inlet: (deg) => [along(deg, face, angles.intake), 0.04, -0.6, 1],
      outlet: (deg) => [along(deg, face, angles.exhaust), 0],
      injector: (deg) => [along(deg, face, angles.intake), 0],
      plug: (deg) => [along(deg, face, Math.PI / 2), 0],
    };
  });
  const outside = (angle) => {
    const [x, y] = wall(angle);
    return [x + Math.cos(angle) * 14, y + Math.sin(angle) * 14];
  };
  return {
    rotary: true, cx, centre, R, e, wall, hub, flank, chambers,
    left: cx - R - e, right: cx + R + e, top, bottom: centre[1] + R,
    ports: { intake: wall(angles.intake), exhaust: wall(angles.exhaust) },
    leaves: { intake: outside(angles.intake), exhaust: outside(angles.exhaust) },
  };
}

// The furthest that a share of a chamber's area lies from the plug, in pixels.
function addFlame(chamber) {
  const fromPlug = (deg, u, v) => {
    const [px, py] = chamber.place(deg, ...chamber.plug(deg));
    const [x, y] = chamber.place(deg, u, v);
    return Math.hypot(x - px, y - py);
  };
  chamber.fromPlug = fromPlug;
  chamber.reach = (deg, share) => {
    const all = [];
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) all.push(fromPlug(deg, (i + 0.5) / 16, (j + 0.5) / 4));
    all.sort((a, b) => a - b);
    return all[Math.min(all.length - 1, Math.floor(share * all.length))];
  };
}

// Neighbouring boxes that people know by one name
function nameParts(tail) {
  const names = [];
  const last = tail.parts.length - 1;
  const silencers = tail.parts.map((p, i) => ({ ...p, i })).filter((p) => p.pipe.kind === KIND.packed || p.pipe.kind === KIND.chamber);
  for (const p of tail.parts) if (p.pipe.kind === KIND.catalyst) names.push({ text: 'Catalyst', from: p.start, to: p.start + p.long, half: p.half });
  const rear = silencers.filter((p) => p.i === last - 1 || p.pipe.kind === KIND.chamber);
  if (rear.length) {
    const end = rear.at(-1);
    names.push({ text: 'Muffler', from: rear[0].start, to: end.start + end.long, half: end.half, boxed: rear.length > 1 });
  }
  for (const p of silencers) if (!rear.includes(p)) names.push({ text: 'Resonator', from: p.start, to: p.start + p.long, half: p.half });
  return names;
}

export function layOut(cycle, width, height) {
  const narrow = width < 560;
  const cx = narrow ? width * 0.47 : Math.min(270, width * 0.33);
  const top = narrow ? 96 : 134;
  const tall = narrow ? 262 : height - top - 26;
  // The largest scale at which the engine fits
  const reach = cycle.rotary
    ? 0.21
    : cycle.bore * 0.34 + cycle.rodLength + cycle.crankRadius * 2.5 + (8 * cycle.clearance) / (Math.PI * cycle.bore ** 2);
  const across = cycle.rotary ? 0.25 : cycle.bore;
  const scale = Math.min(tall / reach, (narrow ? 132 : 215) / across, narrow ? 1000 : 1150);
  const engine = (cycle.rotary ? rotaryChambers : pistonChamber)(cycle, { cx, top, scale });
  engine.chambers.forEach(addFlame);

  const pipes = (...roles) => cycle.pipes.filter((p) => roles.includes(p.role));
  const pipeScale = Math.min(scale, 900);
  const y = narrow ? 58 : 92; // of the pipes above the engine
  const box = narrow ? { x: 8, y: 30, w: 58, h: 66 } : { x: 16, y: 50, w: 88, h: 84 };
  box.pixels = box.w * box.h;
  box.volume = 4 * Math.PI * (cycle.bore / 2) ** 2 * cycle.crankRadius; // drawn as large as two cylinders

  const inletX = box.x + box.w / 2;
  const inletY = Math.min(engine.bottom, narrow ? 320 : height - 60);
  const duct = runOfPipes(pipes(ROLE.inletDuct), new Track([[inletX, inletY], [inletX, box.y + box.h]]), pipeScale, narrow ? 22 : 36);
  const widest = narrow ? 24 : 34;
  const inwards = [[box.x + box.w, y], [engine.leaves.intake[0] - 6, y], engine.leaves.intake, engine.ports.intake];
  const runner = runOfPipes(pipes(ROLE.trumpet, ROLE.runner), new Track(inwards), pipeScale, widest);

  const tailY = narrow ? engine.bottom + 58 : y;
  const outwards = narrow
    ? [engine.ports.exhaust, engine.leaves.exhaust, [engine.leaves.exhaust[0] + 6, y], [width - 32, y], [width - 32, tailY], [18, tailY]]
    : [engine.ports.exhaust, engine.leaves.exhaust, [engine.leaves.exhaust[0] + 6, y], [width - 34, y]];
  const whole = new Track(outwards, narrow ? 24 : 16);
  // On a narrow screen the header ends below the bend, so that the change of width does not fall inside it
  const straight = whole.points.findIndex(([x, py]) => x > width - 32.5 && py > y);
  const headerPx = narrow ? whole.at[straight] + 4 : whole.length * 0.24;
  const cut = (from, to) => ({ length: to - from, place: (d) => whole.place(from + clamp(d, 0, to - from)) });
  const header = runOfPipes(pipes(ROLE.header), cut(0, headerPx), pipeScale, widest);
  const tail = runOfPipes(pipes(ROLE.exhaust), cut(headerPx, whole.length), pipeScale, narrow ? 52 : 74);

  const panel = narrow
    ? { x: 8, y: tailY + 70, w: width - 16, h: height - tailY - 78 }
    : { x: Math.max(engine.right + 34, 330), y: 176, w: 0, h: height - 188 };
  if (!narrow) panel.w = width - panel.x - 14;
  return { width, height, narrow, scale, engine, chambers: engine.chambers, box, lines: { duct, runner, header, tail }, names: nameParts(tail), panel, waveY: narrow ? tailY + 40 : 26 };
}

export const viewHeight = (width) => (width < 560 ? 660 : 440);
