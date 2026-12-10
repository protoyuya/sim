// Live Animated 4-Stroke Engine Cutaway (Air + Fuel + Spark + Combustion + P-Theta Graph)

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(120, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export class EngineCutawayView {
  constructor(canvas) {
    this.canvas = canvas;
    this.visualScale = 0.035; // Default ~1/30x slow-mo so strokes, spark & flame are clearly visible
    this.visCrankDeg = 0;
  }

  setVisualScale(scale) {
    this.visualScale = scale;
  }

  render(dt, physics) {
    const { ctx, w, h } = setupCanvas(this.canvas);
    const comb = physics.combustion;
    const eng = physics.engine;

    // Advance visual crank angle (using slow-mo scale so user can watch valves/spark/flame clearly)
    if (this.visualScale >= 0.99) {
      this.visCrankDeg = (comb.crankDeg / (eng.strokeCycle || 720)) * 720;
    } else {
      const degPerSec = (physics.rpm / 60) * 360 * this.visualScale;
      this.visCrankDeg = (this.visCrankDeg + degPerSec * dt) % 720;
    }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, w, h);

    const splitX = Math.min(230, w * 0.44);
    this._drawCylinderCutaway(ctx, 0, 0, splitX, h, this.visCrankDeg, physics);
    this._drawPressureAndCylinders(ctx, splitX + 8, 8, w - splitX - 16, h - 16, this.visCrankDeg, physics);
  }

  _drawCylinderCutaway(ctx, ox, oy, w, h, theta720, physics) {
    const comb = physics.combustion;
    const cx = ox + w * 0.5;
    const crankY = oy + h * 0.78;
    const crankR = Math.min(24, h * 0.115);
    const rodLen = crankR * 2.55;
    const bore = Math.min(72, w * 0.38);
    const headY = crankY - rodLen - crankR - 20;

    // Slider-crank kinematics
    const rad = (theta720 * Math.PI) / 180;
    const pinX = cx + Math.sin(rad) * crankR;
    const pinY = crankY - Math.cos(rad) * crankR;
    const dx = pinX - cx;
    const pistonPinY = pinY - Math.sqrt(Math.max(1, rodLen * rodLen - dx * dx));
    const pistonTopY = pistonPinY - 14;
    const pistonH = 26;

    // Stroke determination at visual angle
    const sparkAngle = 360 - comb.sparkAdvanceDeg;
    const isSparkCut = comb.status === 'SPARK CUT' || comb.status === 'MISFIRE';
    const isKnock = comb.status === 'KNOCK!';

    let strokeName = 'INTAKE';
    let strokeColor = '#38bdf8';
    if (theta720 >= 180 && theta720 < 360) {
      strokeName = 'COMPRESS';
      strokeColor = '#818cf8';
    } else if (theta720 >= 360 && theta720 < 540) {
      strokeName = 'POWER';
      strokeColor = '#f97316';
    } else if (theta720 >= 540) {
      strokeName = 'EXHAUST';
      strokeColor = '#94a3b8';
    }

    // Valve lifts (0..1)
    const intakeLift = theta720 < 185 ? Math.sin((theta720 / 185) * Math.PI) : 0;
    const exhaustLift = theta720 > 535 ? Math.sin(((theta720 - 535) / 185) * Math.PI) : 0;

    // Draw Intake & Exhaust Ports
    const portY = headY + 4;
    // Left: Intake runner (Air + Fuel)
    ctx.fillStyle = intakeLift > 0.05 ? 'rgba(56, 189, 248, 0.24)' : '#121826';
    ctx.fillRect(cx - bore / 2 - 34, portY - 12, 34, 16);
    // Right: Exhaust runner
    ctx.fillStyle = exhaustLift > 0.05 ? 'rgba(249, 115, 22, 0.26)' : '#121826';
    ctx.fillRect(cx + bore / 2, portY - 12, 34, 16);

    // Cylinder chamber fill (Air-Fuel Mist -> Compression -> Combustion Flame -> Exhaust)
    const chamberH = Math.max(4, pistonTopY - headY);
    if (theta720 < 180) {
      // Intake: cool blue air + fuel mist
      const grad = ctx.createLinearGradient(0, headY, 0, pistonTopY);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      grad.addColorStop(1, 'rgba(14, 165, 233, 0.12)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx - bore / 2 + 2, headY, bore - 4, chamberH);
    } else if (theta720 < sparkAngle) {
      // Compression: denser indigo-blue as piston rises
      const compFrac = (theta720 - 180) / Math.max(1, sparkAngle - 180);
      ctx.fillStyle = `rgba(99, 102, 241, ${0.18 + compFrac * 0.55})`;
      ctx.fillRect(cx - bore / 2 + 2, headY, bore - 4, chamberH);
    } else if (theta720 < 540) {
      // Combustion & Power expansion
      if (isSparkCut) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.fillRect(cx - bore / 2 + 2, headY, bore - 4, chamberH);
      } else {
        const burnFrac = Math.max(0, 1 - (theta720 - sparkAngle) / 190);
        const grad = ctx.createRadialGradient(
          cx,
          headY + 8,
          3,
          cx,
          headY + chamberH * 0.45,
          Math.max(bore * 0.85, chamberH)
        );
        if (isKnock) {
          grad.addColorStop(0, `rgba(255, 255, 255, ${0.95 * burnFrac})`);
          grad.addColorStop(0.4, `rgba(239, 68, 68, ${0.9 * burnFrac})`);
          grad.addColorStop(1, `rgba(185, 28, 28, ${0.25 * burnFrac})`);
        } else {
          grad.addColorStop(0, `rgba(254, 240, 138, ${0.95 * burnFrac})`);
          grad.addColorStop(0.45, `rgba(249, 115, 22, ${0.85 * burnFrac})`);
          grad.addColorStop(1, `rgba(220, 38, 38, ${0.2 * burnFrac})`);
        }
        ctx.fillStyle = grad;
        ctx.fillRect(cx - bore / 2 + 2, headY, bore - 4, chamberH);
      }
    } else {
      // Exhaust stroke: warm spent gases pushing out
      const exhFrac = 1 - (theta720 - 540) / 180;
      ctx.fillStyle = `rgba(148, 163, 184, ${0.12 + exhFrac * 0.28})`;
      ctx.fillRect(cx - bore / 2 + 2, headY, bore - 4, chamberH);
    }

    // Fuel Injector Spray cone during intake stroke
    if (intakeLift > 0.22 && physics.running) {
      ctx.save();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.beginPath();
      ctx.moveTo(cx - bore / 2 - 8, portY - 6);
      ctx.lineTo(cx - bore * 0.14, headY + 18);
      ctx.lineTo(cx - bore * 0.34, headY + 22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cylinder Walls & Head
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - bore / 2, crankY - crankR * 0.6);
    ctx.lineTo(cx - bore / 2, headY);
    ctx.lineTo(cx + bore / 2, headY);
    ctx.lineTo(cx + bore / 2, crankY - crankR * 0.6);
    ctx.stroke();

    // Intake Valve (left)
    const intX = cx - bore * 0.25;
    const intDrop = intakeLift * 10;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(intX, headY - 14 + intDrop);
    ctx.lineTo(intX, headY + intDrop);
    ctx.moveTo(intX - 9, headY + intDrop);
    ctx.lineTo(intX + 9, headY + intDrop);
    ctx.stroke();

    // Exhaust Valve (right)
    const exhX = cx + bore * 0.25;
    const exhDrop = exhaustLift * 10;
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(exhX, headY - 14 + exhDrop);
    ctx.lineTo(exhX, headY + exhDrop);
    ctx.moveTo(exhX - 9, headY + exhDrop);
    ctx.lineTo(exhX + 9, headY + exhDrop);
    ctx.stroke();

    // Spark Plug (center of cylinder head)
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx - 3.5, headY - 15, 7, 13);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, headY - 2);
    ctx.lineTo(cx, headY + 4);
    ctx.lineTo(cx + 3, headY + 4);
    ctx.stroke();

    // Electric Spark Arc right at ignition timing!
    const sparkFiring = !isSparkCut && theta720 >= sparkAngle - 5 && theta720 <= sparkAngle + 28;
    if (sparkFiring) {
      ctx.save();
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, headY + 3);
      ctx.lineTo(cx - 3, headY + 7);
      ctx.lineTo(cx + 3, headY + 10);
      ctx.lineTo(cx, headY + 14);
      ctx.stroke();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.9)';
      ctx.beginPath();
      ctx.arc(cx, headY + 6, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Crankshaft circle
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, crankY, crankR + 5, 0, Math.PI * 2);
    ctx.stroke();

    // Crank web arm
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, crankY);
    ctx.lineTo(pinX, pinY);
    ctx.stroke();

    // Connecting rod
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(pinX, pinY);
    ctx.lineTo(cx, pistonPinY);
    ctx.stroke();

    // Piston body
    const pGrad = ctx.createLinearGradient(cx - bore / 2, 0, cx + bore / 2, 0);
    pGrad.addColorStop(0, '#475569');
    pGrad.addColorStop(0.5, '#cbd5e1');
    pGrad.addColorStop(1, '#475569');
    ctx.fillStyle = pGrad;
    ctx.fillRect(cx - bore / 2 + 2.5, pistonTopY, bore - 5, pistonH);

    // Piston compression rings
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - bore / 2 + 3, pistonTopY + 5);
    ctx.lineTo(cx + bore / 2 - 3, pistonTopY + 5);
    ctx.moveTo(cx - bore / 2 + 3, pistonTopY + 9);
    ctx.lineTo(cx + bore / 2 - 3, pistonTopY + 9);
    ctx.stroke();

    // Wrist pin & crank pin dots
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, pistonPinY, 3.5, 0, Math.PI * 2);
    ctx.arc(pinX, pinY, 3.5, 0, Math.PI * 2);
    ctx.arc(cx, crankY, 4, 0, Math.PI * 2);
    ctx.fill();

    // Labels
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = strokeColor;
    ctx.fillText(`CYL #1: ${strokeName}`, cx, oy + 14);

    ctx.font = '600 9px "Inter", sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('AIR+FUEL', cx - bore / 2 - 18, portY - 16);
    ctx.fillStyle = '#fb923c';
    ctx.fillText('EXH', cx + bore / 2 + 16, portY - 16);
  }

  _drawPressureAndCylinders(ctx, ox, oy, w, h, theta720, physics) {
    const comb = physics.combustion;
    const eng = physics.engine;

    // Top 62%: Live In-Cylinder Pressure vs Crank Angle (P-Theta) curve
    const graphH = Math.max(54, h * 0.58);
    ctx.fillStyle = '#0d121d';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.fillRect(ox, oy, w, graphH);
    ctx.strokeRect(ox, oy, w, graphH);

    // Stroke divider lines (180, 360 TDC, 540)
    const labels = ['INT', 'COMP', 'PWR', 'EXH'];
    for (let s = 0; s < 4; s++) {
      const sx = ox + (s / 4) * w;
      if (s > 0) {
        ctx.strokeStyle = s === 2 ? 'rgba(249, 115, 22, 0.35)' : 'rgba(148, 163, 184, 0.15)';
        ctx.beginPath();
        ctx.moveTo(sx, oy);
        ctx.lineTo(sx, oy + graphH);
        ctx.stroke();
      }
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(labels[s], sx + w / 8, oy + 12);
    }

    // Spark timing vertical dashed marker
    const sparkAngle = 360 - comb.sparkAdvanceDeg;
    const sparkX = ox + (sparkAngle / 720) * w;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(sparkX, oy + 16);
    ctx.lineTo(sparkX, oy + graphH);
    ctx.stroke();
    ctx.restore();

    // Draw P-theta curve
    const maxP = Math.max(35, comb.peakPressureBar * 1.15);
    ctx.beginPath();
    const trace = comb.pressureTrace;
    for (let i = 0; i < trace.length; i++) {
      const x = ox + (i / (trace.length - 1)) * w;
      const pNorm = Math.min(1, trace[i] / maxP);
      const y = oy + graphH - 4 - pNorm * (graphH - 22);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = comb.status === 'KNOCK!' ? '#ef4444' : '#f97316';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Current crank angle cursor
    const curX = ox + (theta720 / 720) * w;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(curX, oy);
    ctx.lineTo(curX, oy + graphH);
    ctx.stroke();

    // Peak pressure badge
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fb923c';
    ctx.textAlign = 'right';
    ctx.fillText(`PEAK ${comb.peakPressureBar.toFixed(0)} BAR`, ox + w - 6, oy + 24);

    // Bottom 35%: Multi-cylinder live firing order strip
    const stripY = oy + graphH + 10;
    const stripH = h - graphH - 12;
    const cylCount = eng.cylinders;
    const cellGap = 5;
    const cellW = (w - cellGap * (cylCount - 1)) / cylCount;
    const strokeCycle = eng.strokeCycle || 720;

    for (let c = 0; c < cylCount; c++) {
      const offsetDeg = ((eng.firingAngles[c] || 0) / strokeCycle) * 720;
      const cylTheta = (theta720 - offsetDeg + 720) % 720;
      const cx = ox + c * (cellW + cellGap);

      let bg = '#111827';
      let border = '#243047';
      let tag = 'I';
      if (cylTheta < 180) {
        bg = 'rgba(56, 189, 248, 0.16)';
        border = 'rgba(56, 189, 248, 0.45)';
        tag = 'INT';
      } else if (cylTheta < 360) {
        bg = 'rgba(129, 140, 248, 0.2)';
        border = 'rgba(129, 140, 248, 0.5)';
        tag = 'CMP';
      } else if (cylTheta < 540) {
        const intensity = Math.max(0.25, 1 - (cylTheta - 360) / 180);
        bg = `rgba(249, 115, 22, ${intensity * 0.7})`;
        border = '#f97316';
        tag = 'PWR';
      } else {
        bg = 'rgba(148, 163, 184, 0.12)';
        border = '#334155';
        tag = 'EXH';
      }

      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(cx, stripY, cellW, stripH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(`#${c + 1}`, cx + cellW / 2, stripY + stripH * 0.42);

      ctx.font = '600 8px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(tag, cx + cellW / 2, stripY + stripH * 0.78);
    }
  }
}
