// Modular Engine, Intake, Exhaust, and Transmission Presets

export const ENGINES = {
  s54: {
    id: 's54',
    carName: 'BMW E46 M3',
    name: 'BMW S54B32',
    layout: 'Inline-6',
    displacement: '3.2L',
    cylinders: 6,
    boreMm: 87.0,
    strokeMm: 91.0,
    rodLenMm: 139.0,
    compressionRatio: 11.5,
    curbWeightKg: 1560,
    tireGrip: 0.96, // E46 M3 street RWD tires -> authentic ~4.8s 0-60 MPH
    strokeCycle: 720, // 4-stroke
    // Firing angles in degrees (0-720) for 1-5-3-6-2-4, slight real-world pulse grouping
    firingAngles: [0, 120, 240, 360, 480, 600],
    idleRpm: 850,
    redlineRpm: 8000,
    tachMax: 9000,
    // The real engine's peak power and torque. tests/physics.test.js holds the simulation to them.
    published: { hp: 333, hpRpm: 7900, nm: 355, nmRpm: 4900 }, // US version
    sound: {
      mechanicalWhine: 0.16,      // solid lifters / VANOS / timing chain
      runnerLenM: [0.54, 0.63],   // 21-25 in stepped primaries into 6-into-2
      primaryDiaMm: 44.5,
      pipeLenM: 1.65,
      defaultIntake: 'stock',
      defaultHeaders: 's54_us',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'getrag_420g',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'street',
    },
    description:
      'High-revving 3.2L inline-six with individual throttle bodies, VANOS variable valve timing, and an unmistakable metallic rasp above 4,500 RPM.',
  },

  s65_v8: {
    id: 's65_v8',
    carName: 'BMW E92 M3',
    name: 'BMW S65B40 4.0L V8',
    layout: '90° Cross-Plane V8',
    displacement: '4.0L',
    cylinders: 8,
    boreMm: 92.0,
    strokeMm: 75.2,
    rodLenMm: 140.7,
    compressionRatio: 12.0,
    curbWeightKg: 1655,
    tireGrip: 1.04, // E92 M3 Michelin PS2/PSS -> authentic ~4.1-4.3s 0-60 MPH
    strokeCycle: 720,
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    idleRpm: 780,
    redlineRpm: 8400,
    tachMax: 9000,
    published: { hp: 414, hpRpm: 8300, nm: 400, nmRpm: 3900 },
    sound: {
      mechanicalWhine: 0.18,
      runnerLenM: [0.52, 0.56],
      primaryDiaMm: 45.0,
      pipeLenM: 1.62,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'bmw_mdct7',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'street',
    },
    description:
      'Legendary 8,400 RPM E90/E92 M3 4.0L V8 with 8 individual throttle bodies — deep V8 bark down low and a ferocious motorsport wail at redline.',
  },

  gt3_flat6: {
    id: 'gt3_flat6',
    carName: 'Porsche 911 GT3',
    name: 'Porsche 4.0L Flat-6',
    layout: 'Flat-6',
    displacement: '4.0L',
    cylinders: 6,
    boreMm: 102.0,
    strokeMm: 81.5,
    rodLenMm: 138.0,
    compressionRatio: 13.3,
    curbWeightKg: 1435,
    tireGrip: 1.32, // 992 GT3 rear-engine Cup 2 traction -> authentic ~3.2s 0-60 MPH
    wheelRadiusM: 0.35, // 315/30 ZR 21 is 0.361 m; a little less under load
    strokeCycle: 720,
    firingAngles: [0, 120, 240, 360, 480, 600],
    idleRpm: 900,
    redlineRpm: 9000,
    tachMax: 10000,
    published: { hp: 502, hpRpm: 8400, nm: 470, nmRpm: 6100 },
    sound: {
      mechanicalWhine: 0.24,
      runnerLenM: [0.46, 0.46],
      primaryDiaMm: 48.0,
      pipeLenM: 1.25,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'porsche_pdk7',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'porsche_gt3',
    },
    description:
      'Motorsport-derived 9,000 RPM naturally aspirated flat-six with razor-sharp throttle response and a howling titanium shriek.',
  },

  gt3_cup: {
    id: 'gt3_cup',
    carName: 'Porsche 911 GT3 Cup',
    name: 'Porsche 4.0L Flat-6 (992 Cup)',
    layout: 'Flat-6',
    displacement: '4.0L',
    cylinders: 6,
    boreMm: 102.0,
    strokeMm: 81.5,
    rodLenMm: 138.0,
    compressionRatio: 13.3, // as in the road car: Porsche does not give the Cup's
    curbWeightKg: 1260,
    tireGrip: 1.5, // slicks
    wheelRadiusM: 0.345, // 31/71-18 is 0.355 m; a little less under load
    strokeCycle: 720,
    firingAngles: [0, 120, 240, 360, 480, 600],
    idleRpm: 1100, // estimated
    redlineRpm: 8750,
    tachMax: 10000,
    published: { hp: 503, hpRpm: 8400, nm: 470, nmRpm: 6150 }, // 375 kW
    sound: {
      mechanicalWhine: 0.26,
      runnerLenM: [0.46, 0.46],
      primaryDiaMm: 48.0,
      pipeLenM: 1.25,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'sport_cat', // the rules ask for a racing converter
      defaultMuffler: 'straight', // the exhaust without a silencer, as in the Supercup
      defaultTransmission: 'porsche_cup6',
      defaultFlywheel: 'carbon',
      defaultAero: 'porsche_cup',
    },
    description:
      'The one-make race car built from the 992 GT3 (2021 to 2025): 1,260 kg on slicks, a 6-speed dog-box with straight-cut gears, and a racing converter with no muffler behind it.',
  },

  jz2_gte: {
    id: 'jz2_gte',
    carName: 'Toyota Supra',
    name: 'Toyota 2JZ-GTE',
    layout: 'Inline-6 Turbo',
    displacement: '3.0L',
    cylinders: 6,
    boreMm: 86.0,
    strokeMm: 86.0,
    rodLenMm: 142.0,
    compressionRatio: 8.5,
    curbWeightKg: 1555,
    tireGrip: 0.96,
    factoryBoostPsi: 11.5,
    strokeCycle: 720,
    firingAngles: [0, 120, 240, 360, 480, 600],
    idleRpm: 750,
    redlineRpm: 7200,
    tachMax: 8000,
    published: { hp: 320, hpRpm: 5600, nm: 427, nmRpm: 4000 },
    sound: {
      mechanicalWhine: 0.1,
      runnerLenM: [0.48, 0.50],
      primaryDiaMm: 45.0,
      pipeLenM: 1.85,
      defaultIntake: 'turbo',
      defaultHeaders: 'cast',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'getrag_v160',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'low_drag',
    },
    description:
      'Legendary iron-block 3.0L inline-six with silky-smooth harmonics, and two turbos that work one after the other.',
  },

  coyote_v8: {
    id: 'coyote_v8',
    carName: 'Ford Mustang GT',
    name: 'Ford 5.0L Coyote V8',
    layout: 'Cross-Plane V8',
    displacement: '5.0L',
    cylinders: 8,
    boreMm: 93.0,
    strokeMm: 92.7,
    rodLenMm: 150.7,
    compressionRatio: 12.0,
    curbWeightKg: 1685,
    tireGrip: 1.02,
    strokeCycle: 720,
    // Cross-plane V8 uneven bank-to-bank pulse spacing creates the iconic burble
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    idleRpm: 680,
    redlineRpm: 7500,
    tachMax: 8000,
    published: { hp: 460, hpRpm: 7000, nm: 569, nmRpm: 4600 },
    sound: {
      mechanicalWhine: 0.08,
      runnerLenM: [0.64, 0.72],
      primaryDiaMm: 47.6,
      pipeLenM: 1.95,
      defaultIntake: 'stock',
      defaultHeaders: 'cast',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'ford_mt82',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'street',
    },
    description:
      'High-revving 5.0L DOHC cross-plane V8 with throaty low-end burble, deep chesty midrange, and a ferocious top-end roar.',
  },

  ls3_v8: {
    id: 'ls3_v8',
    carName: 'Corvette C6',
    name: 'Chevrolet LS3 6.2L V8',
    layout: '90° Pushrod V8',
    displacement: '6.2L',
    cylinders: 8,
    boreMm: 103.25,
    strokeMm: 92.0,
    rodLenMm: 154.9,
    compressionRatio: 10.7,
    curbWeightKg: 1455,
    tireGrip: 1.02,
    strokeCycle: 720,
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    // Which sides fire when depends on the crank. js/audio/sim-spec.js holds the numbers.
    cranks: ['cross_plane', 'flat_plane'], // the factory's first
    idleRpm: 650,
    redlineRpm: 6600,
    tachMax: 8000,
    published: { hp: 430, hpRpm: 5900, nm: 575, nmRpm: 4600 }, // without the optional two-mode exhaust
    sound: {
      mechanicalWhine: 0.09,
      runnerLenM: [0.70, 0.76],
      primaryDiaMm: 47.6,
      pipeLenM: 1.9,
      defaultIntake: 'stock',
      defaultHeaders: 'cast',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'tremec_tr6060',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'corvette_c6',
    },
    description:
      'Big 6.2L pushrod V8 with one cam in the block. The factory cross-plane crank gives the American rumble. Swap in a flat-plane crank below to hear the same engine fire evenly from side to side.',
  },

  rotary_13b: {
    id: 'rotary_13b',
    carName: 'Mazda RX-7',
    name: 'Mazda 13B-REW',
    layout: 'Twin-Rotor',
    displacement: '1.3L',
    cylinders: 6, // 2 rotors x 3 faces per eccentric shaft cycle (2 combustion events per shaft rev -> 180° spacing)
    compressionRatio: 9.0,
    curbWeightKg: 1275,
    tireGrip: 0.96,
    factoryBoostPsi: 10,
    strokeCycle: 1080, // three shaft turns for all six faces, so two firings per turn
    firingAngles: [0, 180, 360, 540, 720, 900],
    idleRpm: 1100,
    redlineRpm: 8500,
    tachMax: 10000,
    published: { hp: 255, hpRpm: 6500, nm: 294, nmRpm: 5000 },
    sound: {
      mechanicalWhine: 0.18,
      defaultIntake: 'turbo',
      defaultHeaders: 'cast',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'mazda_5mt',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'sport_aero',
    },
    description:
      'Lightweight 1.3L twin-rotor Wankel with unmistakable bridgeport idle brap, instant rev response, and a high-frequency beehive scream.',
  },

  ferrari_f136: {
    id: 'ferrari_f136',
    carName: 'Ferrari 458',
    name: 'Ferrari F136 4.5L V8',
    layout: 'Flat-Plane V8',
    displacement: '4.5L',
    cylinders: 8,
    boreMm: 94.0,
    strokeMm: 81.0,
    rodLenMm: 138.0,
    compressionRatio: 12.5,
    curbWeightKg: 1485,
    tireGrip: 1.30, // 458 mid-engine traction -> authentic ~3.0-3.2s 0-60 MPH
    strokeCycle: 720,
    // Even 90° flat-plane firing intervals -> pure exotic high-pitched wail (no cross-plane burble)
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    idleRpm: 950,
    redlineRpm: 9000,
    tachMax: 10000,
    published: { hp: 562, hpRpm: 9000, nm: 540, nmRpm: 6000 },
    sound: {
      mechanicalWhine: 0.2,
      runnerLenM: [0.52, 0.52],
      primaryDiaMm: 46.0,
      pipeLenM: 1.18,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'ferrari_dct7',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'sport_aero',
    },
    description:
      'Flat-plane crank 4.5L V8 spinning to 9,000 RPM with razor-sharp throttle response and an iconic Italian F1-inspired wail.',
  },

  lexus_lfa_v10: {
    id: 'lexus_lfa_v10',
    carName: 'Lexus LFA',
    name: 'Lexus 1LR-GUE 4.8L V10',
    layout: '72° V10',
    displacement: '4.8L',
    cylinders: 10,
    boreMm: 88.0,
    strokeMm: 79.0,
    rodLenMm: 136.0,
    compressionRatio: 12.0,
    curbWeightKg: 1480,
    tireGrip: 1.24, // LFA traction -> authentic ~3.6s 0-60 MPH
    strokeCycle: 720,
    // 10 cylinders evenly spaced every 72° across 720° -> iconic 5th-order F1 V10 scream!
    firingAngles: [0, 72, 144, 216, 288, 360, 432, 504, 576, 648],
    idleRpm: 950,
    redlineRpm: 9000,
    tachMax: 10000,
    published: { hp: 552, hpRpm: 8700, nm: 480, nmRpm: 6800 },
    sound: {
      mechanicalWhine: 0.25,
      runnerLenM: [0.50, 0.50],
      primaryDiaMm: 48.0,
      pipeLenM: 1.48,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'stock_cat',
      defaultMuffler: 'stock',
      defaultTransmission: 'lexus_asg6',
      defaultFlywheel: 'dual_mass',
      defaultAero: 'sport_aero',
    },
    description:
      'Yamaha-tuned 4.8L V10 with 10 individual throttle bodies and featherweight internals — revs from idle to 9,000 RPM in ~0.6 seconds.',
  },

  nascar_cup: {
    id: 'nascar_cup',
    carName: 'NASCAR Cup car',
    name: 'NASCAR Cup 358 V8 (Next Gen)',
    layout: '90° Cross-Plane V8',
    displacement: '5.86L',
    cylinders: 8,
    boreMm: 106.3, // the 4.185 in limit
    strokeMm: 82.6,
    rodLenMm: 157.5,
    compressionRatio: 12.0,
    curbWeightKg: 1462, // with the driver this makes NASCAR's minimum of 3,400 lb, fuel included
    tireGrip: 1.5, // slicks
    wheelRadiusM: 0.35, // Goodyear quotes 2.25 to 2.28 m around; a little less under load
    strokeCycle: 720,
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    idleRpm: 1300,
    redlineRpm: 9100,
    tachMax: 10000,
    // The 750 hp package. The speeds at which the peaks fall are estimates.
    published: { hp: 750, hpRpm: 8600, nm: 705, nmRpm: 7000 },
    sound: {
      mechanicalWhine: 0.2,
      runnerLenM: [1.0, 1.0], // to the final collector: these headers join in two steps
      primaryDiaMm: 47.0,
      pipeLenM: 1.7,
      defaultIntake: 'stock',
      defaultHeaders: 'equal',
      defaultMidpipe: 'catless',
      defaultMuffler: 'straight',
      defaultTransmission: 'nascar_seq5',
      defaultFlywheel: 'carbon',
      defaultAero: 'stock_car',
    },
    description:
      'The current Cup Series car on the 750 HP package: a 358 cu in pushrod V8 that turns 9,100 RPM, a 5-speed sequential transaxle, and short open pipes out of both sides.',
  },

  f1_v12_1995: {
    id: 'f1_v12_1995',
    carName: '1995 F1 V12',
    name: 'Ferrari 044/1 3.0L V12 (1995 F1)',
    layout: '65° F1 V12',
    displacement: '3.0L',
    cylinders: 12,
    compressionRatio: 13.0,
    curbWeightKg: 660,
    tireGrip: 2.15, // F1 racing slicks
    strokeCycle: 720,
    // 12 evenly spaced firing events every 60° -> 6th-order operatic F1 V12 shriek!
    firingAngles: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
    idleRpm: 3600,
    redlineRpm: 17000,
    tachMax: 18000,
    published: { hp: 690, hpRpm: 17000 },
    sound: {
      mechanicalWhine: 0.32,
      runnerLenM: [0.36, 0.36, 0.37, 0.36, 0.37, 0.36],
      pipeLenM: 1.15,
      defaultIntake: 'itb',
      defaultHeaders: 'equal',
      defaultMidpipe: 'catless',
      defaultMuffler: 'straight',
      defaultTransmission: 'f1_seq7',
      defaultFlywheel: 'carbon',
      defaultAero: 'f1_aero',
    },
    description:
      'The last great Formula 1 V12 — 660 kg chassis, 17,000 RPM redline, short Inconel headers, and an unforgettable operatic scream.',
  },

  f1_v10_2004: {
    id: 'f1_v10_2004',
    carName: '2004 F1 V10',
    name: 'F1 3.0L V10 (2004 Era)',
    layout: '90° F1 V10',
    displacement: '3.0L',
    cylinders: 10,
    compressionRatio: 13.5,
    curbWeightKg: 605,
    tireGrip: 2.25, // 2004 F1 grooved/slick race grip
    strokeCycle: 720,
    firingAngles: [0, 72, 144, 216, 288, 360, 432, 504, 576, 648],
    idleRpm: 4200,
    redlineRpm: 19000,
    tachMax: 20000,
    published: { hp: 880, hpRpm: 18300 },
    sound: {
      mechanicalWhine: 0.36,
      runnerLenM: [0.33, 0.33, 0.34, 0.33, 0.34, 0.33],
      primaryDiaMm: 50.0,
      pipeLenM: 1.05,
      defaultIntake: 'itb',
      defaultHeaders: 'equal',
      defaultMidpipe: 'catless',
      defaultMuffler: 'straight',
      defaultTransmission: 'f1_seq7',
      defaultFlywheel: 'carbon',
      defaultAero: 'f1_aero',
    },
    description:
      'Golden-era 19,000 RPM Formula 1 V10 with pneumatic valves, 605 kg weight, and the most piercing motorsport shriek ever built.',
  },

  f1_v8_2012: {
    id: 'f1_v8_2012',
    carName: '2012 F1 V8',
    name: 'F1 2.4L V8 (2006–2013 Era)',
    layout: '90° F1 V8',
    displacement: '2.4L',
    cylinders: 8,
    compressionRatio: 13.2,
    curbWeightKg: 640,
    tireGrip: 2.2,
    strokeCycle: 720,
    firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
    idleRpm: 4000,
    redlineRpm: 18000,
    tachMax: 20000,
    published: { hp: 750, hpRpm: 18000 },
    sound: {
      mechanicalWhine: 0.34,
      runnerLenM: [0.42, 0.42],
      pipeLenM: 1.1,
      defaultIntake: 'itb',
      defaultHeaders: 'equal',
      defaultMidpipe: 'catless',
      defaultMuffler: 'straight',
      defaultTransmission: 'f1_seq7',
      defaultFlywheel: 'carbon',
      defaultAero: 'f1_aero',
    },
    description:
      'Ferocious 18,000 RPM 2.4L flat-plane F1 V8 with raw buzzsaw harmonics and aggressive blown-diffuser overrun crackles.',
  },

  f1_v6_hybrid: {
    id: 'f1_v6_hybrid',
    carName: 'Modern F1 V6',
    name: 'F1 1.6L V6 Turbo-Hybrid (Modern)',
    layout: '90° F1 V6 Turbo',
    displacement: '1.6L',
    cylinders: 6,
    compressionRatio: 11.5,
    curbWeightKg: 798,
    tireGrip: 2.25,
    strokeCycle: 720,
    firingAngles: [0, 120, 240, 360, 480, 600],
    idleRpm: 3400,
    redlineRpm: 15000,
    tachMax: 16000,
    published: { hp: 1000, hpRpm: 12000 },
    sound: {
      mechanicalWhine: 0.45, // MGU-K / MGU-H electric hybrid whine
      runnerLenM: [0.38, 0.39, 0.38, 0.39, 0.38, 0.39],
      pipeLenM: 0.95,
      defaultIntake: 'f1_turbo',
      defaultHeaders: 'equal',
      defaultMidpipe: 'catless',
      defaultMuffler: 'straight',
      defaultTransmission: 'f1_seq8',
      defaultFlywheel: 'carbon',
      defaultAero: 'f1_aero',
    },
    description:
      'Modern 1,000 HP 1.6L V6 Turbo-Hybrid with 125,000 RPM MGU-H turbo spool, turbine-damped exhaust tone, and 8-speed seamless shifts.',
  },
};

// Only for engines that list them under `cranks`.
export const CRANKS = {
  cross_plane: {
    id: 'cross_plane',
    name: 'Cross-Plane (Factory)',
    description: 'Crank pins 90° apart. Each side of the engine fires at uneven intervals, and that is the V8 rumble.',
  },
  flat_plane: {
    id: 'flat_plane',
    name: 'Flat-Plane (Custom)',
    description: 'Crank pins 180° apart. The two sides fire in turn, evenly, so the rumble goes. The lighter crank also revs up a little faster. Never sold by the factory in this engine.',
  },
};

export const INTAKES = {
  stock: {
    id: 'stock',
    name: 'Stock Airbox',
    description: 'Resonated OEM intake with muted induction noise.',
    intakeGain: 0.22,
    forcedInduction: 'none',
    maxBoostPsi: 0,
  },
  open_cone: {
    id: 'open_cone',
    name: 'Open Cone CAI',
    description: 'Crisp throttle suction hiss and fuller midrange growl.',
    intakeGain: 0.52,
    forcedInduction: 'none',
    maxBoostPsi: 0,
  },
  itb: {
    id: 'itb',
    name: 'Carbon Plenum + ITBs',
    description: 'Individual Throttle Bodies — explosive induction bark on throttle snap (CSL style).',
    intakeGain: 0.88,
    forcedInduction: 'none',
    maxBoostPsi: 0,
  },
  turbo: {
    id: 'turbo',
    name: 'Twin-Scroll Turbo + BOV',
    description: 'Audible compressor spool whine (125k RPM shaft), wastegate control, turbine exhaust damping, and a blow-off valve.',
    intakeGain: 0.42,
    forcedInduction: 'turbo',
    maxBoostPsi: 8, // for engines that left the factory without a turbo
  },
  f1_turbo: {
    id: 'f1_turbo',
    name: 'F1 MGU-H Single Turbo (36 PSI)',
    description: 'Electrically assisted 125,000 RPM F1 turbocharger with zero lag, 36 PSI boost, and high-pitched MGU-H whine.',
    intakeGain: 0.48,
    forcedInduction: 'turbo',
    maxBoostPsi: 36,
  },
  supercharger: {
    id: 'supercharger',
    name: 'Roots Supercharger',
    description: 'Instant low-end torque with signature RPM-linked supercharger whine under load.',
    intakeGain: 0.48,
    forcedInduction: 'supercharger',
    maxBoostPsi: 7,
  },
};

export const EXHAUST_HEADERS = {
  cast: {
    id: 'cast',
    name: 'Cast Iron Manifold',
    description: 'Heavy, damped exhaust pulses with smooth low-end tone.',
  },
  equal: {
    id: 'equal',
    name: 'Equal-Length Tubular',
    description: 'Synchronized pulses for a clean, exotic high-RPM scream and reduced rasp.',
  },
  unequal: {
    id: 'unequal',
    name: 'Unequal-Length / Stepped',
    description: 'Adds aggressive pulse interference, deeper burble, and raw metallic rasp.',
  },
  s54_us: {
    id: 's54_us',
    name: 'BMW S54 factory, US (cats in headers)',
    description: 'Short primaries straight into a catalytic converter on each header. Best with the OEM midpipe and muffler on the S54.',
  },
  s54_euro: {
    id: 's54_euro',
    name: 'BMW S54 factory, Europe (cats under floor)',
    description: 'Free-breathing headers, with the converters about a metre further back under the front seats. Best with the OEM midpipe and muffler on the S54.',
  },
};

export const EXHAUST_MIDPIPES = {
  stock_cat: {
    id: 'stock_cat',
    name: 'OEM Catted + Resonator',
    description: 'Refined street tone, suppresses harsh frequencies and decel pops.',
    popChance: 0.08,
  },
  sport_cat: {
    id: 'sport_cat',
    name: 'High-Flow Sport Cat + X-Pipe',
    description: 'Crisper harmonic blending, stronger bite, and subtle overrun burbles.',
    popChance: 0.42,
  },
  catless: {
    id: 'catless',
    name: 'Catless Non-Resonated X-Pipe',
    description: 'Maximum flow, unmuffled upper harmonics, and aggressive overrun crackles.',
    popChance: 0.85,
  },
};

export const EXHAUST_MUFFLERS = {
  stock: {
    id: 'stock',
    name: 'Stock OEM Muffler',
    description: 'Quiet, deep, civilized exhaust note.',
  },
  sport: {
    id: 'sport',
    name: 'Sport Valved Axle-Back',
    description: 'Rich resonant tone with crisp bark under full throttle.',
  },
  titanium: {
    id: 'titanium',
    name: 'Titanium Race Exhaust',
    description: 'Thin-wall titanium resonance: hollow metallic scream at high RPM.',
  },
  straight: {
    id: 'straight',
    name: 'Straight Pipe (Muffler Delete)',
    description: 'Raw, unfiltered motorsport thunder with explosive decel bangs.',
  },
};

// cars: the only cars that a race gearbox is offered for. Road gearboxes fit every car.
// teeth: only for straight-cut gearboxes, whose gears are simulated tooth by tooth (wasm-engine/gas-sim/gearbox.hpp).
//   pairs: [driving, driven] teeth of each gear, or sum: the teeth of a pair together, from which they are worked out.
//   input, final: gears before and after those, always turning. A third number is how far slanted teeth overlap.
export const TRANSMISSIONS = {
  getrag_420g: {
    id: 'getrag_420g',
    name: 'BMW Getrag 420G (6-Speed Manual)',
    type: 'manual',
    description: 'Authentic E46 M3 6-speed close-ratio manual (4.23 / 2.53 / 1.67 / 1.23 / 1.00 / 0.83).',
    gears: [0, 4.227, 2.528, 1.669, 1.226, 1.0, 0.828],
    reverseRatio: 3.746,
    finalDrive: 3.62,
    shiftTimeMs: 250,
    gearWhine: 0.06,
    autoBlipDefault: true,
  },
  bmw_mdct7: {
    id: 'bmw_mdct7',
    name: 'BMW 7-Speed M-DCT (E92 M3)',
    type: 'dct',
    description: 'E92 M3 7-speed dual-clutch (4.78 / 3.06 / 2.15 / 1.68 / 1.39 / 1.20 / 1.00) with ferocious downshift blips.',
    gears: [0, 4.78, 3.056, 2.153, 1.678, 1.39, 1.203, 1.0], // BMW's technical data
    reverseRatio: 4.454,
    finalDrive: 3.15,
    shiftTimeMs: 65,
    gearWhine: 0.09,
    autoBlipDefault: true,
  },
  porsche_pdk7: {
    id: 'porsche_pdk7',
    name: 'Porsche 7-Speed PDK (992 GT3)',
    type: 'dct',
    description: '992 GT3 7-speed dual-clutch (3.75 / 2.38 / 1.72 / 1.34 / 1.11 / 0.96 / 0.84) with 55ms shifts.',
    gears: [0, 3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84],
    reverseRatio: 3.42,
    finalDrive: 4.19,
    shiftTimeMs: 55,
    gearWhine: 0.11,
    autoBlipDefault: true,
  },
  getrag_v160: {
    id: 'getrag_v160',
    name: 'Toyota Getrag V160 (6-Speed Manual)',
    type: 'manual',
    description: 'Supra MK4 Twin-Turbo 6-speed manual (3.83 / 2.36 / 1.69 / 1.31 / 1.00 / 0.79) with tall 3.13 diff.',
    gears: [0, 3.827, 2.36, 1.685, 1.312, 1.0, 0.793],
    reverseRatio: 3.28,
    finalDrive: 3.13,
    shiftTimeMs: 265,
    gearWhine: 0.05,
    autoBlipDefault: false,
  },
  ford_mt82: {
    id: 'ford_mt82',
    name: 'Ford MT-82-D4 (6-Speed Manual)',
    type: 'manual',
    description: 'Gen 3 Mustang GT 6-speed manual (3.24 / 2.10 / 1.42 / 1.00 / 0.81 / 0.65) with 3.73 Performance Pack diff.',
    gears: [0, 3.24, 2.1, 1.42, 1.0, 0.81, 0.65],
    reverseRatio: 3.0,
    finalDrive: 3.73,
    shiftTimeMs: 270,
    gearWhine: 0.05,
    autoBlipDefault: true,
  },
  tremec_tr6060: {
    id: 'tremec_tr6060',
    name: 'Tremec TR6060 (6-Speed Manual)',
    type: 'manual',
    description: 'Corvette C6 6-speed manual (2.66 / 1.78 / 1.30 / 1.00 / 0.74 / 0.50) with 3.42 final drive and a very tall 6th.',
    gears: [0, 2.66, 1.78, 1.3, 1.0, 0.74, 0.5],
    reverseRatio: 2.9,
    finalDrive: 3.42,
    shiftTimeMs: 260,
    gearWhine: 0.05,
    autoBlipDefault: false,
  },
  mazda_5mt: {
    id: 'mazda_5mt',
    name: 'Mazda FD3S (5-Speed Manual)',
    type: 'manual',
    description: 'Authentic RX-7 FD 5-speed manual (3.48 / 2.02 / 1.39 / 1.00 / 0.72) with 4.10 final drive.',
    gears: [0, 3.483, 2.015, 1.391, 1.0, 0.719],
    reverseRatio: 3.288,
    finalDrive: 4.1,
    shiftTimeMs: 245,
    gearWhine: 0.07,
    autoBlipDefault: false,
  },
  ferrari_dct7: {
    id: 'ferrari_dct7',
    name: 'Ferrari 7-Speed Getrag DCT (458)',
    type: 'dct',
    description: '458 Italia 7-speed DCT (3.08 / 2.19 / 1.63 / 1.29 / 1.03 / 0.84 / 0.69) with 5.14 final drive.',
    gears: [0, 3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69],
    reverseRatio: 3.42,
    finalDrive: 5.14,
    shiftTimeMs: 50,
    gearWhine: 0.12,
    autoBlipDefault: true,
  },
  lexus_asg6: {
    id: 'lexus_asg6',
    name: 'Lexus Aisin 6-Speed ASG (LFA)',
    type: 'sequential',
    description: 'LFA single-clutch automated sequential (effective 4.07 / 2.76 / 2.03 / 1.55 / 1.22 / 1.00) with crisp upshift cut.',
    gears: [0, 4.068, 2.755, 2.026, 1.552, 1.221, 1.001],
    reverseRatio: 3.85,
    finalDrive: 3.42,
    shiftTimeMs: 145,
    gearWhine: 0.14,
    autoBlipDefault: true,
  },
  quaife_69g: {
    id: 'quaife_69g',
    name: 'Quaife 69G Dog-Box (6-Speed Sequential, Straight-Cut)',
    type: 'sequential',
    cars: ['s54', 's65_v8', 'jz2_gte', 'coyote_v8', 'ls3_v8', 'rotary_13b'],
    description: 'A racing gearbox sold for this kind of car (2.76 / 2.05 / 1.57 / 1.22 / 1.00 / 0.87). Straight-cut gears whine, and dog rings bang into gear. 5th is direct, so it whines less. Keeps the car\'s own final drive.',
    gears: [0, 2.759, 2.05, 1.565, 1.217, 1.0, 0.87], // Quaife's list of spur ratios
    reverseRatio: 2.8,
    finalDrive: null, // the axle stays
    shiftTimeMs: 90,
    gearWhine: 0,
    autoBlipDefault: true,
    // Quaife does not publish the teeth. These fit the ratios. 5th locks the input to the output.
    teeth: { input: [21, 27], sum: 48, direct: 5 },
  },
  porsche_cup6: {
    id: 'porsche_cup6',
    name: 'Porsche GT3 Cup Dog-Box (6-Speed Sequential, Straight-Cut)',
    type: 'sequential',
    cars: ['gt3_cup', 'gt3_flat6'],
    description: 'The gearbox of the 992 GT3 Cup race car, with its real tooth counts (3.15 / 2.35 / 1.85 / 1.50 / 1.25 / 1.07). Straight-cut gears whine, and dog rings bang into gear.',
    gears: [0, 41 / 13, 40 / 17, 37 / 20, 36 / 24, 30 / 24, 30 / 28],
    reverseRatio: 3.0,
    finalDrive: 3.74,
    shiftTimeMs: 80,
    gearWhine: 0,
    autoBlipDefault: true,
    // From Porsche's technical data: bevel gears 15/23, final drive 16/39. The bevel gears are taken to come first.
    teeth: { input: [15, 23, 1.3], final: [16, 39], pairs: [null, [13, 41], [17, 40], [20, 37], [24, 36], [24, 30], [28, 30]] },
  },
  nascar_seq5: {
    id: 'nascar_seq5',
    name: 'NASCAR Next Gen 5-Speed Sequential Transaxle',
    type: 'sequential',
    description: 'Rear-mounted 5-speed sequential with straight-cut gears and dog rings. The final drive is changed for each track: 3.45 at Daytona, 6.20 at Martinsville.',
    gears: [0, 2.25, 1.72, 1.38, 1.16, 1.0], // 1st to 4th are estimates: the real ones are not published
    reverseRatio: 2.4,
    finalDrive: 4.5,
    shiftTimeMs: 90,
    gearWhine: 0,
    autoBlipDefault: true,
    // Estimated. The gears in front are what the teams swap for another final drive; the bevel gears stay.
    teeth: { input: 'swapped', sum: 54, final: [10, 35, 1.3] },
  },
  f1_seq7: {
    id: 'f1_seq7',
    name: 'F1 7-Speed Seamless Sequential',
    type: 'dct',
    description: '15ms seamless-shift Formula 1 carbon gearbox with straight-cut whine and instant downshift blips.',
    gears: [0, 3.45, 2.58, 2.02, 1.62, 1.34, 1.13, 0.96],
    reverseRatio: 3.1,
    finalDrive: 4.65,
    shiftTimeMs: 18,
    gearWhine: 0,
    autoBlipDefault: true,
    teeth: { sum: 60, final: [11, 51], seamless: true }, // estimated, without the bevel gears
  },
  f1_seq8: {
    id: 'f1_seq8',
    name: 'F1 8-Speed Hybrid Seamless',
    type: 'dct',
    description: 'Modern 8-speed Formula 1 seamless gearbox calibrated for 15,000 RPM V6 Turbo-Hybrid torque.',
    gears: [0, 3.20, 2.52, 2.04, 1.68, 1.42, 1.22, 1.06, 0.93],
    reverseRatio: 3.1,
    finalDrive: 4.35,
    shiftTimeMs: 20,
    gearWhine: 0,
    autoBlipDefault: true,
    teeth: { sum: 60, final: [12, 52], seamless: true }, // estimated, without the bevel gears
  },
};

// The gearboxes that a car can have.
export const gearboxesFor = (engineId) => Object.values(TRANSMISSIONS).filter((t) => !t.cars || t.cars.includes(engineId));

export const FINAL_DRIVES = [
  { value: 3.13, label: '3.13 (Supra MK4 Tall)' },
  { value: 3.15, label: '3.15 (BMW E92 M3 M-DCT)' },
  { value: 3.42, label: '3.42 (Lexus LFA / Corvette C6)' },
  { value: 3.45, label: '3.45 (NASCAR Daytona)' },
  { value: 3.62, label: '3.62 (BMW E46 M3)' },
  { value: 3.73, label: '3.73 (Mustang GT PP)' },
  { value: 3.74, label: '3.74 (Porsche GT3 Cup)' },
  { value: 4.1, label: '4.10 (RX-7 FD / Track)' },
  { value: 4.19, label: '4.19 (Porsche 992 GT3)' },
  { value: 4.35, label: '4.35 (F1 V6 Hybrid)' },
  { value: 4.5, label: '4.50 (NASCAR mid-size oval)' },
  { value: 4.65, label: '4.65 (F1 V8 / V10 / V12)' },
  { value: 5.14, label: '5.14 (Ferrari 458 Italia)' },
  { value: 6.2, label: '6.20 (NASCAR Martinsville)' },
];

export const FLYWHEELS = [
  { id: 'dual_mass', label: 'Dual-Mass OEM', inertiaMult: 1.15 },
  { id: 'lightweight', label: 'Lightweight Aluminum', inertiaMult: 0.95 },
  { id: 'carbon', label: 'Race Carbon Twin-Plate', inertiaMult: 0.8 },
];

export const AERO_SETUPS = {
  street: {
    id: 'street',
    name: 'Street Coupe (OEM)',
    description: 'Balanced road aerodynamics (Cd 0.32, minimal downforce).',
    cd: 0.32,
    cl: 0.08,
    frontalArea: 2.15,
  },
  corvette_c6: {
    id: 'corvette_c6',
    name: 'Corvette C6 (OEM)',
    description: 'Low, slippery factory body (Cd 0.28).',
    cd: 0.28,
    cl: 0.08,
    frontalArea: 2.07,
  },
  low_drag: {
    id: 'low_drag',
    name: 'Low-Drag / Top Speed (Le Mans)',
    description: 'Slippery aero package (Cd 0.24) for higher top speed and faster upper-gear pulls.',
    cd: 0.24,
    cl: 0.12,
    frontalArea: 1.98,
  },
  sport_aero: {
    id: 'sport_aero',
    name: 'Clubsport Splitter & Ducktail',
    description: 'Moderate downforce (Cl 0.45) with slight drag penalty (Cd 0.36).',
    cd: 0.36,
    cl: 0.45,
    frontalArea: 2.2,
  },
  // Drag from Porsche's technical data. The lift is an estimate for the wing's road setting: about 230 kg at
  // 200 km/h, against 385 kg in its steepest.
  porsche_gt3: {
    id: 'porsche_gt3',
    name: 'Porsche 992 GT3 (OEM)',
    description: 'Swan-neck wing and diffuser in the road setting (Cd 0.35, Cl 0.58).',
    cd: 0.35,
    cl: 0.58,
    frontalArea: 2.06,
  },
  // Estimated: Porsche only says that it has more downforce than the car before it.
  porsche_cup: {
    id: 'porsche_cup',
    name: 'Porsche 992 GT3 Cup',
    description: 'Wider body and a large fixed wing (Cd 0.42, Cl 1.10).',
    cd: 0.42,
    cl: 1.1,
    frontalArea: 2.1,
  },
  stock_car: {
    id: 'stock_car',
    name: 'NASCAR Next Gen Body',
    description: 'Splitter, flat floor, diffuser and spoiler: about 2,000 lb of downforce at 200 mph (Cl 0.83, Cd 0.42).',
    cd: 0.42,
    cl: 0.83,
    frontalArea: 2.2,
  },
  f1_aero: {
    id: 'f1_aero',
    name: 'Formula 1 Ground-Effect Aero',
    description: 'Extreme F1 downforce (Cl 3.55, >1,500 kg at speed!) with open-wheel drag (Cd 0.86).',
    cd: 0.86,
    cl: 3.55,
    frontalArea: 1.52,
  },
};

export const LISTENER_POSITIONS = {
  engine_bay: {
    id: 'engine_bay',
    name: 'Engine Bay',
    shortName: '1. Engine Bay',
    description: 'Under the hood: raw ITB/intake roar, valvetrain mechanicals, and loud turbo/supercharger whine.',
  },
  driver_seat: {
    id: 'driver_seat',
    name: "Driver's Seat",
    shortName: "2. Driver's Seat",
    description: 'Inside the cabin: warm firewall bass & ITB induction roar, -7 dB muted exterior rasp, and clear transmission whine.',
  },
  behind_car: {
    id: 'behind_car',
    name: 'Right Behind Exhaust',
    shortName: '3. Behind Car',
    description: 'Tailpipe microphone: maximum exhaust thunder, sharp S54 rasp/titanium scream, and explosive decel pops.',
  },
  far_behind: {
    id: 'far_behind',
    name: 'Far Behind (Trackside)',
    shortName: '4. Far Behind',
    description: '15–20 ft behind the car: air-absorbed highs, blended exhaust howl, and open-air trackside reflection.',
  },
  standing_behind: {
    id: 'standing_behind',
    name: 'Standing 3 m Behind',
    shortName: '5. Behind, 3 m',
    description: 'Straight behind the tailpipes, where the exhaust is brightest and the body hides the engine.',
  },
  beside: {
    id: 'beside',
    name: 'Standing Beside the Car',
    shortName: '6. Beside',
    description: 'Two metres from the rear wheel: the exhaust loses its highs from this angle, and the engine is heard directly.',
  },
  in_front: {
    id: 'in_front',
    name: 'Standing in Front',
    shortName: '7. In Front',
    description: 'Two metres from the nose: mostly intake and engine, with the exhaust as a dull note from the far end.',
  },
};
