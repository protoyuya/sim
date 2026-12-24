import {
  ENGINES,
  INTAKES,
  EXHAUST_HEADERS,
  EXHAUST_MIDPIPES,
  EXHAUST_MUFFLERS,
  TRANSMISSIONS,
  FLYWHEELS,
  AERO_SETUPS,
  LISTENER_POSITIONS,
} from './presets.js';
import { CombustionSim } from './combustion-sim.js';

const WHEEL_RADIUS_M = 0.325; // ~25.5" tire
const VEHICLE_MASS_KG = 1480;
const AIR_DENSITY = 1.225; // kg/m^3 at sea level
const GRAVITY = 9.81;
const SUBSTEPS = 8;
const TARGET_60_MPH_MPS = 60 / 2.236936; // 26.8224 m/s
const TARGET_100_KMH_MPS = 100 / 3.6; // 27.7778 m/s
const QUARTER_MILE_M = 402.336;

export class DrivetrainPhysics {
  constructor() {
    this.config = {
      engineId: 's54',
      intakeId: 'itb',
      headersId: 'unequal',
      midpipeId: 'sport_cat',
      mufflerId: 'titanium',
      runnerLenScale: 1.0, // 0.6x to 1.5x primary header runner length
      pipeDiaScale: 1.0,   // 0.8x to 1.3x primary diameter
      transmissionId: 'getrag_420g',
      finalDrive: 3.62,
      flywheelId: 'lightweight',
      aeroId: 'street',
      wingTrim: 1.0, // 0.5x to 1.5x aero trim
      listenerId: 'behind_car',
      autoMatchBuild: true,
      autoClutch: true,
      autoBlip: true,
    };

    // Pedals (0..1)
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0; // 0 = engaged, 1 = fully pressed/disengaged

    // Dynamic state
    this.running = true;
    this.rpm = 850;
    this.speedMps = 0;
    this.gear = 0; // 0 = N, -1 = R, 1..N = forward
    this.boostPsi = -8; // negative = vacuum, positive = boost
    this.turboRpm = 14000; // real turbocharger shaft speed (12k - 145k RPM)
    this.wastegateOpen = 0; // 0..1 wastegate valve bypass opening
    this.load = 0; // 0..1 acoustic load factor
    this.pedalThrottle = 0; // 0..1 throttle plate after shift lifts and blips, without idle air
    this.limiterActive = false;
    this.limiterPhase = 0;

    // Live Aerodynamics telemetry
    this.aeroDragN = 0;
    this.downforceN = 0;
    this.aeroPowerHp = 0;

    // 4-Stroke Combustion & Thermodynamic Simulator
    this.combustion = new CombustionSim();

    // Real-time Performance Timer (measured from simulated speed, never hardcoded)
    this.perf = {
      state: 'READY', // 'READY' | 'RUNNING' | 'DONE'
      elapsedSec: 0,
      distanceM: 0,
      time0to60: null,
      time0to100: null,
      quarterMileSec: null,
      quarterMileMph: null,
    };

    // Shifting state machine
    this.shifting = false;
    this.shiftTimer = 0;
    this.shiftDuration = 0.25;
    this.targetGear = 0;
    this.shiftBlipThrottle = 0;
    this.ignitionCutTimer = 0;

    // Overrun / BOV tracking
    this.prevThrottle = 0;
    this.recentLoad = 0;
    this.overrunCooldown = 0;
    this.peakBoostSinceThrottle = 0;
    this.bovCooldown = 0;

    // Automated demo pull state
    this.demoPullActive = false;
    this.demoPullPhase = 'idle';

    // One-shot events for the sound and the 3D view. The frame loop in main.js clears them once both have
    // seen them, because gear shifts are queued between steps.
    this.events = [];

    this.applyEngineDefaults('s54');
  }

  get engine() {
    return ENGINES[this.config.engineId];
  }
  get intake() {
    return INTAKES[this.config.intakeId];
  }
  get headers() {
    return EXHAUST_HEADERS[this.config.headersId];
  }
  get midpipe() {
    return EXHAUST_MIDPIPES[this.config.midpipeId];
  }
  get muffler() {
    return EXHAUST_MUFFLERS[this.config.mufflerId];
  }
  get transmission() {
    return TRANSMISSIONS[this.config.transmissionId];
  }
  get flywheel() {
    return FLYWHEELS.find((f) => f.id === this.config.flywheelId) || FLYWHEELS[1];
  }
  get aero() {
    return AERO_SETUPS[this.config.aeroId] || AERO_SETUPS.street;
  }
  get listener() {
    return LISTENER_POSITIONS[this.config.listenerId] || LISTENER_POSITIONS.behind_car;
  }

  reset() {
    this.stopDemoPull();
    this.shifting = false;
    this.shiftTimer = 0;
    this.shiftBlipThrottle = 0;
    this.ignitionCutTimer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0;
    this.speedMps = 0;
    this.gear = 0;
    this.rpm = this.running ? this.engine.idleRpm : 0;
    this.boostPsi = -9.5;
    this.turboRpm = 14000;
    this.wastegateOpen = 0;
    this.load = 0.05;
    this.limiterActive = false;
    this.limiterPhase = 0;
    this.aeroDragN = 0;
    this.downforceN = 0;
    this.aeroPowerHp = 0;
    this.recentLoad = 0;
    this.combustion.reset();
    this.resetPerfTimer();
  }

  resetPerfTimer() {
    this.perf.state = 'READY';
    this.perf.elapsedSec = 0;
    this.perf.distanceM = 0;
    this.perf.time0to60 = null;
    this.perf.time0to100 = null;
    this.perf.quarterMileSec = null;
    this.perf.quarterMileMph = null;
  }

  applyEngineDefaults(engineId, forceMatch = false) {
    const eng = ENGINES[engineId];
    if (!eng) return;
    this.config.engineId = engineId;

    if (this.config.autoMatchBuild || forceMatch) {
      this.config.intakeId = eng.sound.defaultIntake;
      this.config.headersId = eng.sound.defaultHeaders;
      this.config.midpipeId = eng.sound.defaultMidpipe;
      this.config.mufflerId = eng.sound.defaultMuffler;
      this.config.runnerLenScale = 1.0;
      this.config.pipeDiaScale = 1.0;
      this.config.transmissionId = eng.sound.defaultTransmission;
      this.config.flywheelId = eng.sound.defaultFlywheel || 'lightweight';
      this.config.aeroId = eng.sound.defaultAero || 'street';
      const trans = TRANSMISSIONS[this.config.transmissionId];
      this.config.finalDrive = trans.finalDrive;
      this.config.autoBlip = Boolean(trans.autoBlipDefault);
    }

    const trans = TRANSMISSIONS[this.config.transmissionId];
    // Clamp gear if new transmission has fewer gears
    const maxGear = trans.gears.length - 1;
    if (this.gear > maxGear) this.gear = maxGear;
    if (this.running) {
      this.rpm = Math.max(eng.idleRpm, Math.min(this.rpm, eng.redlineRpm));
    }
  }

  setTransmission(transId) {
    const trans = TRANSMISSIONS[transId];
    if (!trans) return;
    this.config.transmissionId = transId;
    this.config.finalDrive = trans.finalDrive;
    const maxGear = trans.gears.length - 1;
    if (this.gear > maxGear) this.gear = maxGear;
  }

  getMaxGear() {
    return this.transmission.gears.length - 1;
  }

  getGearRatio(gear = this.gear) {
    if (gear === 0) return 0;
    if (gear === -1) return -this.transmission.reverseRatio;
    return this.transmission.gears[gear] || 0;
  }

  getGearLabel() {
    if (this.gear === 0) return 'N';
    if (this.gear === -1) return 'R';
    return String(this.gear);
  }

  getGearMaxSpeed(gear, unit = 'mph') {
    const ratio = Math.abs(this.getGearRatio(gear));
    if (ratio <= 0) return 0;
    const wheelRpm = this.engine.redlineRpm / (ratio * this.config.finalDrive);
    const speedMps = (wheelRpm / 60) * (2 * Math.PI * WHEEL_RADIUS_M);
    return unit === 'kmh' ? speedMps * 3.6 : speedMps * 2.236936;
  }

  getSpeedKmh() {
    return Math.abs(this.speedMps) * 3.6;
  }

  getSpeedMph() {
    return Math.abs(this.speedMps) * 2.23694;
  }

  requestShift(newGear) {
    const maxGear = this.getMaxGear();
    const clamped = Math.max(-1, Math.min(maxGear, newGear));
    if (clamped === this.gear && !this.shifting) return;

    // Prevent shifting into reverse at forward speed
    if (clamped === -1 && this.speedMps > 2.5) return;

    const isUpshift = clamped > this.gear && this.gear > 0;
    const isDownshift = clamped < this.gear && clamped > 0;

    // Over-Rev Protection (prevents accidental money-shifts into redline from any gear OR Neutral while rolling!)
    if (clamped > 0 && Math.abs(this.speedMps) > 2.0 && (this.config.autoClutch || this.transmission.type !== 'manual')) {
      const targetRatio = Math.abs(this.getGearRatio(clamped));
      const wheelRpm = (Math.abs(this.speedMps) / (2 * Math.PI * WHEEL_RADIUS_M)) * 60;
      const projectedRpm = wheelRpm * targetRatio * this.config.finalDrive;
      if (projectedRpm > this.engine.redlineRpm * 0.96) {
        // Reject unsafe downshift / neutral-to-low-gear money shift!
        this.events.push({ type: 'shiftClunk', intensity: 0.22 });
        return;
      }
    }

    if (!this.config.autoClutch && this.clutch < 0.5 && this.transmission.type === 'manual') {
      // Allow shifting into neutral without clutch, otherwise grind/ignore
      if (clamped !== 0) {
        this.events.push({ type: 'gearGrind', intensity: 0.7 });
        return;
      }
    }

    this.shifting = true;
    this.shiftIsUpshift = isUpshift;
    this.shiftIsDownshift = isDownshift;
    this.targetGear = clamped;
    this.shiftDuration = this.transmission.shiftTimeMs / 1000;
    this.shiftTimer = this.shiftDuration;
    this.shiftBlipThrottle = 0;

    // Upshift ignition-cut pop (DCT/SMG/Dogbox or high-RPM WOT)
    if (isUpshift && this.rpm > this.engine.redlineRpm * 0.58 && this.throttle > 0.35) {
      if (this.transmission.ignitionCutPop || this.midpipe.popChance > 0.4) {
        this.ignitionCutTimer = Math.min(0.085, this.shiftDuration * 0.75);
        this.events.push({
          type: 'upshiftPop',
          intensity: 0.55 + this.throttle * 0.45,
        });
      }
    }

    // Downshift auto-blip calculation
    if (isDownshift && (this.config.autoBlip || this.transmission.type !== 'manual')) {
      const targetRatio = Math.abs(this.getGearRatio(clamped));
      const wheelRpm = (Math.abs(this.speedMps) / (2 * Math.PI * WHEEL_RADIUS_M)) * 60;
      const targetEngineRpm = wheelRpm * targetRatio * this.config.finalDrive;
      if (targetEngineRpm > this.rpm + 250 && targetEngineRpm < this.engine.redlineRpm * 1.04) {
        this.shiftBlipThrottle = Math.min(0.95, (targetEngineRpm - this.rpm) / 2800);
      }
    }

    // Mechanical shifter clunk
    this.events.push({ type: 'shiftClunk', intensity: 0.55 });
  }

  shiftUp() {
    if (this.gear === -1) this.requestShift(0);
    else this.requestShift(this.gear + 1);
  }

  shiftDown() {
    if (this.gear === 0) this.requestShift(-1);
    else this.requestShift(this.gear - 1);
  }

  startDemoPull() {
    this.resetPerfTimer();
    this.demoPullActive = true;
    this.demoPullPhase = 'launch';
    this.speedMps = 0;
    this.gear = 1;
    const launchFrac = this.engine.launchRpmFrac || 0.36;
    this.rpm = Math.max(this.engine.idleRpm + 1400, Math.round(this.engine.redlineRpm * launchFrac));
    this.brake = 0;
  }

  stopDemoPull() {
    this.demoPullActive = false;
    this.demoPullPhase = 'idle';
  }

  interpolateTorque(rpm) {
    const curve = this.engine.torqueCurve;
    if (rpm <= curve[0][0]) return curve[0][1];
    const last = curve[curve.length - 1];
    if (rpm >= last[0]) return last[1] * Math.max(0.1, 1 - (rpm - last[0]) / 1200);

    for (let i = 0; i < curve.length - 1; i++) {
      const [r0, t0] = curve[i];
      const [r1, t1] = curve[i + 1];
      if (rpm >= r0 && rpm <= r1) {
        const u = (rpm - r0) / (r1 - r0);
        return t0 + (t1 - t0) * u;
      }
    }
    return curve[0][1];
  }

  step(dt) {
    // The clutch is a stiff spring: at one step per 60 Hz frame the F1 cars swing by thousands of rpm
    // from frame to frame, which is seen on the gauges and heard as noise.
    const subDt = Math.min(dt, 0.05) / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) this._substep(subDt);
  }

  _substep(clampedDt) {
    // Optional hands-free demo pull (1st -> 4th -> decel coast)
    if (this.demoPullActive) {
      this._stepDemoPull(clampedDt);
    }

    const eng = this.engine;
    const intake = this.intake;
    const flywheel = this.flywheel;

    // Handle active gear shift transition
    let effectiveClutch = this.clutch;
    let effectiveThrottle = this.throttle;

    if (this.shifting) {
      this.shiftTimer -= clampedDt;
      const progress = 1 - Math.max(0, this.shiftTimer / this.shiftDuration);
      if (this.config.autoClutch || this.transmission.type !== 'manual') {
        // Bell-curve clutch disengagement during shift
        effectiveClutch = Math.max(effectiveClutch, Math.sin(progress * Math.PI));
      }
      if (progress >= 0.48 && this.gear !== this.targetGear) {
        this.gear = this.targetGear;
      }
      if (this.shiftIsDownshift && (this.config.autoBlip || this.transmission.type !== 'manual') && progress < 0.88) {
        // Closed-loop rev-match blip: actively raise RPM to match lower gear speed with zero dip!
        const targetRatio = Math.abs(this.getGearRatio(this.targetGear));
        const wheelRpm = (Math.abs(this.speedMps) / (2 * Math.PI * WHEEL_RADIUS_M)) * 60;
        const targetRpm = Math.min(eng.redlineRpm * 0.96, wheelRpm * targetRatio * this.config.finalDrive);
        const rpmNeed = targetRpm - this.rpm;
        if (rpmNeed > 80) {
          effectiveThrottle = Math.max(effectiveThrottle, Math.min(1.0, 0.35 + rpmNeed / 1600));
        } else if (rpmNeed > -120) {
          // Hold matched RPM gently until clutch locks up
          effectiveThrottle = Math.max(effectiveThrottle, 0.22);
        }
      } else if (this.shiftIsUpshift && this.transmission.type === 'manual') {
        // Real manual upshift: lift off throttle completely while clutch is in,
        // then roll back on smoothly as clutch re-engages (prevents mid-shift rev flare!)
        if (progress < 0.78) {
          effectiveThrottle *= 0.04;
        } else {
          const ramp = (progress - 0.78) / 0.22;
          effectiveThrottle *= 0.04 + 0.96 * ramp;
        }
      }
      if (this.shiftTimer <= 0) {
        this.shifting = false;
        this.shiftIsUpshift = false;
        this.shiftIsDownshift = false;
        this.gear = this.targetGear;
        this.shiftBlipThrottle = 0;
      }
    }

    // Ignition cut timer (upshift brap)
    let ignitionCut = false;
    if (this.ignitionCutTimer > 0) {
      this.ignitionCutTimer -= clampedDt;
      ignitionCut = true;
    }

    this.pedalThrottle = effectiveThrottle;

    // Idle air control valve (IACV) catches rapidly falling RPM right at idle
    const idleError = eng.idleRpm - this.rpm;
    const idleThrottle =
      this.running && idleError > -160 ? Math.max(0, Math.min(0.55, (idleError + 160) / 340)) : 0;
    const commandedThrottle = Math.max(effectiveThrottle, idleThrottle);

    // Rev limiter bounce
    if (this.rpm >= eng.redlineRpm) {
      this.limiterPhase += clampedDt * 18; // 18 Hz crisp limiter cut
      this.limiterActive = Math.sin(this.limiterPhase * Math.PI * 2) > -0.15;
    } else if (this.rpm < eng.redlineRpm - 180) {
      this.limiterActive = false;
      this.limiterPhase = 0;
    }

    // Turbo / Supercharger boost simulation (with real big-turbo lag on 2JZ/13B & 2JZ-only flutter!)
    if (intake.forcedInduction === 'turbo') {
      const threshRpm = eng.boostThresholdRpm || 2200;
      const rpmOverThresh = Math.max(0, (this.rpm - threshRpm * 0.55) / Math.max(1200, eng.redlineRpm - threshRpm * 0.55));
      const exhaustFlow = Math.pow(rpmOverThresh, 1.35) * (0.14 + 0.86 * commandedThrottle);
      const isF1Mguh = intake.id === 'f1_turbo';
      const wgTarget = intake.wastegatePsi || intake.maxBoostPsi;

      // Wastegate cracks open near target boost to bleed excess exhaust energy
      const wgErr = this.boostPsi - (wgTarget - 1.8);
      this.wastegateOpen = commandedThrottle > 0.25 ? Math.max(0, Math.min(1, wgErr / 2.2)) : 0;

      // Turbo shaft rotational dynamics (big-turbo lag on 2JZ & 13B: slow spool below threshold, hard hit above!)
      const effectiveExhaust = exhaustFlow * (1 - 0.58 * this.wastegateOpen);
      const targetShaftRpm = 14000 + effectiveExhaust * 126000;
      const customSpoolUp = eng.turboSpoolRate || 3.4;
      const spoolRate = isF1Mguh
        ? 10.5
        : targetShaftRpm > this.turboRpm
          ? customSpoolUp * (this.rpm < threshRpm ? 0.55 : 1.0)
          : 5.5;
      this.turboRpm += (targetShaftRpm - this.turboRpm) * Math.min(1, spoolRate * clampedDt);

      // Compressor pressure ratio grows steeply once turbo shaft crosses spool threshold
      const shaftNorm = Math.max(0, (this.turboRpm - 26000) / 110000);
      const compressorPsi = Math.pow(shaftNorm, 1.85) * (intake.maxBoostPsi + 3.0);
      const targetBoost =
        commandedThrottle > 0.14
          ? Math.min(intake.maxBoostPsi, -3.5 * (1 - commandedThrottle) + compressorPsi)
          : -10.0 + (this.rpm / eng.redlineRpm) * 1.8;
      this.boostPsi += (targetBoost - this.boostPsi) * Math.min(1, 12 * clampedDt);

      // Track peak boost built while on throttle
      if (commandedThrottle > 0.30) {
        this.peakBoostSinceThrottle = Math.max(this.peakBoostSinceThrottle, this.boostPsi);
        if (this.throttle > 0.25 && this.prevThrottle <= 0.25) {
          this.events.push({ type: 'bovCancel' });
        }
      }
      this.bovCooldown = Math.max(0, this.bovCooldown - clampedDt);

      // Iconic Compressor Surge Turbo Flutter ("stututu") ONLY on engines with turboFlutter: true (Supra 2JZ-GTE)!
      const liftedOff =
        this.throttle < 0.14 &&
        this.peakBoostSinceThrottle > 3.0 &&
        this.prevThrottle >= 0.10;
      if (eng.turboFlutter && liftedOff && this.bovCooldown <= 0) {
        const peakPsi = Math.max(this.boostPsi, this.peakBoostSinceThrottle);
        const boostNorm = Math.max(0, Math.min(1, (peakPsi - 2.5) / Math.max(8, intake.maxBoostPsi * 0.78)));
        this.events.push({
          type: 'bovFlutter',
          intensity: 0.12 + boostNorm * 0.88,
          duration: 0.22 + boostNorm * 0.52,
        });
        this.boostPsi *= 0.28;
        this.turboRpm *= 0.78;
        this.peakBoostSinceThrottle = 0;
        this.bovCooldown = 0.75;
      } else if (this.throttle < 0.14) {
        this.peakBoostSinceThrottle = Math.max(0, this.peakBoostSinceThrottle - clampedDt * 18);
      }
    } else if (intake.forcedInduction === 'supercharger') {
      this.turboRpm = 0;
      this.wastegateOpen = 0;
      const targetBoost =
        commandedThrottle > 0.12
          ? (this.rpm / eng.redlineRpm) * intake.maxBoostPsi * commandedThrottle
          : -8;
      this.boostPsi += (targetBoost - this.boostPsi) * Math.min(1, 14 * clampedDt);
    } else {
      this.turboRpm = 0;
      this.wastegateOpen = 0;
      // Naturally aspirated manifold vacuum (-11 PSI closed throttle to ~0 PSI WOT)
      const targetVac = -10.5 * (1 - commandedThrottle);
      this.boostPsi += (targetVac - this.boostPsi) * Math.min(1, 15 * clampedDt);
    }

    // Step 4-stroke thermodynamic combustion model (Air + Fuel + Spark -> Combustion Efficiency)
    const combResult = this.combustion.step(clampedDt, this);

    // Engine combustion torque calculation
    const baseTorque = this.interpolateTorque(this.rpm);
    const modMult =
      intake.torqueMult * this.headers.torqueMult * this.midpipe.torqueMult;
    // Stronger torque surge when turbo actually spools (makes big turbo lag feel authentic!)
    const boostFactor =
      intake.forcedInduction === 'turbo'
        ? 0.62 + 0.58 * Math.max(0, this.boostPsi / Math.max(1, intake.maxBoostPsi))
        : 1.0;

    let combustionTorque = 0;
    if (this.running && !this.limiterActive && !ignitionCut) {
      combustionTorque =
        baseTorque *
        modMult *
        boostFactor *
        combResult.torqueEfficiency *
        Math.pow(commandedThrottle, 0.85);
    }

    // Internal engine pumping/friction drag (Chen-Flynn friction + compression ratio closed-throttle vacuum braking)
    // Note: published dyno torqueCurve is already NET brake torque at WOT, so pumping & braking drag applies off-throttle!
    const rpmNorm = Math.max(0, this.rpm / eng.redlineRpm);
    const compScale = (eng.compressionRatio || 11.0) / 10.5;
    const closedThrottle = Math.max(0, 1 - commandedThrottle * 1.55);
    // Physically calibrated closed-throttle pumping drag (~0.65s 8k->1k fall on S54, no 4k RPM plummet during shifts!)
    const pumpingBrake = (22 + eng.engineBraking * (this.rpm / 100) * 1.55 + rpmNorm * rpmNorm * 48) * compScale * closedThrottle;
    const mechFriction = (14 + eng.engineBraking * (this.rpm / 100) * 0.65) * (1 - 0.90 * commandedThrottle);
    const engineDrag = mechFriction + pumpingBrake;

    // Drivetrain coupling & auto-clutch slip near idle in gear (using |speed| so Reverse works accurately too!)
    const gearRatio = this.getGearRatio(this.gear);
    const totalRatio = Math.abs(gearRatio) * this.config.finalDrive;
    const engineInertia = eng.inertia * flywheel.inertiaMult;

    let clutchEngagement = 1 - effectiveClutch;
    const isF1 = eng.id.startsWith('f1_');
    const absSpeedMps = Math.abs(this.speedMps);
    if (this.config.autoClutch && this.gear !== 0 && !this.shifting) {
      if (this.brake > 0.2 && absSpeedMps < 2.0) {
        clutchEngagement = 0;
      } else if (!isF1 && absSpeedMps < 4.5 && this.rpm < eng.idleRpm + 750) {
        const launchSlip = Math.max(0, Math.min(1, (this.rpm - eng.idleRpm) / 900));
        clutchEngagement = Math.min(clutchEngagement, Math.max(0.15, launchSlip * commandedThrottle * 1.4));
      } else if (isF1 && this.gear === 1 && absSpeedMps < 14.0 && commandedThrottle > 0.5) {
        // F1 launch control slips clutch cleanly at 11k+ RPM for blistering ~1.9s 0-60!
        clutchEngagement = Math.min(clutchEngagement, 0.72 + (absSpeedMps / 14.0) * 0.28);
      }
    }

    // Slight transient torque scaling during free-rev (Neutral OR clutch pressed in gear)
    const isFreeRev = this.gear === 0 || clutchEngagement <= 0.05;
    const freeRevFactor = isFreeRev ? 0.58 : 1.0;
    const netEngineTorque = combustionTorque * freeRevFactor - engineDrag;

    const prevSpeedMps = this.speedMps;

    if (this.gear === 0 || clutchEngagement <= 0.01) {
      // Free-revving engine
      const angularAccel = netEngineTorque / engineInertia; // rad/s^2
      this.rpm += (angularAccel * 60) / (2 * Math.PI) * clampedDt;

      // Vehicle coasts freely with drag + brakes
      this._stepVehicleCoast(clampedDt, 0);
    } else {
      // Coupled engine <-> wheels via clutch spring-damper
      const wheelOmega = Math.abs(this.speedMps) / WHEEL_RADIUS_M;
      const transInputRpm = (wheelOmega * totalRatio * 60) / (2 * Math.PI);
      const rpmDiff = this.rpm - transInputRpm;

      // Clutch torque transfer (proportional to slip + clamping force)
      // Stronger bite when wheels pull engine RPM UP on downshift so RPM never sags!
      const clutchGain = rpmDiff < 0 ? 1.15 : 0.42;
      const maxClutchTorque = 950 * clutchEngagement;
      let clutchTorque = Math.max(
        -maxClutchTorque,
        Math.min(maxClutchTorque, rpmDiff * clutchGain * clutchEngagement + netEngineTorque * clutchEngagement)
      );
      if (isF1 && this.gear === 1 && transInputRpm < eng.redlineRpm * 0.36 && commandedThrottle > 0.45) {
        // Brief ~0.8s F1 launch-control clutch slip near 11,500 RPM, then full lockup to 19,000 RPM!
        const holdTorque = Math.max(0, netEngineTorque * 0.94 + (this.rpm - eng.redlineRpm * 0.56) * 0.12);
        clutchTorque = Math.max(0, Math.min(maxClutchTorque, holdTorque));
      }

      // Update engine RPM
      const engineAngularAccel = (netEngineTorque - clutchTorque) / engineInertia;
      this.rpm += ((engineAngularAccel * 60) / (2 * Math.PI)) * clampedDt;

      // Wheel drive force (real RWD driveline + rotating tire/gear inertia ~14% loss)
      const wheelTorque = clutchTorque * totalRatio * 0.86;
      const driveForce = (wheelTorque / WHEEL_RADIUS_M) * (this.gear === -1 ? -1 : 1);

      this._stepVehicleCoast(clampedDt, driveForce);

      // Soft lock when fully engaged and close in RPM to avoid numerical oscillation
      if (clutchEngagement > 0.92 && Math.abs(this.rpm - transInputRpm) < 120) {
        const newWheelOmega = Math.abs(this.speedMps) / WHEEL_RADIUS_M;
        const lockedRpm = (newWheelOmega * totalRatio * 60) / (2 * Math.PI);
        this.rpm = this.rpm * 0.35 + lockedRpm * 0.65;
      }
    }

    // Update live 0-60 MPH / 0-100 KM/H / 1/4-Mile Performance Timer
    this._stepPerfTimer(clampedDt, prevSpeedMps, this.speedMps);

    // Clamp RPM bounds
    const minRpm = this.running ? Math.max(380, eng.idleRpm * 0.55) : 0;
    this.rpm = Math.max(minRpm, Math.min(eng.maxRpm, this.rpm));

    // Acoustic load factor (used by synthesizer to brighten & thicken sound under load)
    const targetLoad =
      this.limiterActive || ignitionCut
        ? 0.05
        : Math.min(1, commandedThrottle * (this.gear !== 0 ? 1.0 : 0.78));
    this.load += (targetLoad - this.load) * Math.min(1, 18 * clampedDt);

    // Exhaust overrun pops & burbles when lifting off throttle at mid-high RPM
    this.recentLoad = Math.max(this.recentLoad - clampedDt * 0.45, this.load);
    this.overrunCooldown -= clampedDt;
    if (
      this.running &&
      this.throttle < 0.08 &&
      this.rpm > eng.idleRpm + 1800 &&
      this.recentLoad > 0.32 &&
      this.overrunCooldown <= 0
    ) {
      const totalPopProb = Math.min(0.95, this.midpipe.popChance * 0.55 + combResult.extraPopChance);
      if (Math.random() < totalPopProb) {
        this.events.push({
          type: 'overrunPop',
          intensity:
            Math.max(0.45, this.midpipe.popGain + combResult.extraPopChance * 0.5) *
            (0.45 + 0.55 * (this.rpm / eng.redlineRpm)) *
            (0.7 + Math.random() * 0.3),
        });
        this.overrunCooldown = 0.065 + Math.random() * 0.14;
      } else {
        this.overrunCooldown = 0.08;
      }
    }

    // Misfire under load also pops occasionally
    if (this.running && combResult.isMisfiring && this.throttle > 0.25 && Math.random() < 0.12 / SUBSTEPS) {
      this.events.push({ type: 'overrunPop', intensity: 0.7 });
    }

    this.prevThrottle = this.throttle;
  }

  _stepPerfTimer(dt, prevSpeed, curSpeed) {
    const p = this.perf;

    // Re-arm automatically once car comes back to a full stop after a running or completed run
    if (curSpeed < 0.12 && (p.state === 'RUNNING' || p.state === 'DONE') && p.elapsedSec > 0.5) {
      p.state = 'READY';
    }

    // Launch detection: car starts moving forward from standstill
    if (p.state === 'READY' && curSpeed >= 0.22 && this.gear >= 1) {
      p.state = 'RUNNING';
      p.elapsedSec = 0;
      p.distanceM = 0;
      p.time0to60 = null;
      p.time0to100 = null;
      p.quarterMileSec = null;
      p.quarterMileMph = null;
    }

    if (p.state === 'RUNNING') {
      const prevTime = p.elapsedSec;
      const prevDist = p.distanceM;
      p.elapsedSec += dt;
      p.distanceM += Math.max(0, (prevSpeed + curSpeed) * 0.5) * dt;

      // Sub-frame linear interpolation for exact 0-60 MPH crossing
      if (p.time0to60 === null && curSpeed >= TARGET_60_MPH_MPS) {
        const dv = Math.max(1e-5, curSpeed - prevSpeed);
        const frac = Math.max(0, Math.min(1, (TARGET_60_MPH_MPS - prevSpeed) / dv));
        p.time0to60 = prevTime + frac * dt;
      }

      // Sub-frame linear interpolation for exact 0-100 KM/H crossing
      if (p.time0to100 === null && curSpeed >= TARGET_100_KMH_MPS) {
        const dv = Math.max(1e-5, curSpeed - prevSpeed);
        const frac = Math.max(0, Math.min(1, (TARGET_100_KMH_MPS - prevSpeed) / dv));
        p.time0to100 = prevTime + frac * dt;
      }

      // Quarter mile (402.336 m)
      if (p.quarterMileSec === null && p.distanceM >= QUARTER_MILE_M) {
        const dd = Math.max(1e-5, p.distanceM - prevDist);
        const frac = Math.max(0, Math.min(1, (QUARTER_MILE_M - prevDist) / dd));
        p.quarterMileSec = prevTime + frac * dt;
        p.quarterMileMph = curSpeed * 2.236936;
        p.state = 'DONE';
      }
    }
  }

  _stepVehicleCoast(dt, driveForce) {
    const dir = this.speedMps >= 0 ? 1 : -1;
    const speedAbs = Math.abs(this.speedMps);
    const speedSq = speedAbs * speedAbs;

    // Live Aerodynamics: Drag (Fd = 0.5 * rho * Cd * A * v^2) & Downforce (Fl = 0.5 * rho * Cl * A * v^2)
    const aero = this.aero;
    const trim = this.config.wingTrim;
    const effCd = aero.cd * (0.82 + 0.18 * trim);
    const effCl = aero.cl * trim;
    const q = 0.5 * AIR_DENSITY * speedSq; // dynamic pressure (Pa)

    this.aeroDragN = q * effCd * aero.frontalArea;
    this.downforceN = q * effCl * aero.frontalArea;
    this.aeroPowerHp = (this.aeroDragN * speedAbs) / 745.7;

    // Tire normal load increases with downforce -> higher grip (2.2g on F1 slicks, 1.15g on street/track tires)
    const vehicleMass = this.engine.curbWeightKg || VEHICLE_MASS_KG;
    const normalForce = vehicleMass * GRAVITY + this.downforceN;
    const tireGrip = this.engine.tireGrip || 1.15;
    const maxTireForce = normalForce * tireGrip;
    const clampedDriveForce = Math.max(-maxTireForce, Math.min(maxTireForce, driveForce));

    const aeroDrag = this.aeroDragN * dir;
    const rolling = speedAbs > 0.05 ? normalForce * 0.0135 * dir : 0;
    // Physically accurate ABS-limited braking scaled by tire grip & aero downforce
    // (~1.0g on street cars, ~1.2g on GT3/458, ~2.2g to 4.5g+ on F1 cars at speed!)
    const brakeForce = speedAbs > 0.05 ? this.brake * (maxTireForce * 0.98) * dir : 0;

    const netForce = clampedDriveForce - aeroDrag - rolling - brakeForce;
    const accel = netForce / vehicleMass;
    const prevSpeed = this.speedMps;
    this.speedMps += accel * dt;

    // Prevent braking from reversing direction
    if (this.brake > 0.05 && Math.sign(prevSpeed) !== Math.sign(this.speedMps)) {
      this.speedMps = 0;
    }
    if (Math.abs(this.speedMps) < 0.02 && Math.abs(clampedDriveForce) < 50) {
      this.speedMps = 0;
    }
  }

  _stepDemoPull(dt) {
    const eng = this.engine;
    if (this.demoPullPhase === 'launch') {
      this.throttle = Math.min(1, this.throttle + dt * 6.5);
      if (this.rpm >= eng.redlineRpm * 0.94 && !this.shifting) {
        if (this.gear < Math.min(4, this.getMaxGear())) {
          this.shiftUp();
        } else {
          this.demoPullPhase = 'coast';
        }
      }
    } else if (this.demoPullPhase === 'coast') {
      this.throttle = Math.max(0, this.throttle - dt * 5);
      if (this.rpm < eng.redlineRpm * 0.65 && this.gear > 2 && !this.shifting) {
        this.shiftDown();
      }
      if (this.speedMps < 14) {
        this.brake = 0.55;
      }
      if (this.speedMps < 1.0) {
        this.brake = 0;
        this.gear = 0;
        this.stopDemoPull();
      }
    }
  }
}
