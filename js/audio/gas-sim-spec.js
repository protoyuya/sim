// Turns the car on the workbench (js/presets.js + the exhaust and intake choices) into the numbers
// that the gas simulation in wasm-engine/gas-sim needs.

// Scalar layout of the spec buffer. Same order as readSpec() in wasm-engine/gas-sim/gas_sim.cpp.
export const SPEC_FIELDS = [
  'rotary', 'litres', 'boreStroke', 'compression', 'rodRatio', 'idle', 'redline', 'inertia',
  'breath', 'evo', 'evc', 'ivo', 'ivc', 'friction', 'burnVar', 'burnDur', 'headerDia',
  'crossAfter', 'crossMix', 'steep', 'exNoise', 'airHz', 'runnerLen', 'plenum', 'ductLen',
  'blown', 'boostBar', 'spool', 'whistle', 'crackle', 'exLevel', 'inLevel', 'mechLevel', 'gearWhine',
  'block0', 'block1', 'block2',
];

const MAX_CYL = 16;
const MAX_PIPES = 8;
const PSI_TO_BAR = 0.0689476;
const WHEEL_RADIUS_M = 0.325;

const BLOWN = { none: 0, turbo: 1, supercharger: 2 };
const MIC = { behind_car: 0, engine_bay: 1, driver_seat: 2, far_behind: 3 };
export const EVENT = { pop: 0, flutter: 1, cancelFlutter: 2, clunk: 3, grind: 4 };

// What presets.js does not hold: which side each cylinder exhales into (in firing order), cam timing in
// degrees after firing TDC, and exhaust sizes. Cam timing and sizes are estimates for the engine type.
const ROAD = { evo: 122, evc: 380, ivo: 341, ivc: 598, breath: 1.15, burnVar: 0.035, burnDur: 52, friction: 1 };
const F1 = {
  evo: 112, evc: 396, ivo: 324, ivc: 612, breath: 1.35, burnVar: 0.05, burnDur: 60, friction: 1.7,
  boreStroke: 2.3, rodRatio: 2.6, runner: 0.13, plenum: 9, duct: 0.25, pipeMm: 74, race: true, block: [1400, 2900, 5200],
};
const EVEN_BANKS = [0, 1];
// 1-5-4-8-6-3-7-2 on a cross-plane crank: each bank fires unevenly, and that is the V8 burble.
const CROSS_PLANE = [0, 1, 0, 1, 1, 0, 1, 0];

const TUNING = {
  s54: { ...ROAD, banks: EVEN_BANKS, pipeMm: 60, steep: 1.2, runner: 0.3 },
  s65_v8: { ...ROAD, banks: CROSS_PLANE, pipeMm: 63, steep: 1.1, runner: 0.24 },
  gt3_flat6: { ...ROAD, banks: EVEN_BANKS, pipeMm: 63, steep: 1.15, breath: 1.2, runner: 0.26, block: [1100, 2400, 4300] },
  jz2_gte: { ...ROAD, banks: [0], evo: 128, evc: 374, ivo: 346, ivc: 588, breath: 1, pipeMm: 89, steep: 1.0, runner: 0.34 },
  coyote_v8: { ...ROAD, banks: CROSS_PLANE, evo: 118, evc: 384, ivo: 338, burnVar: 0.05, breath: 1.05, pipeMm: 68, steep: 0.9, runner: 0.36 },
  rotary_13b: {
    ...ROAD, rotary: true, banks: [0], evo: 112, evc: 366, ivo: 358, ivc: 592, breath: 1.1, burnVar: 0.08, burnDur: 66,
    pipeMm: 76, steep: 1.4, boreStroke: 1, runner: 0.32, headerMm: 50, headerLen: 0.58,
  },
  ferrari_f136: { ...ROAD, banks: EVEN_BANKS, breath: 1.2, pipeMm: 64, steep: 1.15, runner: 0.24 },
  lexus_lfa_v10: { ...ROAD, banks: EVEN_BANKS, breath: 1.2, pipeMm: 66, steep: 1.1, runner: 0.24 },
  f1_v12_1995: { ...F1, banks: EVEN_BANKS, steep: 1.35 },
  f1_v10_2004: { ...F1, banks: EVEN_BANKS, steep: 1.4 },
  f1_v8_2012: { ...F1, banks: EVEN_BANKS, steep: 1.4 },
  f1_v6_hybrid: { ...F1, banks: [0], breath: 1.2, evo: 118, evc: 388, ivo: 334, ivc: 600, steep: 1.1 },
};

// Relative header lengths, in firing order.
const HEADER_SPREAD = {
  equal: [1.0, 1.008, 1.014, 0.996, 1.011, 1.003, 0.998, 1.016, 1.006, 1.001, 1.012, 0.994],
  unequal: [0.86, 1.1, 0.97, 1.2, 1.12, 0.9, 1.24, 0.94, 0.84, 1.14, 1.04, 0.92],
  cast: [0.92, 1.06, 1.0, 1.1, 0.96, 1.04, 0.9, 1.08, 0.98, 1.02, 0.94, 1.0],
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
  const spread = HEADER_SPREAD[headersId] || HEADER_SPREAD.equal;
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

export function buildGasSimSpec(physics) {
  const eng = physics.engine;
  const { intake, headers, midpipe, muffler, transmission, config } = physics;
  const tune = TUNING[eng.id] || { ...ROAD, banks: [0], pipeMm: 60, steep: 1, runner: 0.3 };
  const litres = parseFloat(eng.displacement);
  const turbo = intake.forcedInduction === 'turbo';
  const cast = headers.id === 'cast';

  const headerLen =
    (tune.headerLen || eng.sound.runnerLenM[0]) * config.runnerLenScale * (cast ? 0.5 : 1);
  const headerDia = ((tune.headerMm || eng.sound.primaryDiaMm || 45) / 1000) * config.pipeDiaScale * (cast ? 0.92 : 1);
  const { pipes, crossAfter } = buildExhaust(physics, tune, turbo);
  const itb = intake.id === 'itb';
  const block = tune.block || [850, 1900, 3600];

  const scalars = {
    rotary: tune.rotary ? 1 : 0,
    litres,
    boreStroke: tune.boreStroke || eng.boreMm / eng.strokeMm,
    compression: eng.compressionRatio,
    rodRatio: tune.rodRatio || (eng.rodLenMm ? eng.rodLenMm / eng.strokeMm : 1.7),
    idle: eng.idleRpm,
    redline: eng.redlineRpm,
    // Everything that turns with the crank. Lighter flywheels let the idle hunt a little more.
    inertia: (tune.race ? 0.012 : 0.05) * litres * (0.55 + 0.45 * physics.flywheel.inertiaMult) * (tune.rotary ? 1.6 : 1),
    breath: tune.breath,
    evo: tune.evo,
    evc: tune.evc,
    ivo: tune.ivo,
    ivc: tune.ivc,
    friction: tune.friction,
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
    boostBar: intake.maxBoostPsi * PSI_TO_BAR,
    spool: tune.race ? 0.8 : 1.25,
    whistle: 0.45,
    crackle: midpipe.popChance * 0.75,
    exLevel: midpipe.volumeMult * muffler.volumeMult,
    inLevel: 0.12 + 0.5 * intake.intakeGain,
    mechLevel: 0.12 + 0.4 * eng.sound.mechanicalWhine,
    gearWhine: transmission.gearWhine * 1.6,
    block0: block[0],
    block1: block[1],
    block2: block[2],
  };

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

// The part of the drive buffer that changes every frame. Same order as readDrive() and update() in gas_sim.cpp.
export function buildGasSimDrive(physics, volume) {
  const ratio = Math.abs(physics.getGearRatio()) * physics.config.finalDrive;
  const wheelHz = Math.abs(physics.speedMps) / (2 * Math.PI * WHEEL_RADIUS_M);
  const maxBoost = Math.max(1, physics.intake.maxBoostPsi);
  return [
    physics.rpm,
    physics.pedalThrottle,
    physics.intake.forcedInduction === 'none' ? 0 : Math.min(maxBoost, physics.boostPsi) * PSI_TO_BAR * 1e5,
    physics.intake.forcedInduction === 'turbo' ? Math.max(0, Math.min(1.1, (physics.turboRpm - 14000) / 116000)) : 0,
    Math.abs(physics.speedMps),
    wheelHz * ratio * 23, // 23 teeth on the driven side of the input shaft
    physics.running ? 1 : 0,
    physics.limiterActive || physics.ignitionCutTimer > 0 ? 1 : 0,
    volume,
    MIC[physics.config.listenerId] ?? 0,
  ];
}

export function toGasSimEvent(ev) {
  switch (ev.type) {
    case 'overrunPop':
    case 'upshiftPop':
      return [EVENT.pop, ev.intensity];
    case 'bovFlutter':
      return [EVENT.flutter, ev.intensity];
    case 'bovCancel':
      return [EVENT.cancelFlutter, 0];
    case 'shiftClunk':
      return [EVENT.clunk, ev.intensity];
    case 'gearGrind':
      return [EVENT.grind, ev.intensity];
    default:
      return null;
  }
}
