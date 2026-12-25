// High-DPI Canvas Instrument Cluster (Tachometer, Speedometer & Audio Visualizer)

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(100, Math.round(rect.width));
  const h = Math.max(100, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// False on a tab that is not open
export const isShown = (canvas) => canvas.offsetParent !== null;

export class InstrumentCluster {
  constructor({ tachCanvas, speedCanvas, scopeCanvas }) {
    this.tachCanvas = tachCanvas;
    this.speedCanvas = speedCanvas;
    this.scopeCanvas = scopeCanvas;
    this.unit = 'mph'; // 'mph' | 'kmh'
    this.speedInTach = false; // for the phone screen, which has room for one gauge
    this.timeData = null;
    this.freqData = null;
  }

  render(physics, analyser) {
    if (isShown(this.tachCanvas)) this._renderTach(physics);
    if (isShown(this.speedCanvas)) this._renderSpeed(physics);
    if (isShown(this.scopeCanvas)) this._renderScope(analyser, physics);
  }

  _renderTach(physics) {
    const { ctx, w, h } = setupCanvas(this.tachCanvas);
    const cx = w / 2;
    const cy = h / 2 + 6;
    const r = Math.min(w, h) * 0.43;
    const eng = physics.engine;

    ctx.clearRect(0, 0, w, h);

    // Outer anodized metallic bezel
    const bezelGrad = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.08);
    bezelGrad.addColorStop(0, '#121316');
    bezelGrad.addColorStop(0.88, '#1d2025');
    bezelGrad.addColorStop(0.95, '#3b4049');
    bezelGrad.addColorStop(1, '#0c0d0f');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Inner matte carbon dial face
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = '#101215';
    ctx.fill();

    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const span = endAngle - startAngle;
    const tachMax = eng.tachMax;
    const isBmwM = eng.id === 's54' || eng.id === 's65_v8';

    // Authentic E46 M3 yellow warning zone (7,500-8,000 RPM) & solid crimson redline (8,000-9,000 RPM)
    const yellowWidthRpm = eng.id === 's54' ? 500 : eng.id === 's65_v8' ? 400 : 750;
    const redlineStart = startAngle + (eng.redlineRpm / tachMax) * span;
    const yellowStart = startAngle + ((eng.redlineRpm - yellowWidthRpm) / tachMax) * span;

    // Segmented E46 M3 warm-up / yellow warning arc
    ctx.lineWidth = r * 0.085;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, yellowStart, redlineStart);
    ctx.strokeStyle = '#f59f00';
    ctx.stroke();
    ctx.restore();

    // Solid redline arc
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, redlineStart, endAngle);
    ctx.strokeStyle = '#e03131';
    ctx.stroke();

    // Subtle active RPM sweep arc (BMW amber-orange -> yellow -> crimson)
    const rpmFrac = Math.max(0, Math.min(1, physics.rpm / tachMax));
    const rpmAngle = startAngle + rpmFrac * span;
    ctx.lineWidth = r * 0.036;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, startAngle, rpmAngle);
    const arcColor =
      physics.rpm >= eng.redlineRpm - 100
        ? '#e03131'
        : physics.rpm >= eng.redlineRpm - yellowWidthRpm
          ? '#f59f00'
          : '#ff5a1f';
    ctx.strokeStyle = arcColor;
    ctx.stroke();

    // Tick marks & numbers (every 1000 RPM, or every 2000 RPM for 16k-20k F1 tachometers)
    const maxK = Math.round(tachMax / 1000);
    const labelEveryK = maxK >= 14 ? 2 : 1;
    const subDiv = maxK >= 14 ? 2 : 5;
    for (let i = 0; i <= maxK * subDiv; i++) {
      const val = (i / subDiv) * 1000;
      const frac = val / tachMax;
      const ang = startAngle + frac * span;
      const isMajor = i % subDiv === 0;
      const showLabel = isMajor && (Math.round(val / 1000) % labelEveryK === 0);
      const isRed = val >= eng.redlineRpm;

      const innerR = isMajor ? r * 0.74 : r * 0.82;
      const outerR = r * 0.89;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
      ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
      ctx.lineWidth = isMajor ? 2.2 : 1.1;
      ctx.strokeStyle = isRed ? '#ef4444' : isMajor ? '#e2e8f0' : '#64748b';
      ctx.stroke();

      if (showLabel) {
        const labelR = r * 0.6;
        ctx.font = `700 ${Math.round(r * 0.125)}px "Inter", system-ui, sans-serif`;
        ctx.fillStyle = isRed ? '#f87171' : '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.round(val / 1000)), cx + Math.cos(ang) * labelR, cy + Math.sin(ang) * labelR);
      }
    }

    // Subtle ///M tri-color accent on BMW M engines
    if (isBmwM && !this.speedInTach) {
      const mY = cy - r * 0.37;
      const sw = r * 0.055;
      const sh = r * 0.09;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - sw * 1.65, mY, sw, sh);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(cx - sw * 0.5, mY, sw, sh);
      ctx.fillStyle = '#e03131';
      ctx.fillRect(cx + sw * 0.65, mY, sw, sh);
    }

    // Center digital readout: Gear + RPM
    ctx.textAlign = 'center';
    if (this.speedInTach) {
      const isMph = this.unit === 'mph';
      ctx.font = `800 ${Math.round(r * 0.24)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#f1f3f5';
      ctx.fillText(String(Math.round(isMph ? physics.getSpeedMph() : physics.getSpeedKmh())), cx, cy - r * 0.42);
      ctx.font = `600 ${Math.max(11, Math.round(r * 0.1))}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = '#8a9099';
      ctx.fillText(isMph ? 'mph' : 'km/h', cx, cy - r * 0.23);
    } else {
      ctx.font = `600 ${Math.round(r * 0.082)}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = '#8a9099';
      ctx.fillText('1/min ×1000', cx, cy - r * 0.21);
    }

    // Gear badge box
    const boxW = r * 0.36;
    const boxH = r * 0.34;
    const boxY = cy + r * 0.36;
    ctx.fillStyle = '#16181c';
    ctx.strokeStyle = physics.shifting ? '#f59f00' : '#32363f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - boxW / 2, boxY - boxH / 2, boxW, boxH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.font = `800 ${Math.round(r * 0.24)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = physics.gear === 0 ? '#8a9099' : physics.gear === -1 ? '#e03131' : '#ff5a1f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(physics.getGearLabel(), cx, boxY + 1);

    // Digital RPM below gear
    ctx.font = `700 ${Math.round(r * 0.115)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = physics.limiterActive ? '#e03131' : '#f1f3f5';
    ctx.fillText(String(Math.round(physics.rpm)), cx, cy + r * 0.68);

    // Needle (BMW M crimson-orange)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rpmAngle);
    ctx.beginPath();
    ctx.moveTo(-r * 0.16, -2.6);
    ctx.lineTo(r * 0.83, -0.8);
    ctx.lineTo(r * 0.83, 0.8);
    ctx.lineTo(-r * 0.16, 2.6);
    ctx.closePath();
    ctx.fillStyle = '#ff4d1a';
    ctx.fill();
    ctx.restore();

    // Needle cap
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#1c1f24';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#525864';
    ctx.stroke();
  }

  _renderSpeed(physics) {
    const { ctx, w, h } = setupCanvas(this.speedCanvas);
    const cx = w / 2;
    const cy = h / 2 + 6;
    const r = Math.min(w, h) * 0.43;
    const eng = physics.engine;

    ctx.clearRect(0, 0, w, h);

    // Anodized bezel
    const bezelGrad = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.08);
    bezelGrad.addColorStop(0, '#121316');
    bezelGrad.addColorStop(0.88, '#1d2025');
    bezelGrad.addColorStop(0.95, '#3b4049');
    bezelGrad.addColorStop(1, '#0c0d0f');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = '#101215';
    ctx.fill();

    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const span = endAngle - startAngle;
    const isMph = this.unit === 'mph';
    const isHighTopSpeed = eng.id.startsWith('f1_') || eng.id === 'ferrari_f136' || eng.id === 'lexus_lfa_v10' || eng.id === 'gt3_flat6' || eng.id === 'nascar_cup';
    // Authentic E46 M3 dual-scale: 0-185 MPH (with inner 0-300 KM/H) for street cars, 0-220 MPH / 360 KM/H for F1/supercars
    const maxMph = isHighTopSpeed ? 220 : 185;
    const maxKmh = isHighTopSpeed ? 360 : 300;
    const maxSpeed = isMph ? maxMph : maxKmh;
    const speedMph = physics.getSpeedMph();
    const speedKmh = physics.getSpeedKmh();
    const speed = isMph ? speedMph : speedKmh;
    const majorStep = isMph ? 20 : 40;

    // Outer primary scale ticks & labels
    const minorStep = majorStep / 4;
    for (let v = 0; v <= maxSpeed; v += minorStep) {
      const frac = v / maxSpeed;
      const ang = startAngle + frac * span;
      const isMajor = v % majorStep === 0;
      const innerR = isMajor ? r * 0.76 : r * 0.83;
      const outerR = r * 0.90;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
      ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
      ctx.lineWidth = isMajor ? 2.1 : 1;
      ctx.strokeStyle = isMajor ? '#f1f3f5' : '#495057';
      ctx.stroke();

      if (isMajor) {
        const labelR = r * 0.64;
        ctx.font = `700 ${Math.round(r * 0.11)}px "Inter", system-ui, sans-serif`;
        ctx.fillStyle = '#e9ecef';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(v), cx + Math.cos(ang) * labelR, cy + Math.sin(ang) * labelR);
      }
    }

    // Concentric secondary inner scale (KM/H inside MPH just like a real US-spec BMW E46 M3!)
    const secMax = isMph ? maxMph * 1.60934 : maxKmh / 1.60934;
    const secStep = isMph ? 40 : 20;
    for (let sv = secStep; sv <= secMax; sv += secStep) {
      const frac = sv / secMax;
      if (frac > 1.0) break;
      const ang = startAngle + frac * span;
      const tickIn = r * 0.51;
      const tickOut = r * 0.545;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * tickIn, cy + Math.sin(ang) * tickIn);
      ctx.lineTo(cx + Math.cos(ang) * tickOut, cy + Math.sin(ang) * tickOut);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(255, 138, 76, 0.55)';
      ctx.stroke();

      const secLabelR = r * 0.44;
      ctx.font = `600 ${Math.round(r * 0.072)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = 'rgba(255, 138, 76, 0.78)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(sv), cx + Math.cos(ang) * secLabelR, cy + Math.sin(ang) * secLabelR);
    }

    // Boost / Vacuum readout inside speedometer
    const boostPsi = physics.boostPsi;
    const boostLabel =
      physics.intake.forcedInduction === 'none'
        ? `VAC ${boostPsi.toFixed(1)} PSI`
        : physics.intake.forcedInduction === 'turbo'
          ? `${boostPsi >= 0 ? '+' : ''}${boostPsi.toFixed(1)} PSI • ${Math.round(physics.turboRpm / 1000)}k`
          : `${boostPsi >= 0 ? 'SC +' : 'VAC '}${boostPsi.toFixed(1)} PSI`;

    ctx.font = `600 ${Math.round(r * 0.078)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = boostPsi > 1 ? '#ff5a1f' : '#8a9099';
    ctx.textAlign = 'center';
    ctx.fillText(boostLabel, cx, cy - r * 0.21);

    // Primary digital speed + secondary dual-unit digital readout
    ctx.font = `800 ${Math.round(r * 0.22)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#f1f3f5';
    ctx.fillText(String(Math.round(speed)), cx, cy + r * 0.42);

    ctx.font = `700 ${Math.round(r * 0.088)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#ff5a1f';
    ctx.fillText(isMph ? 'MPH' : 'KM/H', cx, cy + r * 0.59);

    ctx.font = `600 ${Math.round(r * 0.076)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#8a9099';
    ctx.fillText(
      isMph ? `${Math.round(speedKmh)} km/h` : `${Math.round(speedMph)} mph`,
      cx,
      cy + r * 0.72
    );

    // Needle (BMW M amber-orange)
    const spdAngle = startAngle + Math.min(1, speed / maxSpeed) * span;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spdAngle);
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -2.4);
    ctx.lineTo(r * 0.81, -0.75);
    ctx.lineTo(r * 0.81, 0.75);
    ctx.lineTo(-r * 0.15, 2.4);
    ctx.closePath();
    ctx.fillStyle = '#ff4d1a';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.095, 0, Math.PI * 2);
    ctx.fillStyle = '#1c1f24';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#525864';
    ctx.stroke();
  }

  _renderScope(analyser, physics) {
    const { ctx, w, h } = setupCanvas(this.scopeCanvas);
    ctx.clearRect(0, 0, w, h);

    // Background grid
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    if (!analyser) {
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('START THE ENGINE TO SEE ITS SOUND', w / 2, h / 2);
      return;
    }

    const bufLen = analyser.frequencyBinCount;
    if (!this.timeData || this.timeData.length !== bufLen) {
      this.timeData = new Uint8Array(bufLen);
      this.freqData = new Uint8Array(bufLen);
    }
    analyser.getByteTimeDomainData(this.timeData);
    analyser.getByteFrequencyData(this.freqData);

    // Draw FFT spectrum bars in background
    const bars = 48;
    const barW = w / bars;
    for (let i = 0; i < bars; i++) {
      // Logarithmic-ish bin sampling so low/mid engine harmonics look detailed
      const bin = Math.min(bufLen - 1, Math.floor(Math.pow(i / bars, 1.55) * (bufLen * 0.6)));
      const val = this.freqData[bin] / 255;
      const barH = val * (h * 0.88);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + val * 0.28})`;
      ctx.fillRect(i * barW + 1, h - barH, barW - 2, barH);
    }

    // Draw live oscilloscope waveform
    ctx.beginPath();
    const sliceW = w / bufLen;
    for (let i = 0; i < bufLen; i++) {
      const v = (this.timeData[i] - 128) / 128;
      const y = h / 2 + v * (h * 0.44);
      const x = i * sliceW;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = physics.limiterActive ? '#ef4444' : '#38bdf8';
    ctx.stroke();
  }
}
