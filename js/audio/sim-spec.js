// Turns the car on the workbench (js/presets.js and the chosen parts) into the numbers that the simulation
// in wasm-engine/gas-sim needs.
import { AERO_SETUPS } from '../presets.js';

// Scalar layout of the spec buffer. Same order as readSpec() in wasm-engine/gas-sim/gas_sim.cpp.
export const SPEC_FIELDS = [
  'rotary', 'litres', 'boreStroke', 'compression', 'rodRatio', 'idle', 'redline', 'inertia',
  'breath', 'evo', 'evc', 'ivo', 'ivc', 'camPhase', 'friction', 'heat', 'fuelCooling', 'burnVar', 'burnDur', 'headerDia',
  'crossAfter', 'valveRpm', 'crossMix', 'steep', 'exNoise', 'rumble', 'popRich', 'airHz', 'runnerLen', 'plenum', 'ductLen', 'itb', 'boxLeak',
  'blown', 'electric', 'turbos', 'switchRpm', 'shaftHz', 'vented', 'direct', 'timingTeeth', 'boostBar', 'spool', 'whistle', 'motorW', 'crackle',
  'exLevel', 'inLevel', 'mechLevel', 'bustle', 'gearWhine', 'block0', 'block1', 'block2',
  'mass', 'grip', 'driven', 'cdA', 'clA', 'efficiency', 'shiftTime', 'wheelR', 'manual', 'gears',
  'ratioR', 'ratio1', 'ratio2', 'ratio3', 'ratio4', 'ratio5', 'ratio6', 'ratio7', 'ratio8',
  'dogs', 'dogGap', 'inputInertia', 'gearCentre', 'gearFace',
  'inputA', 'inputB', 'inputOverlap', 'finalA', 'finalB', 'finalOverlap',
  'teethRA', 'teethRB', 'teeth1A', 'teeth1B', 'teeth2A', 'teeth2B', 'teeth3A', 'teeth3B', 'teeth4A', 'teeth4B',
  'teeth5A', 'teeth5B', 'teeth6A', 'teeth6B', 'teeth7A', 'teeth7B', 'teeth8A', 'teeth8B',
];

const MAX_CYL = 16;
const MAX_PIPES = 12;
const PIPE_FIELDS = 8;
const PSI_TO_BAR = 0.0689476;
export const WHEEL_RADIUS_M = 0.325; // for cars that do not give their own

const BLOWN = { none: 0, turbo: 1, supercharger: 2 };

// What presets.js does not hold: which side each cylinder exhales into (in firing order), cam timing in
// degrees after firing TDC, and exhaust sizes. Cam timing and sizes are estimates for the engine type.
const ROAD = { evo: 122, evc: 380, ivo: 341, ivc: 598, breath: 1.15, burnVar: 0.035, burnDur: 52, friction: 1, heat: 1, driven: 0.72 };
const F1 = {
  evo: 112, evc: 396, ivo: 324, ivc: 612, breath: 1.35, burnVar: 0.05, burnDur: 60, friction: 1.7, heat: 1, driven: 0.52, inertia: 0.045,
  boreStroke: 2.3, rodRatio: 2.6, runner: 0.13, plenum: 9, duct: 0.25, pipeMm: 74, race: true, itb: true, block: [1400, 2900, 5200],
};
const DRIVER_KG = 80;
const EVEN_BANKS = [0, 1];
// 1-5-4-8-6-3-7-2 on a cross-plane crank: each bank fires unevenly, and that is the V8 burble.
// The LS3 fires 1-8-7-2-6-5-4-3, which comes to the same pattern of sides.
const CROSS_PLANE = [0, 1, 0, 1, 1, 0, 1, 0];

// friction is what makes the revs fall when you lift off. Below about 1.2, a high-revving road engine takes too long.
const TUNING = {
  s54: { ...ROAD, itb: true, inertia: 0.21, banks: EVEN_BANKS, pipeMm: 60, steep: 1.46, exNoise: 0.3, rumble: 0, popRich: 1.14, bustle: 0.09,
    breath: 1.19, runner: 0.38, ivo: 328, evc: 389, ivc: 618, heat: 1.135, friction: 1.28, camPhase: 20 },
  s65_v8: { ...ROAD, itb: true, inertia: 0.2, banks: CROSS_PLANE, pipeMm: 63, steep: 1.1,
    breath: 1.19, runner: 0.24, ivo: 334, evc: 385, ivc: 582, heat: 1.066, friction: 1.28, camPhase: 50 },
  gt3_flat6: { ...ROAD, direct: true, itb: true, fuelCooling: 0.09, driven: 0.82, inertia: 0.19, banks: EVEN_BANKS, pipeMm: 63, steep: 1.15, block: [1100, 2400, 4300],
    breath: 1.23, runner: 0.5, ivo: 325, evc: 390, ivc: 618, heat: 1.095, friction: 1.28, camPhase: 17 },
  // Unlike the road car it has a single throttle, in front of a shared plenum.
  gt3_cup: { ...ROAD, direct: true, fuelCooling: 0.09, driven: 0.82, inertia: 0.19, banks: EVEN_BANKS, pipeMm: 66, steep: 1.2, block: [1100, 2400, 4300],
    breath: 1.23, runner: 0.32, plenum: 7, ivo: 325, evc: 390, ivc: 606, heat: 1.095, friction: 1.28, camPhase: 17 },
  jz2_gte: { ...ROAD, switchRpm: 4000, shaftHz: 2500, inertia: 0.21, banks: [0], evo: 128, pipeMm: 89, steep: 1.0,
    breath: 0.86, runner: 0.37, ivo: 360, evc: 364, ivc: 600, heat: 0.93, friction: 1.17 },
  coyote_v8: { ...ROAD, direct: true, fuelCooling: 0.07, inertia: 0.24, banks: CROSS_PLANE, evo: 118, burnVar: 0.05, pipeMm: 68, steep: 0.9,
    breath: 1.08, runner: 0.42, ivo: 329, evc: 390, ivc: 595, heat: 0.99, camPhase: 34 },
  // The cam timing starts from the factory cam: 204/211 degrees at 0.050 in lift, lobes about 117 apart, no phaser.
  // How much a flat-plane crank saves is an estimate: it needs no heavy counterweights.
  ls3_v8: { ...ROAD, inertia: 0.25, evo: 114, burnVar: 0.05, pipeMm: 60, steep: 0.9, block: [800, 1750, 3300],
    breath: 0.94, runner: 0.36, ivo: 348, evc: 379, ivc: 599, heat: 0.97, friction: 0.84, plenum: 8.2,
    cranks: { cross_plane: { banks: CROSS_PLANE }, flat_plane: { banks: EVEN_BANKS, inertia: 0.22 } } },
  rotary_13b: {
    ...ROAD, switchRpm: 4500, shaftHz: 2600, inertia: 0.13, rotary: true, banks: [0], evo: 112, burnVar: 0.08, burnDur: 66,
    pipeMm: 76, steep: 1.4, boreStroke: 1, headerMm: 50, headerLen: 0.58,
    breath: 0.82, runner: 0.21, ivo: 342, evc: 377, ivc: 608, heat: 0.9, friction: 1.13 },
  ferrari_f136: { ...ROAD, direct: true, fuelCooling: 0.08, driven: 0.82, inertia: 0.24, banks: EVEN_BANKS, pipeMm: 64, steep: 1.15,
    breath: 1.22, runner: 0.32, ivo: 342, evc: 379, ivc: 602, heat: 1.063, friction: 1.28, camPhase: 26 },
  lexus_lfa_v10: { ...ROAD, itb: true, inertia: 0.25, banks: EVEN_BANKS, pipeMm: 66, steep: 1.1,
    breath: 1.37, runner: 0.33, ivo: 312, evc: 401, ivc: 601, heat: 1.055, friction: 1.28, camPhase: 50 },
  nascar_cup: { ...ROAD, inertia: 0.2, banks: CROSS_PLANE, evo: 109, burnVar: 0.05, pipeMm: 82, steep: 1.2, plenum: 6.7,
    breath: 1.28, runner: 0.278, ivo: 325, evc: 390, ivc: 594, heat: 1.08, friction: 0.77 },
  f1_v12_1995: { ...F1, banks: EVEN_BANKS, steep: 1.35,
    breath: 1.72, runner: 0.22, ivo: 331, evc: 391, ivc: 617, heat: 1.02, friction: 1.31 },
  f1_v10_2004: { ...F1, banks: EVEN_BANKS, steep: 1.4,
    breath: 1.71, runner: 0.14, ivo: 328, evc: 394, ivc: 613, heat: 1.08, friction: 0.93 },
  f1_v8_2012: { ...F1, banks: EVEN_BANKS, steep: 1.4,
    breath: 2.0, runner: 0.15, ivo: 316, evc: 401, ivc: 602, heat: 1.12, friction: 1.1 },
  f1_v6_hybrid: { direct: true, ...F1, fuelCooling: 0.15, banks: [0], evo: 118, steep: 1.1, motorW: 120000,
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
// A real S54 has more than those: orders 3.5, 4, 5 and 5.5 are only 10 to 15 dB below its main note. These lengths,
// the steepness and the muffler below were fitted to the sound of a real E46 M3 at 4200 to 7700 rpm. They are not
// measured lengths, and that car's exhaust may not have been stock. Their mean stays close to the
// length from the 3D scan.
const S54_SPREAD = [1.008, 1.212, 1.325, 1.141, 0.907, 0.76];

// ---- exhaust sections, from the collector to the tip ----
// Fields as in PipeSpec in wasm-engine/gas-sim/gas_sim.hpp: length m, diameter m, loss Hz, gain, kind (0 open,
// 1 catalyst, 2 packed, 3 chamber), how far the pipes reach into a chamber on each side (m), drag.
const open = (len, dia, drag = 0) => [len, dia, 12000, 0.985, 0, 0, 0, drag];
const catalyst = (len, dia) => [len, dia, 9000, 0.95, 1, 0, 0, 0.3];
const packed = (len, dia, hz, drag = 0.25) => [len, dia, hz, 0.98, 2, 0, 0, drag];
const chamber = (len, dia, pocketIn, pocketOut, drag, hz = 5000) => [len, dia, hz, 0.96, 3, pocketIn, pocketOut, drag];

// The header pipes of the S54: US ones are 246 mm long and 37 mm inside, plus about 70 mm of port, from an owner's
// 3D scan (nam3forum.com, "S54 Header Design talk"). The European ones are an estimate, set equal to these.
const S54_PRIMARY = { lengthM: 0.316, diameterM: 0.037 };

// How each car carries its exhaust to the tail. m: collector to tip. The lengths are estimates from where the
// engine sits, and so are the mufflers, except:
//   S54: one 40 litre case for two channels (BMW's training module). The gas turns around inside it and loses
//        1.1 psi at full power (Dinan's white paper D660-4604), which the drag here adds up to. m counts the way
//        back and forth inside the case.
//   S65: 35 litres in total, filled with absorbing material (BMW's training module).
//   LFA: a flap opens the direct way out above 3000 rpm (mag.lexus.co.uk).
// litres: per channel. turns: the gas goes back and forth through two chambers; otherwise a packed straight tube.
const LAYOUT = {
  s54: { m: 4.53, turns: true, tail: 0.46, resonatorHz: 14000, crossMix: 0.38 },
  s65_v8: { m: 3.6, litres: 12 },
  gt3_flat6: { m: 1.2, litres: 10, valveRpm: 4000 },
  gt3_cup: { m: 1.2, litres: 10 },
  jz2_gte: { m: 3.5, litres: 22, turns: true },
  coyote_v8: { m: 3.8, litres: 12, turns: true },
  ls3_v8: { m: 3.5, litres: 14, turns: true },
  rotary_13b: { m: 3.3, litres: 24, turns: true },
  ferrari_f136: { m: 1.3, litres: 10, valveRpm: 4000 },
  lexus_lfa_v10: { m: 3.3, litres: 12, valveRpm: 3000 },
  nascar_cup: { m: 1.7, litres: 12 }, // one short pipe to each side of the car
};

function mufflerSections(id, pipe, { litres, turns }, engineId) {
  if (id === 'straight') return [];
  if (id === 'titanium') return [packed(0.32, pipe * 1.15, 1500, 0.15)];
  if (id === 'sport') return [packed(0.45, pipe * 1.25, 800)];
  if (!turns) return [packed(0.5, pipe * 1.35, 550, 0.4)];
  // Fitted together with S54_SPREAD.
  if (engineId === 's54') {
    return [chamber(0.32, 0.1115, 0.028, 0, 1.3, 3000), open(0.365, pipe * 0.95), chamber(0.29, 0.083, 0.074, 0.035, 1.55, 3000)];
  }
  const total = 0.45;
  // The walls and tubes inside are full of holes, so the waves do not see the whole volume. This share was
  // chosen to make a muffler take away 5 dB(A) at low revs and 18 at the redline.
  const wide = Math.sqrt((4 * 0.13 * litres) / 1000 / Math.PI / total);
  return [
    chamber(total * 0.42, wide, 0.09, 0.05, 1.35),
    open(0.2, pipe * 0.95),
    chamber(total * 0.58, wide, 0.06, 0.12, 1.35),
  ];
}

function buildCylinders(eng, tune, headersId, baseLen) {
  const six = eng.cylinders === 6 && !tune.rotary && headersId !== 'equal' && headersId !== 'cast';
  const fitted = headersId.startsWith('s54_') ? S54_SPREAD : SIX_UNEQUAL;
  const spread = six ? fitted : HEADER_SPREAD[headersId] || HEADER_SPREAD.equal;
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

// Returns the sections, and after which of them the two sides are joined.
function buildExhaust(physics, tune, turbo) {
  const { engine, config } = physics;
  const pipe = tune.pipeMm / 1000;
  const sections = [];
  // A turbine wheel smears the pulses before they reach the pipe.
  if (turbo) sections.push(tune.race ? [0.1, 0.05, 6000, 0.9, 0, 0, 0, 0] : [0.17, 0.055, 3800, 0.84, 0, 0, 0, 0]);
  if (tune.race) {
    const total = engine.sound.pipeLenM;
    sections.push([total * 0.2, pipe, 18000, 0.99, 0, 0, 0, 0]);
    const crossAfter = sections.length - 1;
    if (config.mufflerId !== 'straight') sections.push(packed(0.12, pipe * 1.1, 3000));
    sections.push([total * 0.16, pipe * 1.05, 18000, 0.99, 0, 0, 0, 0]);
    return { sections, crossAfter };
  }

  const layout = LAYOUT[engine.id];
  const muffler = mufflerSections(config.mufflerId, pipe, layout, engine.id);
  const tail = open(layout.tail || 0.3, pipe * 1.1, 0.2);
  const cat = { stock_cat: catalyst(0.13, pipe * 1.65), sport_cat: catalyst(0.05, pipe * 1.65) }[config.midpipeId];
  const resonator = config.midpipeId === 'stock_cat' && layout.m > 2 ? packed(0.35, pipe * 1.2, layout.resonatorHz || 3500, 0.2) : null;
  const length = (list) => list.reduce((sum, s) => sum + (s ? s[0] : 0), 0);

  sections.push(open(0.08, pipe));
  // European S54 headers have no converters; those sit about 85 cm further back, under the front seats.
  if (config.headersId === 's54_euro') sections.push(open(0.85, pipe));
  if (cat) sections.push(cat);
  const left = Math.max(0.3, layout.m - length([...sections, resonator, ...muffler, tail]));
  if (resonator) sections.push(open(left * 0.6, pipe), resonator, open(left * 0.4, pipe));
  else sections.push(open(left, pipe));
  const crossAfter = sections.length - (resonator ? 3 : 1);
  return { sections: [...sections, ...muffler, tail], crossAfter };
}

// Length and inside diameter of one header pipe in metres, before the sliders.
export function headerSize({ engine, headers }) {
  if (headers.id === 's54_us' || headers.id === 's54_euro') {
    return S54_PRIMARY;
  }
  const tune = TUNING[engine.id];
  const cast = headers.id === 'cast';
  return {
    lengthM: (tune.headerLen || engine.sound.runnerLenM[0]) * (cast ? 0.5 : 1),
    diameterM: ((tune.headerMm || engine.sound.primaryDiaMm || 45) / 1000) * (cast ? 0.92 : 1),
  };
}

// The teeth of a straight-cut gearbox, or zeros for a road gearbox. Apart from the tooth counts in presets.js,
// these are estimates: sizes that suit the torque, and dog rings with six dogs.
function buildTeeth({ transmission, config }) {
  const { teeth } = transmission;
  const out = Object.fromEntries(SPEC_FIELDS.slice(SPEC_FIELDS.indexOf('dogs')).map((name) => [name, 0]));
  if (!teeth) return out;
  const split = (sum, ratio) => {
    const driving = Math.round(sum / (1 + ratio));
    return [driving, sum - driving];
  };
  // Both gears of the next pair are already engaged when a seamless gearbox shifts, so there is hardly a gap.
  Object.assign(out, {
    dogs: 6,
    dogGap: ((teeth.seamless ? 1.5 : 14) * Math.PI) / 180,
    inputInertia: teeth.seamless ? 0.0015 : 0.003,
    gearCentre: 0.09,
    gearFace: 0.018,
  });
  const [inputA, inputB, inputOverlap = 0] = teeth.input === 'swapped' ? split(64, (config.finalDrive * teeth.final[0]) / teeth.final[1]) : teeth.input || [0, 0];
  Object.assign(out, { inputA, inputB, inputOverlap });
  if (teeth.final) {
    const [a, b, overlap = 0] = teeth.final;
    // Another final drive changes the driven gear, unless the gears in front are the ones that change
    const share = teeth.input === 'swapped' ? 1 : config.finalDrive / transmission.finalDrive;
    Object.assign(out, { finalA: a, finalB: Math.round(b * share), finalOverlap: overlap });
  }
  const before = teeth.input && teeth.input !== 'swapped' && !teeth.pairs ? inputB / inputA : 1; // counted in the gear's ratio
  const set = (name, gear, ratio) => {
    if (gear === teeth.direct) return; // stays 0: straight through
    [out[`teeth${name}A`], out[`teeth${name}B`]] = teeth.pairs?.[gear] || split(teeth.sum || 54, ratio / before);
  };
  set('R', 0, transmission.reverseRatio);
  for (let g = 1; g < transmission.gears.length; g++) set(g, g, transmission.gears[g]);
  return out;
}

export function buildSimSpec(physics) {
  const eng = physics.engine;
  const { intake, headers, midpipe, muffler, transmission, config } = physics;
  const tune = { ...TUNING[eng.id], ...TUNING[eng.id].cranks?.[config.crankId] };
  const litres = parseFloat(eng.displacement);
  const turbo = intake.forcedInduction === 'turbo';
  const cast = headers.id === 'cast';

  const size = headerSize(physics);
  const headerLen = size.lengthM * config.runnerLenScale;
  const headerDia = size.diameterM * config.pipeDiaScale;
  const { sections, crossAfter } = buildExhaust(physics, tune, turbo);
  // The part puts a throttle on each cylinder of any engine. Some engines left the factory with them.
  const itb = intake.forcedInduction === 'none' && (tune.itb || intake.id === 'itb');
  const airbox = { stock: 3.5, open_cone: 2.2, itb: 4.5 }[intake.id] * litres; // litres, in front of the throttles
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
    valveRpm: (muffler.id === 'stock' && LAYOUT[eng.id]?.valveRpm) || 0,
    crossMix: midpipe.id === 'stock_cat' ? LAYOUT[eng.id]?.crossMix || 0.15 : 0.35,
    steep: tune.steep * (cast ? 0.8 : 1),
    exNoise: tune.exNoise || 1,
    rumble: tune.rumble ?? 0.04, // a real E46 M3 has none of this at high revs; the other cars were not compared
    popRich: tune.popRich ?? 1.05, // the stock 13.2:1 mix is 1.11, so the S54 only pops when set richer or tuned for it
    airHz: 11000,
    runnerLen: tune.runner,
    plenum: itb ? airbox : tune.plenum || litres * 1.2,
    ductLen: tune.duct || { stock: 0.5, itb: 0.18 }[intake.id] || 0.35,
    itb: itb ? 1 : 0,
    boxLeak: { stock: 0.03, itb: 0.3 }[intake.id] || 0.1,
    blown: BLOWN[intake.forcedInduction] || 0,
    electric: intake.id === 'f1_turbo' ? 1 : 0,
    turbos: turbo && tune.switchRpm ? 2 : 1,
    switchRpm: tune.switchRpm || 0,
    shaftHz: intake.id === 'f1_turbo' ? 2080 : tune.shaftHz || 2000,
    vented: turbo && !eng.factoryBoostPsi ? 1 : 0,
    direct: tune.direct ? 1 : 0,
    timingTeeth: tune.race ? 37 : 21,
    boostBar: physics.maxBoostPsi * PSI_TO_BAR,
    spool: tune.race ? 0.8 : 1.25,
    whistle: 0.45,
    motorW: tune.motorW || 0,
    crackle: midpipe.popChance * 0.75,
    exLevel: 1,
    inLevel: itb ? 1 : intake.intakeGain / 0.52,
    mechLevel: 0.06 + 0.2 * eng.sound.mechanicalWhine,
    bustle: tune.bustle || 0,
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
    wheelR: eng.wheelRadiusM || WHEEL_RADIUS_M,
    manual: transmission.type === 'manual' ? 1 : 0,
    gears: transmission.gears.length - 1,
    ratioR: transmission.reverseRatio * config.finalDrive,
    ...buildTeeth(physics),
  };
  for (let g = 1; g <= 8; g++) scalars[`ratio${g}`] = (transmission.gears[g] || 0) * config.finalDrive;

  const cylinders = buildCylinders(eng, tune, headers.id, headerLen);
  const out = new Float64Array(SPEC_FIELDS.length + 1 + MAX_CYL * 4 + 1 + MAX_PIPES * PIPE_FIELDS);
  SPEC_FIELDS.forEach((name, i) => {
    out[i] = scalars[name];
  });
  let at = SPEC_FIELDS.length;
  out[at++] = cylinders.length;
  cylinders.forEach((c, i) => out.set(c, at + i * 4));
  at += MAX_CYL * 4;
  out[at++] = sections.length;
  sections.forEach((p, i) => out.set(p, at + i * PIPE_FIELDS));
  return out;
}
