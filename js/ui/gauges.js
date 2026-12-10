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

export class InstrumentCluster {
  constructor({ tachCanvas, speedCanvas, scopeCanvas }) {
    this.tachCanvas = tachCanvas;
    this.speedCanvas = speedCanvas;
    this.scopeCanvas = scopeCanvas;
    this.unit = 'mph'; // 'mph' | 'kmh'
    this.timeData = null;
    this.freqData = null;
  }

  render(physics, analyser) {
    this._renderTach(physics);
    this._renderSpeed(physics);
    this._renderScope(analyser, physics);
  }

  _renderTach(physics) {
    const { ctx, w, h } = setupCanvas(this.tachCanvas);
    const cx = w / 2;
    const cy = h / 2 + 6;
    const r = Math.min(w, h) * 0.43;
    const eng = physics.engine;

    ctx.clearRect(0, 0, w, h);

    // Outer metallic bezel
    const bezelGrad = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.08);
    bezelGrad.addColorStop(0, '#12151c');
    bezelGrad.addColorStop(0.88, '#1a1f2b');
    bezelGrad.addColorStop(0.95, '#3b4254');
    bezelGrad.addColorStop(1, '#0d1016');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Inner dial face
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = '#0c0f15';
    ctx.fill();

    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const span = endAngle - startAngle;
    const tachMax = eng.tachMax;

    // Redline arc
    const redlineStart = startAngle + (eng.redlineRpm / tachMax) * span;
    const yellowStart = startAngle + ((eng.redlineRpm - 800) / tachMax) * span;

    ctx.lineWidth = r * 0.085;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, yellowStart, redlineStart);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, redlineStart, endAngle);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.92)';
    ctx.stroke();

    // Active RPM glow arc
    const rpmFrac = Math.max(0, Math.min(1, physics.rpm / tachMax));
    const rpmAngle = startAngle + rpmFrac * span;
    ctx.lineWidth = r * 0.045;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, startAngle, rpmAngle);
    const arcColor =
      physics.rpm >= eng.redlineRpm - 150
        ? '#ef4444'
        : physics.rpm >= eng.redlineRpm - 900
          ? '#f59e0b'
          : '#38bdf8';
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

    // Center digital readout: Gear + RPM
    ctx.font = `600 ${Math.round(r * 0.085)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('RPM x1000', cx, cy - r * 0.25);

    // Gear badge box
    const boxW = r * 0.36;
    const boxH = r * 0.34;
    const boxY = cy + r * 0.36;
    ctx.fillStyle = '#141925';
    ctx.strokeStyle = physics.shifting ? '#f59e0b' : '#2d3748';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - boxW / 2, boxY - boxH / 2, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = `800 ${Math.round(r * 0.24)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = physics.gear === 0 ? '#94a3b8' : physics.gear === -1 ? '#f87171' : '#38bdf8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(physics.getGearLabel(), cx, boxY + 1);

    // Digital RPM below gear
    ctx.font = `700 ${Math.round(r * 0.115)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = physics.limiterActive ? '#ef4444' : '#f1f5f9';
    ctx.fillText(String(Math.round(physics.rpm)).padStart(4, ' '), cx, cy + r * 0.68);

    // Needle
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rpmAngle);
    ctx.shadowColor = 'rgba(239, 68, 68, 0.7)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(-r * 0.16, -2.5);
    ctx.lineTo(r * 0.83, -0.8);
    ctx.lineTo(r * 0.83, 0.8);
    ctx.lineTo(-r * 0.16, 2.5);
    ctx.closePath();
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.restore();

    // Needle cap
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#64748b';
    ctx.stroke();
  }

  _renderSpeed(physics) {
    const { ctx, w, h } = setupCanvas(this.speedCanvas);
    const cx = w / 2;
    const cy = h / 2 + 6;
    const r = Math.min(w, h) * 0.43;

    ctx.clearRect(0, 0, w, h);

    // Bezel
    const bezelGrad = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r * 1.08);
    bezelGrad.addColorStop(0, '#12151c');
    bezelGrad.addColorStop(0.88, '#1a1f2b');
    bezelGrad.addColorStop(0.95, '#3b4254');
    bezelGrad.addColorStop(1, '#0d1016');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = '#0c0f15';
    ctx.fill();

    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const span = endAngle - startAngle;
    const isMph = this.unit === 'mph';
    const maxSpeed = isMph ? 200 : 320;
    const speed = isMph ? physics.getSpeedMph() : physics.getSpeedKmh();
    const majorStep = isMph ? 20 : 40;

    // Ticks
    const minorStep = majorStep / 4;
    for (let v = 0; v <= maxSpeed; v += minorStep) {
      const frac = v / maxSpeed;
      const ang = startAngle + frac * span;
      const isMajor = v % majorStep === 0;
      const innerR = isMajor ? r * 0.74 : r * 0.82;
      const outerR = r * 0.89;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
      ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
      ctx.lineWidth = isMajor ? 2.2 : 1;
      ctx.strokeStyle = isMajor ? '#e2e8f0' : '#475569';
      ctx.stroke();

      if (isMajor) {
        const labelR = r * 0.6;
        ctx.font = `700 ${Math.round(r * 0.115)}px "Inter", system-ui, sans-serif`;
        ctx.fillStyle = '#cbd5e1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(v), cx + Math.cos(ang) * labelR, cy + Math.sin(ang) * labelR);
      }
    }

    // Boost / Vacuum mini-bar inside speedometer (shows turbo shaft kRPM when turbocharged)
    const boostPsi = physics.boostPsi;
    const boostLabel =
      physics.intake.forcedInduction === 'none'
        ? `VAC ${boostPsi.toFixed(1)} PSI`
        : physics.intake.forcedInduction === 'turbo'
          ? `${boostPsi >= 0 ? '+' : ''}${boostPsi.toFixed(1)} PSI • ${Math.round(physics.turboRpm / 1000)}k`
          : `${boostPsi >= 0 ? 'SC +' : 'VAC '}${boostPsi.toFixed(1)} PSI`;

    ctx.font = `600 ${Math.round(r * 0.085)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = boostPsi > 1 ? '#38bdf8' : '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText(boostLabel, cx, cy - r * 0.24);

    // Digital speed
    ctx.font = `800 ${Math.round(r * 0.24)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(String(Math.round(speed)), cx, cy + r * 0.42);

    ctx.font = `600 ${Math.round(r * 0.095)}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(isMph ? 'MPH' : 'KM/H', cx, cy + r * 0.62);

    // Needle
    const spdAngle = startAngle + Math.min(1, speed / maxSpeed) * span;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spdAngle);
    ctx.shadowColor = 'rgba(56, 189, 248, 0.55)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -2.2);
    ctx.lineTo(r * 0.81, -0.7);
    ctx.lineTo(r * 0.81, 0.7);
    ctx.lineTo(-r * 0.15, 2.2);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.095, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#64748b';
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
      ctx.fillText('PRESS IGNITION / AUDIO START TO MONITOR EXHAUST SPECTRUM', w / 2, h / 2);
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
