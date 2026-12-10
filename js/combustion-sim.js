// Real-Time 4-Stroke Otto-Cycle Thermodynamic Combustion Simulator
// Models: Intake Air Mass (Ideal Gas Law) -> Fuel Injection (AFR) -> Compression -> Spark Timing -> Wiebe Combustion -> Torque Factor

const R_AIR = 287.05; // J/(kg*K) specific gas constant for dry air
const GAMMA_COMP = 1.33; // polytropic compression exponent
const GAMMA_EXP = 1.27; // polytropic expansion exponent

export class CombustionSim {
  constructor() {
    // ECU / Tuning Controls
    this.targetAfr = 13.2; // 14.7 = stoich, ~12.5-13.2 = peak power
    this.autoTiming = true;
    this.manualTimingDeg = 22; // degrees BTDC (0..42)

    // Live crank angle (degrees 0..720 for 4-stroke)
    this.crankDeg = 0;

    // Live per-cycle telemetry
    this.mapKpa = 35; // Manifold Absolute Pressure (kPa)
    this.intakeTempK = 308; // ~35 C
    this.airMassMg = 0; // mg of air inducted per cylinder stroke
    this.fuelMassMg = 0; // mg of fuel injected per cylinder stroke
    this.fuelFlowLph = 0; // total engine fuel consumption (L/hr)
    this.sparkAdvanceDeg = 14; // active spark timing (deg BTDC)
    this.cyl1PressureBar = 1.0; // instantaneous pressure in Cylinder #1 (bar)
    this.peakPressureBar = 12.0; // peak pressure reached in last cycle
    this.combustionEfficiency = 1.0; // multiplier fed back into drivetrain torque
    this.status = 'NORMAL'; // 'NORMAL' | 'RICH' | 'LEAN' | 'KNOCK' | 'MISFIRE' | 'SPARK CUT'
    this.sparkActive = false;
    this.injectorActive = false;
    this.cyl1Stroke = 'INTAKE'; // 'INTAKE' | 'COMPRESSION' | 'POWER' | 'EXHAUST'

    // Recent cylinder pressure history for mini P-theta graph (72 samples = 10 deg/sample)
    this.pressureTrace = new Float32Array(72).fill(1.0);
  }

  reset() {
    this.crankDeg = 0;
    this.peakPressureBar = 12.0;
    this.cyl1PressureBar = 1.0;
    this.status = 'NORMAL';
    this.pressureTrace.fill(1.0);
  }

  /**
   * Step the thermodynamic model and return { torqueEfficiency, extraPopChance, isKnocking, isMisfiring }
   */
  step(dt, physics) {
    const eng = physics.engine;
    const rpm = Math.max(0, physics.rpm);
    const throttle = physics.throttle;
    const strokeCycle = eng.strokeCycle || 720;

    // Advance physical crank angle
    const degDelta = (rpm / 60) * 360 * dt;
    this.crankDeg = (this.crankDeg + degDelta) % strokeCycle;

    // 1. Manifold Absolute Pressure (MAP) in kPa from boostPsi (-10.5 vac to +18 boost)
    // Atmospheric = 101.3 kPa, 1 PSI = 6.89476 kPa
    this.mapKpa = Math.max(24, 101.3 + physics.boostPsi * 6.89476);
    this.intakeTempK = 298 + Math.max(0, physics.boostPsi) * 2.8 + (rpm / eng.redlineRpm) * 14;

    // 2. Per-cylinder swept volume (m^3)
    const dispLiters = parseFloat(eng.displacement) || 3.0;
    const cylVolM3 = (dispLiters / eng.cylinders) * 0.001;

    // Volumetric efficiency curve (peaks in mid-high RPM, boosted by ITBs/headers)
    const rpmFrac = Math.min(1.1, rpm / eng.redlineRpm);
    const ve = 0.68 + 0.34 * Math.sin(Math.min(1, rpmFrac * 1.15) * Math.PI * 0.85);

    // Ideal Gas Law: m_air = (P * V * VE) / (R * T)
    const airMassKg = ((this.mapKpa * 1000) * cylVolM3 * ve) / (R_AIR * this.intakeTempK);
    this.airMassMg = airMassKg * 1e6;

    // 3. Fuel Injection Mass from Target AFR
    const afr = Math.max(9.0, Math.min(19.0, this.targetAfr));
    const fuelMassKg = airMassKg / afr;
    this.fuelMassMg = fuelMassKg * 1e6;

    // Total fuel flow in Liters/hour (gasoline density ~0.745 kg/L)
    const cyclesPerSec = (rpm / 60) * (360 / strokeCycle);
    const totalFuelKgPerSec = fuelMassKg * eng.cylinders * cyclesPerSec;
    this.fuelFlowLph = (totalFuelKgPerSec / 0.745) * 3600;

    // 4. Spark Timing Advance (degrees BTDC)
    if (this.autoTiming) {
      // Realistic ECU map: ~12 deg at idle, advancing up to ~32 deg at high RPM, retarding under boost
      const rpmAdvance = 11 + rpmFrac * 22;
      const boostRetard = Math.max(0, physics.boostPsi) * 0.55;
      this.sparkAdvanceDeg = Math.max(6, Math.min(36, rpmAdvance - boostRetard));
    } else {
      this.sparkAdvanceDeg = this.manualTimingDeg;
    }

    // Ideal MBT (Maximum Brake Torque) timing for current RPM & boost
    const mbtTiming = Math.max(10, 14 + rpmFrac * 19 - Math.max(0, physics.boostPsi) * 0.45);
    const timingError = this.sparkAdvanceDeg - mbtTiming;

    // 5. Evaluate Combustion Quality, AFR Efficiency, Knock & Misfire
    const sparkCut = !physics.running || physics.limiterActive || physics.ignitionCutTimer > 0;
    let afrEff = 1.0;
    let isMisfiring = false;
    let isKnocking = false;
    let extraPopChance = 0;

    if (afr < 10.2 || afr > 17.6) {
      // Outside flammability limits -> heavy misfire
      afrEff = 0.28;
      isMisfiring = true;
      extraPopChance = 0.45;
    } else if (afr < 12.2) {
      // Rich power / race rich: slight torque drop, unburnt fuel causes loud exhaust pops
      afrEff = 0.92 + (afr - 10.2) * 0.04;
      extraPopChance = (12.2 - afr) * 0.25;
    } else if (afr <= 13.6) {
      // Peak power AFR band (12.5 - 13.5)
      afrEff = 1.02;
    } else if (afr <= 15.2) {
      // Stoichiometric / Cruise (14.7)
      afrEff = 0.96 - (afr - 13.6) * 0.025;
    } else {
      // Lean burn (15.2 - 17.6)
      afrEff = Math.max(0.45, 0.92 - (afr - 15.2) * 0.18);
    }

    // Timing efficiency penalty (bell curve around MBT)
    let timingEff = Math.max(0.45, 1.0 - (timingError * timingError) / 720);

    // Detonation / Knock check: over-advanced timing under high cylinder pressure/boost
    if (!sparkCut && timingError > 9 && this.mapKpa > 85) {
      isKnocking = true;
      timingEff *= 0.72; // knock destroys power
    }

    // Retarded timing pushes combustion into the exhaust stroke -> loud pops!
    if (timingError < -8) {
      extraPopChance += Math.min(0.45, (-timingError - 8) * 0.03);
    }

    this.combustionEfficiency = sparkCut ? 0 : Math.max(0.15, Math.min(1.08, afrEff * timingEff));

    if (sparkCut) {
      this.status = 'SPARK CUT';
    } else if (isMisfiring) {
      this.status = 'MISFIRE';
    } else if (isKnocking) {
      this.status = 'KNOCK!';
    } else if (afr < 12.2) {
      this.status = 'RICH';
    } else if (afr > 15.4) {
      this.status = 'LEAN';
    } else {
      this.status = 'OPTIMAL';
    }

    // 6. Compute instantaneous Cylinder #1 Pressure & Stroke for visualization
    const theta720 = (this.crankDeg / strokeCycle) * 720;
    const compRatio = eng.compressionRatio || 11.0;
    const pBar = this._computeCylinderPressure(theta720, compRatio, sparkCut || isMisfiring);
    this.cyl1PressureBar = pBar;

    // Update pressure trace ring buffer (72 bins across 720 deg)
    const bin = Math.floor((theta720 / 720) * 72) % 72;
    this.pressureTrace[bin] = pBar;
    if (theta720 > 340 && theta720 < 430) {
      this.peakPressureBar = Math.max(this.peakPressureBar * 0.96, pBar);
    } else {
      this.peakPressureBar = Math.max(pBar, this.peakPressureBar * 0.997);
    }

    // Determine stroke & valve/spark/injector states for Cylinder #1
    if (theta720 < 180) this.cyl1Stroke = 'INTAKE';
    else if (theta720 < 360) this.cyl1Stroke = 'COMPRESSION';
    else if (theta720 < 540) this.cyl1Stroke = 'POWER';
    else this.cyl1Stroke = 'EXHAUST';

    const sparkAngle = 360 - this.sparkAdvanceDeg;
    this.sparkActive = !sparkCut && theta720 >= sparkAngle - 4 && theta720 <= sparkAngle + 22;
    this.injectorActive = theta720 >= 15 && theta720 <= 125 && throttle + 0.08 > 0.05;

    return {
      torqueEfficiency: this.combustionEfficiency,
      extraPopChance,
      isKnocking,
      isMisfiring,
    };
  }

  _computeCylinderPressure(theta720, compRatio, noCombustion) {
    // Normalized piston volume V(theta)/V_tdc using slider-crank approximation
    const rad = (theta720 * Math.PI) / 180;
    const strokePos = 0.5 * (1 - Math.cos(rad)); // 0 at TDC, 1 at BDC
    const volRatio = 1 + (compRatio - 1) * strokePos; // 1 at TDC, compRatio at BDC
    const pIntakeBar = this.mapKpa / 100;

    if (theta720 < 180) {
      // Intake stroke: near manifold pressure
      return Math.max(0.25, pIntakeBar * (0.92 + 0.08 * Math.sin(rad)));
    } else if (theta720 < 540) {
      // Compression (180..360) + Combustion/Power (360..540)
      const motoringP = pIntakeBar * Math.pow(compRatio / volRatio, GAMMA_COMP);
      if (noCombustion) return motoringP;

      // Wiebe heat-release function starting at sparkAngle = 360 - sparkAdvanceDeg
      const sparkAngle = 360 - this.sparkAdvanceDeg;
      const burnDuration = 58; // degrees for flame front propagation
      let burnFrac = 0;
      if (theta720 > sparkAngle) {
        const u = Math.min(1, (theta720 - sparkAngle) / burnDuration);
        burnFrac = 1 - Math.exp(-5.0 * Math.pow(u, 2.8));
      }

      // Heat-release pressure rise scaled by air-fuel energy & combustion efficiency
      const energyScale = (pIntakeBar / 1.01) * this.combustionEfficiency;
      const combustionDeltaP = burnFrac * 58 * energyScale * Math.pow(1 / volRatio, GAMMA_EXP);
      return motoringP + combustionDeltaP;
    } else {
      // Exhaust stroke (540..720): rapid blowdown to ~1.15 bar
      const blowdown = Math.exp(-(theta720 - 540) / 28);
      return 1.08 + blowdown * 3.8 * (pIntakeBar / 1.01);
    }
  }
}
