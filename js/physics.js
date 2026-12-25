// The car as the page sees it: which parts are fitted, what the driver is doing, and what the simulation
// reports back. The physics itself is in wasm-engine/gas-sim and runs on the sound thread, because the
// sound, the torque and the speed all come from the same gas (see js/audio/sound-engine.js).
import {
  ENGINES,
  CRANKS,
  INTAKES,
  EXHAUST_HEADERS,
  EXHAUST_MIDPIPES,
  EXHAUST_MUFFLERS,
  TRANSMISSIONS,
  FLYWHEELS,
  LISTENER_POSITIONS,
} from './presets.js';
import { TELEMETRY, MICS } from './audio/sim-core.js';
import { WHEEL_RADIUS_M } from './audio/sim-spec.js';
import { planFlyby } from './flyby.js';

const MPH = 2.236936; // per m/s
const TARGET_60_MPH_MPS = 60 / MPH;
const TARGET_100_KMH_MPS = 100 / 3.6;
const QUARTER_MILE_M = 402.336;
const CREEP_MPS = 2.5; // a car in gear rolls at up to about 5 mph without any gas
const STOCK_AFR = 13.2;
const STOCK_TIMING_DEG = 22;
const PULL_STALL_SEC = 2; // a pull ends once the car has stopped getting faster for this long
const LAUNCH_LIMIT_SEC = 6; // and does not wait longer than this for launch control
const SHIFT_MEMORY_SEC = 0.4;
const FUEL_G_PER_LITRE = 745;

// Rows of the telemetry array.
const T = Object.fromEntries(TELEMETRY.map((name, i) => [name, i]));

// A car as it left the factory.
export function stockCar(engineId) {
  const car = new DrivetrainPhysics();
  car.applyEngineDefaults(engineId);
  return car;
}

export class DrivetrainPhysics {
  constructor() {
    this.config = {
      engineId: 's54',
      crankId: null, // only for engines with a choice of crank
      intakeId: 'stock',
      headersId: 's54_us',
      midpipeId: 'stock_cat',
      mufflerId: 'stock',
      runnerLenScale: 1.0, // 0.6x to 1.5x primary header runner length
      pipeDiaScale: 1.0, // 0.8x to 1.3x primary diameter
      transmissionId: 'getrag_420g',
      finalDrive: 3.62,
      flywheelId: 'dual_mass',
      listenerId: 'behind_car',
      autoClutch: true,
      autoBlip: true,
    };

    // ---- what the driver does ----
    this.throttle = 0; // pedals, 0..1
    this.brake = 0;
    this.clutch = 0; // 1 = fully pressed
    this.running = true; // ignition
    this.shiftRequests = []; // gears for the simulation to select
    this.resetRequested = false; // stop the car where it is, in neutral

    // Automated run through the gears
    this.demoPullActive = false;
    this.demoPullPhase = 'idle';
    this.demoPullSec = 0;

    // A pass by someone beside the track: null, 'waiting' for the simulation, 'starting' or 'passing'
    this.flybyPhase = null;
    this.flybyPlan = null;

    // ---- what the simulation reports ----
    // 'off' before the first start and with the ignition off, then 'loading', 'cranking', 'running'.
    this.status = 'off';
    // Full-throttle torque of this build as [rpm, Nm] points, or null while it is being measured.
    this.dynoCurve = null;
    this._clearResults();

    this.perf = {};
    this.resetPerfTimer();

    // ECU sliders, and what happens inside cylinder 1.
    this.combustion = {
      targetAfr: STOCK_AFR, // 14.7 burns everything, 12.5 to 13.2 makes the most power
      autoTiming: true,
      manualTimingDeg: STOCK_TIMING_DEG, // before top
      crankDeg: 0,
      pressureTrace: new Float32Array(72),
      peakPressureBar: 0,
      cyl1PressureBar: 1,
      sparkAdvanceDeg: 0,
      mapKpa: 101,
      airMassMg: 0,
      fuelMassMg: 0,
      fuelFlowLph: 0,
      status: 'SPARK CUT', // OPTIMAL | RICH | LEAN | KNOCK! | MISFIRE | SPARK CUT
    };

    this.applyEngineDefaults('s54');
  }

  _clearResults() {
    this.rpm = 0;
    this.speedMps = 0; // negative in reverse
    this.gear = 0; // 0 = N, -1 = R
    this.shifting = false;
    this.limiterActive = false;
    this.launchHold = false;
    this.torqueNm = 0;
    this.boostPsi = 0; // against the outside air: negative = vacuum
    this.turboRpm = 0;
    this.dragN = 0;
    this.downforceN = 0;
    this._clockS = null;
    this._distanceM = 0;
    this._stopping = false; // asked to stand still, but reports from before that may still arrive
    this._targetGear = 0; // the last gear asked for
    this._targetAgeSec = Infinity;
  }

  get engine() {
    return ENGINES[this.config.engineId];
  }
  get crank() {
    return CRANKS[this.config.crankId] || null;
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
  get listener() {
    return LISTENER_POSITIONS[this.config.listenerId] || LISTENER_POSITIONS.behind_car;
  }
  // A car that left the factory with a turbo runs its own boost. Others get what the kit is set to.
  get maxBoostPsi() {
    const { forcedInduction, maxBoostPsi } = this.intake;
    return (forcedInduction === 'turbo' && this.engine.factoryBoostPsi) || maxBoostPsi;
  }

  reset() {
    this.stopDemoPull();
    this.stopFlyby();
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0;
    this._standStill();
  }

  _standStill() {
    this.resetRequested = true;
    this.shiftRequests.length = 0;
    this.gear = 0;
    this._targetAgeSec = Infinity;
    this.speedMps = 0;
    this._stopping = true;
    this.resetPerfTimer();
  }

  resetPerfTimer() {
    // Measured from the simulated speed, never hardcoded.
    Object.assign(this.perf, {
      state: 'READY', // 'READY' | 'RUNNING' | 'DONE'
      elapsedSec: 0,
      distanceM: 0,
      time0to60: null,
      time0to100: null,
      quarterMileSec: null,
      quarterMileMph: null,
    });
  }

  // Fits an engine together with the parts and gearbox of its car.
  applyEngineDefaults(engineId) {
    const eng = ENGINES[engineId];
    if (!eng) return;
    this.stopDemoPull();
    this.stopFlyby();
    this._standStill(); // the old car must not drive on into the new car's timer
    this.resetTuning();
    const trans = TRANSMISSIONS[eng.sound.defaultTransmission];
    Object.assign(this.config, {
      engineId,
      crankId: eng.cranks?.[0] ?? null,
      intakeId: eng.sound.defaultIntake,
      headersId: eng.sound.defaultHeaders,
      midpipeId: eng.sound.defaultMidpipe,
      mufflerId: eng.sound.defaultMuffler,
      runnerLenScale: 1.0,
      pipeDiaScale: 1.0,
      transmissionId: trans.id,
      finalDrive: trans.finalDrive,
      flywheelId: eng.sound.defaultFlywheel,
      autoBlip: trans.autoBlipDefault,
    });
  }

  // Back to what the car's own engine computer does.
  resetTuning() {
    Object.assign(this.combustion, { targetAfr: STOCK_AFR, autoTiming: true, manualTimingDeg: STOCK_TIMING_DEG });
  }

  get isStockTune() {
    const { targetAfr, autoTiming } = this.combustion;
    return targetAfr === STOCK_AFR && autoTiming;
  }

  setIgnition(on) {
    this.running = on;
    if (on) return;
    this.stopDemoPull();
    this.stopFlyby();
  }

  setTransmission(transId) {
    const trans = TRANSMISSIONS[transId];
    if (!trans) return;
    this.config.transmissionId = transId;
    // A gearbox without a final drive of its own leaves the axle that the car came with
    this.config.finalDrive = trans.finalDrive ?? TRANSMISSIONS[this.engine.sound.defaultTransmission].finalDrive;
  }

  getMaxGear() {
    return this.transmission.gears.length - 1;
  }

  getGearRatio(gear) {
    return gear === -1 ? -this.transmission.reverseRatio : this.transmission.gears[gear] || 0;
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
    const speedMps = (wheelRpm / 60) * (2 * Math.PI * (this.engine.wheelRadiusM || WHEEL_RADIUS_M));
    return unit === 'kmh' ? speedMps * 3.6 : speedMps * MPH;
  }

  getSpeedKmh() {
    return Math.abs(this.speedMps) * 3.6;
  }

  getSpeedMph() {
    return Math.abs(this.speedMps) * MPH;
  }

  // The simulation decides what happens: it refuses gears that would over-rev the engine, and grinds a
  // manual gearbox if the clutch is not pressed.
  requestShift(newGear) {
    const gear = Math.max(-1, Math.min(this.getMaxGear(), newGear));
    this.shiftRequests.push(gear);
    this._targetGear = gear;
    this._targetAgeSec = 0;
  }

  // Tapping twice quickly goes up two gears, although the first shift is still under way.
  _nextFrom() {
    return this._targetAgeSec < SHIFT_MEMORY_SEC ? this._targetGear : this.gear;
  }

  shiftUp() {
    this.requestShift(this._nextFrom() + 1);
  }

  shiftDown() {
    this.requestShift(this._nextFrom() - 1);
  }

  // Launch control, then up to 4th gear at the redline, and back down to a stop.
  startDemoPull() {
    this.setIgnition(true);
    this.stopFlyby();
    this._standStill();
    this.demoPullActive = true;
    this.demoPullPhase = 'launch';
    this.demoPullSec = 0;
    this._launchSec = 0;
    this._pullBestMps = 0;
    this._pullStalledSec = 0;
    this.requestShift(1);
  }

  stopDemoPull() {
    this.demoPullActive = false;
    this.demoPullPhase = 'idle';
  }

  // The pedals and gears are being worked by the page.
  get automated() {
    return this.demoPullActive || this.flybyPhase !== null;
  }

  // Drives the car past someone beside the track at full throttle.
  startFlyby() {
    this.stopDemoPull();
    this._standStill();
    this.running = true;
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0;
    this.flybyPhase = 'waiting';
  }

  // The sound engine calls this when the simulation is ready for the car to come. Returns what to simulate.
  beginFlyby() {
    this.flybyPlan = planFlyby(this);
    this.flybyPhase = 'starting';
    this._stopping = false;
    this.throttle = 1;
    return this.flybyPlan;
  }

  // Ends with the car standing still where the driver listens.
  stopFlyby() {
    if (!this.flybyPhase) return;
    if (this.flybyPhase !== 'waiting') this._standStill();
    this.flybyPhase = null;
    this.throttle = 0;
  }

  // Metres until the car passes the listener, negative afterwards, or null when there is no flyby.
  get flybyAheadM() {
    return this.flybyPhase === 'passing' ? this.flybyPlan.leadM - this._distanceM : null;
  }

  // Once per frame, before the sound engine passes the pedals on to the simulation.
  step(dt) {
    this._targetAgeSec += dt;
    if (this.demoPullActive) this._stepDemoPull(dt);
    if (this.flybyPhase === 'passing') this._stepFlyby();
  }

  _stepFlyby() {
    if (this._distanceM > this.flybyPlan.endM) {
      this.stopFlyby();
      return;
    }
    const revs = this.rpm / this.engine.redlineRpm;
    const settled = !this.shifting && this._targetAgeSec > SHIFT_MEMORY_SEC;
    this.throttle = 1;
    if (this.gear < this.getMaxGear()) {
      if (revs >= 0.97 && settled) this.shiftUp();
    } else {
      // No gear left: hold it just below the limiter. The road speed is steadier than the revs.
      const share = this.getSpeedMph() / this.getGearMaxSpeed(this.gear);
      this.throttle = Math.max(0.1, Math.min(1, (0.98 - share) / 0.05));
    }
  }

  _stepDemoPull(dt) {
    const { redlineRpm } = this.engine;
    this.demoPullSec += dt;
    this.clutch = 0;
    const settled = !this.shifting && this._targetAgeSec > SHIFT_MEMORY_SEC;
    if (this.demoPullPhase === 'launch') {
      // Brake and gas together hold the revs until they have settled
      this.throttle = 1;
      this.brake = 1;
      if (this.status !== 'running' || !this.launchHold) this.demoPullSec = Math.min(this.demoPullSec, 0.5);
      if (this.status === 'running') this._launchSec += dt;
      if (this.demoPullSec > 1.6 || this._launchSec > LAUNCH_LIMIT_SEC) this.demoPullPhase = 'pull';
    } else if (this.demoPullPhase === 'pull') {
      this.throttle = 1;
      this.brake = 0;
      const topGear = Math.min(4, this.getMaxGear());
      if (this.rpm >= redlineRpm * 0.97 && settled) {
        if (this.gear < topGear) this.shiftUp();
        else this.demoPullPhase = 'coast';
      }
      // Some builds cannot reach the redline in every gear
      if (this.speedMps > this._pullBestMps + 0.2) {
        this._pullBestMps = this.speedMps;
        this._pullStalledSec = 0;
      } else {
        this._pullStalledSec += dt;
      }
      if (this._pullStalledSec > PULL_STALL_SEC) this.demoPullPhase = 'coast';
    } else {
      this.throttle = 0;
      this.brake = this.gear <= 2 ? 0.5 : 0.12;
      if (this.rpm < redlineRpm * 0.6 && this.gear > 2 && settled) this.shiftDown();
      if (this.getSpeedMph() < 2) {
        this.brake = 0;
        this.requestShift(0);
        this.stopDemoPull();
      }
    }
  }

  // The pedals, switches and sliders for the simulation, by the names in CONTROLS (js/audio/sim-core.js).
  controls(volume) {
    const { autoTiming, manualTimingDeg, targetAfr } = this.combustion;
    return {
      throttle: this.throttle,
      brake: this.brake,
      clutch: this.clutch,
      ignition: this.running,
      autoClutch: this.config.autoClutch || this.automated,
      autoBlip: this.config.autoBlip,
      afr: targetAfr,
      advanceDeg: autoTiming ? -1 : manualTimingDeg,
      volume,
      mic: MICS[this.config.listenerId] ?? MICS.behind_car,
    };
  }

  // Takes in one report from the simulation.
  receive(telemetry, trace) {
    const get = (name) => telemetry[T[name]];
    if (this._stopping && Math.abs(get('speedMps')) > 1) return;
    this._stopping = false;
    if (this.flybyPhase === 'starting') {
      if (get('speedMps') < this.flybyPlan.speedMps / 2) return; // from before it started
      this.flybyPhase = 'passing';
    }
    const clockS = get('clockS');
    if (this._clockS === null || clockS < this._clockS) this._clockS = clockS;
    const dt = clockS - this._clockS;
    this._clockS = clockS;

    this.status = !this.running ? 'off' : get('running') ? 'running' : 'cranking';
    this.rpm = get('rpm');
    this.gear = get('gear');
    this.shifting = get('shifting') === 1;
    this.limiterActive = get('limiter') === 1;
    this.launchHold = get('launchHold') === 1;
    this.torqueNm = get('torqueNm');
    this.boostPsi = get('manifoldPsi');
    this.turboRpm = get('turboHz') * 60;
    this.dragN = get('dragN');
    this.downforceN = get('downforceN');

    if (!this.flybyPhase) this._stepPerfTimer(dt, get('speedMps'), get('distanceM')); // a flyby starts at speed
    this.speedMps = get('speedMps');
    this._distanceM = get('distanceM');
    this._readCylinder(get, trace);
  }

  _readCylinder(get, trace) {
    const c = this.combustion;
    const eng = this.engine;
    c.crankDeg = (get('cylinderDeg') / 720) * eng.strokeCycle; // 0 = top, start of the intake stroke
    c.cyl1PressureBar = get('cylinderBar');
    c.pressureTrace.set(trace);
    c.peakPressureBar = Math.max(...trace);
    c.sparkAdvanceDeg = get('sparkAdvanceDeg');
    c.mapKpa = 101.325 + get('manifoldPsi') * 6.89476;
    c.airMassMg = get('airMg');
    c.fuelMassMg = c.airMassMg / c.targetAfr;
    const fires = get('sparking') === 1;
    const chargesPerSec = (this.rpm / 60) * (360 / eng.strokeCycle) * eng.cylinders;
    c.fuelFlowLph = fires ? (c.fuelMassMg / 1000 / FUEL_G_PER_LITRE) * chargesPerSec * 3600 : 0;
    if (!fires) c.status = 'SPARK CUT';
    else if (get('misfire') > 0.25) c.status = 'MISFIRE';
    else if (get('knock') > 0.35) c.status = 'KNOCK!';
    else if (c.targetAfr < 12.2) c.status = 'RICH';
    else if (c.targetAfr > 15.4) c.status = 'LEAN';
    else c.status = 'OPTIMAL';
  }

  _stepPerfTimer(dt, speed, distance) {
    const p = this.perf;
    const before = this.speedMps;
    // Ready again once the car has come back to a stop, or only creeps with the foot off the gas: that is not a run
    const creeping = speed < CREEP_MPS && this.throttle < 0.05;
    if (creeping || (speed < 0.12 && p.elapsedSec > 0.5)) p.state = 'READY';
    if (p.state === 'READY' && !creeping && speed >= 0.22 && this.gear >= 1) {
      this.resetPerfTimer();
      p.state = 'RUNNING';
      this._distanceM = distance;
    }
    if (p.state !== 'RUNNING') return;

    const start = p.elapsedSec;
    // When a value passed its target, between the last report and this one
    const crossed = (from, to, target) => start + dt * Math.max(0, Math.min(1, (target - from) / Math.max(1e-6, to - from)));
    const distanceBefore = p.distanceM;
    p.elapsedSec += dt;
    p.distanceM += Math.max(0, distance - this._distanceM);
    if (p.time0to60 === null && speed >= TARGET_60_MPH_MPS) p.time0to60 = crossed(before, speed, TARGET_60_MPH_MPS);
    if (p.time0to100 === null && speed >= TARGET_100_KMH_MPS) p.time0to100 = crossed(before, speed, TARGET_100_KMH_MPS);
    if (p.distanceM >= QUARTER_MILE_M) {
      p.quarterMileSec = crossed(distanceBefore, p.distanceM, QUARTER_MILE_M);
      p.quarterMileMph = speed * MPH;
      p.state = 'DONE';
    }
  }
}
