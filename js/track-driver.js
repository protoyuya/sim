// Autonomous AI Race Track & City Driver
// Drives the simulated car continuously lap-after-lap through real braking zones, apexes, downshifts & full-throttle straights!

export const TRACKS = {
  monza: {
    id: 'monza',
    name: 'Monza GP (High-Speed)',
    description: '1.1 km Main Straight, heavy 6→2 braking into Rettifilo Chicane, Curva Grande, Lesmos & Ascari.',
    segments: [
      { name: 'Main Straight', lengthM: 920, targetMph: 205, maxThrottle: 1.0, pts: [[0.20, 0.84], [0.76, 0.84]] },
      { name: 'Rettifilo Chicane (T1/T2)', lengthM: 120, targetMph: 44, maxThrottle: 0.55, pts: [[0.76, 0.84], [0.82, 0.82], [0.80, 0.76], [0.86, 0.72]] },
      { name: 'Curva Grande', lengthM: 640, targetMph: 155, maxThrottle: 1.0, pts: [[0.86, 0.72], [0.91, 0.58], [0.89, 0.40], [0.82, 0.27]] },
      { name: 'Variante della Roggia', lengthM: 130, targetMph: 58, maxThrottle: 0.65, pts: [[0.82, 0.27], [0.77, 0.24], [0.78, 0.18], [0.72, 0.15]] },
      { name: 'Lesmo 1 & 2', lengthM: 340, targetMph: 88, maxThrottle: 0.92, pts: [[0.72, 0.15], [0.58, 0.13], [0.50, 0.22], [0.44, 0.20], [0.38, 0.30]] },
      { name: 'Serraglio Back Straight', lengthM: 760, targetMph: 195, maxThrottle: 1.0, pts: [[0.38, 0.30], [0.24, 0.44], [0.14, 0.56]] },
      { name: 'Ascari Chicane', lengthM: 210, targetMph: 98, maxThrottle: 0.85, pts: [[0.14, 0.56], [0.10, 0.61], [0.14, 0.67], [0.10, 0.74]] },
      { name: 'Parabolica (Alboreto)', lengthM: 420, targetMph: 112, maxThrottle: 0.95, pts: [[0.10, 0.74], [0.10, 0.82], [0.15, 0.85], [0.20, 0.84]] },
    ],
  },
  laguna: {
    id: 'laguna',
    name: 'Laguna Seca (Corkscrew)',
    description: 'Technical California track: Andretti Hairpin, uphill Rahal Straight, 4→2 Corkscrew drop & T11 Hairpin.',
    segments: [
      { name: 'Front Straight', lengthM: 520, targetMph: 145, maxThrottle: 1.0, pts: [[0.24, 0.78], [0.68, 0.78]] },
      { name: 'Andretti Hairpin (T2)', lengthM: 130, targetMph: 46, maxThrottle: 0.6, pts: [[0.68, 0.78], [0.82, 0.75], [0.85, 0.65], [0.76, 0.58]] },
      { name: 'Turns 3–4 Sweep', lengthM: 420, targetMph: 105, maxThrottle: 0.95, pts: [[0.76, 0.58], [0.64, 0.56], [0.68, 0.44], [0.78, 0.34]] },
      { name: 'Turn 5 Uphill', lengthM: 210, targetMph: 74, maxThrottle: 0.88, pts: [[0.78, 0.34], [0.72, 0.22], [0.60, 0.20]] },
      { name: 'Rahal Straight', lengthM: 480, targetMph: 138, maxThrottle: 1.0, pts: [[0.60, 0.20], [0.36, 0.16]] },
      { name: 'The Corkscrew (T8)', lengthM: 140, targetMph: 42, maxThrottle: 0.52, pts: [[0.36, 0.16], [0.26, 0.18], [0.28, 0.27], [0.20, 0.33]] },
      { name: 'Rainey Curve (T9–T10)', lengthM: 380, targetMph: 102, maxThrottle: 0.95, pts: [[0.20, 0.33], [0.14, 0.48], [0.18, 0.64], [0.12, 0.74]] },
      { name: 'Turn 11 Hairpin', lengthM: 110, targetMph: 38, maxThrottle: 0.55, pts: [[0.12, 0.74], [0.12, 0.83], [0.18, 0.82], [0.24, 0.78]] },
    ],
  },
  nurburgring: {
    id: 'nurburgring',
    name: 'Nürburgring Nordschleife',
    description: 'Fast flowing Green Hell: Flugplatz, Schwedenkreuz, Aremberg braking, Karussell & Döttinger Höhe.',
    segments: [
      { name: 'Flugplatz Climb', lengthM: 620, targetMph: 158, maxThrottle: 1.0, pts: [[0.16, 0.76], [0.13, 0.52], [0.20, 0.34]] },
      { name: 'Schwedenkreuz', lengthM: 540, targetMph: 168, maxThrottle: 1.0, pts: [[0.20, 0.34], [0.32, 0.20], [0.46, 0.15]] },
      { name: 'Aremberg Corner', lengthM: 140, targetMph: 58, maxThrottle: 0.65, pts: [[0.46, 0.15], [0.54, 0.14], [0.58, 0.22]] },
      { name: 'Fuchsröhre (Foxhole)', lengthM: 680, targetMph: 162, maxThrottle: 1.0, pts: [[0.58, 0.22], [0.68, 0.20], [0.78, 0.28], [0.85, 0.22]] },
      { name: 'Adenauer Forst Chicane', lengthM: 140, targetMph: 48, maxThrottle: 0.60, pts: [[0.85, 0.22], [0.90, 0.28], [0.86, 0.36], [0.90, 0.44]] },
      { name: 'Karussell Banking', lengthM: 180, targetMph: 54, maxThrottle: 0.62, pts: [[0.90, 0.44], [0.86, 0.58], [0.74, 0.56], [0.76, 0.48]] },
      { name: 'Döttinger Höhe Straight', lengthM: 1150, targetMph: 210, maxThrottle: 1.0, pts: [[0.76, 0.48], [0.60, 0.66], [0.36, 0.82]] },
      { name: 'Tiergarten Chicane', lengthM: 160, targetMph: 68, maxThrottle: 0.72, pts: [[0.36, 0.82], [0.28, 0.84], [0.24, 0.78], [0.16, 0.76]] },
    ],
  },
  tokyo_city: {
    id: 'tokyo_city',
    name: 'Tokyo Shuto / City Cruise',
    description: 'Night highway & city drive: part-throttle cruising, stoplight launches, tunnel pulls & decel overrun burbles.',
    segments: [
      { name: 'City Boulevard Cruise', lengthM: 280, targetMph: 44, maxThrottle: 0.45, pts: [[0.16, 0.72], [0.40, 0.72]] },
      { name: 'Traffic Light Slowdown', lengthM: 90, targetMph: 14, maxThrottle: 0.25, pts: [[0.40, 0.72], [0.46, 0.72], [0.48, 0.62]] },
      { name: 'On-Ramp Launch Pull', lengthM: 360, targetMph: 118, maxThrottle: 0.98, pts: [[0.48, 0.62], [0.54, 0.48], [0.68, 0.42]] },
      { name: 'Wangan Tunnel Pull', lengthM: 540, targetMph: 142, maxThrottle: 1.0, pts: [[0.68, 0.42], [0.86, 0.42], [0.88, 0.24]] },
      { name: 'C1 Loop Sweeper', lengthM: 320, targetMph: 76, maxThrottle: 0.62, pts: [[0.88, 0.24], [0.74, 0.16], [0.52, 0.18]] },
      { name: 'Toll Booth Braking', lengthM: 110, targetMph: 22, maxThrottle: 0.30, pts: [[0.52, 0.18], [0.42, 0.20], [0.36, 0.28]] },
      { name: 'Midnight Expressway Pull', lengthM: 480, targetMph: 132, maxThrottle: 0.96, pts: [[0.36, 0.28], [0.18, 0.28], [0.12, 0.46]] },
      { name: 'Downtown Coast', lengthM: 260, targetMph: 38, maxThrottle: 0.40, pts: [[0.12, 0.46], [0.12, 0.66], [0.16, 0.72]] },
    ],
  },
};

export class TrackDriver {
  constructor() {
    this.active = false;
    this.trackId = 'monza';
    this.lap = 1;
    this.segIdx = 0;
    this.segDistM = 0;
    this.totalLapDistM = 0;
    this.actionState = 'IDLE'; // 'ACCEL' | 'CRUISE' | 'BRAKING' | 'APEX'
    this.nextCornerName = '';
    this.distToNextM = 0;
    this.shiftCooldown = 0;
  }

  get track() {
    return TRACKS[this.trackId] || TRACKS.monza;
  }

  getTrackLengthM() {
    return this.track.segments.reduce((acc, s) => acc + s.lengthM, 0);
  }

  start(trackId, physics) {
    if (trackId && TRACKS[trackId]) this.trackId = trackId;
    this.active = true;
    this.lap = 1;
    this.segIdx = 0;
    this.segDistM = 0;
    this.totalLapDistM = 0;
    this.shiftCooldown = 0;
    physics.stopDemoPull();
    physics.running = true;
    if (physics.gear <= 0) {
      physics.gear = 1;
    }
  }

  stop(physics) {
    this.active = false;
    this.actionState = 'IDLE';
    if (physics) {
      physics.throttle = 0;
      physics.brake = 0;
    }
  }

  step(dt, physics) {
    if (!this.active) return;
    const clampedDt = Math.min(dt, 0.05);
    const segs = this.track.segments;
    const seg = segs[this.segIdx];
    const nextSeg = segs[(this.segIdx + 1) % segs.length];

    // Advance distance along current track segment from real simulated speed
    const dM = Math.max(0, physics.speedMps) * clampedDt;
    this.segDistM += dM;
    this.totalLapDistM += dM;
    if (this.segDistM >= seg.lengthM) {
      this.segDistM -= seg.lengthM;
      this.segIdx = (this.segIdx + 1) % segs.length;
      if (this.segIdx === 0) {
        this.lap += 1;
        this.totalLapDistM = this.segDistM;
      }
    }

    const curSeg = segs[this.segIdx];
    const upcoming = segs[(this.segIdx + 1) % segs.length];
    const remainingM = Math.max(0, curSeg.lengthM - this.segDistM);
    this.nextCornerName = upcoming.name;
    this.distToNextM = remainingM;

    const curSpeedMps = Math.max(0, physics.speedMps);
    const curTargetMps = curSeg.targetMph / 2.236936;
    const nextTargetMps = upcoming.targetMph / 2.236936;

    // Aero-assisted braking capability (F1 cars brake at ~2.8g, street cars ~1.05g!)
    const isF1 = physics.engine.id.startsWith('f1_');
    const brakeDecel = isF1 ? 24.0 : 10.2 + (physics.downforceN / (physics.engine.curbWeightKg || 1500)) * 0.85;

    // Compute exact braking distance needed to hit upcoming corner's target speed
    let brakeNeededM = 0;
    if (curSpeedMps > nextTargetMps + 1.5) {
      brakeNeededM = ((curSpeedMps * curSpeedMps) - (nextTargetMps * nextTargetMps)) / (2 * brakeDecel) + 18;
    }

    // Decide analog throttle & brake
    let targetThrottle = 0;
    let targetBrake = 0;

    if (remainingM <= brakeNeededM && curSpeedMps > nextTargetMps + 1.0) {
      // Heavy braking zone into upcoming corner!
      const urgency = Math.min(1, (curSpeedMps - nextTargetMps) / 14);
      targetBrake = Math.max(0.35, Math.min(0.96, urgency));
      targetThrottle = 0;
      this.actionState = 'BRAKING';
    } else if (curSpeedMps > curTargetMps + 2.5) {
      // Slightly over corner apex speed -> gentle lift / coast for overrun burbles
      targetBrake = Math.min(0.5, (curSpeedMps - curTargetMps) / 16);
      targetThrottle = 0;
      this.actionState = 'APEX';
    } else if (curSpeedMps < curTargetMps - 2.0) {
      // Accelerating through straight or corner exit!
      const speedGap = curTargetMps - curSpeedMps;
      targetThrottle = Math.min(curSeg.maxThrottle, Math.max(0.28, speedGap / 10));
      targetBrake = 0;
      this.actionState = targetThrottle > 0.72 ? 'FULL GAS' : 'CRUISE';
    } else {
      // Maintaining steady cruise / cornering speed
      targetThrottle = Math.min(curSeg.maxThrottle, 0.24 + (curSpeedMps / 90) * 0.22);
      targetBrake = 0;
      this.actionState = 'CRUISE';
    }

    // Smooth human-like analog pedal modulation
    physics.throttle += (targetThrottle - physics.throttle) * Math.min(1, 9.0 * clampedDt);
    physics.brake += (targetBrake - physics.brake) * Math.min(1, 11.0 * clampedDt);

    // Intelligent AI Shifting (upshift near redline, crisp rev-matched downshifts while braking!)
    this.shiftCooldown = Math.max(0, this.shiftCooldown - clampedDt);
    const eng = physics.engine;

    if (physics.gear <= 0) {
      physics.requestShift(1);
    } else if (!physics.shifting && this.shiftCooldown <= 0) {
      const upshiftRpm = this.trackId === 'tokyo_city' && targetThrottle < 0.65
        ? eng.redlineRpm * 0.56
        : eng.redlineRpm * 0.94;

      if (physics.rpm >= upshiftRpm && physics.gear < physics.getMaxGear() && targetThrottle > 0.2) {
        physics.shiftUp();
        this.shiftCooldown = 0.22;
      } else if (physics.gear > 1) {
        // Check if next lower gear is safe (< 86% redline) when braking or bogging
        const lowerMaxMph = physics.getGearMaxSpeed(physics.gear - 1, 'mph');
        const curMph = physics.getSpeedMph();
        const wantDownshift =
          (targetBrake > 0.15 && curMph < lowerMaxMph * 0.84) ||
          (physics.rpm < eng.idleRpm + (eng.redlineRpm - eng.idleRpm) * 0.26 && curMph < lowerMaxMph * 0.78);

        if (wantDownshift) {
          physics.shiftDown();
          this.shiftCooldown = 0.28;
        }
      }
    }
  }

  getHudSummary() {
    const seg = this.track.segments[this.segIdx];
    const pct = Math.min(100, (this.totalLapDistM / Math.max(1, this.getTrackLengthM())) * 100);
    return {
      lap: this.lap,
      segIdx: this.segIdx,
      segFrac: Math.max(0, Math.min(1, this.segDistM / Math.max(1, seg.lengthM))),
      segmentName: seg.name,
      action: this.actionState,
      nextName: this.nextCornerName,
      distM: Math.round(this.distToNextM),
      lapPct: pct,
    };
  }
}
