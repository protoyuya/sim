// Turns the car on the workbench (js/presets.js and the chosen parts) into the numbers that the simulation
// in wasm-engine/gas-sim needs.
import { AERO_SETUPS } from '../presets.js';

// Scalar layout of the spec buffer. Same order as readSpec() in wasm-engine/gas-sim/gas_sim.cpp.
export const SPEC_FIELDS = [
  'rotary', 'litres', 'boreStroke', 'compression', 'rodRatio', 'idle', 'redline', 'inertia',
  'breath', 'evo', 'evc', 'ivo', 'ivc', 'camPhase', 'friction', 'heat', 'fuelCooling', 'burnVar', 'burnDur', 'headerDia',
  'crossAfter', 'crossMix', 'steep', 'exNoise', 'airHz', 'runnerLen', 'plenum', 'ductLen',
  'blown', 'flutter', 'electric', 'boostBar', 'spool', 'whistle', 'motorW', 'crackle',
  'exLevel', 'inLevel', 'mechLevel', 'gearWhine', 'block0', 'block1', 'block2',
  'mass', 'grip', 'driven', 'cdA', 'clA', 'efficiency', 'shiftTime', 'wheelR', 'manual', 'gears',
  'ratioR', 'ratio1', 'ratio2', 'ratio3', 'ratio4', 'ratio5', 'ratio6', 'ratio7', 'ratio8',
];

const MAX_CYL = 16;
const MAX_PIPES = 8;
const PSI_TO_BAR = 0.0689476;
export const WHEEL_RADIUS_M = 0.325;

const BLOWN = { none: 0, turbo: 1, supercharger: 2 };

// What presets.js does not hold: which side each cylinder exhales into (in firing order), cam timing in
// degrees after firing TDC, and exhaust sizes. Cam timing and sizes are estimates for the engine type.
const ROAD = { evo: 122, evc: 380, ivo: 341, ivc: 598, breath: 1.15, burnVar: 0.035, burnDur: 52, friction: 1, heat: 1, driven: 0.72 };
const F1 = {
  evo: 112, evc: 396, ivo: 324, ivc: 612, breath: 1.35, burnVar: 0.05, burnDur: 60, friction: 1.7, heat: 1, driven: 0.52, inertia: 0.045,
  boreStroke: 2.3, rodRatio: 2.6, runner: 0.13, plenum: 9, duct: 0.25, pipeMm: 74, race: true, block: [1400, 2900, 5200],
};
const DRIVER_KG = 80;
const EVEN_BANKS = [0, 1];
// 1-5-4-8-6-3-7-2 on a cross-plane crank: each bank fires unevenly, and that is the V8 burble.
const CROSS_PLANE = [0, 1, 0, 1, 1, 0, 1, 0];

const TUNING = {
  s54: { ...ROAD, inertia: 0.21, banks: EVEN_BANKS, pipeMm: 60, steep: 1.2,
    breath: 1.09, runner: 0.37, ivo: 338, evc: 382, ivc: 612, heat: 1.07, friction: 0.82, camPhase: 34 },
  s65_v8: { ...ROAD, inertia: 0.2, banks: CROSS_PLANE, pipeMm: 63, steep: 1.1,
    breath: 1.12, runner: 0.24, ivo: 341, evc: 380, ivc: 598, camPhase: 30 },
  gt3_flat6: { ...ROAD, fuelCooling: 0.09, driven: 0.82, inertia: 0.19, banks: EVEN_BANKS, pipeMm: 63, steep: 1.15, block: [1100, 2400, 4300],
    breath: 1.36, runner: 0.37, ivo: 336, evc: 383, ivc: 593, heat: 1.02, friction: 0.78, camPhase: 6 },
  jz2_gte: { ...ROAD, inertia: 0.21, banks: [0], evo: 128, pipeMm: 89, steep: 1.0,
    breath: 0.86, runner: 0.37, ivo: 360, evc: 364, ivc: 600, heat: 0.93, friction: 1.17 },
  coyote_v8: { ...ROAD, fuelCooling: 0.07, inertia: 0.24, banks: CROSS_PLANE, evo: 118, burnVar: 0.05, pipeMm: 68, steep: 0.9,
    breath: 1.08, runner: 0.42, ivo: 329, evc: 390, ivc: 595, heat: 0.99, camPhase: 34 },
  rotary_13b: {
    ...ROAD, inertia: 0.13, rotary: true, banks: [0], evo: 112, burnVar: 0.08, burnDur: 66,
    pipeMm: 76, steep: 1.4, boreStroke: 1, headerMm: 50, headerLen: 0.58,
    breath: 0.93, runner: 0.24, ivo: 345, evc: 375, ivc: 601, heat: 0.88, friction: 1.17 },
  ferrari_f136: { ...ROAD, fuelCooling: 0.08, driven: 0.82, inertia: 0.24, banks: EVEN_BANKS, pipeMm: 64, steep: 1.15,
    breath: 1.21, runner: 0.31, ivo: 328, evc: 389, ivc: 588, heat: 1.04, friction: 0.81, camPhase: 26 },
  lexus_lfa_v10: { ...ROAD, inertia: 0.25, banks: EVEN_BANKS, pipeMm: 66, steep: 1.1,
    breath: 1.21, runner: 0.24, ivo: 327, evc: 390, ivc: 598, heat: 1.02, friction: 1.04, camPhase: 14 },
  f1_v12_1995: { ...F1, banks: EVEN_BANKS, steep: 1.35,
    breath: 1.41, runner: 0.14, ivo: 318, evc: 400, ivc: 602, heat: 1.08, friction: 1.68 },
  f1_v10_2004: { ...F1, banks: EVEN_BANKS, steep: 1.4,
    breath: 1.82, runner: 0.16, ivo: 315, evc: 403, ivc: 615, heat: 1.08, friction: 1.44 },
  f1_v8_2012: { ...F1, banks: EVEN_BANKS, steep: 1.4,
    breath: 2.0, runner: 0.15, ivo: 316, evc: 401, ivc: 602, heat: 1.12, friction: 1.1 },
  f1_v6_hybrid: { ...F1, fuelCooling: 0.15, banks: [0], evo: 118, steep: 1.1, motorW: 120000,
    breath: 1.17, runner: 0.13, ivo: 340, evc: 384, ivc: 587, heat: 0.88, friction: 1.66 },
};

// Relative header lengths, in firing order.
const HEADER_SPREAD = {
  equal: [1.0, 1.008, 1.014, 0.996, 1.011, 1.003, 0.998, 1.016, 1.006, 1.001, 1.012, 0.994],
  unequal: [0.86, 1.1, 0.97, 1.2, 1.12, 0.9, 1.24, 0.94, 0.84, 1.14, 1.04, 0.92],
  cast: [0.92, 1.06, 1.0, 1.1, 0.96, 1.04, 0.9, 1.08, 0.98, 1.02, 0.94, 1.0],
};

// A six breathes through two groups of three, which fire in turn. Pipes that differ between the groups but not
// within them add the rasp of a six (orders 1.5, 4.5, 7.5). Any other pattern adds the orders of a V8 (1, 2, 4).
const SIX_UNEQUAL = [0.95, 1.12];

// The factory exhausts of the S54, per bank. Sources:
//   US primaries 246 mm long, 37 mm inside, plus about 70 mm of port: an owner's 3D scan (nam3forum.com, "S54
//   Header Design talk"). US converters in the headers, two channels up to one 40 litre muffler with four outlets:
//   BMW's S54 training module. Twin 60 mm centre pipes: motoiq.com. European converters under the front seats:
//   nam3forum.com. The pipe lengths, the converter sizes and the European primaries (set equal to the US ones)
//   are estimates; the lengths add up to the way from the engine to the tail of the car.
const S54_FACTORY = {
  primaryM: 0.316,
  primaryMm: 37,
  // [length m, diameter m, loss Hz, gain]
  us: [[0.13, 0.1, 3000, 0.84], [1.35, 0.06, 9000, 0.98]],
  euro: [[0.85, 0.06, 9000, 0.98], [0.13, 0.1, 3000, 0.84], [0.45, 0.06, 9000, 0.98]],
  back: [[0.35, 0.085, 5000, 0.96], [0.95, 0.06, 9000, 0.98]], // resonator and centre pipe
  muffler: [0.45, 0.237, 2400, 0.92], // half of the 40 litres
  tail: [0.3, 0.07, 9000, 0.98], // two outlets
};

// [length m, diameter mm, loss Hz, gain]
const CATS = { stock_cat: [0.14, 1.0, 3200, 0.84], sport_cat: [0.1, 1.0, 6500, 0.94], catless: null };
const MUFFLERS = {
  stock: { len: 0.5, wide: 2.7, lossHz: 2200, gain: 0.92 },
  sport: { len: 0.45, wide: 2.3, lossHz: 3000, gain: 0.94 },
  titanium: { len: 0.34, wide: 1.85, lossHz: 5200, gain: 0.96 },
  straight: null,
};
// How sharp the pulses get on the way out, and how little the pipe walls dull them (Hz).
const RASP = { stock: 0.85, sport: 1.0, titanium: 1.12, straight: 1.5 };
const WALL_HZ = { stock: 8000, sport: 10000, titanium: 13000, straight: 18000 };

function buildCylinders(eng, tune, headersId, baseLen) {
  const six = eng.cylinders === 6 && !tune.rotary && headersId !== 'equal' && headersId !== 'cast';
  const spread = six ? SIX_UNEQUAL : HEADER_SPREAD[headersId] || HEADER_SPREAD.equal;
  if (tune.rotary) {
    // Two rotors with three faces each; all faces of a rotor share one exhaust port.
    const cylinders = [];
    for (let rotor = 0; rotor < 2; rotor++) {
      for (let face = 0; face < 3; face++) {
        cylinders.push([rotor * 180 + face * 360, 0, baseLen * spread[rotor], rotor]);
      }
    }
    return cylinders;
  }
  return eng.firingAngles.map((deg, i) => [
    deg,
    tune.banks[i % tune.banks.length],
    baseLen * spread[i % spread.length],
    -1, // a header of its own
  ]);
}

// The chosen midpipe and muffler replace the factory parts behind the header.
function buildFactoryExhaust(physics, isEuro) {
  const front = isEuro ? S54_FACTORY.euro : S54_FACTORY.us;
  const back = physics.config.midpipeId === 'stock_cat' ? S54_FACTORY.back : [[1.3, 0.06, 13000, 0.98]];
  const muffler = MUFFLERS[physics.config.mufflerId];
  const pipes = [...front, ...back];
  const crossAfter = pipes.length - 1;
  if (physics.config.mufflerId === 'stock') pipes.push(S54_FACTORY.muffler);
  else if (muffler) pipes.push([muffler.len, 0.06 * muffler.wide, muffler.lossHz, muffler.gain]);
  pipes.push(S54_FACTORY.tail);
  return { pipes, crossAfter };
}

function buildExhaust(physics, tune, turbo) {
  const scale = 0.65 + 0.35 * physics.config.runnerLenScale;
  const pipe = tune.pipeMm / 1000;
  const total = (physics.engine.sound.pipeLenM || 1.55) * scale;
  const cat = CATS[physics.config.midpipeId];
  const muffler = MUFFLERS[physics.config.mufflerId];
  const pipes = [];
  // A turbine wheel smears the pulses before they reach the pipe.
  if (turbo) pipes.push(tune.race ? [0.1, 0.05, 6000, 0.9] : [0.17, 0.055, 3800, 0.84]);
  if (cat) pipes.push([cat[0], pipe * cat[1], cat[2], cat[3]]);
  const loss = tune.race ? 18000 : WALL_HZ[physics.config.mufflerId];
  if (tune.race) {
    pipes.push([total * 0.2, pipe, loss, 0.99]);
    if (muffler) pipes.push([0.06, pipe * (1 + 0.12 * muffler.wide), Math.max(6000, muffler.lossHz * 2), 0.98]);
    pipes.push([total * 0.16, pipe * 1.05, loss, 0.99]);
  } else {
    pipes.push([total * 0.62, pipe, loss, 0.98]);
    if (muffler) pipes.push([muffler.len, pipe * muffler.wide, muffler.lossHz, muffler.gain]);
    pipes.push([total * 0.3, pipe * 0.96, loss, 0.98]);
  }
  const crossAfter = pipes.findIndex((p) => p[0] === (tune.race ? total * 0.2 : total * 0.62));
  return { pipes, crossAfter };
}

// Length and inside diameter of one header pipe in metres, before the sliders.
export function headerSize({ engine, headers }) {
  if (headers.id === 's54_us' || headers.id === 's54_euro') {
    return { lengthM: S54_FACTORY.primaryM, diameterM: S54_FACTORY.primaryMm / 1000 };
  }
  const tune = TUNING[engine.id];
  const cast = headers.id === 'cast';
  return {
    lengthM: (tune.headerLen || engine.sound.runnerLenM[0]) * (cast ? 0.5 : 1),
    diameterM: ((tune.headerMm || engine.sound.primaryDiaMm || 45) / 1000) * (cast ? 0.92 : 1),
  };
}

export function buildSimSpec(physics) {
  const eng = physics.engine;
  const { intake, headers, midpipe, muffler, transmission, config } = physics;
  const tune = TUNING[eng.id];
  const litres = parseFloat(eng.displacement);
  const turbo = intake.forcedInduction === 'turbo';
  const cast = headers.id === 'cast';

  const factory = headers.id === 's54_us' || headers.id === 's54_euro';
  const size = headerSize(physics);
  const headerLen = size.lengthM * config.runnerLenScale;
  const headerDia = size.diameterM * config.pipeDiaScale;
  const { pipes, crossAfter } = factory
    ? buildFactoryExhaust(physics, headers.id === 's54_euro')
    : buildExhaust(physics, tune, turbo);
  const itb = intake.id === 'itb';
  const aero = AERO_SETUPS[eng.sound.defaultAero];
  const block = tune.block || [850, 1900, 3600];

  const scalars = {
    rotary: tune.rotary ? 1 : 0,
    litres,
    boreStroke: tune.boreStroke || eng.boreMm / eng.strokeMm,
    compression: eng.compressionRatio,
    rodRatio: tune.rodRatio || (eng.rodLenMm ? eng.rodLenMm / eng.strokeMm : 1.7),
    idle: eng.idleRpm,
    redline: eng.redlineRpm,
    inertia: tune.inertia * physics.flywheel.inertiaMult,
    breath: tune.breath,
    evo: tune.evo,
    evc: tune.evc,
    ivo: tune.ivo,
    ivc: tune.ivc,
    camPhase: tune.camPhase || 0,
    friction: tune.friction,
    heat: tune.heat,
    fuelCooling: tune.fuelCooling || 0.05,
    burnVar: tune.burnVar,
    burnDur: tune.burnDur,
    headerDia,
    crossAfter,
    crossMix: midpipe.id === 'stock_cat' ? 0.15 : 0.35,
    steep: tune.steep * (RASP[muffler.id] || 1) * (cast ? 0.8 : 1),
    exNoise: 1,
    airHz: 11000,
    runnerLen: tune.runner,
    plenum: tune.plenum || litres * (itb ? 0.9 : 1.2),
    ductLen: tune.duct || (itb ? 0.22 : 0.45),
    blown: BLOWN[intake.forcedInduction] || 0,
    flutter: eng.turboFlutter ? 1 : 0,
    electric: intake.id === 'f1_turbo' ? 1 : 0,
    boostBar: physics.maxBoostPsi * PSI_TO_BAR,
    spool: tune.race ? 0.8 : 1.25,
    whistle: 0.45,
    motorW: tune.motorW || 0,
    crackle: midpipe.popChance * 0.75,
    exLevel: midpipe.volumeMult * muffler.volumeMult,
    inLevel: 0.12 + 0.5 * intake.intakeGain,
    mechLevel: 0.12 + 0.4 * eng.sound.mechanicalWhine,
    gearWhine: transmission.gearWhine * 1.6,
    block0: block[0],
    block1: block[1],
    block2: block[2],
    mass: eng.curbWeightKg + (tune.race ? 0 : DRIVER_KG),
    grip: eng.tireGrip,
    driven: tune.driven,
    cdA: aero.cd * aero.frontalArea,
    clA: aero.cl * aero.frontalArea,
    efficiency: tune.race ? 0.94 : 0.88,
    shiftTime: transmission.shiftTimeMs / 1000,
    wheelR: WHEEL_RADIUS_M,
    manual: transmission.type === 'manual' ? 1 : 0,
    gears: transmission.gears.length - 1,
    ratioR: transmission.reverseRatio * config.finalDrive,
  };
  for (let g = 1; g <= 8; g++) scalars[`ratio${g}`] = (transmission.gears[g] || 0) * config.finalDrive;

  const cylinders = buildCylinders(eng, tune, headers.id, headerLen);
  const out = new Float64Array(SPEC_FIELDS.length + 1 + MAX_CYL * 4 + 1 + MAX_PIPES * 4);
  SPEC_FIELDS.forEach((name, i) => {
    out[i] = scalars[name];
  });
  let at = SPEC_FIELDS.length;
  out[at++] = cylinders.length;
  cylinders.forEach((c, i) => out.set(c, at + i * 4));
  at += MAX_CYL * 4;
  out[at++] = pipes.length;
  pipes.forEach((p, i) => out.set(p, at + i * 4));
  return out;
}
