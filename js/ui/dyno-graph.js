// Full-throttle torque (Nm) and power (HP) of the current build, measured by js/audio/dyno-worker.js,
// and what the engine is making right now.
const hpAt = (rpm, nm) => (nm * rpm) / 7127;

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(160, Math.round(rect.width));
  const h = Math.max(120, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export class DynoGraphView {
  constructor(canvas) {
    this.canvas = canvas;
    this.curve = null; // the last measured one stays up while a new build is on the dyno
  }

  render(physics) {
    const { ctx, w, h } = setupCanvas(this.canvas);
    const eng = physics.engine;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, w, h);

    const padL = 38;
    const padR = 38;
    const padT = 18;
    const padB = 22;
    const gw = w - padL - padR;
    const gh = h - padT - padB;

    if (physics.dynoCurve) this.curve = physics.dynoCurve;
    const minRpm = eng.idleRpm;
    const maxRpm = eng.redlineRpm;
    const pts = (this.curve || []).map(([rpm, nm]) => ({ rpm, nm: Math.max(0, nm), hp: Math.max(0, hpAt(rpm, nm)) }));
    const peakNm = Math.max(0, ...pts.map((p) => p.nm));
    const peakHp = Math.max(0, ...pts.map((p) => p.hp));
    const xAt = (rpm) => padL + Math.max(0, Math.min(1, (rpm - minRpm) / (maxRpm - minRpm))) * gw;
    const yMax = Math.ceil(Math.max(100, peakNm, peakHp) * 1.12 / 100) * 100;

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = padT + (g / 4) * gh;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + gw, y);
      ctx.stroke();

      const val = Math.round(yMax * (1 - g / 4));
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(String(val), padL - 5, y + 3);
    }

    // X-axis RPM labels
    for (let g = 0; g <= 4; g++) {
      const x = padL + (g / 4) * gw;
      const rpmLbl = Math.round((minRpm + (g / 4) * (maxRpm - minRpm)) / 100) / 10;
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(`${rpmLbl}k`, x, h - 6);
    }

    // Torque (cyan) and power (orange), faint while the new build is being measured
    ctx.globalAlpha = physics.dynoCurve ? 1 : 0.35;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xAt(pts[i].rpm);
      const y = padT + gh - (pts[i].nm / yMax) * gh;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xAt(pts[i].rpm);
      const y = padT + gh - (pts[i].hp / yMax) * gh;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.globalAlpha = 1;

    // What the engine makes at this moment
    const curX = xAt(physics.rpm);
    const liveNm = Math.max(0, physics.torqueNm);
    const liveHp = hpAt(physics.rpm, liveNm);
    const liveHpY = padT + gh - Math.min(1, liveHp / yMax) * gh;
    const liveNmY = padT + gh - Math.min(1, liveNm / yMax) * gh;

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, padT + gh);
    ctx.stroke();

    // Live dots
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(curX, liveNmY, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(curX, liveHpY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Top-right peak & live legend
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f97316';
    ctx.fillText(`HP ${Math.round(liveHp)} (PEAK ${physics.dynoCurve ? Math.round(peakHp) : '...'})`, padL + 6, padT + 10);
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'right';
    ctx.fillText(`TQ ${Math.round(liveNm)} Nm (PEAK ${physics.dynoCurve ? Math.round(peakNm) : '...'})`, padL + gw - 4, padT + 10);
  }
}
